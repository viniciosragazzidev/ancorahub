import { describe, expect, it } from "vitest";

import { CHAT_ACTION_FEEDBACK, chatActionFeedback } from "./action-feedback";

describe("chatActionFeedback", () => {
  it("keeps the note (hundreds per day) silent on success", () => {
    expect(chatActionFeedback("lead.addNote", { ok: true })).toBeNull();
  });

  it("vibrates without sound for daily lead actions and with sound for occasional ones", () => {
    expect(chatActionFeedback("lead.changeStep", { ok: true })).toEqual({ kind: "confirm" });
    expect(chatActionFeedback("duty.pause", { ok: true })).toEqual({ kind: "confirm", options: { sound: true } });
  });

  it("uses error on failure and warning on a partial success, for any action", () => {
    expect(chatActionFeedback("lead.addNote", { ok: false })).toEqual({ kind: "error" });
    expect(chatActionFeedback("lead.changeStep", { ok: true, warning: true })).toEqual({ kind: "warning" });
  });

  it("has a level for every chat action and never celebrates", () => {
    for (const value of Object.values(CHAT_ACTION_FEEDBACK)) {
      if (value) expect(["confirm"]).toContain(value.kind);
    }
  });
});
