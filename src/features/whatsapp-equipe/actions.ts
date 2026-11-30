"use server";

import { and, eq } from "drizzle-orm";

import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { getDatabase, schema } from "@/shared/db";

import { chaveAvisoPlantaoSemWhatsapp, MENSAGEM_AVISO_PLANTAO_HOJE } from "./plantao-hoje";
import { getDutyWhatsAppToday } from "./plantao-hoje-queries";
import { escopoCorretores } from "./queries";
import { enviarPedidosDeReconexao } from "./reconexao";
import { chavePedidoReconexao } from "./situacao";

const MENSAGEM_PEDIDO = "A direção pediu para você reconectar seu WhatsApp. Abra Configurações e escaneie o QR para suas conversas voltarem a entrar no CRM.";
const AVISOS_DESLIGADOS = "Os avisos da direção estão desligados em Notificações. Ligue em Ajustes › Notificações para avisar a equipe.";

/**
 * "Pedir para reconectar": aviso in-app (com push) ao corretor, pelo mesmo tipo do aviso de véspera do vigia.
 * Não existe aviso de reconexão por WhatsApp no catálogo de avisos da equipe, então fica só no app.
 * Um pedido por corretor por hora (chave idempotente); repetir dentro da hora não manda de novo.
 */
export async function pedirReconexaoAction(corretorId: string): Promise<{ success: true } | { success: false; error: string }> {
  try {
    const context = await getRequiredTenantContext();
    const escopo = escopoCorretores(context);
    if (escopo === null) return { success: false, error: "Só a direção e a gestão podem pedir a reconexão." };
    const [corretor] = await getDatabase()
      .select({ id: schema.tenantMemberships.userId })
      .from(schema.tenantMemberships)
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
      pedidos: [{ corretorId: corretor.id, idempotencyKey: chavePedidoReconexao(corretor.id, new Date()) }],
    });
    if (!resultado.ok) return { success: false, error: "Os avisos da direção estão desligados em Notificações." };
    return { success: true };
  } catch {
    return { success: false, error: "Não deu para mandar o aviso agora." };
  }
}

export type AvisoPlantaoResultado =
  | { success: true; avisados: number; jaAvisados: number; nomes: string[] }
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
    if (!plantao.semWhatsApp.length) return { success: true, avisados: 0, jaAvisados: 0, nomes: [] };
    const agora = new Date();
    const resultado = await enviarPedidosDeReconexao({
      tenantId: context.tenantId,
      mensagem: MENSAGEM_AVISO_PLANTAO_HOJE,
      pedidos: plantao.semWhatsApp.map((linha) => ({ corretorId: linha.corretorId, idempotencyKey: chaveAvisoPlantaoSemWhatsapp(linha.corretorId, agora) })),
    });
    if (!resultado.ok) return { success: false, error: AVISOS_DESLIGADOS };
    const nomePorId = new Map(plantao.semWhatsApp.map((linha) => [linha.corretorId, linha.nome]));
    return {
      success: true,
      avisados: resultado.avisados.length,
      jaAvisados: resultado.jaAvisados.length,
      nomes: resultado.avisados.map((id) => nomePorId.get(id) ?? "").filter(Boolean),
    };
  } catch {
    return { success: false, error: "Não deu para mandar o aviso agora. A conexão com o servidor falhou." };
  }
}
