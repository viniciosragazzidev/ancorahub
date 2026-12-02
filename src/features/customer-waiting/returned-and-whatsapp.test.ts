import { describe, expect, it } from "vitest";

import { decideGuardR0Ask } from "@/features/post-sale-audit/r0-rules";

import {
  analyzeLeadPeriod,
  attentionRedistributeHint,
  canAskClientNow,
  firstReentryAt,
  GUARD_OUT_OF_REACH_HINT,
  returnedAtOf,
  summarizeAskResults,
} from "./attention-rules";
import {
  BROKER_WHATSAPP_LIMITS,
  brokerWhatsappKey,
  brokerWhatsappKind,
  isBrokerWhatsappEnabled,
  planBrokerWhatsapp,
  type BrokerWhatsappCandidate,
} from "./broker-whatsapp-rules";
import type { CustomerWaitingMessage } from "./domain";
import { GUARD_LOOKBACK_DAYS, outsideGuardReach } from "./guard-reach";
import { isAskClientEnabled, shouldAskClientOnStage } from "./guard-rules";
import type { ResponseGuardSettings } from "./response-guard-settings";

const settings = { enabled: true, autoRedistribute: true, brokerMinutes: 15, teamMinutes: 45, directorMinutes: 120, redistributeMinutes: 240 } as ResponseGuardSettings;
const at = (hhmm: string, day = "2026-11-30") => `${day}T${hhmm}:00-03:00`;
const incoming = (sentAt: string, body: string): CustomerWaitingMessage => ({ direction: "incoming", senderRole: null, body, mediaKind: null, sentAt });
const period = { since: new Date(at("00:00")), until: new Date(at("18:00")) };

describe("Voltou a chamar conta da 1ª distribuição", () => {
  it("a redistribuição de hoje não esconde quem foi distribuído há dias e escreveu de novo", () => {
    const result = analyzeLeadPeriod({
      messages: [incoming(at("08:00"), "Olá, tenho interesse e gostaria de uma cotação")],
      assignedAt: at("12:10"),
      firstAssignedAt: at("10:00", "2026-11-25"),
      ...period,
      thresholdMinutes: 120,
    });
    expect(result.returnedAt).toBe(new Date(at("08:00")).toISOString());
  });

  it("só conta quando o cliente volta pelo número de qualificação, não quando responde o corretor no WhatsApp dele", () => {
    const base = { assignedAt: at("10:00", "2026-11-25"), firstAssignedAt: at("10:00", "2026-11-25"), ...period, thresholdMinutes: 120 };
    const toBroker = analyzeLeadPeriod({ ...base, messages: [{ ...incoming(at("08:00"), "Oi, consegue me mandar a cotação de novo?"), viaCompanyNumber: false }] });
    expect(toBroker.returnedAt).toBeNull();
    const toCompany = analyzeLeadPeriod({ ...base, messages: [
      { ...incoming(at("08:00"), "Oi, consegue me mandar a cotação de novo?"), viaCompanyNumber: false },
      { ...incoming(at("09:30"), "Olá, quero falar sobre plano de saúde"), viaCompanyNumber: true },
    ] });
    expect(toCompany.returnedAt).toBe(new Date(at("09:30")).toISOString());
  });

  it("sem a 1ª distribuição vale a atribuição de agora, como antes", () => {
    const result = analyzeLeadPeriod({ messages: [incoming(at("08:00"), "Oi, ainda quero a cotação")], assignedAt: at("07:00"), ...period, thresholdMinutes: 120 });
    expect(result.returnedAt).toBeNull();
  });

  it("reentrada pelo anúncio conta mesmo antes de 24 h, se o lead já tinha sido distribuído", () => {
    expect(firstReentryAt({ reentries: [at("11:00")], firstAssignedAt: at("09:00"), ...period })).toBe(new Date(at("11:00")).toISOString());
    expect(firstReentryAt({ reentries: [at("11:00")], firstAssignedAt: null, ...period })).toBeNull();
    expect(firstReentryAt({ reentries: [at("08:00")], firstAssignedAt: at("09:00"), ...period })).toBeNull();
    expect(firstReentryAt({ reentries: [at("20:00", "2026-11-29")], firstAssignedAt: at("09:00", "2026-11-20"), ...period })).toBeNull();
  });

  it("o que veio antes vence entre mensagem e reentrada", () => {
    expect(returnedAtOf(at("10:00"), at("09:00"))).toBe(at("09:00"));
    expect(returnedAtOf(null, at("09:00"))).toBe(at("09:00"));
    expect(returnedAtOf(at("10:00"), null)).toBe(at("10:00"));
  });
});

describe("Espera fora do alcance do vigia", () => {
  const now = new Date(at("15:00"));

  it("mensagem mais velha que o alcance: a dica diz que o vigia não pega mais", () => {
    const old = new Date(now.getTime() - (GUARD_LOOKBACK_DAYS + 1) * 86_400_000).toISOString();
    expect(outsideGuardReach(old, now)).toBe(true);
    expect(attentionRedistributeHint({ waitingMinutes: 5000, status: "in_contact", lastCustomerMessageAt: old }, settings, now)).toBe(GUARD_OUT_OF_REACH_HINT);
  });

  it("dentro do alcance continua dizendo quando redistribui", () => {
    const recent = new Date(now.getTime() - 2 * 86_400_000).toISOString();
    expect(outsideGuardReach(recent, now)).toBe(false);
    expect(attentionRedistributeHint({ waitingMinutes: 300, status: "in_contact", lastCustomerMessageAt: recent }, settings, now)).toBe("Confere com o cliente no próximo ciclo");
  });
});

describe("Perguntar ao cliente se o corretor falou", () => {
  const now = new Date(at("15:00"));
  const meta = (hoursAgo: number) => ({ at: new Date(now.getTime() - hoursAgo * 3_600_000).toISOString(), meta: true, waha: false, own: false });

  it("só com corretor, sem pergunta aberta e com a janela do Meta aberta", () => {
    expect(canAskClientNow({ brokerId: "b1", status: "in_contact", openAsk: false, lastInbound: meta(2), now })).toBe(true);
    expect(canAskClientNow({ brokerId: "b1", status: "in_contact", openAsk: false, lastInbound: meta(30), now })).toBe(false);
    expect(canAskClientNow({ brokerId: null, status: "in_contact", openAsk: false, lastInbound: meta(2), now })).toBe(false);
    expect(canAskClientNow({ brokerId: "b1", status: "in_contact", openAsk: true, lastInbound: meta(2), now })).toBe(false);
    expect(canAskClientNow({ brokerId: "b1", status: "converted", openAsk: false, lastInbound: meta(2), now })).toBe(false);
  });

  it("no WhatsApp do próprio corretor não pergunta; no número WAHA da empresa não tem janela", () => {
    expect(canAskClientNow({ brokerId: "b1", status: "in_contact", openAsk: false, lastInbound: { ...meta(2), meta: false, own: true }, now })).toBe(false);
    expect(canAskClientNow({ brokerId: "b1", status: "in_contact", openAsk: false, lastInbound: { at: meta(60).at, meta: false, waha: true, own: false }, now })).toBe(true);
  });

  it("o resumo do 'Perguntar a todos' diz quantos saíram e quem ficou de fora", () => {
    const summary = summarizeAskResults([{ started: true }, { started: true }, { started: false, skip: "window_closed" }, { started: false, skip: "no_broker" }]);
    expect(summary.asked).toBe(2);
    expect(summary.message).toBe("Perguntamos a 2. 2 ficaram de fora: 1 janela do Meta fechada, 1 sem corretor.");
    expect(summarizeAskResults([{ started: true }]).message).toBe("Perguntamos a 1.");
  });

  it("o vigia pergunta no degrau da equipe, da direção e da redistribuição, em horário comercial e com a chave ligada", () => {
    expect(isAskClientEnabled(null)).toBe(true);
    expect(isAskClientEnabled("false")).toBe(false);
    expect(shouldAskClientOnStage({ stage: "second_charge", enabled: true, withinBusinessHours: true })).toBe(true);
    expect(shouldAskClientOnStage({ stage: "director", enabled: true, withinBusinessHours: true })).toBe(true);
    expect(shouldAskClientOnStage({ stage: "acknowledge", enabled: true, withinBusinessHours: true })).toBe(false);
    // 02/12/2026: sem a resposta do cliente o lead não sai do corretor, então pergunta também no último degrau.
    expect(shouldAskClientOnStage({ stage: "reassign", enabled: true, withinBusinessHours: true })).toBe(true);
    expect(shouldAskClientOnStage({ stage: "second_charge", enabled: true, withinBusinessHours: false })).toBe(false);
    expect(shouldAskClientOnStage({ stage: "second_charge", enabled: false, withinBusinessHours: true })).toBe(false);
  });

  it("a pergunta do vigia mantém as proteções do cliente", () => {
    const base = {
      lead: { status: "in_contact", brokerId: "b1" },
      optedOut: false,
      activeSurvey: false,
      trigger: { sentAt: new Date(now.getTime() - 3_600_000) },
      source: { type: "meta" as const },
      now,
      enabled: true,
      aiStatus: null,
      lastAskAt: null,
    };
    expect(decideGuardR0Ask(base)).toEqual({ start: true });
    expect(decideGuardR0Ask({ ...base, enabled: false })).toEqual({ start: false, skip: "disabled" });
    expect(decideGuardR0Ask({ ...base, optedOut: true })).toEqual({ start: false, skip: "opted_out" });
    expect(decideGuardR0Ask({ ...base, trigger: { sentAt: new Date(now.getTime() - 30 * 3_600_000) } })).toEqual({ start: false, skip: "window_closed" });
    expect(decideGuardR0Ask({ ...base, lastAskAt: new Date(now.getTime() - 2 * 86_400_000) })).toEqual({ start: false, skip: "recent_ask" });
    expect(decideGuardR0Ask({ ...base, aiStatus: "AI_ACTIVE" })).toEqual({ start: false, skip: "ai_conducting" });
    expect(decideGuardR0Ask({ ...base, aiStatus: "WAITING_HUMAN" })).toEqual({ start: true });
  });
});

describe("WhatsApp do corretor", () => {
  const since = new Date(at("09:00"));
  const candidate = (index: number, patch: Partial<BrokerWhatsappCandidate> = {}): BrokerWhatsappCandidate => ({
    leadId: `l${index}`, brokerId: "b1", cycleKey: `c${index}`, cycleStartedAt: at("10:00"), kind: "waiting", ...patch,
  });
  const plan = (candidates: BrokerWhatsappCandidate[], patch: Partial<Parameters<typeof planBrokerWhatsapp>[0]> = {}) =>
    planBrokerWhatsapp({ candidates, enabled: true, withinBusinessHours: true, since, alreadySent: new Set(), sentLastHourByBroker: new Map(), ...patch });

  it("volta do cliente avisa na hora; espera comum só a partir do 1º degrau", () => {
    expect(brokerWhatsappKind({ cycleStartedAt: at("10:00"), assignedAt: at("09:00", "2026-11-28"), stage: "watching" })).toBe("returned");
    expect(brokerWhatsappKind({ cycleStartedAt: at("10:00"), assignedAt: at("09:00"), stage: "watching" })).toBeNull();
    expect(brokerWhatsappKind({ cycleStartedAt: at("10:00"), assignedAt: at("09:00"), stage: "acknowledge" })).toBe("waiting");
  });

  it("no meio de uma conversa não é volta do cliente (02/12)", () => {
    // Lead antigo, mas o corretor falou há 10 min: nada na hora, só o aviso comum a partir do 1º degrau.
    expect(brokerWhatsappKind({ cycleStartedAt: at("10:00"), assignedAt: at("09:00", "2026-11-28"), stage: "watching", previousMessageAt: at("09:50") })).toBeNull();
    expect(brokerWhatsappKind({ cycleStartedAt: at("10:00"), assignedAt: at("09:00", "2026-11-28"), stage: "acknowledge", previousMessageAt: at("09:50") })).toBe("waiting");
    // Conversa parada desde a véspera: volta do cliente.
    expect(brokerWhatsappKind({ cycleStartedAt: at("10:00"), assignedAt: at("09:00", "2026-11-28"), stage: "watching", previousMessageAt: at("09:00", "2026-11-28") })).toBe("returned");
  });

  it("chave ligada por padrão; 'false' desliga", () => {
    expect(isBrokerWhatsappEnabled(null)).toBe(true);
    expect(isBrokerWhatsappEnabled("false")).toBe(false);
    expect(plan([candidate(1)], { enabled: false })).toEqual({ send: [], skipped: { disabled: 1 } });
  });

  it("fora do horário comercial não sai nada", () => {
    expect(plan([candidate(1), candidate(2)], { withinBusinessHours: false })).toEqual({ send: [], skipped: { outside_hours: 2 } });
  });

  it("nada acumulado: espera que começou antes da marca não recebe", () => {
    const result = plan([candidate(1, { cycleStartedAt: at("08:00") }), candidate(2)]);
    expect(result.send.map((item) => item.leadId)).toEqual(["l2"]);
    expect(result.skipped.before_since).toBe(1);
  });

  it("uma vez por ciclo: chave fixa já usada não sai de novo, nem repetida na mesma rodada", () => {
    expect(brokerWhatsappKey("c1")).toBe("guard-wpp:c1");
    const result = plan([candidate(1), candidate(1), candidate(2)], { alreadySent: new Set([brokerWhatsappKey("c2")]) });
    expect(result.send.map((item) => item.cycleKey)).toEqual(["c1"]);
    expect(result.skipped.already_sent).toBe(2);
  });

  it("no máximo 6 por corretor por hora, contando o que já saiu", () => {
    const many = Array.from({ length: 10 }, (_, index) => candidate(index));
    expect(plan(many).send).toHaveLength(BROKER_WHATSAPP_LIMITS.perBrokerPerHour);
    const result = plan(many, { sentLastHourByBroker: new Map([["b1", 5]]) });
    expect(result.send).toHaveLength(1);
    expect(result.skipped.broker_hour_cap).toBe(9);
  });

  it("no máximo 20 por empresa por rodada", () => {
    const many = Array.from({ length: 30 }, (_, index) => candidate(index, { brokerId: `b${index}` }));
    const result = plan(many);
    expect(result.send).toHaveLength(BROKER_WHATSAPP_LIMITS.perTenantPerRun);
    expect(result.skipped.tenant_run_cap).toBe(10);
  });
});
