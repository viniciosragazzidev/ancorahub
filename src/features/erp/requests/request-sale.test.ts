import { describe, expect, it } from "vitest";

import { emptyRequestData, salePendingOf } from "./contracts";
import { requestLeadAwaitingSale, REQUEST_LEAD_SOURCE } from "./request-lead-sql";

const data = { ...emptyRequestData(), holderName: "Financeiro Teste", monthlyValue: 450, coverageStartDate: "2026-12-10", people: [{ name: "Financeiro Teste", age: 34, birthDate: null, holder: true }] };

describe("venda da solicitação aprovada (03/12/2026)", () => {
  it("antes da aprovação final não há pendência de venda", () => {
    expect(salePendingOf({ status: "finance_review", saleId: null, saleError: null, reviewed: data, extracted: null })).toBeNull();
  });

  it("aprovada sem venda mostra o motivo e quem resolve, sem travar o pagamento", () => {
    expect(salePendingOf({ status: "approved", saleId: null, saleError: "Venda não registrada: falta a vigência na proposta. O corretor completa no lead.", reviewed: data, extracted: null }))
      .toBe("Venda não registrada: falta a vigência na proposta. O corretor completa no lead.");
    expect(salePendingOf({ status: "approved", saleId: null, saleError: null, reviewed: data, extracted: null })).toMatch(/Tentar de novo/);
  });

  it("venda registrada sem as idades das vidas pede ao corretor completar no lead", () => {
    const pme = { ...data, companyName: "Empresa Teste", people: [] };
    expect(salePendingOf({ status: "paid", saleId: "s1", saleError: null, reviewed: pme, extracted: null })).toBe("Faltam as idades das vidas. O corretor completa no lead.");
    expect(salePendingOf({ status: "approved", saleId: "s1", saleError: null, reviewed: data, extracted: null })).toBeNull();
  });

  it("só o cliente convertido da solicitação aceita completar a venda depois", () => {
    expect(requestLeadAwaitingSale("converted", { origem: REQUEST_LEAD_SOURCE, requestId: "r1" })).toBe(true);
    expect(requestLeadAwaitingSale("converted", { origem: "solicitacao_comissao" })).toBe(false);
    expect(requestLeadAwaitingSale("negotiation", { origem: REQUEST_LEAD_SOURCE })).toBe(false);
    expect(requestLeadAwaitingSale("converted", null)).toBe(false);
  });
});
