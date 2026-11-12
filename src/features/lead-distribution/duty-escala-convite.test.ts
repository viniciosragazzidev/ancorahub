import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/shared/db", () => ({ getDatabase: () => undefined, schema: {} }));

import { buildDutyEscalaPdfInput, pdfBrokerName, type DutyEscalaReportData } from "./duty-escala-report";

const base = (brokers: DutyEscalaReportData["brokers"], assignments: DutyEscalaReportData["assignments"], scope: DutyEscalaReportData["scope"] = { kind: "geral" }): DutyEscalaReportData => ({
  plan: { id: "p1", monthKey: "2026-12", status: "published", settings: null, occurrences: null, assignments: null },
  tenant: { name: "Âncora", logoUrl: null },
  occurrences: [{
    id: "o1", scheduleId: "s1", scheduleName: "Plantão manhã", typeId: null, dutyDate: "2026-12-03", startsAt: "09:00", endsAt: "13:00",
    attendanceMode: "online", minimumBrokers: 2,
  } as never],
  assignments,
  brokers,
  schedules: [{ id: "s1", typeId: null, attendanceMode: "online" }],
  types: [],
  scope,
});

describe("pdfBrokerName", () => {
  it("marca convite pendente e desativado, e deixa o corretor ativo limpo", () => {
    expect(pdfBrokerName({ name: "Maria", pending: true })).toBe("Maria · convite pendente");
    expect(pdfBrokerName({ name: "João", deactivated: true })).toBe("João · desativado");
    expect(pdfBrokerName({ name: "Ana" })).toBe("Ana");
  });
});

describe("PDF da escala com convite pendente", () => {
  it("mostra no plantão o corretor que só existe como broker_profile (sem conta)", () => {
    const data = base(
      [{ id: "bp1", name: "Carlos Convidado", code: "COR-007060", branchId: "u1", branchName: "Unidade 1", pending: true }],
      [{ occurrenceId: "o1", brokerId: "bp1" }],
    );
    const pdf = buildDutyEscalaPdfInput(data);
    expect(pdf.occurrences[0].brokers).toEqual([
      { name: "Carlos Convidado · convite pendente", code: "COR-007060", branchName: "Unidade 1" },
    ]);
  });

  it("mostra o desativado com a marca, sem tirá-lo da cadeira do plantão", () => {
    const data = base(
      [{ id: "u9", name: "Adriana", code: "12352", branchId: "u1", branchName: "Unidade 1", deactivated: true }],
      [{ occurrenceId: "o1", brokerId: "u9" }],
    );
    expect(buildDutyEscalaPdfInput(data).occurrences[0].brokers[0].name).toBe("Adriana · desativado");
  });

  it("no escopo de unidade, o convite pendente aparece só se for da unidade", () => {
    const data = base(
      [
        { id: "bp1", name: "Carlos", code: "COR-1", branchId: "u1", branchName: "Unidade 1", pending: true },
        { id: "bp2", name: "Outro", code: "COR-2", branchId: "u2", branchName: "Unidade 2", pending: true },
      ],
      [{ occurrenceId: "o1", brokerId: "bp1" }, { occurrenceId: "o1", brokerId: "bp2" }],
      { kind: "unidade", branchId: "u1", branchName: "Unidade 1" },
    );
    const names = buildDutyEscalaPdfInput(data).occurrences[0].brokers.map((broker) => broker.name);
    expect(names).toEqual(["Carlos · convite pendente"]);
  });
});
