import "server-only";

import { randomUUID } from "node:crypto";
import { and, desc, eq, gte, inArray, ne, type SQL } from "drizzle-orm";

import { dataSaoPaulo } from "@/features/whatsapp-autorreparo/decisao";
import { consultarStatusRelay, iniciarSessaoRelay } from "@/features/whatsapp-autorreparo/relay";
import { ACAO_AUDITORIA_START } from "@/features/whatsapp-autorreparo/vigia";
import { getDatabase, schema } from "@/shared/db";

import {
  CONCORRENCIA_RECONEXAO,
  CONSULTAS_APOS_START,
  continuarConsultando,
  decidirReconexaoManual,
  ESPERA_ENTRE_CONSULTAS_MS,
  resultadoAposStart,
  resultadoDaRecusa,
  type ResultadoReconexao,
} from "./reconectar";
import { classificarSituacao } from "./situacao";

export type ConexaoParaReconectar = {
  corretorId: string;
  nome: string;
  conexaoId: string | null;
  sessionName: string | null;
  status: string | null;
  connectedAt: Date | null;
};

export type ReconexaoDeps = {
  consultar: (sessionName: string) => Promise<{ ok: true; status: string | null } | { ok: false; erro: string }>;
  iniciar: (sessionName: string) => Promise<{ ok: true; status: string | null } | { ok: false; erro: string; rotaAusente?: boolean; sessaoAusente?: boolean; statusAtual?: string | null }>;
  /** Tentativas de start de hoje (vigia e manual), da mais nova para a mais antiga. */
  tentativasHoje: (conexaoId: string, agora: Date) => Promise<Date[]>;
  registrarTentativa: (input: { conexao: ConexaoParaReconectar; statusAntes: string | null; ok: boolean; erro: string | null; tentativaDoDia: number }) => Promise<void>;
  marcarPronta: (conexao: ConexaoParaReconectar, agora: Date) => Promise<void>;
  esperar: (ms: number) => Promise<void>;
  agora: () => Date;
};

export type ReconexaoDoCorretor = { corretorId: string; nome: string; resultado: ResultadoReconexao; liberaEm?: string };

/** Um corretor: decide, dá o start se couber, consulta de novo e devolve o resultado. Nunca chama recover. */
export async function reconectarUmCorretor(conexao: ConexaoParaReconectar, deps: ReconexaoDeps): Promise<ReconexaoDoCorretor> {
  const base = { corretorId: conexao.corretorId, nome: conexao.nome };
  const agora = deps.agora();
  const situacao = classificarSituacao(conexao.conexaoId ? { status: conexao.status, connectedAt: conexao.connectedAt } : null);
  const temSessao = Boolean(conexao.conexaoId && conexao.sessionName);

  // Só consulta o relay quando a situação permite tentar (caiu, com sessão salva).
  let statusRelay: string | null = null;
  if (situacao === "caiu" && temSessao) {
    const consulta = await deps.consultar(conexao.sessionName!);
    statusRelay = consulta.ok ? consulta.status ?? "" : null;
  }
  const tentativas = situacao === "caiu" && temSessao ? await deps.tentativasHoje(conexao.conexaoId!, agora) : [];
  const decisao = decidirReconexaoManual({ situacao, temSessao, statusRelay, startsHoje: tentativas.length, ultimoStartEm: tentativas[0] ?? null, agora });

  if (decisao.tipo === "parar") return { ...base, resultado: decisao.resultado, ...(decisao.liberaEm ? { liberaEm: decisao.liberaEm.toISOString() } : {}) };
  if (decisao.tipo === "sincronizar") {
    await deps.marcarPronta(conexao, agora);
    return { ...base, resultado: "ja_conectado" };
  }

  const inicio = await deps.iniciar(conexao.sessionName!);
  // Toda tentativa conta para o limite do dia (do vigia e do manual), mesmo quando falha.
  await deps.registrarTentativa({ conexao, statusAntes: statusRelay, ok: inicio.ok, erro: inicio.ok ? null : inicio.erro, tentativaDoDia: tentativas.length + 1 });
  if (!inicio.ok) {
    if (inicio.sessaoAusente) return { ...base, resultado: "sessao_apagada" };
    if (inicio.statusAtual !== undefined) return { ...base, resultado: resultadoDaRecusa(inicio.statusAtual) };
    return { ...base, resultado: "falhou" };
  }

  let resultado = resultadoAposStart(inicio.status);
  for (let consulta = 0; consulta < CONSULTAS_APOS_START && continuarConsultando(resultado); consulta += 1) {
    await deps.esperar(ESPERA_ENTRE_CONSULTAS_MS);
    const depois = await deps.consultar(conexao.sessionName!);
    if (depois.ok) resultado = resultadoAposStart(depois.status);
  }
  if (resultado === "reconectou") await deps.marcarPronta(conexao, deps.agora());
  return { ...base, resultado };
}

/** Vários corretores, poucos de cada vez (o relay é um só). A ordem da resposta é a do pedido. */
export async function reconectarVarios(conexoes: readonly ConexaoParaReconectar[], deps: ReconexaoDeps): Promise<ReconexaoDoCorretor[]> {
  const resultados: ReconexaoDoCorretor[] = new Array(conexoes.length);
  let proximo = 0;
  const trabalhador = async () => {
    while (proximo < conexoes.length) {
      const indice = proximo;
      proximo += 1;
      try {
        resultados[indice] = await reconectarUmCorretor(conexoes[indice], deps);
      } catch {
        resultados[indice] = { corretorId: conexoes[indice].corretorId, nome: conexoes[indice].nome, resultado: "falhou" };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCORRENCIA_RECONEXAO, conexoes.length) }, trabalhador));
  return resultados;
}

/** As conexões dos corretores pedidos, só dentro do escopo de quem pede (o mesmo do aviso de reconexão). */
export async function conexoesParaReconectar(input: { tenantId: string; corretorIds: readonly string[]; escopo: SQL | undefined }): Promise<ConexaoParaReconectar[]> {
  if (!input.corretorIds.length) return [];
  const linhas = await getDatabase()
    .select({
      corretorId: schema.tenantMemberships.userId,
      nome: schema.user.name,
      conexaoId: schema.whatsappConnections.id,
      sessionName: schema.whatsappConnections.sessionName,
      status: schema.whatsappConnections.status,
      connectedAt: schema.whatsappConnections.connectedAt,
    })
    .from(schema.tenantMemberships)
    .innerJoin(schema.user, eq(schema.user.id, schema.tenantMemberships.userId))
    .leftJoin(schema.whatsappConnections, and(
      eq(schema.whatsappConnections.tenantId, input.tenantId),
      eq(schema.whatsappConnections.userId, schema.tenantMemberships.userId),
    ))
    .where(and(
      eq(schema.tenantMemberships.tenantId, input.tenantId),
      inArray(schema.tenantMemberships.userId, [...input.corretorIds]),
      eq(schema.tenantMemberships.role, "broker"),
      eq(schema.tenantMemberships.status, "active"),
      input.escopo,
    ));
  const vistos = new Set<string>();
  const porId = new Map<string, ConexaoParaReconectar>();
  for (const linha of linhas) {
    if (vistos.has(linha.corretorId)) continue;
    vistos.add(linha.corretorId);
    porId.set(linha.corretorId, { ...linha, nome: linha.nome ?? "Corretor", connectedAt: linha.connectedAt ? new Date(linha.connectedAt) : null });
  }
  return input.corretorIds.map((id) => porId.get(id)).filter((linha): linha is ConexaoParaReconectar => Boolean(linha));
}

/** Dependências reais: relay de produção, audit log do vigia e a conexão salva no CRM. */
export function dependenciasReais(input: { actorUserId: string }): ReconexaoDeps {
  const db = getDatabase();
  return {
    consultar: consultarStatusRelay,
    iniciar: iniciarSessaoRelay,
    tentativasHoje: async (conexaoId, agora) => {
      const inicioDoDia = new Date(`${dataSaoPaulo(agora)}T00:00:00-03:00`);
      const linhas = await db
        .select({ criadoEm: schema.auditLogs.createdAt })
        .from(schema.auditLogs)
        .where(and(
          eq(schema.auditLogs.entidade, "whatsapp_connection"),
          eq(schema.auditLogs.entidadeId, conexaoId),
          eq(schema.auditLogs.acao, ACAO_AUDITORIA_START),
          gte(schema.auditLogs.createdAt, inicioDoDia),
        ))
        .orderBy(desc(schema.auditLogs.createdAt));
      return linhas.map((linha) => new Date(linha.criadoEm));
    },
    registrarTentativa: async ({ conexao, statusAntes, ok, erro, tentativaDoDia }) => {
      // Mesmo registro do vigia: a tela WhatsApp da equipe mostra nas tentativas do dia e o vigia conta no limite.
      await db.insert(schema.auditLogs).values({
        id: randomUUID(),
        userId: input.actorUserId,
        entidade: "whatsapp_connection",
        entidadeId: conexao.conexaoId!,
        acao: ACAO_AUDITORIA_START,
        metadata: { origem: "manual", sessao: conexao.sessionName, statusRelayAntes: statusAntes, resultado: ok ? "ok" : "erro", erro, tentativaDoDia },
      });
    },
    marcarPronta: async (conexao, agora) => {
      if (!conexao.conexaoId) return;
      await db
        .update(schema.whatsappConnections)
        .set({ status: "ready", connectedAt: conexao.connectedAt ?? agora, updatedAt: agora })
        .where(and(eq(schema.whatsappConnections.id, conexao.conexaoId), ne(schema.whatsappConnections.status, "ready")));
    },
    esperar: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    agora: () => new Date(),
  };
}
