"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";

import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { getDatabase, schema } from "@/shared/db";

import { chaveAvisoPlantaoSemWhatsapp, MENSAGEM_AVISO_PLANTAO_HOJE } from "./plantao-hoje";
import { getDutyWhatsAppToday } from "./plantao-hoje-queries";
import { escopoCorretores } from "./queries";
import { conexoesParaReconectar, dependenciasReais, reconectarVarios, type ReconexaoDoCorretor } from "./reconectar-server";
import { resumoDoAviso } from "./aviso-whatsapp";
import { enviarPedidosDeReconexao } from "./reconexao";
import { chavePedidoReconexao } from "./situacao";

const MENSAGEM_PEDIDO = "A direção pediu para você reconectar seu WhatsApp. Abra Configurações e escaneie o QR para suas conversas voltarem a entrar no CRM.";
const AVISOS_DESLIGADOS = "Os avisos da direção estão desligados em Notificações. Ligue em Ajustes › Notificações para avisar a equipe.";

/**
 * "Pedir para reconectar": aviso in-app (com push) ao corretor, pelo mesmo tipo do aviso de véspera do vigia, e desde
 * 30/11/2026 também a mensagem no WhatsApp da empresa (veja reconexao.ts).
 * Um pedido por corretor por hora (chave idempotente); repetir dentro da hora não manda de novo.
 */
export async function pedirReconexaoAction(corretorId: string): Promise<{ success: true; resumo?: string } | { success: false; error: string }> {
  try {
    const context = await getRequiredTenantContext();
    const escopo = escopoCorretores(context);
    if (escopo === null) return { success: false, error: "Só a direção e a gestão podem pedir a reconexão." };
    const [corretor] = await getDatabase()
      .select({ id: schema.tenantMemberships.userId, nome: schema.user.name })
      .from(schema.tenantMemberships)
      .innerJoin(schema.user, eq(schema.user.id, schema.tenantMemberships.userId))
      .where(and(
        eq(schema.tenantMemberships.tenantId, context.tenantId),
        eq(schema.tenantMemberships.userId, corretorId),
        eq(schema.tenantMemberships.role, "broker"),
        eq(schema.tenantMemberships.status, "active"),
        escopo,
      ))
      .limit(1);
    if (!corretor) return { success: false, error: "Corretor não encontrado na sua equipe." };

    const resultado = await enviarPedidosDeReconexao({
      tenantId: context.tenantId,
      mensagem: MENSAGEM_PEDIDO,
      requestedBy: context.userId,
      pedidos: [{ corretorId: corretor.id, nome: corretor.nome, idempotencyKey: chavePedidoReconexao(corretor.id, new Date()) }],
    });
    if (!resultado.ok) return { success: false, error: "Os avisos da direção estão desligados em Notificações." };
    return { success: true, resumo: resumoDoAviso(resultado.avisados.map((id) => resultado.canais[id] ?? "falhou"), resultado.jaAvisados.length) };
  } catch {
    return { success: false, error: "Não deu para mandar o aviso agora." };
  }
}

export type AvisoPlantaoResultado =
  | { success: true; avisados: number; jaAvisados: number; nomes: string[]; resumo: string }
  | { success: false; error: string };

/**
 * "Avisar para conectar" (card WhatsApp do plantão de hoje, 30/11/2026): um disparo para todos os plantonistas de hoje
 * sem WhatsApp conectado (do plantão `scheduleId`, ou de todos os plantões do escopo). A lista é refeita no servidor;
 * o que a tela mostrava não entra. Janela de 15 minutos por corretor: apertar de novo logo depois não repete o aviso.
 */
export async function avisarPlantonistasSemWhatsappAction(input: { scheduleId?: string | null } = {}): Promise<AvisoPlantaoResultado> {
  try {
    const context = await getRequiredTenantContext();
    const plantao = await getDutyWhatsAppToday(context, { scheduleId: input.scheduleId ?? null });
    if (!plantao) return { success: false, error: "Só a direção e a gestão podem avisar a equipe." };
    if (!plantao.semWhatsApp.length) return { success: true, avisados: 0, jaAvisados: 0, nomes: [], resumo: "Ninguém para avisar." };
    const agora = new Date();
    const resultado = await enviarPedidosDeReconexao({
      tenantId: context.tenantId,
      mensagem: MENSAGEM_AVISO_PLANTAO_HOJE,
      requestedBy: context.userId,
      pedidos: plantao.semWhatsApp.map((linha) => ({ corretorId: linha.corretorId, nome: linha.nome, idempotencyKey: chaveAvisoPlantaoSemWhatsapp(linha.corretorId, agora) })),
    });
    if (!resultado.ok) return { success: false, error: AVISOS_DESLIGADOS };
    const nomePorId = new Map(plantao.semWhatsApp.map((linha) => [linha.corretorId, linha.nome]));
    return {
      success: true,
      avisados: resultado.avisados.length,
      jaAvisados: resultado.jaAvisados.length,
      nomes: resultado.avisados.map((id) => nomePorId.get(id) ?? "").filter(Boolean),
      resumo: resumoDoAviso(resultado.avisados.map((id) => resultado.canais[id] ?? "falhou"), resultado.jaAvisados.length),
    };
  } catch {
    return { success: false, error: "Não deu para mandar o aviso agora. A conexão com o servidor falhou." };
  }
}

export type ReconexaoResultado =
  | { success: true; resultados: ReconexaoDoCorretor[] }
  | { success: false; error: string };

/**
 * "Tentar reconectar" (30/11/2026): religa daqui o WhatsApp de quem caiu, sem esperar o vigia. Só `start` no relay,
 * nunca `recover`. Quem pede QR (ou nunca conectou) volta com o motivo; o resto fica nas regras de `reconectar.ts`
 * (2 min entre tentativas do mesmo corretor, 6 por dia somando o vigia). Mesmo escopo do aviso de reconexão.
 */
export async function tentarReconectarAction(corretorIds: string[]): Promise<ReconexaoResultado> {
  try {
    const ids = [...new Set((Array.isArray(corretorIds) ? corretorIds : []).filter((id) => typeof id === "string" && id.length > 0))].slice(0, 50);
    if (!ids.length) return { success: true, resultados: [] };
    const context = await getRequiredTenantContext();
    const escopo = escopoCorretores(context);
    if (escopo === null) return { success: false, error: "Só a direção e a gestão podem reconectar o WhatsApp da equipe." };
    const conexoes = await conexoesParaReconectar({ tenantId: context.tenantId, corretorIds: ids, escopo });
    if (!conexoes.length) return { success: false, error: "Corretor não encontrado na sua equipe." };
    const resultados = await reconectarVarios(conexoes, dependenciasReais({ actorUserId: context.userId }));
    if (resultados.some((item) => item.resultado === "reconectou" || item.resultado === "ja_conectado")) {
      revalidatePath("/dashboard");
      revalidatePath("/integrations/whatsapp");
      revalidatePath("/leads/distribuicao/plantao", "layout");
    }
    return { success: true, resultados };
  } catch {
    return { success: false, error: "Não deu para tentar a reconexão agora. A conexão com o servidor falhou." };
  }
}
