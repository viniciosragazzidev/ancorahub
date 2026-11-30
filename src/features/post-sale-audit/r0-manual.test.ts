import { describe, expect, it } from "vitest";

import { decideManualR0Start, r0TimelineSummary } from "./r0-rules";

const now = new Date("2026-11-30T14:30:00Z");
const base = {
  lead: { status: "awaiting_reply", brokerId: "broker-1" },
  optedOut: false,
  activeSurvey: false,
  trigger: { sentAt: new Date("2026-11-30T14:07:00Z") },
  source: { type: "meta" as const },
  now,
};

describe("decideManualR0Start", () => {
  it("starts for a lead with a broker who wrote today (caso Adriana)", () => {
    expect(decideManualR0Start(base)).toEqual({ start: true });
  });

  it("ignores the pilot rules: any open stage, no wait, no business hours", () => {
    expect(decideManualR0Start({ ...base, lead: { status: "documentation_pending", brokerId: "b" } })).toEqual({ start: true });
  });

  it("keeps the customer protections", () => {
    expect(decideManualR0Start({ ...base, lead: { status: "awaiting_reply", brokerId: null } })).toEqual({ start: false, skip: "no_broker" });
    expect(decideManualR0Start({ ...base, lead: { status: "converted", brokerId: "b" } })).toEqual({ start: false, skip: "closed" });
    expect(decideManualR0Start({ ...base, optedOut: true })).toEqual({ start: false, skip: "opted_out" });
    expect(decideManualR0Start({ ...base, activeSurvey: true })).toEqual({ start: false, skip: "active_survey" });
    expect(decideManualR0Start({ ...base, trigger: null })).toEqual({ start: false, skip: "no_customer_message" });
    expect(decideManualR0Start({ ...base, source: null })).toEqual({ start: false, skip: "source_unavailable" });
  });

  it("closes the Meta window after 23 h, but not on WAHA", () => {
    const old = { sentAt: new Date("2026-11-29T14:00:00Z") };
    expect(decideManualR0Start({ ...base, trigger: old })).toEqual({ start: false, skip: "window_closed" });
    expect(decideManualR0Start({ ...base, trigger: old, source: { type: "waha" } })).toEqual({ start: true });
  });
});

describe("r0TimelineSummary manual", () => {
  it("says the team asked for the check", () => {
    expect(r0TimelineSummary({ outcome: "r0_wants_more", answer: { category: "wants_more", request: "SulAmérica" }, trigger: "manual" })).toContain("a equipe pediu para perguntar");
  });
});
