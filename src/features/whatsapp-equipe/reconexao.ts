import "server-only";

import { and, eq, inArray } from "drizzle-orm";

import { enqueueMetaTextMessage, processMetaOutboundBatch, textBaseUrl } from "@/features/communication-channels/outbound-service";
import { isNotificationCapabilityEnabled } from "@/features/notifications/queries";
import { publishNotification } from "@/features/notifications/send-push-helper";
import { getCompanyNumberState } from "@/features/team-notices/service";
import { TIPO_AVISO_RECONEXAO } from "@/features/whatsapp-autorreparo/aviso";
import { TITULO_AVISO_RECONEXAO } from "@/features/whatsapp-autorreparo/texto";
import { getDatabase, schema } from "@/shared/db";

import {
  chaveWhatsAppDoAviso,
  finalDoTelefone,
  mensagemWhatsAppReconexao,
  PROPOSITO_AVISO_RECONEXAO,
  type CanalWhatsAppAviso,
  type NumeroEmpresaAviso,
} from "./aviso-whatsapp";

/**
 * Os pedidos de reconexão saem pelo aviso da direção (in-app e push) e, desde 30/11/2026, também por mensagem no
 * WhatsApp da empresa (o número WAHA da equipe; nunca a Meta, regra de 26/11), pelo mesmo outbox dos avisos da equipe.
 */
const CAPACIDADE = "relationship_message" as const;

export type PedidoReconexao = { corretorId: string; idempotencyKey: string; nome?: string | null };

export type ResultadoPedidos =
  | { ok: false; motivo: "avisos_desligados" }
  | {
      ok: true;
      avisados: string[];
      jaAvisados: string[];
      /** Como saiu a mensagem de WhatsApp de cada avisado. */
      canais: Record<string, CanalWhatsAppAviso>;
      numeroEmpresa: NumeroEmpresaAviso;
    };

/** I/O do aviso, separado para os testes simularem o envio. */
export type DepsReconexao = {
  capacidadeLigada: () => Promise<boolean>;
  chavesExistentes: (tenantId: string, chaves: readonly string[]) => Promise<Set<string>>;
  publicar: (input: { tenantId: string; corretorId: string; mensagem: string; idempotencyKey: string }) => Promise<boolean>;
  telefones: (tenantId: string, corretorIds: readonly string[]) => Promise<Map<string, string>>;
  numeroEmpresa: (tenantId: string) => Promise<NumeroEmpresaAviso>;
  enfileirar: (input: { tenantId: string; corretorId: string; telefone: string; texto: string; idempotencyKey: string; requestedBy: string | null }) => Promise<{ id: string; status: string; duplicate: boolean }>;
  enviarAgora: (tenantId: string, outboundId: string) => Promise<{ sent: number; failed: number }>;
  baseUrl: () => string | null;
};

/**
 * Pede a reconexão do WhatsApp a um ou mais corretores: aviso no app com push, abrindo Configurações › WhatsApp, e
 * a mensagem no WhatsApp da empresa para o telefone do perfil. A chave idempotente decide a janela (uma hora no pedido
 * individual, 15 minutos no aviso do plantão): quem já recebeu nessa janela não recebe de novo, em nenhum dos canais.
 * Sem o WhatsApp da empresa (desligado, desconectado ou sem telefone), o aviso no app sai assim mesmo e o canal diz por quê.
 */
export async function enviarPedidosDeReconexao(
  input: { tenantId: string; mensagem: string; pedidos: readonly PedidoReconexao[]; requestedBy?: string | null },
  deps: DepsReconexao = depsReais,
): Promise<ResultadoPedidos> {
  if (!(await deps.capacidadeLigada())) return { ok: false, motivo: "avisos_desligados" };
  const existentes = input.pedidos.length ? await deps.chavesExistentes(input.tenantId, input.pedidos.map((pedido) => pedido.idempotencyKey)) : new Set<string>();
  const novos = input.pedidos.filter((pedido) => !existentes.has(pedido.idempotencyKey));
  const jaAvisados = input.pedidos.filter((pedido) => existentes.has(pedido.idempotencyKey)).map((pedido) => pedido.corretorId);
  if (!novos.length) return { ok: true, avisados: [], jaAvisados, canais: {}, numeroEmpresa: null };

  const [telefones, numeroEmpresa] = await Promise.all([
    deps.telefones(input.tenantId, novos.map((pedido) => pedido.corretorId)).catch(() => new Map<string, string>()),
    deps.numeroEmpresa(input.tenantId).catch(() => null),
  ]);
  const base = deps.baseUrl();

  const avisados: string[] = [];
  const canais: Record<string, CanalWhatsAppAviso> = {};
  for (const pedido of novos) {
    const enviado = await deps.publicar({ tenantId: input.tenantId, corretorId: pedido.corretorId, mensagem: input.mensagem, idempotencyKey: pedido.idempotencyKey });
    if (!enviado) return { ok: false, motivo: "avisos_desligados" };
    avisados.push(pedido.corretorId);
    canais[pedido.corretorId] = await mandarPeloWhatsApp({ pedido, telefone: telefones.get(pedido.corretorId) ?? null, numeroEmpresa, base, tenantId: input.tenantId, requestedBy: input.requestedBy ?? null }, deps);
  }
  return { ok: true, avisados, jaAvisados, canais, numeroEmpresa };
}

async function mandarPeloWhatsApp(
  input: { pedido: PedidoReconexao; telefone: string | null; numeroEmpresa: NumeroEmpresaAviso; base: string | null; tenantId: string; requestedBy: string | null },
  deps: DepsReconexao,
): Promise<CanalWhatsAppAviso> {
  if (!input.telefone || !finalDoTelefone(input.telefone)) return "sem_telefone";
  if (!input.numeroEmpresa) return "sem_numero_empresa";
  try {
    const fila = await deps.enfileirar({
      tenantId: input.tenantId,
      corretorId: input.pedido.corretorId,
      telefone: input.telefone,
      texto: mensagemWhatsAppReconexao(input.pedido.nome, input.base),
      idempotencyKey: chaveWhatsAppDoAviso(input.pedido.idempotencyKey),
      requestedBy: input.requestedBy,
    });
    if (fila.status === "failed") return "falhou";
    if (fila.status === "sent" || fila.status === "delivered" || fila.status === "read") return "enviado";
    // Número da empresa fora: a linha espera no outbox e sai quando ele voltar (mesma regra dos avisos da equipe).
    if (!input.numeroEmpresa.conectado) return "na_fila";
    const envio = await deps.enviarAgora(input.tenantId, fila.id).catch(() => ({ sent: 0, failed: 0 }));
    if (envio.sent > 0) return "enviado";
    if (envio.failed > 0) return "falhou";
    return "na_fila";
  } catch {
    return "falhou";
  }
}

const depsReais: DepsReconexao = {
  capacidadeLigada: () => isNotificationCapabilityEnabled(CAPACIDADE),
  chavesExistentes: async (tenantId, chaves) => new Set((await getDatabase()
    .select({ chave: schema.notifications.idempotencyKey })
    .from(schema.notifications)
    .where(and(eq(schema.notifications.tenantId, tenantId), inArray(schema.notifications.idempotencyKey, [...chaves]))))
    .map((linha) => linha.chave)
    .filter((chave): chave is string => Boolean(chave))),
  publicar: ({ tenantId, corretorId, mensagem, idempotencyKey }) => publishNotification({
    capability: CAPACIDADE,
    tenantId,
    recipientUserId: corretorId,
    type: TIPO_AVISO_RECONEXAO,
    title: TITULO_AVISO_RECONEXAO,
    message: mensagem,
    url: "/settings?tab=whatsapp",
    tag: `whatsapp-reconexao-${corretorId}`,
    idempotencyKey,
  }),
  telefones: async (tenantId, corretorIds) => {
    if (!corretorIds.length) return new Map();
    const linhas = await getDatabase()
      .select({ corretorId: schema.brokerProfiles.userId, telefone: schema.brokerProfiles.phone })
      .from(schema.brokerProfiles)
      .where(and(eq(schema.brokerProfiles.tenantId, tenantId), inArray(schema.brokerProfiles.userId, [...corretorIds])));
    return new Map(linhas.filter((linha) => linha.telefone).map((linha) => [linha.corretorId, linha.telefone!]));
  },
  numeroEmpresa: async (tenantId) => {
    const estado = await getCompanyNumberState(tenantId);
    if (!estado) return null;
    const [numero] = await getDatabase()
      .select({ telefone: schema.wahaNumbers.displayPhoneNumber })
      .from(schema.wahaNumbers)
      .where(eq(schema.wahaNumbers.id, estado.id))
      .limit(1);
    const pausado = Boolean(estado.pausedUntil && estado.pausedUntil > new Date());
    return { final: finalDoTelefone(numero?.telefone), conectado: estado.connected && !pausado };
  },
  enfileirar: ({ tenantId, corretorId, telefone, texto, idempotencyKey, requestedBy }) => enqueueMetaTextMessage({
    tenantId,
    recipientType: "user",
    recipientId: corretorId,
    destinationPhone: telefone,
    body: texto,
    purpose: PROPOSITO_AVISO_RECONEXAO,
    idempotencyKey,
    requestedBy,
  }),
  enviarAgora: (tenantId, outboundId) => processMetaOutboundBatch(1, tenantId, outboundId),
  baseUrl: () => textBaseUrl(),
};

/** O número da empresa para a confirmação da tela ("pelo WhatsApp da empresa, final 4925"). */
export async function numeroEmpresaDoAviso(tenantId: string): Promise<NumeroEmpresaAviso> {
  return depsReais.numeroEmpresa(tenantId).catch(() => null);
}
