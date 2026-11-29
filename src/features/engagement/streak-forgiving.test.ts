import { describe, expect, it } from "vitest";

import { emptyJourneyDay } from "./journey-facts";
import { evaluateStreak } from "./levels";

const duty = (date: string, slaBreaches = 0) => ({ ...emptyJourneyDay(date), hasDuty: true, slaBreaches });

/** FEEDBACK.md: a sequência de plantões perdoa o que não dependia do corretor. */
describe("sequência de plantões que perdoa", () => {
  it("folga, feriado e dia sem escala no meio não quebram a sequência", () => {
    const days = [duty("2026-11-03"), emptyJourneyDay("2026-11-04"), emptyJourneyDay("2026-11-05"), duty("2026-11-06"), duty("2026-11-10")];
    expect(evaluateStreak(days, "2026-11-14")).toMatchObject({ current: 3, best: 3 });
  });

  it("o plantão de hoje, ainda aberto, não conta nem quebra", () => {
    const days = [duty("2026-11-12"), duty("2026-11-13"), duty("2026-11-14", 2)];
    expect(evaluateStreak(days, "2026-11-14")).toMatchObject({ current: 2 });
  });

  it("só um plantão fechado com SLA estourado zera a sequência", () => {
    const days = [duty("2026-11-10"), duty("2026-11-11", 1), duty("2026-11-12")];
    expect(evaluateStreak(days, "2026-11-14")).toMatchObject({ current: 1, best: 1 });
  });
});
