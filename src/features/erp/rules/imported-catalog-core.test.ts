import { describe, expect, it } from "vitest";

import { catalogoDasRegras } from "./advance-rules";
import { catalogAdditions, importedPicks } from "./imported-catalog-core";

describe("cadastro automático das importações", () => {
  it("lê operadora, plano e tipo das propostas sem repetir", () => {
    const picks = importedPicks([
      { carrierName: "BRADESCO SAUDE S.A.", planName: "Efetivo III", planType: null },
      { carrierName: "Bradesco Saude S.A.", planName: "EFETIVO III", planType: "pme" },
      { carrierName: "  ", planName: "x" },
      null,
      { carrierName: "Amil", planName: null, planType: "coisa" },
    ]);
    expect(picks).toEqual([
      { carrierName: "BRADESCO SAUDE S.A.", planName: "Efetivo III", planType: "pme" },
      { carrierName: "Amil", planName: null, planType: null },
    ]);
  });

  it("usa a operadora já cadastrada e cria só o que falta", () => {
    const additions = catalogAdditions(
      [
        { carrierName: "BRADESCO SAUDE S.A.", planName: "Efetivo III", planType: "pme" },
        { carrierName: "BRADESCO SAUDE S.A.", planName: "Nacional Flex", planType: null },
        { carrierName: "Amil", planName: null, planType: null },
        { carrierName: "SulAmérica", planName: "Direto", planType: "individual" },
      ],
      [
        { name: "Bradesco Saúde", privateId: null, plans: [{ name: "Efetivo III" }] },
        { name: "Amil", privateId: "p1", plans: [] },
      ],
    );
    expect(additions).toEqual([
      { carrierName: "Bradesco Saúde", privateId: null, plans: [{ name: "Nacional Flex", type: "individual" }] },
      { carrierName: "SulAmérica", privateId: null, plans: [{ name: "Direto", type: "individual" }] },
    ]);
  });

  it("põe os planos em rascunho nas regras, sem repetir os do catálogo da venda", () => {
    const rules = catalogoDasRegras(
      { carriers: [{ id: "c1", name: "Bradesco Saúde", legacyId: "c1", plans: [{ id: "a", name: "Efetivo III", type: "pme", source: "legacy" }] }] },
      [{ id: "p1", name: "Bradesco Saúde", plans: [{ id: "b", name: "Nacional Flex" }, { id: "c", name: "efetivo iii" }] }, { id: "p2", name: "Amil", plans: [] }],
    );
    expect(rules).toEqual([
      { id: "catalog:p2", name: "Amil", source: "catalog", plans: [] },
      { id: "c1", name: "Bradesco Saúde", source: "legacy", plans: [{ id: "a", name: "Efetivo III" }, { id: "b", name: "Nacional Flex" }] },
    ]);
  });
});
