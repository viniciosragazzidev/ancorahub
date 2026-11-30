import { describe, expect, it } from "vitest";

import { decideInboundR0Ask, isR0InboundEnabled, postSaleR0InboundSettingKey, r0InboundCycleKey, renderR0InboundOpening } from "./r0-rules";

const now = new Date("2026-11-30T17:45:00Z");
const base = {
  enabled: true,
  aiStatus: "WAITING_HUMAN",
  lead: { status: "distributed", brokerId: "viviani" },
  optedOut: false,
  activeSurvey: false,
  trigger: { sentAt: now },
  source: { type: "meta" as const },
  lastHumanReply: null,
  lastAskAt: null,
  now,
};

describe("decideInboundR0Ask", () => {
  it("asks right away when a lead with a broker writes and the AI is not leading (caso Rosângela)", () => {
    expect(decideInboundR0Ask(base)).toEqual({ start: true });
    expect(decideInboundR0Ask({ ...base, aiStatus: "HUMAN_ACTIVE" })).toEqual({ start: true });
    expect(decideInboundR0Ask({ ...base, aiStatus: null })).toEqual({ start: true });
  });

  it("stays out while the AI conducts or the switch is off", () => {
    expect(decideInboundR0Ask({ ...base, aiStatus: "AI_ACTIVE" })).toEqual({ start: false, skip: "ai_conducting" });
    expect(decideInboundR0Ask({ ...base, aiStatus: "PAUSED" })).toEqual({ start: false, skip: "ai_conducting" });
    expect(decideInboundR0Ask({ ...base, enabled: false })).toEqual({ start: false, skip: "disabled" });
  });

  it("does not interrupt a conversation a person answered in the last 24 h, unless it was a closing", () => {
    const recent = { at: new Date("2026-11-30T10:00:00Z"), body: "Te mando a cotação já já" };
    expect(decideInboundR0Ask({ ...base, lastHumanReply: recent })).toEqual({ start: false, skip: "broker_recent_reply" });
    expect(decideInboundR0Ask({ ...base, lastHumanReply: { ...recent, body: "Vou encerrar o atendimento por aqui" } })).toEqual({ start: true });
    expect(decideInboundR0Ask({ ...base, lastHumanReply: { at: new Date("2026-11-16T14:00:00Z"), body: "Oi" } })).toEqual({ start: true });
  });

  it("asks at most once a week and keeps the customer protections", () => {
    expect(decideInboundR0Ask({ ...base, lastAskAt: new Date("2026-11-27T12:00:00Z") })).toEqual({ start: false, skip: "recent_ask" });
    expect(decideInboundR0Ask({ ...base, lead: { status: "converted", brokerId: "v" } })).toEqual({ start: false, skip: "closed" });
    expect(decideInboundR0Ask({ ...base, lead: { status: "lost", brokerId: "v" } })).toEqual({ start: false, skip: "closed" });
    expect(decideInboundR0Ask({ ...base, lead: { status: "distributed", brokerId: null } })).toEqual({ start: false, skip: "no_broker" });
    expect(decideInboundR0Ask({ ...base, optedOut: true })).toEqual({ start: false, skip: "opted_out" });
    expect(decideInboundR0Ask({ ...base, activeSurvey: true })).toEqual({ start: false, skip: "active_survey" });
    expect(decideInboundR0Ask({ ...base, source: null })).toEqual({ start: false, skip: "source_unavailable" });
  });
});

describe("pergunta automática", () => {
  it("is on unless the company turned it off", () => {
    expect(postSaleR0InboundSettingKey("t1")).toBe("post_sale_r0_inbound_t1");
    expect(isR0InboundEnabled(null)).toBe(true);
    expect(isR0InboundEnabled("true")).toBe(true);
    expect(isR0InboundEnabled("false")).toBe(false);
  });

  it("uses one survey per cycle", () => {
    const reply = new Date("2026-11-16T14:00:00Z");
    expect(r0InboundCycleKey(reply)).toBe(r0InboundCycleKey(new Date(reply)));
    expect(r0InboundCycleKey(null)).toBe("inbound:none");
  });

  it("asks without assuming the broker already talked", () => {
    expect(renderR0InboundOpening({ lead: "Rosângela", broker: "Viviani", assistant: "Sasá", company: "Âncora Saúde" }))
      .toBe("Oi, Rosângela! Aqui é a Sasá, da Âncora Saúde. Recebi sua mensagem. Me conta uma coisa: Viviani já falou com você e mandou a cotação?");
  });
});
