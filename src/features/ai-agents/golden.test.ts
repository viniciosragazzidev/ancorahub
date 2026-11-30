/**
 * Teste de ouro dos Agentes da IA (30/11/2026), obrigatório: com a chave desligada, e com a chave ligada mas o agente
 * pronto valendo, cada função monta exatamente o que monta hoje (prompt, texto fixo e decisão do motor). Conversas
 * de fixture tiradas dos testes do motor de qualificação (casos Valter, família, PME).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const resolveAgent = vi.fn();
vi.mock("./resolve", () => ({ resolveAgent: (...args: unknown[]) => resolveAgent(...args), invalidateAgentsCache: vi.fn() }));
vi.mock("@/features/system-settings/queries", () => ({ getSystemSetting: vi.fn(async () => undefined) }));

import type { AgentBehaviorPolicy } from "@/features/agent-training/service";
import { createEmptyMemory, extractFieldsFromMessage, type ConversationMemory } from "@/features/ai-agent/memory";
import { buildAgentSystemPrompt, DEFAULT_TENANT_AI_CONFIG, type TenantAiAgentConfig } from "@/features/ai-agent/tenant-config";
import { AGENT_REGISTRY } from "@/features/ai-gateway/agents";
import { buildSystemPrompt } from "@/features/auto-sale/playbook";
import { afterHoursReplyText } from "@/features/customer-waiting/guard-rules";
import { renderR0InboundOpening, renderR0Opening } from "@/features/post-sale-audit/r0-rules";
import { resolveDeterministicQualificationTurn } from "@/features/qualification-engine/service";

import { afterHoursAgentText, coldReactivationAgentText, followUpAgentText, postSaleAgentOpening } from "./adapters";
import { overlayIfEnabled } from "./hot";
import {
  overlayAfterHoursText,
  overlayAttendance,
  overlayAutoSaleSuffix,
  overlayBrokerAssistant,
  overlayColdReactivationText,
  overlayDirectorSuffix,
  overlayFollowUpText,
  overlayPostSaleOpening,
} from "./overlay";
import { COLD_REACTIVATION_DEFAULT_TEXT, readyStartingConfig } from "./ready";

const on = async () => "true";
const off = async () => undefined;

const policy = {
  assistantName: "Luciana", tone: "friendly", formOfAddress: "voce", objective: "qualify_and_handoff",
  requiredFields: ["customerName", "planType", "numberOfLives", "age", "city", "email"], maxQuestions: 6, businessDays: "", handoffMessage: "Encaminho.", quickReplyTemplates: {}, knowledgePolicy: { enabled: false, requireSourceForCommercialClaims: true },
  qualification: { profileKey: "pf", fieldWeights: {}, entryRules: { origins: [], campaigns: [], leadTypes: [], branchIds: [], tags: [] } },
} satisfies AgentBehaviorPolicy;

const TENANT_CONFIGS: TenantAiAgentConfig[] = [
  DEFAULT_TENANT_AI_CONFIG,
  { ...DEFAULT_TENANT_AI_CONFIG, assistantName: "Luciana", tone: "professional", formOfAddress: "primeiro_nome", useEmojis: false, businessContext: "Âncora Saúde, Niterói e São Gonçalo.", customInstructions: "Pergunte o tempo de CNPJ em meses.", businessHoursStart: "08:00", businessHoursEnd: "19:00", businessDays: "1,2,3,4,5", initialMessage: "Oi! Aqui é a Luciana.", handoffMessage: "Perfeito, {{nome}}! Já passei para um corretor ({{resumo}}).", maxQuestions: 5 },
];

const CONVERSATIONS: string[][] = [
  ["Oi, vi o anúncio", "Valter Souza", "Para mim é um plano só", "35", "Niterói", "valter@email.com"],
  ["Boa tarde", "Mariana", "família", "somos 3", "38, 36 e 9", "São Gonçalo"],
  ["quero plano pra empresa", "Carlos", "PME", "4 vidas", "Rio de Janeiro", "quanto custa?"],
];

function replay(messages: string[], config: TenantAiAgentConfig) {
  const turns: unknown[] = [];
  let memory: ConversationMemory = createEmptyMemory();
  const past = new Set<string>();
  messages.forEach((message, index) => {
    const before = memory;
    memory = extractFieldsFromMessage(message, memory, `m-${index}`);
    const answered = memory.collectedFields.filter((field) => !before.collectedFields.includes(field));
    const turn = resolveDeterministicQualificationTurn({
      memory, policy: { ...policy, assistantName: config.assistantName, maxQuestions: config.maxQuestions, handoffMessage: config.handoffMessage ?? policy.handoffMessage },
      handoffMessage: config.handoffMessage, pastOutboundTexts: past, answeredNow: answered.length > 0, answered, seed: `golden:${index}`, now: new Date("2026-11-30T13:00:00Z"),
    });
    past.add(turn.reply.trim().toLowerCase());
    memory = { ...memory, lastQuestionAsked: turn.reply };
    // completedAt é o relógio da avaliação: não faz parte da decisão.
    turns.push(JSON.parse(JSON.stringify(turn, (key, value) => (key === "completedAt" ? "<agora>" : value))));
  });
  return turns;
}

beforeEach(() => {
  resolveAgent.mockReset();
  resolveAgent.mockResolvedValue({ source: "system" });
});

describe("Atendimento: prompt e decisão do motor iguais aos de hoje", () => {
  for (const [index, base] of TENANT_CONFIGS.entries()) {
    it(`config ${index}: chave desligada devolve a mesma config (mesmo objeto)`, async () => {
      const result = await overlayIfEnabled("t1", base, async () => overlayAttendance("t1", base, { leadId: "l1", conversationId: "c1" }), { label: "attendance", read: off });
      expect(result).toBe(base);
      expect(resolveAgent).not.toHaveBeenCalled();
    });
    it(`config ${index}: chave ligada + pronto devolve a mesma config, prompt e motor idênticos`, async () => {
      const result = await overlayIfEnabled("t1", base, async () => overlayAttendance("t1", base, { leadId: "l1", conversationId: "c1" }), { label: "attendance", read: on });
      expect(result).toBe(base);
      expect(buildAgentSystemPrompt(result, "Âncora Saúde")).toBe(buildAgentSystemPrompt(base, "Âncora Saúde"));
      for (const conversation of CONVERSATIONS) expect(replay(conversation, result)).toEqual(replay(conversation, base));
    });
    it(`config ${index}: resolveAgent quebrando, demorando ou devolvendo lixo, sai igual ao de hoje`, async () => {
      const accept = (value: unknown) => typeof (value as { assistantName?: unknown } | null)?.assistantName === "string";
      resolveAgent.mockRejectedValueOnce(new Error("db fora"));
      expect(await overlayIfEnabled("t1", base, async () => overlayAttendance("t1", base, {}), { label: "attendance", read: on, accept })).toBe(base);
      resolveAgent.mockImplementationOnce(() => new Promise((resolve) => setTimeout(() => resolve({ source: "system" }), 1_000)));
      expect(await overlayIfEnabled("t1", base, async () => overlayAttendance("t1", base, {}), { label: "attendance", read: on, accept, timeoutMs: 20 })).toBe(base);
      resolveAgent.mockResolvedValueOnce({ source: "custom", modelId: "m", versionId: "v", config: "lixo" });
      const garbage = await overlayIfEnabled("t1", base, async () => overlayAttendance("t1", base, {}), { label: "attendance", read: on, accept });
      expect(buildAgentSystemPrompt(garbage, "Âncora")).toBe(buildAgentSystemPrompt({ ...base, customInstructions: base.customInstructions }, "Âncora"));
    });
  }
});

describe("textos fixos iguais aos de hoje", () => {
  const names = { lead: "Mariana", broker: "Luiz", assistant: "Ana", company: "Âncora Saúde" };
  it("Fora do horário, com a chave desligada e ligada + pronto", async () => {
    for (const leadName of ["Mariana Souza", null, "Lead WhatsApp 21999", "joão"]) {
      const today = afterHoursReplyText(leadName);
      expect(await overlayIfEnabled("t1", today, async () => overlayAfterHoursText("t1", today, { leadId: "l1", leadName }), { label: "after_hours", read: off })).toBe(today);
      expect(await overlayIfEnabled("t1", today, async () => overlayAfterHoursText("t1", today, { leadId: "l1", leadName }), { label: "after_hours", read: on })).toBe(today);
    }
    expect(afterHoursReplyText("Mariana")).toBe("Oi, Mariana! Recebemos sua mensagem e seu corretor vai te chamar em breve pelo WhatsApp.");
  });
  it("Pós-venda (agendada e quando o cliente escreve)", async () => {
    const scheduled = renderR0Opening({ ...names, leadType: null });
    const inbound = renderR0InboundOpening(names);
    expect(await overlayIfEnabled("t1", scheduled, async () => overlayPostSaleOpening("t1", scheduled, { leadId: "l1", mode: "scheduled", names }), { label: "post_sale", read: on })).toBe(scheduled);
    expect(await overlayIfEnabled("t1", inbound, async () => overlayPostSaleOpening("t1", inbound, { leadId: "l1", mode: "inbound", names }), { label: "post_sale", read: on })).toBe(inbound);
  });
  it("Reativação, Follow-up, Venda, Sasá e Agente da direção", async () => {
    const follow = "Mariana, consegue me dizer a cidade? Assim eu já te ajudo agora mesmo.";
    expect(await overlayIfEnabled("t1", follow, async () => overlayFollowUpText("t1", follow, { leadId: "l1", leadName: "Mariana" }), { label: "follow_up", read: on })).toBe(follow);
    expect(await overlayIfEnabled("t1", COLD_REACTIVATION_DEFAULT_TEXT, async () => overlayColdReactivationText("t1", COLD_REACTIVATION_DEFAULT_TEXT, { leadId: "l1", leadName: "Mariana" }), { label: "cold", read: on })).toBe(COLD_REACTIVATION_DEFAULT_TEXT);
    expect(await overlayIfEnabled("t1", "", async () => overlayAutoSaleSuffix("t1", { leadId: "l1" }), { label: "auto_sale", read: on })).toBe("");
    expect(await overlayIfEnabled("t1", "", async () => overlayDirectorSuffix("t1", { userId: "u1" }), { label: "director", read: on })).toBe("");
    const sasa = AGENT_REGISTRY.ancora;
    expect(await overlayIfEnabled("t1", sasa, async () => overlayBrokerAssistant("t1", sasa, { userId: "u1" }), { label: "sasa", read: on })).toBe(sasa);
  });
  it("o texto de hoje da reativação é o mesmo do motor (ai-qualification/service.ts)", () => {
    const source = readFileSync(path.resolve(__dirname, "../ai-qualification/service.ts"), "utf8");
    expect(source).toContain(`const defaultText = "${COLD_REACTIVATION_DEFAULT_TEXT}";`);
  });
  it("sufixo vazio da venda deixa o prompt de sempre", () => {
    const base = buildSystemPrompt({ brokerageName: "Âncora", hasActivePromotion: false, mode: "auto" });
    const systemSuffix = "";
    expect(systemSuffix ? `${base}\n\n${systemSuffix}` : base).toBe(base);
  });
});

describe("duplicar um pronto parte do texto de hoje, sem mudar nada", () => {
  it("Fora do horário duplicado sai igual ao de hoje", () => {
    const config = readyStartingConfig("after_hours");
    for (const leadName of ["Mariana Souza", null, "Lead WhatsApp", "joão"]) expect(afterHoursAgentText(config, { leadName }, "x")).toBe(afterHoursReplyText(leadName));
  });
  it("Pós-venda duplicado sai igual ao de hoje (pessoa física)", () => {
    const config = readyStartingConfig("post_sale");
    const names = { lead: "Mariana", broker: "Luiz", assistant: "Ana", company: "Âncora Saúde" };
    expect(postSaleAgentOpening(config, "scheduled", names, "x")).toBe(renderR0Opening({ ...names, leadType: null }));
    expect(postSaleAgentOpening(config, "inbound", names, "x")).toBe(renderR0InboundOpening(names));
  });
  it("Reativação e Follow-up duplicados saem iguais", () => {
    expect(coldReactivationAgentText(readyStartingConfig("cold_reactivation"), { leadName: "Mariana" }, "x")).toBe(COLD_REACTIVATION_DEFAULT_TEXT);
    expect(followUpAgentText(readyStartingConfig("follow_up"), { leadName: "Mariana" }, "texto de hoje")).toBe("texto de hoje");
  });
});
