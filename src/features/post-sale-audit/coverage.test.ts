import { describe, expect, it } from "vitest";
import { coveragePercent, coverageState, summarizePostSaleCoverage, type CoverageLead } from "./coverage";

const now = new Date("2026-12-10T14:00:00Z");
const assignedAt = new Date("2026-12-08T13:00:00Z");
const lead = (patch: Partial<CoverageLead> = {}): CoverageLead => ({ leadId: "l1", name: "Maria", brokerName: "Rafael", assignedAt, status: "in_contact", surveys: [], ...patch });
const survey = (patch: Partial<CoverageLead["surveys"][number]> = {}) => ({ ruleKey: "R1", status: "sent", skipReason: null, lastReplyAt: null, createdAt: new Date("2026-12-09T13:00:00Z"), ...patch });

describe("estado de cada lead", () => {
  it("respondeu, não respondeu e aguardando", () => {
    expect(coverageState(lead({ surveys: [survey({ status: "completed", lastReplyAt: now })] }), now).state).toBe("answered");
    expect(coverageState(lead({ surveys: [survey({ status: "no_reply" })] }), now).state).toBe("no_reply");
    expect(coverageState(lead({ surveys: [survey()] }), now).state).toBe("awaiting_reply");
  });

  it("não saiu traz o motivo; saindo agora conta como no prazo", () => {
    expect(coverageState(lead({ surveys: [survey({ status: "skipped", skipReason: "número de origem indisponível" })] }), now)).toEqual({ state: "skipped", reason: "número de origem indisponível" });
    expect(coverageState(lead({ surveys: [survey({ status: "queued" })] }), now).state).toBe("sending");
  });

  it("sem nada: no prazo até 36 h, depois falha da régua; vendido ou perdido antes fica à parte", () => {
    expect(coverageState(lead({ assignedAt: new Date("2026-12-10T02:00:00Z") }), now).state).toBe("waiting");
    expect(coverageState(lead(), now).state).toBe("missing");
    expect(coverageState(lead({ status: "lost" }), now).state).toBe("closed_before");
  });

  it("ignora pesquisa de outra regra ou de antes da distribuição", () => {
    expect(coverageState(lead({ surveys: [survey({ ruleKey: "R3", status: "completed", lastReplyAt: now })] }), now).state).toBe("missing");
    expect(coverageState(lead({ surveys: [survey({ createdAt: new Date("2026-12-01T13:00:00Z") })] }), now).state).toBe("missing");
    expect(coverageState(lead({ surveys: [survey({ ruleKey: "C2", status: "completed", lastReplyAt: now })] }), now).state).toBe("answered");
  });
});

describe("faixa", () => {
  it("soma por estado e lista os pendentes, mais antigos primeiro", () => {
    const coverage = summarizePostSaleCoverage([
      lead({ leadId: "a", surveys: [survey({ status: "completed", lastReplyAt: now })] }),
      lead({ leadId: "b", surveys: [survey({ status: "skipped", skipReason: "opt-out" })] }),
      lead({ leadId: "c", assignedAt: new Date("2026-12-07T13:00:00Z") }),
      lead({ leadId: "d", assignedAt: new Date("2026-12-10T10:00:00Z") }),
    ], now);
    expect(coverage).toMatchObject({ distributed: 4, reached: 1, answered: 1, skipped: 1, missing: 1, waiting: 1 });
    expect(coverage.skippedReasons).toEqual([{ reason: "opt-out", count: 1 }]);
    expect(coverage.pending.map((item) => item.leadId)).toEqual(["c", "b"]);
  });

  it("porcentagem sem divisão por zero", () => {
    expect(coveragePercent(1, 0)).toBe(0);
    expect(coveragePercent(29, 38)).toBe(76);
  });
});
