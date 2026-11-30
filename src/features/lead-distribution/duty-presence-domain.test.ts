import { describe, expect, it } from "vitest";
import {
  dutyAttendanceOverrideProblem,
  extraShiftWindow,
  presenceOccurrenceKey,
  dutyLeadsSinceStart,
  formatDutyLeadsCut,
  parseDutyLeadsCut,
  effectiveAttendanceMode,
  findRunningDutySchedule,
  getSelfDutyConfirmationWindowState,
  DUTY_PRESENCE_SECOND_INVITE_MINUTES,
  isSecondDutyPresenceInviteDue,
  summarizeDutyInviteTargets,
  isDutyBrokerEligible,
  parseDutyLeadsSince,
  parseDutyLeadsCustomSince,
  formatDutyStartHour,
  extendedShiftHourLabel,
  formatDutyPresenceHourLabel,
  getDutyOccurrenceLeadWindow,
  getDutyWindowOnDate,
  getRelevantDutyWindow,
  isConfirmationForActiveOccurrence,
  isDutyWindowActive,
  listCompletedDutyWindows,
  SELF_CONFIRM_LATE_MESSAGE,
  SELF_CONFIRM_OPENS_MINUTES,
  SELF_CONFIRM_TOLERANCE_MINUTES,
} from "./duty-presence-domain";

describe("completed duty history", () => {
  const shift = { dayOfWeek: 3, startsAt: "10:00", endsAt: "12:00", timezone: "America/Sao_Paulo" };

  it("accepts only real dates on the configured weekday", () => {
    expect(getDutyWindowOnDate(shift, "2026-09-23")?.startsAt.toISOString()).toBe("2026-09-23T13:00:00.000Z");
    expect(getDutyWindowOnDate(shift, "2026-09-24")).toBeNull();
    expect(getDutyWindowOnDate(shift, "2026-02-30")).toBeNull();
  });

  it("lists a date only after the shift ends and respects the rule validity", () => {
    const rule = { ...shift, validFrom: new Date("2026-09-16T00:00:00.000Z"), validUntil: null };
    expect(listCompletedDutyWindows(rule, new Date("2026-09-23T14:59:00.000Z"), 2).map((entry) => entry.dutyDate)).toEqual(["2026-09-16"]);
    expect(listCompletedDutyWindows(rule, new Date("2026-09-23T15:01:00.000Z"), 2).map((entry) => entry.dutyDate)).toEqual(["2026-09-23", "2026-09-16"]);
  });

  it("ends an overnight occurrence on the next local day", () => {
    const night = { ...shift, startsAt: "22:00", endsAt: "02:00" };
    expect(getDutyWindowOnDate(night, "2026-09-23")?.endsAt.toISOString()).toBe("2026-09-24T05:00:00.000Z");
  });
});

describe("duty presence occurrence windows", () => {
  const shift = { dayOfWeek: 3, startsAt: "10:00", endsAt: "12:00", timezone: "America/Sao_Paulo" };

  it("permits own confirmation until 1 hour after start and rejects later attempts", () => {
    const startsAt = new Date("2026-10-21T12:00:00.000Z");
    const endsAt = new Date("2026-10-21T21:00:00.000Z");
    const atMinute = (minute: number) => new Date(startsAt.getTime() + minute * 60_000);

    expect(SELF_CONFIRM_TOLERANCE_MINUTES).toBe(60);
    expect(SELF_CONFIRM_LATE_MESSAGE).toBe("Seu plantão já passou do tempo de tolerância (1 hora após o início). Entre em contato com seu supervisor para ser liberado.");
    // Plantão das 9h: confirma até as 10h.
    expect(getSelfDutyConfirmationWindowState({ startsAt, endsAt, now: atMinute(59) })).toBe("available");
    expect(getSelfDutyConfirmationWindowState({ startsAt, endsAt, now: atMinute(60) })).toBe("available");
    expect(getSelfDutyConfirmationWindowState({ startsAt, endsAt, now: atMinute(61) })).toBe("late");
  });

  it("counts the tolerance from when the broker joined a plantão that had already started", () => {
    const startsAt = new Date("2026-10-21T12:00:00.000Z");
    const endsAt = new Date("2026-10-21T21:00:00.000Z");
    const atMinute = (minute: number) => new Date(startsAt.getTime() + minute * 60_000);

    // Added 2h into the shift: 1 hour from then.
    expect(getSelfDutyConfirmationWindowState({ startsAt, endsAt, now: atMinute(150), joinedAt: atMinute(120) })).toBe("available");
    expect(getSelfDutyConfirmationWindowState({ startsAt, endsAt, now: atMinute(180), joinedAt: atMinute(120) })).toBe("available");
    expect(getSelfDutyConfirmationWindowState({ startsAt, endsAt, now: atMinute(181), joinedAt: atMinute(120) })).toBe("late");
    // Added before the start: the normal rule.
    expect(getSelfDutyConfirmationWindowState({ startsAt, endsAt, now: atMinute(61), joinedAt: atMinute(-600) })).toBe("late");
    expect(getSelfDutyConfirmationWindowState({ startsAt, endsAt, now: atMinute(61), joinedAt: null })).toBe("late");
    // Added close to the end: still ends with the shift.
    expect(getSelfDutyConfirmationWindowState({ startsAt, endsAt, now: atMinute(541), joinedAt: atMinute(535) })).toBe("ended");
  });

  it("opens the confirmation 1 hour before the shift (since 29/11/2026)", () => {
    const startsAt = new Date("2026-10-21T12:00:00.000Z");
    const endsAt = new Date("2026-10-21T21:00:00.000Z");
    const atMinutesBefore = (minute: number) => new Date(startsAt.getTime() - minute * 60_000);

    expect(SELF_CONFIRM_OPENS_MINUTES).toBe(60);
    expect(getSelfDutyConfirmationWindowState({ startsAt, endsAt, now: atMinutesBefore(10) })).toBe("available");
    expect(getSelfDutyConfirmationWindowState({ startsAt, endsAt, now: atMinutesBefore(59) })).toBe("available");
    expect(getSelfDutyConfirmationWindowState({ startsAt, endsAt, now: atMinutesBefore(61) })).toBe("not_open");
  });

  it("opens the reminder window 1 hour before local shift start", () => {
    const now = new Date("2026-09-23T12:05:00.000Z"); // Wednesday, 09:05 in São Paulo, 55 min before 10:00
    const window = getRelevantDutyWindow(shift, now);
    expect(window?.dutyDate).toBe("2026-09-23");
    expect(window?.startsAt.toISOString()).toBe("2026-09-23T13:00:00.000Z");
    expect(formatDutyStartHour(window!.startsAt, shift.timezone)).toBe("10:00");
    expect(isDutyWindowActive(window, now)).toBe(false);
  });

  it("calls the night extra the plantão's Horário Estendido and says it is online on a presencial plantão", () => {
    const startsAt = new Date("2026-09-23T10:00:00.000Z");
    expect(extendedShiftHourLabel(startsAt, shift.timezone, "PME", false)).toBe("07:00 · Plantão PME Horário Estendido. É o mesmo plantão que você tem hoje, só que um pouquinho mais cedo, para aproveitar os leads que chegaram cedo.");
    expect(extendedShiftHourLabel(startsAt, shift.timezone, "PME", true)).toMatch(/Este horário é online, mesmo com o seu plantão presencial\.$/);
    expect(extendedShiftHourLabel(startsAt, shift.timezone, "PME", true)).not.toContain(String.fromCharCode(10));
  });

  it("labels the approved reminder hour with a concise schedule name", () => {
    const startsAt = new Date("2026-09-23T11:00:00.000Z");
    expect(formatDutyPresenceHourLabel(startsAt, shift.timezone, "PME Online")).toBe("08:00 · Plantão PME Online");
    expect(formatDutyPresenceHourLabel(startsAt, shift.timezone, "  PME\t\nOnline    Central  ")).toBe("08:00 · Plantão PME Online Central");
    expect(formatDutyPresenceHourLabel(startsAt, shift.timezone, "Plantão PME")).toBe("08:00 · Plantão PME");
    expect(formatDutyPresenceHourLabel(startsAt, shift.timezone)).toBe("08:00");

    const longNameLabel = formatDutyPresenceHourLabel(startsAt, shift.timezone, "Escala " + "PME ".repeat(20));
    expect(longNameLabel).toBe(`08:00 · Plantão ${Array.from("Escala " + "PME ".repeat(20)).join("").replace(/\s+/g, " ").trim().slice(0, 39).trimEnd()}…`);
    expect(longNameLabel).not.toMatch(/[\r\n\t]| {4,}/);
  });

  it("keeps a late confirmation associated with the same active occurrence", () => {
    const now = new Date("2026-09-23T14:30:00.000Z"); // 11:30 local
    const window = getRelevantDutyWindow(shift, now);
    const confirmation = {
      status: "confirmed", scheduleId: "shift-1", brokerId: "broker-1", dutyDate: "2026-09-23",
      shiftStartsAt: new Date("2026-09-23T13:00:00.000Z"), shiftEndsAt: new Date("2026-09-23T15:00:00.000Z"),
    };
    expect(window?.dutyDate).toBe("2026-09-23");
    expect(isDutyWindowActive(window, now)).toBe(true);
    expect(isConfirmationForActiveOccurrence({ confirmation, assignment: { scheduleId: "shift-1", brokerId: "broker-1" }, window: window!, now })).toBe(true);
    expect(isConfirmationForActiveOccurrence({ confirmation, assignment: { scheduleId: "shift-2", brokerId: "broker-1" }, window: window!, now })).toBe(false);
    expect(isConfirmationForActiveOccurrence({ confirmation: { ...confirmation, dutyDate: "2026-09-30" }, assignment: { scheduleId: "shift-1", brokerId: "broker-1" }, window: window!, now })).toBe(false);
    expect(isConfirmationForActiveOccurrence({ confirmation: { ...confirmation, shiftStartsAt: new Date("2026-09-23T12:00:00.000Z") }, assignment: { scheduleId: "shift-1", brokerId: "broker-1" }, window: window!, now })).toBe(false);
  });

  it("does not keep an occurrence eligible after its shift ends", () => {
    const now = new Date("2026-09-23T15:01:00.000Z");
    const window = getRelevantDutyWindow(shift, now);
    expect(window).toBeNull();
  });

  it("converts using the schedule timezone rather than the server timezone", () => {
    const now = new Date("2026-09-23T12:35:00.000Z");
    const window = getRelevantDutyWindow({ ...shift, timezone: "America/New_York", startsAt: "09:00", endsAt: "11:00" }, now);
    expect(window?.startsAt.toISOString()).toBe("2026-09-23T13:00:00.000Z");
    expect(formatDutyStartHour(window!.startsAt, "America/New_York")).toBe("09:00");
  });
});

describe("horário de corte dos leads por plantão", () => {
  const monday = { dayOfWeek: 1, startsAt: "10:00", endsAt: "12:00", timezone: "America/Sao_Paulo" };

  it("aceita só HH:MM válido e volta para 19:00 no resto", () => {
    expect(parseDutyLeadsCut("18:30")).toBe("18:30");
    expect(parseDutyLeadsCut(" 07:05 ")).toBe("07:05");
    expect(parseDutyLeadsCut(undefined)).toBe("19:00");
    expect(parseDutyLeadsCut("24:00")).toBe("19:00");
    expect(parseDutyLeadsCut("9:00")).toBe("19:00");
    expect(formatDutyLeadsCut("19:00")).toBe("19h");
    expect(formatDutyLeadsCut("18:30")).toBe("18h30");
  });

  it("a janela começa no corte escolhido do dia útil anterior (segunda pega desde sexta)", () => {
    const now = new Date("2026-10-05T14:00:00.000Z"); // seg 11:00 SP
    expect(getDutyOccurrenceLeadWindow(monday, [monday], now, "17:00")).toEqual({ since: new Date("2026-10-02T20:00:00.000Z"), until: null });
    expect(getDutyOccurrenceLeadWindow(monday, [monday], now)).toEqual({ since: new Date("2026-10-02T22:00:00.000Z"), until: null });
  });

  it("\"Ontem\" e \"Sexta\" usam o mesmo corte", () => {
    const now = new Date("2026-10-07T14:00:00.000Z"); // qua 11:00 SP
    expect(dutyLeadsSinceStart("ontem", now, "America/Sao_Paulo", "18:00")).toEqual(new Date("2026-10-06T21:00:00.000Z"));
    expect(dutyLeadsSinceStart("sexta", now, "America/Sao_Paulo", "18:00")).toEqual(new Date("2026-10-02T21:00:00.000Z"));
    expect(dutyLeadsSinceStart("ontem", now)).toEqual(new Date("2026-10-06T22:00:00.000Z"));
  });
});

describe("getDutyOccurrenceLeadWindow on Monday", () => {
  // Monday 10:00–12:00 America/Sao_Paulo (UTC-3) — 13:00–15:00 UTC.
  const monday = { dayOfWeek: 1, startsAt: "10:00", endsAt: "12:00", timezone: "America/Sao_Paulo" };

  it("takes the whole weekend: from Friday 19:00, not Sunday 19:00", () => {
    const now = new Date("2026-10-05T14:00:00.000Z"); // Mon 11:00 SP, mid-shift
    expect(getDutyOccurrenceLeadWindow(monday, [monday], now)).toEqual({ since: new Date("2026-10-02T22:00:00.000Z"), until: null });
  });

  it("keeps the 1-day rule on Tuesday", () => {
    const tuesday = { ...monday, dayOfWeek: 2 };
    const now = new Date("2026-10-06T14:00:00.000Z"); // Tue 11:00 SP
    expect(getDutyOccurrenceLeadWindow(tuesday, [tuesday], now)).toEqual({ since: new Date("2026-10-05T22:00:00.000Z"), until: null });
  });
});

describe("getDutyOccurrenceLeadWindow", () => {
  // Wednesday 10:00–12:00 America/Sao_Paulo (UTC-3) — 13:00–15:00 UTC.
  const shift = { dayOfWeek: 3, startsAt: "10:00", endsAt: "12:00", timezone: "America/Sao_Paulo" };
  // No rotation — the only schedule on its queue is itself.
  const solo = [shift];

  it("is open-ended while in progress, from 19:00 of the day before (not the last time the schedule ran, a week back)", () => {
    const now = new Date("2026-09-23T14:00:00.000Z"); // Wed 11:00 in São Paulo, mid-shift
    expect(getDutyOccurrenceLeadWindow(shift, solo, now)).toEqual({ since: new Date("2026-09-22T22:00:00.000Z"), until: null });
  });

  it("closes the window at today's own end right after the shift closes, not open-ended", () => {
    const now = new Date("2026-09-23T15:30:00.000Z"); // Wed 12:30 SP, just after close
    expect(getDutyOccurrenceLeadWindow(shift, solo, now)).toEqual({ since: new Date("2026-09-22T22:00:00.000Z"), until: new Date("2026-09-23T15:00:00.000Z") });
  });

  it("scopes a past occurrence's page to only its own window the next day, not open past its close", () => {
    const now = new Date("2026-09-24T14:00:00.000Z"); // Thursday, well after Wednesday's shift
    expect(getDutyOccurrenceLeadWindow(shift, solo, now)).toEqual({ since: new Date("2026-09-22T22:00:00.000Z"), until: new Date("2026-09-23T15:00:00.000Z") });
  });

  it("shows today's not-yet-started occurrence (open-ended, since 19:00 of the day before) instead of last week's", () => {
    const now = new Date("2026-09-30T12:00:00.000Z"); // Wed 09:00 SP — today's own shift starts at 10:00
    expect(getDutyOccurrenceLeadWindow(shift, solo, now)).toEqual({
      since: new Date("2026-09-29T22:00:00.000Z"),
      until: null,
      upcomingStartsAt: new Date("2026-09-30T13:00:00.000Z"),
    });
  });

  it("falls back to show-everything (epoch, no upper bound) for an invalid weekday rather than throwing", () => {
    expect(getDutyOccurrenceLeadWindow({ ...shift, dayOfWeek: 9 }, solo, new Date("2026-09-23T12:00:00.000Z"))).toEqual({ since: new Date(0), until: null });
  });

  it("a plantão whose queues last had a plantão days before counts only from 19:00 of the day before (PRESENCIAL counted from 30/09)", () => {
    const presencial = { dayOfWeek: 5, startsAt: "09:00", endsAt: "13:30", timezone: "America/Sao_Paulo" };
    const lastWeekWednesday = { dayOfWeek: 3, startsAt: "09:00", endsAt: "18:00", timezone: "America/Sao_Paulo" };
    const now = new Date("2026-10-02T12:30:00.000Z"); // Fri 02/10 09:30 SP
    expect(getDutyOccurrenceLeadWindow(presencial, [presencial, lastWeekWednesday], now)).toEqual({ since: new Date("2026-10-01T22:00:00.000Z"), until: null });
  });

  describe("with a Tue/Wed/Thu rotation sharing the same queue — the reported bug", () => {
    // 09:00–18:00 America/Sao_Paulo == 12:00–21:00 UTC, one row per weekday.
    const tue = { dayOfWeek: 2, startsAt: "09:00", endsAt: "18:00", timezone: "America/Sao_Paulo" };
    const wed = { dayOfWeek: 3, startsAt: "09:00", endsAt: "18:00", timezone: "America/Sao_Paulo" };
    const thu = { dayOfWeek: 4, startsAt: "09:00", endsAt: "18:00", timezone: "America/Sao_Paulo" };
    const rotation = [tue, wed, thu];

    it("pulls the lower bound from yesterday's *different* schedule closing, not this schedule a week back", () => {
      // Thursday 2026-09-24, mid-shift. The queue's Wednesday row closed at
      // 19:00 the day before — every lead since then must count as waiting
      // for today's occurrence, exactly what was reported missing.
      const now = new Date("2026-09-24T16:00:00.000Z"); // Thu 13:00 SP, mid-shift
      expect(getDutyOccurrenceLeadWindow(thu, rotation, now)).toEqual({ since: new Date("2026-09-23T22:00:00.000Z"), until: null });
    });

    it("bounds a past day's own page between the two adjacent days in the rotation, not a week", () => {
      // Viewing Wednesday's page on Thursday: since Tuesday's close, until
      // Wednesday's own close — not last Wednesday, not open past today.
      const now = new Date("2026-09-24T16:00:00.000Z");
      expect(getDutyOccurrenceLeadWindow(wed, rotation, now)).toEqual({
        since: new Date("2026-09-22T22:00:00.000Z"),
        until: new Date("2026-09-23T21:00:00.000Z"),
      });
    });

    it("before today's shift starts, counts leads since yesterday's close — not last week's same weekday", () => {
      // Friday 2026-09-25 08:29 SP, Friday's row starts at 09:00. The page
      // used to show last Friday (18/09); it must show today's occurrence,
      // collecting since Thursday's 18:00 close.
      const fri = { dayOfWeek: 5, startsAt: "09:00", endsAt: "18:00", timezone: "America/Sao_Paulo" };
      const now = new Date("2026-09-25T11:29:00.000Z");
      expect(getDutyOccurrenceLeadWindow(fri, [...rotation, fri], now)).toEqual({
        since: new Date("2026-09-24T22:00:00.000Z"),
        until: null,
        upcomingStartsAt: new Date("2026-09-25T12:00:00.000Z"),
      });
    });
  });
});

describe("findRunningDutySchedule", () => {
  // Monday 28/09/2026 15:40 in São Paulo.
  const now = new Date("2026-09-28T18:40:00Z");
  const monday = { dayOfWeek: 1, startsAt: "09:00", endsAt: "18:00", timezone: "America/Sao_Paulo", status: "active" };
  const next = { ...monday, id: "next-monday", validFrom: new Date("2026-10-05T03:00:00Z"), validUntil: new Date("2026-10-06T03:00:00Z") };
  const today = { ...monday, id: "today", validFrom: new Date("2026-09-28T03:00:00Z"), validUntil: new Date("2026-09-29T03:00:00Z") };

  it("picks the plantão valid today, not next Monday's with the same hours", () => {
    expect(findRunningDutySchedule([next, today], now)?.schedule.id).toBe("today");
  });

  it("finds none when only another date's plantão shares the weekday and hours", () => {
    expect(findRunningDutySchedule([next], now)).toBeNull();
  });

  it("ignores archived plantões and ones outside their hours", () => {
    expect(findRunningDutySchedule([{ ...today, status: "archived" }], now)).toBeNull();
    expect(findRunningDutySchedule([today], new Date("2026-09-28T22:00:00Z"))).toBeNull();
  });

  it("keeps an open-ended weekly plantão running", () => {
    expect(findRunningDutySchedule([{ ...monday, id: "weekly", validFrom: new Date("2026-01-01T03:00:00Z"), validUntil: null }], now)?.schedule.id).toBe("weekly");
  });
});

describe("lead window after weekends and holidays", () => {
  it("goes back to the previous working day", async () => {
    const { daysBackForLeadWindowOn } = await import("./duty-presence-domain");
    expect(daysBackForLeadWindowOn("2026-10-14")).toBe(1); // Wednesday → Tuesday
    expect(daysBackForLeadWindowOn("2026-10-09")).toBe(1); // Friday → Thursday
    expect(daysBackForLeadWindowOn("2026-10-19")).toBe(3); // Monday → Friday
    expect(daysBackForLeadWindowOn("2026-10-13")).toBe(4); // Tuesday after the Monday holiday → Friday
  });
});

describe("considerar leads a partir de", () => {
  // Tuesday 13/10/2026, 12:00 in São Paulo.
  const now = new Date("2026-10-13T15:00:00.000Z");

  it("reads a custom start in the plantão timezone, past and at most 31 days back", () => {
    expect(parseDutyLeadsCustomSince(undefined, now)).toBeNull();
    const ok = parseDutyLeadsCustomSince("2026-10-12T18:00", now);
    expect(ok && ok.ok ? ok.at.toISOString() : null).toBe("2026-10-12T21:00:00.000Z");
    expect(parseDutyLeadsCustomSince("2026-10-13T18:00", now)).toEqual({ ok: false, reason: "Escolha um momento que já passou." });
    expect(parseDutyLeadsCustomSince("2026-09-01T08:00", now)).toEqual({ ok: false, reason: "Escolha no máximo 31 dias atrás." });
    expect(parseDutyLeadsCustomSince("2026-02-30T08:00", now)?.ok).toBe(false);
    expect(parseDutyLeadsCustomSince("ontem", now)?.ok).toBe(false);
  });

  it("keeps the plantão window by default and for unknown values", () => {
    expect(parseDutyLeadsSince(undefined)).toBe("plantao");
    expect(parseDutyLeadsSince("qualquer")).toBe("plantao");
    expect(dutyLeadsSinceStart("plantao", now)).toBeNull();
  });

  it("starts today at midnight, yesterday at 19h or last Friday at 19h", () => {
    expect(dutyLeadsSinceStart("hoje", now)?.toISOString()).toBe("2026-10-13T03:00:00.000Z");
    expect(dutyLeadsSinceStart("ontem", now)?.toISOString()).toBe("2026-10-12T22:00:00.000Z");
    expect(dutyLeadsSinceStart("sexta", now)?.toISOString()).toBe("2026-10-09T22:00:00.000Z");
  });

  it("on a Friday, 'sexta' means the previous Friday", () => {
    expect(dutyLeadsSinceStart("sexta", new Date("2026-10-16T15:00:00.000Z"))?.toISOString()).toBe("2026-10-09T22:00:00.000Z");
  });
});

describe("modo do corretor no plantão (online dentro do presencial)", () => {
  it("the assignment override wins; without it the plantão decides", () => {
    expect(effectiveAttendanceMode("online", "presencial")).toBe("online");
    expect(effectiveAttendanceMode("presencial", "online")).toBe("presencial");
    expect(effectiveAttendanceMode(null, "presencial")).toBe("presencial");
    expect(effectiveAttendanceMode(undefined, "online")).toBe("online");
    // Unknown values never turn a plantão presencial.
    expect(effectiveAttendanceMode("bogus", "online")).toBe("online");
    expect(effectiveAttendanceMode(null, null)).toBe("online");
  });

  it("an online broker of a presencial plantão is eligible after his own tap", () => {
    const attendanceMode = effectiveAttendanceMode("online", "presencial");
    expect(isDutyBrokerEligible({ attendanceMode, presenceRequired: true, status: "confirmed", confirmedBy: null })).toBe(true);
    expect(isDutyBrokerEligible({ attendanceMode: effectiveAttendanceMode(null, "presencial"), presenceRequired: true, status: "confirmed", confirmedBy: null })).toBe(false);
  });

  it("only the Director sets it, and online only inside a presencial plantão", () => {
    expect(dutyAttendanceOverrideProblem({ role: "director", scheduleMode: "presencial", mode: "online" })).toBeNull();
    expect(dutyAttendanceOverrideProblem({ role: "director", scheduleMode: "presencial", mode: null })).toBeNull();
    expect(dutyAttendanceOverrideProblem({ role: "director", scheduleMode: "online", mode: null })).toBeNull();
    expect(dutyAttendanceOverrideProblem({ role: "manager", scheduleMode: "presencial", mode: "online" })).toMatch(/Diretor/);
    expect(dutyAttendanceOverrideProblem({ role: "director", scheduleMode: "online", mode: "online" })).toMatch(/já é online/);
  });
});

describe("presence key of one occurrence", () => {
  it("keeps the night extra apart from the shift it precedes (same assignment and day)", () => {
    const shift = { dutyDate: "2026-10-28", startsAt: new Date("2026-10-28T12:00:00.000Z"), endsAt: new Date("2026-10-28T16:30:00.000Z") };
    const extra = extraShiftWindow(shift, "America/Sao_Paulo", "07:00");
    expect(extra?.dutyDate).toBe(shift.dutyDate);
    expect(presenceOccurrenceKey("assignment-1", extra!)).not.toBe(presenceOccurrenceKey("assignment-1", shift));
    expect(presenceOccurrenceKey("assignment-1", { ...shift })).toBe(presenceOccurrenceKey("assignment-1", shift));
  });
});

describe("régua do convite de presença (29/11/2026): 1 hora antes e 30 minutos antes, só quem não confirmou", () => {
  const startsAt = new Date("2026-11-30T12:00:00.000Z");
  const minutesBefore = (minutes: number) => new Date(startsAt.getTime() - minutes * 60_000);
  const firstInviteAt = minutesBefore(60);
  const pending = { startsAt, status: "pending", photoStorageKey: null, firstInviteAt };

  it("o segundo convite só sai quando faltam 30 min ou menos", () => {
    expect(DUTY_PRESENCE_SECOND_INVITE_MINUTES).toBe(30);
    expect(isSecondDutyPresenceInviteDue({ ...pending, now: minutesBefore(59) })).toBe(false);
    expect(isSecondDutyPresenceInviteDue({ ...pending, now: minutesBefore(31) })).toBe(false);
    expect(isSecondDutyPresenceInviteDue({ ...pending, now: minutesBefore(30) })).toBe(true);
    expect(isSecondDutyPresenceInviteDue({ ...pending, now: minutesBefore(2) })).toBe(true);
  });

  it("não sai depois do início nem para quem já confirmou, teve falta ou mandou a foto do presencial", () => {
    const now = minutesBefore(28);
    expect(isSecondDutyPresenceInviteDue({ ...pending, now: startsAt })).toBe(false);
    expect(isSecondDutyPresenceInviteDue({ ...pending, now: new Date(startsAt.getTime() + 60_000) })).toBe(false);
    expect(isSecondDutyPresenceInviteDue({ ...pending, now, status: "confirmed" })).toBe(false);
    expect(isSecondDutyPresenceInviteDue({ ...pending, now, status: "absent" })).toBe(false);
    expect(isSecondDutyPresenceInviteDue({ ...pending, now, status: "expired" })).toBe(false);
    expect(isSecondDutyPresenceInviteDue({ ...pending, now, photoStorageKey: "duty/foto.jpg" })).toBe(false);
  });

  it("sem primeiro convite não há segundo, e quem recebeu o primeiro há menos de 15 min espera", () => {
    const now = minutesBefore(28);
    expect(isSecondDutyPresenceInviteDue({ ...pending, now, firstInviteAt: null })).toBe(false);
    // entrou na escala em cima da hora: o primeiro saiu aos 25 min antes; o segundo só 15 min depois
    const late = { ...pending, firstInviteAt: minutesBefore(25) };
    expect(isSecondDutyPresenceInviteDue({ ...late, now: minutesBefore(20) })).toBe(false);
    expect(isSecondDutyPresenceInviteDue({ ...late, now: minutesBefore(10) })).toBe(true);
  });

  it("o varrimento a cada 2 minutos continua pedindo o segundo convite (a chave do outbox o torna único)", () => {
    const due = [30, 28, 26, 24, 22, 20].map((minute) => isSecondDutyPresenceInviteDue({ ...pending, now: minutesBefore(minute) }));
    expect(due.every(Boolean)).toBe(true);
  });

  it("a janela do lembrete abre 1 hora antes e o link já funciona nesse horário", () => {
    const weekly = { dayOfWeek: 1, startsAt: "09:00", endsAt: "13:00", timezone: "America/Sao_Paulo" }; // segunda 30/11/2026, 09:00 em SP
    expect(getRelevantDutyWindow(weekly, new Date("2026-11-30T11:00:00.000Z"))?.startsAt.toISOString()).toBe("2026-11-30T12:00:00.000Z"); // 08:00 em SP
    expect(getRelevantDutyWindow(weekly, new Date("2026-11-30T10:59:00.000Z"))).toBeNull(); // 07:59 em SP: ainda fechado
    const endsAt = new Date("2026-11-30T16:00:00.000Z");
    expect(getSelfDutyConfirmationWindowState({ startsAt, endsAt, now: new Date("2026-11-30T11:00:00.000Z") })).toBe("available");
  });

  it("o resumo do botão de convite para todos separa confirmados, faltas, sem telefone e quem recebe", () => {
    const summary = summarizeDutyInviteTargets([
      { phone: "5511999990001", confirmation: null },
      { phone: "5511999990002", confirmation: { status: "pending", photoStorageKey: null } },
      { phone: "5511999990003", confirmation: { status: "confirmed", photoStorageKey: null } },
      { phone: "5511999990004", confirmation: { status: "pending", photoStorageKey: "duty/foto.jpg" } },
      { phone: "5511999990005", confirmation: { status: "absent", photoStorageKey: null } },
      { phone: null, confirmation: null },
    ]);
    expect(summary).toEqual({ total: 6, toSend: 2, confirmed: 2, absent: 1, noPhone: 1 });
  });
});
