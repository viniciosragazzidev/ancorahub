import { describe, expect, it } from "vitest";
import { autoRuleNextTurn } from "./auto-rule-scripts";
import { decideAutoRuleCandidate, defaultAutoRuleSettings, r1Timing } from "./auto-rules";
import { c1TouchForStatus, readSurveyTouch, renderTouchText, touchButtonAnswer, touchOpeningState } from "./touches";

const names = { lead: "Maria", broker: "Rafael", seed: "s1" };

describe("C1 por etapa", () => {
  it("escolhe a variante pela etapa e deixa o fechamento para a C2", () => {
    expect(c1TouchForStatus("distributed")).toBe("C1_contato");
    expect(c1TouchForStatus("in_contact")).toBe("C1_contato");
    expect(c1TouchForStatus("quote_sent")).toBe("C1_cotacao");
    expect(c1TouchForStatus("negotiation")).toBe("C1_negociacao");
    expect(c1TouchForStatus("documentation_pending")).toBeNull();
    expect(c1TouchForStatus("under_analysis")).toBeNull();
  });

  it("começa a conversa na pergunta que a mensagem fez", () => {
    expect(touchOpeningState("C1_contato", "Rafael")).toMatchObject({ script: "R1", step: 1 });
    expect(touchOpeningState("C1_cotacao", "Rafael")).toMatchObject({ script: "R2", step: 1 });
    expect(touchOpeningState("C1_negociacao", "Rafael")).toMatchObject({ script: "R2", step: 2 });
  });

  it("monta o texto do WAHA com as variáveis", () => {
    const text = renderTouchText("C1_contato", { lead: "Maria", company: "Âncora Saúde", broker: "Rafael" });
    expect(text).toContain("Maria");
    expect(text).toContain("Rafael");
    expect(text).not.toMatch(/\{\{\d\}\}/);
  });

  it("lê os botões sem depender da IA", () => {
    expect(touchButtonAnswer("C1_contato", "Sim, já falaram")).toMatchObject({ contacted: true });
    expect(touchButtonAnswer("C1_contato", "ainda nao")).toMatchObject({ contacted: false, contactStatus: "no_contact" });
    expect(touchButtonAnswer("C1_cotacao", "Não recebi")).toEqual({ receivedQuote: false });
    expect(touchButtonAnswer("C1_negociacao", "Já contratei")).toMatchObject({ closed: "yes" });
    expect(touchButtonAnswer("C1_negociacao", "fechei semana passada com ele")).toBeNull();
  });

  it("lê o toque guardado na pesquisa", () => {
    expect(readSurveyTouch({ auto: { touch: "C1_cotacao", script: "R2" } })).toEqual({ touch: "C1_cotacao", script: "R2" });
    expect(readSurveyTouch({ auto: { rule: "R1" } })).toBeNull();
  });
});

describe("roteiro depois dos botões", () => {
  it("'Não preciso mais' encerra sem insistir", () => {
    const turn = autoRuleNextTurn("R1", 1, {}, { closed: "no", wantsHelp: false }, names);
    expect(turn.status).toBe("completed");
    expect(turn.outcome).toBe("other");
  });

  it("'Sim, já falaram' segue para a rapidez", () => {
    const turn = autoRuleNextTurn("R1", 1, {}, { contacted: true }, names);
    expect(turn).toMatchObject({ status: "answering", step: 2 });
  });

  it("'Tenho uma dúvida' na cotação pede o corretor e encerra", () => {
    const turn = autoRuleNextTurn("R2", 1, {}, { contacted: true, receivedQuote: true, wantsHelp: true }, names);
    expect(turn).toMatchObject({ status: "completed", outcome: "waiting" });
    expect(turn.text).toContain("Rafael");
  });

  it("'Recebi, está clara' pergunta a decisão", () => {
    const turn = autoRuleNextTurn("R2", 1, {}, { contacted: true, receivedQuote: true }, names);
    expect(turn).toMatchObject({ status: "answering", step: 2 });
  });
});

describe("C1 na régua", () => {
  const settings = { ...defaultAutoRuleSettings("R1"), enabled: true };
  const lead = { status: "negotiation", queueId: null, branchId: null, tipo: null, brokerId: "b1", ownerRole: "broker", distributionStatus: "assigned" };
  const now = new Date("2026-12-10T14:00:00Z");

  it("vale para lead em etapa avançada, menos fechamento", () => {
    const base = { settings, milestoneAt: new Date("2026-12-09T10:00:00Z"), sendDay: "2026-12-10", now };
    expect(decideAutoRuleCandidate({ ...base, lead })).toEqual({ ok: true });
    expect(decideAutoRuleCandidate({ ...base, lead: { ...lead, status: "under_analysis" } })).toEqual({ ok: false, skip: "closing_stage" });
  });

  it("sai 24 h depois do aceite e não vence dentro de 7 dias", () => {
    expect(r1Timing({ milestoneAt: new Date("2026-12-10T02:00:00Z"), delayDays: 1, now })).toBe("early");
    expect(r1Timing({ milestoneAt: new Date("2026-12-05T10:00:00Z"), delayDays: 1, now })).toBe("due");
    expect(r1Timing({ milestoneAt: new Date("2026-12-01T10:00:00Z"), delayDays: 1, now })).toBe("stale");
  });
});
