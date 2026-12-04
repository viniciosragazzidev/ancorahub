import { describe, expect, it } from "vitest";

import type { RequestListItem } from "../service";
import { situation } from "./payments-board";

const today = "2026-12-03";
const item = (over: Partial<RequestListItem>) => ({ id: "r", kind: "advance", status: "approved", paymentDueDate: "2026-12-08", erp: null, saleLinked: true, saleError: null, ...over }) as RequestListItem;

describe("situação em Pagamentos (o motivo, quem faz e a ação)", () => {
  it("nunca fala em lançar em sistema de fora", () => {
    for (const over of [{}, { kind: "commission" as const, saleLinked: false }, { paymentDueDate: null }]) expect(situation(item(over), today).label).not.toMatch(/ERP/);
  });

  it("comissão sem venda não trava: sem lançamento, a ação é criar o lançamento", () => {
    expect(situation(item({ kind: "commission", saleLinked: false }), today)).toMatchObject({ label: "Lançamento não criado", fix: "entry" });
  });

  it("sem data prevista pede a data; sem lançamento pede criar", () => {
    expect(situation(item({ paymentDueDate: null }), today).fix).toBe("date");
    expect(situation(item({}), today)).toMatchObject({ label: "Lançamento não criado", fix: "entry" });
  });

  it("depois de criado: conferência da Adm, pronto para pagar, atrasado e pago", () => {
    expect(situation(item({ erp: { entryId: "e", stage: "conferencia" }, erpReview: "Conferência pedida: conferir" }), today)).toMatchObject({ label: "Aguardando conferência", next: "Adm ou diretor confere", fix: null });
    expect(situation(item({ erp: { entryId: "e", stage: "aprovado" } }), today).label).toBe("Pronto para pagar");
    expect(situation(item({ erp: { entryId: "e", stage: "aprovado" }, paymentDueDate: "2026-12-01" }), today).label).toBe("Atrasado");
    expect(situation(item({ status: "paid" }), today).label).toBe("Pago");
  });

  it("Financeiro cria e aprova sozinho; regra de conferência obrigatória vira envio para a Adm", () => {
    expect(situation(item({ erp: { entryId: "e", stage: "conferencia" } }), today)).toMatchObject({ label: "Aguardando aprovação", fix: "approve" });
    expect(situation(item({ erpReviewRule: "Acima de 5 mil" }), today)).toMatchObject({ fix: "entry", why: 'A regra "Acima de 5 mil" exige a conferência da Adm.' });
    expect(situation(item({ erp: { entryId: "e", stage: "conferencia" }, erpReview: "Conferência pedida: valor diferente" }), today)).toMatchObject({ label: "Aguardando conferência", fix: null, why: "Conferência pedida: valor diferente" });
  });
});
