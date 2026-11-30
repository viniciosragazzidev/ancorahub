/**
 * Os agentes prontos (30/11/2026): um por função, o comportamento de hoje. Não são linhas no banco e não têm config:
 * quem vale é o próprio código de cada função. `readyStartingConfig` só preenche o rascunho de quem duplica um pronto,
 * com os textos de hoje escritos com variáveis, para o diretor partir do que já roda. Regras puras.
 */
import type { TenantAiAgentConfig } from "@/features/ai-agent/tenant-config";
import { AGENT_REGISTRY } from "@/features/ai-gateway/agents";
import { afterHoursReplyText } from "@/features/customer-waiting/guard-rules";
import { renderR0InboundOpening, renderR0Opening } from "@/features/post-sale-audit/r0-rules";

import type { AgentConfig } from "./config";
import { AGENT_FUNCTIONS, type AgentFunctionKey } from "./functions";

/** Agradecimento de hoje a quem esfriou e voltou a chamar (ai-qualification/service.ts handleColdLeadInbound). */
export const COLD_REACTIVATION_DEFAULT_TEXT = "Obrigado por retornar! Um dos corretores que recebeu seu atendimento entrará em contato com você em breve.";

export type ReadyAgent = { fn: AgentFunctionKey; name: string; description: string };

export function readyAgents(attendanceName?: string | null): ReadyAgent[] {
  const names: Record<AgentFunctionKey, string> = {
    attendance: attendanceName?.trim() || "Ana",
    auto_sale: "Vendedora",
    post_sale: "Qualidade",
    cold_reactivation: "Reativação",
    follow_up: "Follow-up",
    after_hours: "Fora do horário",
    broker_assistant: AGENT_REGISTRY.ancora.name,
    director_agent: "Agente da direção",
  };
  const descriptions: Record<AgentFunctionKey, string> = {
    attendance: "Qualifica com as perguntas de hoje e passa para o corretor.",
    auto_sale: "Segue a sequência da venda: cota, recomenda, documentos e fechamento.",
    post_sale: "Pergunta ao cliente se o corretor já falou com ele.",
    cold_reactivation: "Agradece quem esfriou e voltou a chamar.",
    follow_up: "Retoma a pergunta pendente de quem parou de responder.",
    after_hours: "Responde uma vez fora do horário, sem prometer horário.",
    broker_assistant: "Responde o corretor sobre leads, plantão, agenda, metas e avisos.",
    director_agent: "Opera o CRM a pedido do diretor, com as permissões dele.",
  };
  return (Object.keys(AGENT_FUNCTIONS) as AgentFunctionKey[]).map((fn) => ({ fn, name: names[fn], description: descriptions[fn] }));
}

const KNOWN_ENGINE_VARIABLES = /\{\{\s*(nome|resumo)\s*\}\}/g;

/** O rascunho de quem duplica o pronto: os textos de hoje, com variáveis. */
export function readyStartingConfig(fn: AgentFunctionKey, current: { attendance?: TenantAiAgentConfig | null } = {}): AgentConfig {
  switch (fn) {
    case "attendance": {
      const config = current.attendance;
      if (!config) return {};
      const handoff = config.handoffMessage
        ? config.handoffMessage.replace(KNOWN_ENGINE_VARIABLES, (_, name: string) => (name === "nome" ? "{cliente}" : "{resumo}")).replace(/\{\{[^{}]*\}\}/g, "").replace(/ {2,}/g, " ").trim()
        : undefined;
      return {
        displayName: config.assistantName,
        tone: config.tone,
        formOfAddress: config.formOfAddress,
        useEmojis: config.useEmojis,
        ...(config.initialMessage ? { openingMessage: config.initialMessage } : {}),
        ...(config.businessContext ? { businessContext: config.businessContext } : {}),
        maxQuestions: config.maxQuestions,
        ...(handoff ? { handoffMessage: handoff } : {}),
      };
    }
    case "post_sale":
      return {
        openingMessage: renderR0Opening({ lead: "{cliente}", broker: "{corretor}", assistant: "{assistente}", company: "{empresa}", leadType: null }),
        inboundOpening: renderR0InboundOpening({ lead: "{cliente}", broker: "{corretor}", assistant: "{assistente}", company: "{empresa}" }),
      };
    case "after_hours":
      return { message: afterHoursReplyText("Xavier").replace("Xavier", "{cliente}") };
    case "cold_reactivation":
      return { message: COLD_REACTIVATION_DEFAULT_TEXT };
    case "follow_up":
      return { message: "{texto_padrao}" };
    case "broker_assistant":
      return { displayName: AGENT_REGISTRY.ancora.name, allowedActions: [...AGENT_REGISTRY.ancora.allowedActions], profile: AGENT_REGISTRY.ancora.profile === "chat-fast" ? "chat-fast" : "chat-smart" };
    case "auto_sale":
    case "director_agent":
      return {};
  }
}
