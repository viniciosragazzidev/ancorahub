import { describe, expect, it } from "vitest";

import type { RequestListItem } from "../service";
import { situation } from "./payments-board";

const today = "2026-12-03";
const item = (over: Partial<RequestListItem>) => ({ id: "r", kind: "advance", status: "approved", paymentDueDate: "2026-12-08", erp: null, saleLinked: true, saleError: null, ...over }) as RequestListItem;

describe("situação em Pagamentos (o motivo, quem faz e a ação)", () => {
  it("nunca fala em lançar em sistema de fora", () => {
    for (const over of [{}, { kind: "commission" as const, saleLinked: false }, { paymentDueDate: null }]) expect(situation(item(over), today).label).not.toMatch(/ERP/);
  });

  it("comissão sem venda: motivo e ação de registrar a venda, com o porquê", () => {
    const tag = situation(item({ kind: "commission", saleLinked: false, saleError: "Faltam idades." }), today);
    expect(tag).toMatchObject({ label: "Sem venda ligada", fix: "sale", next: "Financeiro registra a venda", why: "Faltam idades." });
  });

  it("sem data prevista pede a data; sem lançamento pede criar", () => {
    expect(situation(item({ paymentDueDate: null }), today).fix).toBe("date");
    expect(situation(item({}), today)).toMatchObject({ label: "Lançamento não criado", fix: "entry" });
  });

  it("depois de criado: conferência da Adm, pronto para pagar, atrasado e pago", () => {
    expect(situation(item({ erp: { entryId: "e", stage: "conferencia" } }), today)).toMatchObject({ label: "Aguardando conferência", next: "Adm ou diretor confere", fix: null });
    expect(situation(item({ erp: { entryId: "e", stage: "aprovado" } }), today).label).toBe("Pronto para pagar");
    expect(situation(item({ erp: { entryId: "e", stage: "aprovado" }, paymentDueDate: "2026-12-01" }), today).label).toBe("Atrasado");
    expect(situation(item({ status: "paid" }), today).label).toBe("Pago");
  });
});
