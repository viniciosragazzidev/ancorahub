import { describe, expect, it } from "vitest";

import { addDaysIso, summarizeAdmHome, summarizeFinanceHome } from "./home";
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

describe("início do financeiro", () => {
  const today = "2026-12-03";

  it("conta a fila do financeiro, mais antigas primeiro, até 5 itens", () => {
    const review = Array.from({ length: 7 }, (_, index) => item({ id: `r${index}`, kind: index % 2 ? "commission" : "advance", submittedAt: `2026-12-0${7 - index}T10:00:00.000Z` }));
    review.push(item({ id: "outra", status: "manager_review" }));
    const home = summarizeFinanceHome(review, [], today);
    expect(home.toApprove.count).toBe(7);
    expect(home.toApprove.cents).toBe(7000);
    expect(home.toApprove.advances).toBe(4);
    expect(home.toApprove.commissions).toBe(3);
    expect(home.toApprove.items.map((entry) => entry.id)).toEqual(["r6", "r5", "r4", "r3", "r2"]);
    expect(home.toApprove.oldestAt).toBe("2026-12-01T10:00:00.000Z");
  });

  it("separa atrasados, hoje e próximos 7 dias só entre as aprovadas com previsão", () => {
    const payments = [
      item({ id: "late", status: "approved", paymentDueDate: "2026-12-01", amountCents: 300 }),
      item({ id: "today", status: "approved", paymentDueDate: today, amountCents: 500 }),
      item({ id: "week", status: "approved", paymentDueDate: "2026-12-10", amountCents: 700 }),
      item({ id: "far", status: "approved", paymentDueDate: "2026-12-11", amountCents: 900 }),
      item({ id: "paid-late", status: "paid", paymentDueDate: "2026-11-20", paidAt: "2026-12-02T15:00:00.000Z", amountCents: 100 }),
    ];
    const home = summarizeFinanceHome([], payments, today);
    expect(home.late).toMatchObject({ count: 1, cents: 300 });
    expect(home.today).toEqual({ count: 1, cents: 500 });
    expect(home.nextWeek).toEqual({ count: 1, cents: 700 });
    expect(home.paidThisMonth).toEqual({ count: 1, cents: 100 });
  });

  it("pago no mês usa o dia de São Paulo (baixa às 23h do dia 30/11 não conta em dezembro)", () => {
    const payments = [item({ status: "paid", paidAt: "2026-12-01T02:00:00.000Z" })];
    expect(summarizeFinanceHome([], payments, today).paidThisMonth.count).toBe(0);
  });

  it("aguardando conferência no ERP conta as aprovadas com lançamento em conferência", () => {
    const payments = [
      item({ status: "approved", erp: { entryId: "e1", stage: "conferencia" }, amountCents: 200 }),
      item({ status: "approved", erp: { entryId: "e2", stage: "aprovado" } }),
      item({ status: "approved", erp: null }),
    ];
    expect(summarizeFinanceHome([], payments, today).erpReview).toEqual({ count: 1, cents: 200 });
  });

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
