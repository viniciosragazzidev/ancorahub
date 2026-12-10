import { describe, expect, it } from "vitest";
import { postSaleAlertReasons } from "./alert-rules";
import { autoRuleNextTurn, detectAutoRuleKeywords } from "./auto-rule-scripts";
import { decideAutoRuleCandidate, defaultAutoRuleSettings } from "./auto-rules";
import { frequencyBlock } from "./frequency-guard";
import { touchButtonAnswer, touchOpeningState } from "./touches";

const names = { lead: "Maria", broker: "Rafael", seed: "s1" };
const now = new Date("2026-12-10T14:00:00Z");

describe("C2 na régua", () => {
  const settings = { ...defaultAutoRuleSettings("C2"), enabled: true };
  const lead = { status: "documentation_pending", queueId: null, branchId: null, tipo: null, brokerId: "b1", ownerRole: "broker" };
  it("sai logo depois da entrada em fechamento e só para quem está em fechamento", () => {
    const base = { settings, milestoneAt: new Date("2026-12-10T12:00:00Z"), sendDay: "2026-12-10", now };
    expect(decideAutoRuleCandidate({ ...base, lead })).toEqual({ ok: true });
    expect(decideAutoRuleCandidate({ ...base, lead: { ...lead, status: "under_analysis" } })).toEqual({ ok: true });
    expect(decideAutoRuleCandidate({ ...base, lead: { ...lead, status: "negotiation" } })).toEqual({ ok: false, skip: "not_closing" });
    expect(decideAutoRuleCandidate({ ...base, milestoneAt: new Date("2026-11-20T12:00:00Z"), lead })).toEqual({ ok: false, skip: "stale" });
  });

  it("pode sair antes dos 3 dias úteis, mas nunca no mesmo dia de outra mensagem", () => {
    const monday = [{ at: new Date("2026-12-07T14:00:00Z"), status: "completed" }];
    expect(frequencyBlock({ now: new Date("2026-12-08T14:00:00Z"), openings: monday, closing: true })).toBeNull();
    expect(frequencyBlock({ now: new Date("2026-12-07T19:00:00Z"), openings: monday, closing: true })).toBe("min_interval");
    expect(frequencyBlock({ now: new Date("2026-12-08T14:00:00Z"), openings: monday })).toBe("min_interval");
  });
});

describe("roteiro da C2", () => {
  it("negociação e fechamento abrem na mesma pergunta", () => {
    expect(touchOpeningState("C2", "Rafael")).toMatchObject({ script: "C2", step: 1 });
    expect(touchOpeningState("C1_negociacao", "Rafael")).toMatchObject({ script: "C2", step: 1 });
    expect(touchButtonAnswer("C2", "Ainda em andamento")).toMatchObject({ closed: "deciding" });
  });

  it("'Já contratei' pergunta uma vez se foi com o corretor e encerra", () => {
    const first = autoRuleNextTurn("C2", 1, {}, { closed: "yes" }, names);
    expect(first).toMatchObject({ status: "answering", step: 2 });
    expect(first.text).toContain("Rafael");
    const done = autoRuleNextTurn("C2", 2, { closed: "yes" }, { comment: "sim" }, names);
    expect(done).toMatchObject({ status: "completed", outcome: "closed" });
    expect(done.answers.closedWithBroker).toBe(true);
    const other = autoRuleNextTurn("C2", 2, { closed: "yes" }, { comment: "foi com outro corretor" }, names);
    expect(other.answers.closedWithBroker).toBe(false);
  });

  it("'Ainda em andamento' pergunta o que falta e encerra", () => {
    const first = autoRuleNextTurn("C2", 1, {}, { closed: "deciding" }, names);
    expect(first).toMatchObject({ status: "answering", step: 3 });
    const nothing = autoRuleNextTurn("C2", 3, first.answers, { comment: "nada" }, names);
    expect(nothing).toMatchObject({ status: "completed", outcome: "waiting" });
    expect(nothing.answers.pendingItem).toBeNull();
    const missing = autoRuleNextTurn("C2", 3, first.answers, { comment: "a operadora pediu o comprovante de residência" }, names);
    expect(missing.answers.pendingItem).toContain("comprovante");
    expect(missing.text).toContain("Rafael");
  });

  it("'Desisti' pede o motivo uma vez; com motivo já dito, encerra", () => {
    expect(autoRuleNextTurn("C2", 1, {}, { closed: "no" }, names)).toMatchObject({ status: "answering", step: 4 });
    expect(autoRuleNextTurn("C2", 1, {}, { closed: "no", reason: "achei caro demais" }, names)).toMatchObject({ status: "completed" });
    expect(autoRuleNextTurn("C2", 4, { closed: "no" }, { comment: "ficou caro" }, names)).toMatchObject({ status: "completed", outcome: "other" });
  });

  it("resposta vaga pede um esclarecimento com as opções", () => {
    const turn = autoRuleNextTurn("C2", 1, {}, { comment: "hmm" }, names);
    expect(turn).toMatchObject({ status: "answering", step: 1 });
    expect(turn.text).toMatch(/já contratou, ainda está em andamento ou desistiu/);
  });

  it("palavras-chave entendem respostas curtas", () => {
    expect(detectAutoRuleKeywords("já assinei", "se já contratou o plano, ainda está em andamento ou desistiu").closed).toBe("yes");
    expect(detectAutoRuleKeywords("aguardando a operadora", "se já contratou o plano, ainda está em andamento ou desistiu").closed).toBe("deciding");
    expect(detectAutoRuleKeywords("desisti", "se já contratou o plano, ainda está em andamento ou desistiu").closed).toBe("no");
  });
});

describe("alertas do fechamento", () => {
  const auto = { auto: { rule: "C2", script: "C2" } };
  const reasons = (answers: Record<string, unknown>) => postSaleAlertReasons({ outcome: null, rating: null, answers: { ...auto, ...answers } });
  it("só o que pede ação", () => {
    expect(reasons({ closed: "yes", closedWithBroker: true })).toContain("possible_sale");
    expect(reasons({ closed: "yes", closedWithBroker: false })).toEqual(["closing_gave_up"]);
    expect(reasons({ closed: "deciding", pendingItem: "documento" })).toEqual(["closing_pending"]);
    expect(reasons({ closed: "deciding", pendingItem: null })).toEqual([]);
    expect(reasons({ closed: "no" })).toEqual(["closing_gave_up"]);
  });
  it("fora do fechamento não muda nada", () => {
    expect(postSaleAlertReasons({ outcome: null, rating: null, answers: { closed: "yes" } })).toEqual([]);
  });
});
