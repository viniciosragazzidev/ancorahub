import { describe, expect, it } from "vitest";

import { addDaysIso, summarizeAdmHome } from "./home";
import type { RequestListItem } from "./service";

function item(over: Partial<RequestListItem>): RequestListItem {
  return {
    id: over.id ?? Math.random().toString(36).slice(2),
    kind: "advance",
    status: "finance_review",
    clientName: "Cliente",
    clientDetail: "",
    brokerId: "b1",
    brokerName: "Corretor",
    brokerCode: null,
    supervisorName: null,
    carrierPlan: "Amil",
    amountCents: 1000,
    submittedAt: "2026-12-01T12:00:00.000Z",
    paymentDueDate: null,
    paidAt: null,
    authorizerRole: null,
    returnedCategory: null,
    returnedReason: null,
    returnedStage: null,
    approvedBy: null,
    erp: null,
    lastDecisionBy: null,
    lastDecisionAt: null,
    lastReason: null,
    ...over,
  } as RequestListItem;
}

describe("datas", () => {
  it("soma dias atravessando o mês", () => {
    expect(addDaysIso("2026-12-28", 7)).toBe("2027-01-04");
  });
});

describe("início da Adm", () => {
  it("só conta o que está esperando a Adm, com o motivo do financeiro", () => {
    const waiting = [
      item({ id: "a", status: "manager_review", authorizerRole: "admin_manager", lastReason: "Acima da regra", lastDecisionBy: "Patrícia", submittedAt: "2026-12-02T10:00:00.000Z" }),
      item({ id: "b", status: "manager_review", authorizerRole: "admin_manager", submittedAt: "2026-12-01T10:00:00.000Z" }),
      item({ id: "c", status: "manager_review", authorizerRole: "commercial_manager" }),
      item({ id: "d", status: "approved", authorizerRole: "admin_manager" }),
    ];
    const home = summarizeAdmHome(waiting, { authorized: [{ amountCents: 10 }, { amountCents: 5 }], refused: [] });
    expect(home.toAuthorize.count).toBe(2);
    expect(home.toAuthorize.items.map((entry) => entry.id)).toEqual(["b", "a"]);
    expect(home.toAuthorize.items[1]).toMatchObject({ reason: "Acima da regra", askedBy: "Patrícia" });
    expect(home.authorizedThisMonth).toEqual({ count: 2, cents: 15 });
    expect(home.refusedThisMonth).toEqual({ count: 0, cents: 0 });
  });
});
