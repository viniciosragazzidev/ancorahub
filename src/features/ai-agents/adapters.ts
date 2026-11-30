/**
 * Encaixes puros de cada função (30/11/2026): recebem o valor de hoje e a config do agente personalizado e devolvem
 * o valor com os ajustes por cima. Só são chamados com agente personalizado: o pronto é o próprio valor de hoje.
 * Nunca tiram regra fixa: o texto do diretor entra depois das regras de cada função.
 */
import type { TenantAiAgentConfig } from "@/features/ai-agent/tenant-config";
import type { AgentDefinition, CatalogAction } from "@/features/ai-gateway/agents";
import { firstNameOf as guardFirstName } from "@/features/customer-waiting/guard-rules";

import type { AgentConfig } from "./config";
import { agentInstructionBlock, firstNameOf, renderAgentTemplate } from "./render";

/** Atendimento: nome, tom, abertura, contexto, limite de perguntas, mensagem ao passar e o bloco do diretor. */
export function applyAttendanceAgent(base: TenantAiAgentConfig, config: AgentConfig, values: { companyName?: string | null } = {}): TenantAiAgentConfig {
  const assistantName = config.displayName ?? base.assistantName;
  const block = agentInstructionBlock(config);
  return {
    ...base,
    assistantName,
    tone: config.tone ?? base.tone,
    formOfAddress: config.formOfAddress ?? base.formOfAddress,
    useEmojis: config.useEmojis ?? base.useEmojis,
    businessContext: config.businessContext ?? base.businessContext,
    customInstructions: [base.customInstructions, block].filter(Boolean).join("\n\n") || undefined,
    initialMessage: config.openingMessage
      ? renderAgentTemplate(config.openingMessage, { assistente: assistantName, empresa: values.companyName ?? null, cliente: null })
      : base.initialMessage,
    maxQuestions: config.maxQuestions ?? base.maxQuestions,
    // O motor usa {{nome}} e {{resumo}}; na tela o diretor escreve {cliente} e {resumo}.
    handoffMessage: config.handoffMessage ? config.handoffMessage.replace(/\{cliente\}/g, "{{nome}}").replace(/\{resumo\}/g, "{{resumo}}") : base.handoffMessage,
  };
}

/** Fora do horário: o texto do agente com o primeiro nome do cliente. */
export function afterHoursAgentText(config: AgentConfig, values: { leadName?: string | null; companyName?: string | null }, fallback: string) {
  if (!config.message) return fallback;
  // O mesmo primeiro nome do texto de hoje (afterHoursReplyText).
  const text = renderAgentTemplate(config.message, { cliente: guardFirstName(values.leadName), empresa: values.companyName ?? null });
  return text || fallback;
}

/** Pós-venda: a pergunta agendada (manual) ou a da chegada da mensagem (inbound e vigia). */
export function postSaleAgentOpening(config: AgentConfig, mode: "scheduled" | "inbound", names: { lead: string; broker: string; assistant: string; company: string }, fallback: string) {
  const template = mode === "scheduled" ? config.openingMessage : config.inboundOpening;
  if (!template) return fallback;
  const text = renderAgentTemplate(template, { cliente: names.lead, corretor: names.broker, assistente: config.displayName ?? names.assistant, empresa: names.company });
  return text || fallback;
}

/** Reativação: o agradecimento a quem esfriou e voltou a chamar. */
export function coldReactivationAgentText(config: AgentConfig, values: { leadName?: string | null; companyName?: string | null }, fallback: string) {
  if (!config.message) return fallback;
  return renderAgentTemplate(config.message, { cliente: firstNameOf(values.leadName), empresa: values.companyName ?? null }) || fallback;
}

/** Follow-up: o texto do agente, que pode reaproveitar o de hoje em {texto_padrao}. */
export function followUpAgentText(config: AgentConfig, values: { leadName?: string | null }, fallback: string) {
  if (!config.message) return fallback;
  return renderAgentTemplate(config.message, { cliente: firstNameOf(values.leadName), texto_padrao: fallback }) || fallback;
}

/** Venda automatizada e Agente da direção: o bloco do diretor depois do prompt de hoje. */
export function promptSuffixFor(config: AgentConfig) {
  return agentInstructionBlock(config, { includeName: true, includeTone: true });
}

/** Sasá: nome, instruções a mais, ações (só dentro das de hoje) e perfil. `sensitive` nunca muda. */
export function applyBrokerAssistantAgent(base: AgentDefinition, config: AgentConfig): AgentDefinition {
  const block = agentInstructionBlock(config, { includeName: false, includeTone: true });
  const allowed = config.allowedActions?.length
    ? base.allowedActions.filter((action) => (config.allowedActions as string[]).includes(action)) as CatalogAction[]
    : base.allowedActions;
  return {
    ...base,
    name: config.displayName ?? base.name,
    profile: config.profile ?? base.profile,
    allowedActions: allowed,
    instructions: [config.displayName ? base.instructions.replace(/Você é Sasá/g, `Você é ${config.displayName}`) : base.instructions, block].filter(Boolean).join("\n\n"),
    sensitive: base.sensitive,
  };
}
