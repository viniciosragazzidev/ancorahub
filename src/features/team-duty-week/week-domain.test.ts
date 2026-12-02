import { describe, expect, it } from "vitest";

import type { UnitDutyRow } from "@/features/manager-scope/unit-duty-domain";

import { buildTeamDutyWeek, teamDutyShiftSummary, teamDutyWeekDays } from "./week-domain";

// Quarta, 02/12/2026, 11h em São Paulo.
const now = new Date("2026-12-02T14:00:00Z");
const row = (over: Partial<UnitDutyRow>): UnitDutyRow => ({
  scheduleId: "pme", scheduleName: "PME", scheduleValidFrom: new Date("2026-11-01T03:00:00Z"), scheduleValidUntil: null,
  brokerId: "b1", brokerName: "Edinaldo Luiz", dutyDate: null, dayOfWeek: 3, startsAt: "08:30:00", endsAt: "13:30:00",
  validFrom: new Date("2026-11-01T03:00:00Z"), validUntil: null, pausedAt: null, assignmentId: "a1", ...over,
});

describe("plantões da equipe na semana", () => {
  it("vai de segunda a sexta da semana pedida (fim de semana leva à seguinte)", () => {
    expect(teamDutyWeekDays(null, now)).toMatchObject({ today: "2026-12-02", weekStart: "2026-11-30", previousWeek: "2026-11-23", nextWeek: "2026-12-07", days: ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"] });
    expect(teamDutyWeekDays("2026-12-06", now).weekStart).toBe("2026-12-07");
    expect(teamDutyWeekDays("lixo", now).weekStart).toBe("2026-11-30");
  });

  it("mostra presença confirmada, aguardando e falta de hoje, e só os corretores da lista", () => {
    const week = buildTeamDutyWeek({
      week: teamDutyWeekDays(null, now),
      brokerIds: ["b1", "b2", "b3"],
      rows: [
        row({}),
        row({ brokerId: "b2", brokerName: "Raiana Nunes", assignmentId: "a2" }),
        row({ brokerId: "b3", brokerName: "João Fonseca", assignmentId: "a3" }),
        row({ brokerId: "fora", brokerName: "De outra unidade", assignmentId: "a4" }),
      ],
      presence: [
        { assignmentId: "a1", dutyDate: "2026-12-02", status: "confirmed", confirmedAt: new Date("2026-12-02T11:12:00Z"), confirmedBy: "b1", brokerId: "b1", photo: true, notificationStatus: "sent" },
        { assignmentId: "a3", dutyDate: "2026-12-02", status: "absent", confirmedAt: null, confirmedBy: null, brokerId: "b3", photo: false, notificationStatus: "sent" },
        { assignmentId: "a2", dutyDate: "2026-12-02", status: "pending", confirmedAt: null, confirmedBy: null, brokerId: "b2", photo: false, notificationStatus: "sent" },
      ],
      swaps: [],
      invites: [],
    });
    const today = week.days.find((day) => day.date === "2026-12-02")!;
    expect(today.phase).toBe("today");
    expect(today.shifts[0]!.brokers.map((broker) => [broker.name, broker.status, broker.detail])).toEqual([
      ["Edinaldo Luiz", "confirmed", "Confirmou com foto às 08:12"],
      ["João Fonseca", "absent", "Falta registrada"],
      ["Raiana Nunes", "pending", "Lembrete de presença enviado"],
    ]);
    expect(week.todaySummary).toEqual({ onDuty: 3, confirmed: 1, pending: 1, absent: 1 });
    expect(teamDutyShiftSummary(today.shifts[0]!, "today")).toEqual({ summary: "1 de 3 confirmaram", badge: "1 falta", tone: "danger" });
  });

  it("nos próximos dias mostra a escala, a troca e o convite pendente", () => {
    const week = buildTeamDutyWeek({
      week: teamDutyWeekDays(null, now),
      brokerIds: ["b1"],
      rows: [row({ dayOfWeek: 4 })],
      presence: [],
      swaps: [{ assignmentAId: "a1", assignmentBId: "x", brokerAName: "Carlos Eduardo", brokerBName: "Edinaldo Luiz", dutyDateA: "2026-12-03", dutyDateB: "2026-12-01" }],
      invites: [{ scheduleId: "pme", name: "Ana Souza", invitedAt: new Date("2026-12-01T15:00:00Z") }],
    });
    const thursday = week.days.find((day) => day.date === "2026-12-03")!;
    expect(thursday.shifts[0]!.brokers.map((broker) => [broker.status, broker.detail])).toEqual([
      ["scheduled", "Troca feita com Carlos (antes em 01/12)"],
      ["invite", "Convite enviado em 01/12, ainda não entrou"],
    ]);
    expect(teamDutyShiftSummary(thursday.shifts[0]!, "future")).toEqual({ summary: "1 na escala · 1 convite pendente", badge: null, tone: null });
  });
});
