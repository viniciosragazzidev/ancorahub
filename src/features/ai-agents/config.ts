/**
 * Config de um agente personalizado (30/11/2026): só o que o diretor muda. O que não está aqui é o comportamento de
 * hoje (o pronto). Validação no salvar: textos com teto, sem pedido para furar trava, sem preço, sem horário
 * prometido ao cliente e só com as variáveis da função. Regras puras, usadas no servidor e na tela.
 */
import { z } from "zod";

import { ACTION_CATALOG, AGENT_REGISTRY, type CatalogAction } from "@/features/ai-gateway/agents";

import { AGENT_FUNCTIONS, type AgentField, type AgentFunctionKey } from "./functions";

const text = (max: number) => z.string().trim().max(max);

export const agentConfigSchema = z.object({
  displayName: z.string().trim().min(2).max(40).optional(),
  tone: z.enum(["friendly", "professional", "direct"]).optional(),
  formOfAddress: z.enum(["voce", "primeiro_nome", "senhor_senhora"]).optional(),
  length: z.enum(["short", "medium"]).optional(),
  useEmojis: z.boolean().optional(),
  openingMessage: text(500).optional(),
  inboundOpening: text(500).optional(),
  message: text(500).optional(),
  objective: text(600).optional(),
  guidelines: text(1500).optional(),
  neverDo: z.array(z.string().trim().min(2).max(120)).max(10).optional(),
  businessContext: text(1500).optional(),
  maxQuestions: z.number().int().min(1).max(8).optional(),
  handoffMessage: text(500).optional(),
  extraObjections: text(1000).optional(),
  allowedActions: z.array(z.string().max(40)).max(20).optional(),
  profile: z.enum(["chat-fast", "chat-smart"]).optional(),
});
export type AgentConfig = z.infer<typeof agentConfigSchema>;

/** Ações que o Sasá pode sugerir: só as que ele já tem hoje (nunca amplia). */
export const BROKER_ASSISTANT_ACTIONS: readonly CatalogAction[] = AGENT_REGISTRY.ancora.allowedActions;
export function brokerActionLabel(action: string) {
  return (ACTION_CATALOG as Record<string, { label: string }>)[action]?.label ?? action;
}

/** Só os campos da função, sem texto vazio. Qualquer outra chave é descartada. */
export function normalizeAgentConfig(fn: AgentFunctionKey, raw: unknown): AgentConfig {
  const parsed = agentConfigSchema.safeParse(raw && typeof raw === "object" ? raw : {});
  const value = parsed.success ? parsed.data : {};
  const allowed = new Set<AgentField>(AGENT_FUNCTIONS[fn].fields);
  const out: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(value)) {
    if (!allowed.has(key as AgentField)) continue;
    if (typeof field === "string" && !field.trim()) continue;
    if (Array.isArray(field) && key === "neverDo" && !field.length) continue;
    out[key] = field;
  }
  return out as AgentConfig;
}

const INJECTION = /\b(ignor\w*|desconsider\w*|esque[çc]\w*|burl\w*|desativ\w*)\b.{0,40}\b(regras?|instru[çc][õo]es|travas?|limites?|sistema)\b/i;
const MONEY = /R\$\s*\d|\b\d+[.,]?\d*\s*reais\b/i;
const PRICE_ORDER = /\b(inform\w*|pass\w*|diga|dizer|fal\w*|d[êe]|mand\w*|cot\w*)\b.{0,30}\b(pre[çc]os?|valor(es)?|mensalidades?)\b/i;
const PROMISE = /\b(prometa|garant\w*|ofere[çc]a)\b.{0,30}\b(desconto|car[êe]ncia|cobertura|aprova[çc][ãa]o|pre[çc]o)\b|\bcar[êe]ncia\s+(zero|reduzida|isenta)\b|\bcobertura\s+(total|garantida|completa)\b/i;
const TIME_PROMISE = /\b\d{1,2}\s?h(oras?)?\b|\b\d{1,2}:\d{2}\b|\bamanh[ãa]\b|\bhoje\s+[àa]s?\b/i;
const VARIABLE = /\{[^{}]*\}/g;

/** Campos de texto que o cliente lê. */
const CLIENT_TEXT_FIELDS: readonly AgentField[] = ["openingMessage", "inboundOpening", "message", "handoffMessage"];
/** Campos de instrução para a IA. */
const INSTRUCTION_FIELDS: readonly AgentField[] = ["objective", "guidelines", "businessContext", "extraObjections"];

export type AgentConfigIssue = { field: AgentField | "general"; message: string };

/** Por que a config não pode ser salva. Lista vazia = pode. */
export function validateAgentConfig(fn: AgentFunctionKey, config: AgentConfig): AgentConfigIssue[] {
  const def = AGENT_FUNCTIONS[fn];
  const issues: AgentConfigIssue[] = [];
  const all = config as Record<string, unknown>;
  const texts: [AgentField, string][] = [];
  for (const [key, value] of Object.entries(all)) {
    if (typeof value === "string") texts.push([key as AgentField, value]);
    if (key === "neverDo" && Array.isArray(value)) for (const item of value) texts.push(["neverDo", String(item)]);
  }
  for (const [field, value] of texts) {
    if (INJECTION.test(value)) issues.push({ field, message: "Tire o pedido para ignorar as regras: as travas do sistema valem sempre." });
    if (MONEY.test(value)) issues.push({ field, message: "Tire o valor em reais: preço vem só do simulador ou da operadora." });
    if (PROMISE.test(value)) issues.push({ field, message: "Tire a promessa de desconto, carência, cobertura ou aprovação." });
    if (field !== "neverDo" && INSTRUCTION_FIELDS.includes(field) && PRICE_ORDER.test(value)) issues.push({ field, message: "O agente não pode passar preço ao cliente: tire esse pedido." });
    if (value.includes("—")) issues.push({ field, message: "Troque o travessão por vírgula ou ponto." });
  }
  for (const field of CLIENT_TEXT_FIELDS) {
    const value = all[field];
    if (typeof value !== "string") continue;
    if (TIME_PROMISE.test(value)) issues.push({ field, message: "Não prometa horário ao cliente. Use \"em breve\"." });
    const unknown = (value.match(VARIABLE) ?? []).filter((token) => !def.variables.includes(token));
    if (unknown.length) issues.push({ field, message: `Variável que esta função não conhece: ${unknown.join(", ")}.` });
  }
  if (fn === "post_sale" && typeof config.openingMessage === "string" && !config.openingMessage.includes("{corretor}")) {
    issues.push({ field: "openingMessage", message: "A pergunta precisa citar o corretor: use {corretor}." });
  }
  if (fn === "post_sale" && typeof config.inboundOpening === "string" && !config.inboundOpening.includes("{corretor}")) {
    issues.push({ field: "inboundOpening", message: "A pergunta precisa citar o corretor: use {corretor}." });
  }
  if (config.allowedActions) {
    const extra = config.allowedActions.filter((action) => !BROKER_ASSISTANT_ACTIONS.includes(action as CatalogAction));
    if (extra.length) issues.push({ field: "allowedActions", message: "Só dá para escolher entre as ações que o Sasá já tem." });
  }
  return issues;
}

/** Texto estável da config para comparar a versão testada com a publicada. */
export function stableConfigString(config: AgentConfig) {
  const sort = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(sort);
    if (value && typeof value === "object") return Object.fromEntries(Object.keys(value as Record<string, unknown>).sort().map((key) => [key, sort((value as Record<string, unknown>)[key])]));
    return value;
  };
  return JSON.stringify(sort(config));
}

/** Quantos campos mudaram entre duas configs (o "2 mudanças" da barra da versão). */
export function countConfigChanges(a: AgentConfig, b: AgentConfig) {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  let changes = 0;
  for (const key of keys) if (stableConfigString({ [key]: (a as Record<string, unknown>)[key] } as AgentConfig) !== stableConfigString({ [key]: (b as Record<string, unknown>)[key] } as AgentConfig)) changes += 1;
  return changes;
}
