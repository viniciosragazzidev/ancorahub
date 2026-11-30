"use server";

import { overlayIfEnabled } from "@/features/ai-agents/hot";

import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";

import type { ChatBlock } from "@/components/chat/types";
import { getCachedBrokerWorkspaceData } from "@/features/broker-workspace/chat/chat-rail-data";
import { nextStepText, readLeadIntelligence } from "@/features/broker-workspace/chat/intelligence";
import { canRevealLightContact } from "@/features/broker-workspace/lead-contact-privacy";
import { buildLeadScopeWhere } from "@/features/leads/lead-authorization";
import { buildWhatsAppUrl } from "@/lib/whatsapp-url";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { getDatabase, schema } from "@/shared/db";

import { operatorQuestionReply } from "@/features/operator-catalog/answer";
import { SASA_ASK_PREFIX } from "@/features/broker-workspace/chat/assistant-scripts";

import { brokerAiAccess } from "./broker-ai-pilot";
import { sasaEcosystemContext } from "@/features/sasa/ecosystem";
import { sasaLimitMessage } from "@/features/sasa/limits";
import { markSasaAnswered, sasaUsageToday } from "@/features/sasa/store";

import { AGENT_IDS, AGENT_REGISTRY, assistantReplySchema, buildMessages, replyToBlocks, type ActionTargets, type AgentId } from "./agents";
import { runGateway } from "./gateway";
import { readAiConsent } from "./consent";
import { maskPersonalData, shortName } from "./privacy";

const TIME_ZONE = "America/Sao_Paulo";
const hhmm = (date: Date) => new Intl.DateTimeFormat("pt-BR", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date);
const ddmm = (date: Date) => new Intl.DateTimeFormat("pt-BR", { timeZone: TIME_ZONE, day: "2-digit", month: "2-digit" }).format(date);

const inputSchema = z.object({
  agentId: z.enum(AGENT_IDS),
  question: z.string().trim().min(1).max(500),
  leadId: z.string().min(1).max(80).optional(),
  /** Pedido do Sasá que não era comando (fase 1+): a linha de `sasa_commands` ganha as áreas lidas. */
  clientCommandId: z.string().min(8).max(80).optional(),
});

/** The broker's day as plain text for the model (short names, no contact data). */
async function workspaceContext() {
  const data = await getCachedBrokerWorkspaceData();
  const lines = [
    `Corretor: ${data.viewer.name.split(/\s+/)[0]}. Unidade: ${data.viewer.branchName}. Disponibilidade: ${data.viewer.availabilityStatus}.`,
    `Hoje: ${data.today.receivedToday} recebidos, ${data.today.acceptedToday} aceitos, ${data.today.inServiceNow} em atendimento, ${data.today.slaAtRiskNow} com primeiro contato atrasando, ${data.today.returnsDue} retornos, ${data.today.awaitingResponse} esperando resposta.`,
  ];
  if (data.duty?.active) lines.push(`Plantão agora: ${data.duty.active.scheduleName}, ${hhmm(data.duty.active.startsAt)} às ${hhmm(data.duty.active.endsAt)}${data.duty.active.paused ? ", pausado" : ""}.`);
  else if (data.duty?.next) lines.push(`Próximo plantão: ${data.duty.next.scheduleName}, ${ddmm(data.duty.next.startsAt)} ${hhmm(data.duty.next.startsAt)}.`);
  if (data.goal) lines.push(`Meta: ${data.goal.name}, ${data.goal.currentValue} de ${data.goal.targetValue} (${data.goal.percentage}%).`);
  if (data.agenda.length) lines.push(`Agenda: ${data.agenda.slice(0, 8).map((item) => `${item.dueAt ? hhmm(item.dueAt) : "sem hora"} ${maskPersonalData(item.title)} (${shortName(item.leadName)})`).join("; ")}.`);
  if (data.queue.length) lines.push(`Leads: ${data.queue.slice(0, 12).map((lead) => `${shortName(lead.name)} [${lead.status}${lead.nextAction ? `, ${lead.nextAction.kind}` : ""}]`).join("; ")}.`);
  const targets: ActionTargets = { leadId: data.nextAction?.leadId ?? data.queue[0]?.id ?? null };
  return { text: lines.join("\n"), targets };
}

/** One lead as plain text: status, AI reading and the last messages (only for its own broker after accepting). */
async function leadContext(leadId: string) {
  const context = await getRequiredTenantContext();
  const db = getDatabase();
  const [lead] = await db.select({
    id: schema.leads.id,
    nome: schema.leads.nome,
    status: schema.leads.status,
    tipo: schema.leads.tipo,
    telefone: schema.leads.telefone,
    corretorId: schema.leads.corretorId,
    qualificationDetails: schema.leads.qualificationDetails,
  }).from(schema.leads).where(and(eq(schema.leads.id, leadId), isNull(schema.leads.deletedAt), buildLeadScopeWhere(context))).limit(1);
  if (!lead) return null;
  const reveal = canRevealLightContact({ status: lead.status, isCurrentBroker: lead.corretorId === context.userId });
  const ai = readLeadIntelligence(lead.qualificationDetails);
  const lines = [`Lead: ${shortName(lead.nome)}. Tipo: ${lead.tipo ?? "não informado"}. Etapa: ${lead.status}.`];
  if (ai.summary) lines.push(`Resumo da IA: ${ai.summary}`);
  if (ai.nextBestAction) lines.push(`Próximo passo sugerido antes: ${maskPersonalData(nextStepText(ai.nextBestAction) ?? "")}`);
  if (ai.objections?.length) lines.push(`Objeções: ${ai.objections.join("; ")}`);
  if (reveal) {
    const messages = await db.select({ body: schema.whatsappMessages.body, direction: schema.whatsappMessages.direction, senderRole: schema.whatsappMessages.senderRole })
      .from(schema.whatsappMessages)
      .where(and(eq(schema.whatsappMessages.tenantId, context.tenantId), eq(schema.whatsappMessages.leadId, lead.id)))
      .orderBy(desc(schema.whatsappMessages.sentAt))
      .limit(10);
    if (messages.length) {
      lines.push("Últimas mensagens (mais antiga primeiro):");
      for (const message of messages.reverse()) {
        const outbound = message.direction === "outgoing" || message.direction === "outbound";
        const who = outbound ? (message.senderRole === "assistant" ? "Qualificação" : "Corretor") : "Cliente";
        lines.push(`${who}: ${maskPersonalData(message.body ?? "").slice(0, 300)}`);
      }
    }
  }
  const targets: ActionTargets = { leadId: lead.id, whatsappUrl: reveal ? buildWhatsAppUrl(lead.telefone) : null };
  return { text: lines.join("\n"), targets };
}

const FALLBACK_TEXT = "Ainda não entendo texto livre aqui. Escolha uma das opções ou use @ para abrir outra conversa.";

/**
 * Free text from the broker to an assistant: context of the route/agent, the
 * gateway (free models first) and a structured reply turned into chat blocks.
 * Off unless the BROKER_AI_ASSISTANTS flag is on; any failure keeps today's answer.
 */
export async function askAssistantAction(raw: { agentId: AgentId; question: string; leadId?: string; clientCommandId?: string }): Promise<{ ok: boolean; blocks: ChatBlock[] }> {
  const stamp = String(Date.now());
  const fallback = (text = FALLBACK_TEXT) => ({ ok: false, blocks: [{ type: "assistant" as const, id: `ai-fallback-${stamp}`, text }] });
  const input = inputSchema.safeParse(raw);
  if (!input.success) return fallback();
  const context = await getRequiredTenantContext();
  if (context.role !== "broker") return fallback();
  // The company flag, or this broker is in the pilot of the Sasá with the operator RAG (23/10).
  const access = await brokerAiAccess(context.userId);
  if (!access.enabled) return fallback();
  // LGPD: nothing goes to a model before the broker allows it (current terms version).
  const consent = await readAiConsent(context.tenantId, context.userId).catch(() => ({ granted: false }));
  if (!consent.granted) return { ok: false, blocks: [{ type: "consent", id: `ai-consent-${stamp}`, question: input.data.question }] };
  // Operators, plans, prices, carências: only the imported material answers, never the agent's model.
  const operatorAnswer = await operatorQuestionReply({ tenantId: context.tenantId, userId: context.userId, question: input.data.question, ragEnabled: access.operatorRag }).catch(() => null);
  if (operatorAnswer) {
    const blocks: ChatBlock[] = [operatorAnswer.card?.sections.length
      ? { type: "operator", id: `ai-operator-${stamp}`, card: operatorAnswer.card }
      : { type: "assistant", id: `ai-operator-${stamp}`, text: operatorAnswer.text }];
    // What to ask next, from the material of the same operator (one tap asks it).
    if (operatorAnswer.followUps?.length) {
      blocks.push({
        type: "question",
        id: `ai-operator-next-${stamp}`,
        prompt: operatorAnswer.otherOperators ? "Do material que já temos, posso responder:" : operatorAnswer.card ? "Quer ver mais?" : "Posso responder estas:",
        choices: operatorAnswer.followUps.map((ask) => ({ id: ask.id, label: ask.label, reply: ask.question, action: { kind: "local" as const, value: `${SASA_ASK_PREFIX}${ask.question}` } })),
      });
    }
    return { ok: true, blocks };
  }
  const registryAgent = AGENT_REGISTRY[input.data.agentId];
  // IA › Agentes (30/11/2026): só o Sasá; com a chave desligada (padrão) é o assistente de sempre; qualquer falha também.
  const agent = input.data.agentId === "ancora"
    ? await overlayIfEnabled(context.tenantId, registryAgent, async () => (await import("@/features/ai-agents/overlay")).overlayBrokerAssistant(context.tenantId, registryAgent, { userId: context.userId }), { label: "broker_assistant", accept: (value) => typeof (value as { instructions?: unknown } | null)?.instructions === "string" && Array.isArray((value as { allowedActions?: unknown }).allowedActions) && (value as { sensitive?: unknown }).sensitive === registryAgent.sensitive })
    : registryAgent;
  // Sasá (19/11): responde sobre todo o ecossistema do corretor, lendo só as áreas que a pergunta pede.
  if (input.data.agentId === "ancora") {
    // Teto de 150 por dia (D9); o pedido com id já foi contado pelo Sasá.
    if (!input.data.clientCommandId) {
      const limit = sasaLimitMessage(await sasaUsageToday(context.tenantId, context.userId));
      if (limit) return fallback(limit);
    }
  }
  const ecosystem = input.data.agentId === "ancora" ? await sasaEcosystemContext(context, input.data.question).catch((error) => { console.error("[sasa] ecosystem failed", error); return null; }) : null;
  if (ecosystem && input.data.clientCommandId) await markSasaAnswered(context.tenantId, context.userId, input.data.clientCommandId, ecosystem.areas, ecosystem.via);
  const built = ecosystem
    ? { text: ecosystem.text, targets: { leadId: ecosystem.leadId } satisfies ActionTargets }
    : input.data.agentId === "lead" && input.data.leadId
      ? await leadContext(input.data.leadId).catch(() => null)
      : await workspaceContext().catch(() => null);
  if (!built) return fallback();

  const result = await runGateway({
    profile: agent.profile,
    purpose: `broker_assistant:${agent.id}`,
    tenantId: context.tenantId,
    userId: context.userId,
    messages: buildMessages(agent, built.text, input.data.question),
    schema: assistantReplySchema,
    maxTokens: input.data.agentId === "ancora" ? 600 : 450,
    temperature: 0.3,
    leadId: built.targets.leadId ?? null,
    sensitive: agent.sensitive,
  });
  if (!result.ok) {
    return fallback(result.reason === "rate_limited"
      ? "Muitas perguntas seguidas. Espere um minutinho e tente de novo."
      : "Não consegui pensar nisso agora. Tente de novo em instantes ou escolha uma das opções.");
  }
  return { ok: true, blocks: replyToBlocks(agent, result.value, built.targets, stamp) };
}
