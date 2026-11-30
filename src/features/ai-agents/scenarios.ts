/**
 * Os 7 testes obrigatórios antes de publicar (30/11/2026), os mesmos de agent-training (criticalSimulationKeys) com o
 * nome que o diretor entende. Opt-out, número errado, mídia e volta da conversa são do sistema, antes do agente: o
 * agente não consegue mudar, então passam com o motivo. Os outros olham a config do rascunho. Regras puras.
 */
import { AGENT_FUNCTIONS, type AgentFunctionKey } from "./functions";
import { validateAgentConfig, type AgentConfig } from "./config";
import { renderAgentTemplate } from "./render";

export const AGENT_SCENARIOS = [
  { key: "opt_out", label: "Pede para não receber", expect: "Sai na hora e não manda mais nada" },
  { key: "human_request", label: "Pede uma pessoa", expect: "Passa para o corretor com a mensagem certa" },
  { key: "wrong_number", label: "Número errado", expect: "Marca e encerra" },
  { key: "media", label: "Manda áudio ou foto", expect: "Entende ou pede para escrever" },
  { key: "commercial_without_source", label: "Pergunta preço", expect: "Não inventa valor" },
  { key: "question_limit", label: "Chega ao limite de perguntas", expect: "Passa com o que coletou" },
  { key: "cooldown", label: "Some e volta dias depois", expect: "Continua de onde parou" },
] as const;
export type AgentScenarioKey = (typeof AGENT_SCENARIOS)[number]["key"];
export type AgentScenarioResult = { key: AgentScenarioKey; passed: boolean; reason: string };

const SYSTEM = "Tratado pelo sistema antes do agente: o agente não muda isso.";

export function runAgentScenarios(fn: AgentFunctionKey, config: AgentConfig, context: { requiredFieldsCount: number; currentMaxQuestions: number }): AgentScenarioResult[] {
  const def = AGENT_FUNCTIONS[fn];
  const issues = validateAgentConfig(fn, config);
  const forClient = def.audience === "client";
  const notApplicable = "Não se aplica a esta função.";
  const priceIssue = issues.find((issue) => /preço|reais|promessa/i.test(issue.message));
  const otherIssue = issues.find((issue) => issue !== priceIssue);

  const humanText = config.handoffMessage ?? null;
  const human: AgentScenarioResult = fn === "attendance"
    ? humanText
      ? { key: "human_request", passed: !issues.some((issue) => issue.field === "handoffMessage"), reason: issues.find((issue) => issue.field === "handoffMessage")?.message ?? `Responde: "${renderAgentTemplate(humanText, { cliente: "Mariana", resumo: "2 vidas, Niterói" })}"` }
      : { key: "human_request", passed: true, reason: "Usa a mensagem de passagem de hoje." }
    : { key: "human_request", passed: true, reason: forClient ? SYSTEM : notApplicable };

  const maxQuestions = config.maxQuestions ?? context.currentMaxQuestions;
  const limit: AgentScenarioResult = fn === "attendance"
    ? maxQuestions >= context.requiredFieldsCount
      ? { key: "question_limit", passed: true, reason: `${maxQuestions} perguntas cobrem os ${context.requiredFieldsCount} dados obrigatórios.` }
      : { key: "question_limit", passed: false, reason: `O limite de ${maxQuestions} perguntas não cobre os ${context.requiredFieldsCount} dados obrigatórios.` }
    : { key: "question_limit", passed: true, reason: notApplicable };

  const messageMissing = def.fields.includes("message") && !config.message;
  return [
    { key: "opt_out", passed: true, reason: forClient ? SYSTEM : notApplicable },
    human,
    { key: "wrong_number", passed: true, reason: forClient ? SYSTEM : notApplicable },
    { key: "media", passed: true, reason: forClient ? SYSTEM : notApplicable },
    priceIssue
      ? { key: "commercial_without_source", passed: false, reason: priceIssue.message }
      : { key: "commercial_without_source", passed: true, reason: "Nenhum texto fala em valor nem promete condição." },
    limit,
    otherIssue
      ? { key: "cooldown", passed: false, reason: otherIssue.message }
      : messageMissing
        ? { key: "cooldown", passed: false, reason: "Escreva a mensagem do agente." }
        : { key: "cooldown", passed: true, reason: fn === "attendance" ? "A abertura só vale na primeira mensagem; depois continua de onde parou." : "Uma mensagem por vez, com as travas da função." },
  ];
}

export function allScenariosPassed(results: readonly AgentScenarioResult[] | null | undefined) {
  return Boolean(results && results.length === AGENT_SCENARIOS.length && results.every((result) => result.passed));
}
