"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getNegotiationTimeline } from "@/features/negotiations/queries";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";

import { getBrokerPostSaleConversation } from "./post-sale-queries";
import { portfolioLeadInScope } from "./queries";
import { savePortfolioCheck } from "./review-store";

const checkSchema = z.object({
  leadId: z.string().uuid(),
  reason: z.enum(["sale_outside_crm", "whatsapp_stopped", "lost_after_payment", "only_customer"]),
});

/** "Marcar como conferido": tira o lead de Em análise até aparecer um sinal mais novo. */
export async function markPortfolioCheckedAction(input: { leadId: string; reason: string }) {
  const parsed = checkSchema.safeParse(input);
  if (!parsed.success) return { success: false as const, error: "Lead inválido." };
  try {
    const context = await getRequiredTenantContext();
    if (!(context.role === "director" || context.role === "manager" || context.role === "supervisor")) {
      return { success: false as const, error: "Só diretoria, gestão e supervisão conferem a carteira." };
    }
    const lead = await portfolioLeadInScope(context, parsed.data.leadId);
    if (!lead) return { success: false as const, error: "Este lead não está no seu escopo." };
    const at = await savePortfolioCheck({ tenantId: context.tenantId, leadId: lead.leadId, brokerId: lead.brokerId, reason: parsed.data.reason, checkedBy: context.userId });
    revalidatePath(`/equipe/${lead.brokerId}`);
    return { success: true as const, checkedAt: at.toISOString(), byName: "você" };
  } catch {
    return { success: false as const, error: "Não consegui marcar como conferido agora. O lead continua em análise." };
  }
}

/** Linha do tempo do lead na gaveta da carteira (mesma fonte de /negociacoes, sem depender da área estar ligada). */
export async function getPortfolioTimelineAction(leadId: string) {
  if (!z.string().uuid().safeParse(leadId).success) return { success: false as const, events: [] };
  try {
    const context = await getRequiredTenantContext();
    if (!(await portfolioLeadInScope(context, leadId))) return { success: false as const, events: [] };
    return { success: true as const, events: await getNegotiationTimeline(context, leadId) };
  } catch {
    return { success: false as const, events: [] };
  }
}

/** Conversa de uma mensagem de pós-contato no painel da aba Pós-venda do corretor. */
export async function getBrokerPostSaleConversationAction(surveyId: string) {
  const parsed = z.string().trim().min(1).max(80).safeParse(surveyId);
  if (!parsed.success) return { success: false as const, error: "Mensagem inválida." };
  try {
    const context = await getRequiredTenantContext();
    const messages = await getBrokerPostSaleConversation(context, parsed.data);
    if (!messages) return { success: false as const, error: "Esta conversa não está no seu escopo." };
    return { success: true as const, messages };
  } catch {
    return { success: false as const, error: "Não consegui carregar a conversa agora." };
  }
}
