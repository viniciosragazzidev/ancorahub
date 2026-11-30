import { describe, expect, it } from "vitest";

import { mergeSaleCatalog } from "@/features/post-sale/sale-catalog-merge";

import {
  catalogoDasRegras,
  identificarOperadoraDaVenda,
  lerOperadoraDasNotas,
  parseAdvanceRules,
  resolverRegraAdiantamento,
  type AdvanceRule,
} from "./advance-rules";

/** Regras ligadas ao catálogo em uso (30/11/2026): antigo + global liberado + privado, juntos pelo nome. */
function rule(partial: Partial<AdvanceRule>): AdvanceRule {
  return {
    id: crypto.randomUUID(),
    carrierId: "old-amil",
    carrierName: "Amil",
    planId: null,
    planName: null,
    audience: "todos",
    effect: "total",
    updatedAt: "2026-11-30T10:00:00.000Z",
    updatedBy: null,
    ...partial,
  };
}

describe("catálogo das regras", () => {
  it("junta antigo e novo pelo nome e inclui operadora privada sem plano ativo", () => {
    const merged = mergeSaleCatalog(
      [{ carrierId: "old-amil", carrierName: "Amil", planId: "old-400", planName: "Amil 400", planType: "individual" }],
      [
        { planId: "g-500", carrierId: "g-amil", carrierName: "AMIL", planName: "Amil 500", planType: "pme" },
        { planId: "p-top", carrierId: "p-sul", carrierName: "SulAmérica", planName: "Top", planType: "individual" },
      ],
    );
    const catalog = catalogoDasRegras(merged, [{ id: "p-bra", name: "Bradesco" }, { id: "p-sul", name: "Sulamerica" }]);
    expect(catalog.map((carrier) => carrier.name)).toEqual(["Amil", "Bradesco", "SulAmérica"]);
    const amil = catalog.find((carrier) => carrier.name === "Amil")!;
    expect(amil).toMatchObject({ id: "old-amil", source: "legacy" });
    expect(amil.plans.map((plan) => plan.id)).toEqual(["old-400", "g-500"]);
    expect(catalog.find((carrier) => carrier.name === "Bradesco")).toEqual({ id: "catalog:p-bra", name: "Bradesco", source: "catalog", plans: [] });
    expect(catalog.find((carrier) => carrier.name === "SulAmérica")).toMatchObject({ id: "catalog:p-sul", source: "catalog" });
  });

  it("catálogo vazio fica vazio", () => {
    expect(catalogoDasRegras({ carriers: [] })).toEqual([]);
  });
});

describe("operadora da venda", () => {
  it("lê a operadora e o plano das notas da venda", () => {
    expect(lerOperadoraDasNotas("Registrada pela conversa. Tipo: PME. Operadora: Amil, plano Amil 400 QC. Vidas: 3 (titular 40).")).toEqual({ carrierName: "Amil", planName: "Amil 400 QC" });
    expect(lerOperadoraDasNotas("Tipo: Individual. Operadora: Bradesco Saúde. Vidas: 1 (titular 30).")).toEqual({ carrierName: "Bradesco Saúde", planName: null });
    expect(lerOperadoraDasNotas("Sem operadora aqui.")).toBeNull();
    expect(lerOperadoraDasNotas(null)).toBeNull();
  });

  it("identifica na ordem: ligação da venda, plano do lead, notas", () => {
    const venda = { carrierId: "old-amil", carrierName: "Amil", planId: "old-400", planName: "Amil 400" };
    const lead = { carrierId: "catalog:p-sul", carrierName: "SulAmérica", planId: "p-top", planName: "Top" };
    const notas = "Operadora: Porto, plano Porto 2.";
    expect(identificarOperadoraDaVenda({ venda, planoDoLead: lead, notas })).toMatchObject({ source: "venda", carrierId: "old-amil" });
    expect(identificarOperadoraDaVenda({ venda: null, planoDoLead: lead, notas })).toMatchObject({ source: "lead", carrierId: "catalog:p-sul", planId: "p-top" });
    expect(identificarOperadoraDaVenda({ venda: null, planoDoLead: null, notas })).toMatchObject({ source: "notas", carrierId: null, carrierName: "Porto", planName: "Porto 2" });
    expect(identificarOperadoraDaVenda({ venda: null, planoDoLead: null, notas: "Registrada pela conversa." })).toEqual({ carrierId: null, carrierName: null, planId: null, planName: null, source: null });
  });
});

describe("regra casando entre catálogos", () => {
  it("regra da operadora casa com o plano de qualquer catálogo (id ou nome)", () => {
    const amil = rule({ effect: "primeira" });
    expect(resolverRegraAdiantamento([amil], { carrierId: "catalog:g-amil", planId: "g-500", carrierName: "AMIL", planName: "Amil 500" }, null)?.id).toBe(amil.id);
    expect(resolverRegraAdiantamento([amil], { carrierId: null, planId: null, carrierName: "amil", planName: null }, null)?.id).toBe(amil.id);
    expect(resolverRegraAdiantamento([amil], { carrierId: "catalog:p-sul", planId: "p-top", carrierName: "SulAmérica", planName: "Top" }, null)).toBeNull();
  });

  it("regra do plano casa pelo id ou pelo nome; outro plano cai na regra da operadora", () => {
    const operadora = rule({ carrierId: "catalog:g-amil", effect: "total" });
    const plano = rule({ carrierId: "catalog:g-amil", planId: "g-500", planName: "Amil 500", effect: "nenhum" });
    expect(resolverRegraAdiantamento([operadora, plano], { carrierId: "old-amil", planId: "old-500", carrierName: "Amil", planName: "AMIL 500" }, null)?.id).toBe(plano.id);
    expect(resolverRegraAdiantamento([operadora, plano], { carrierId: "old-amil", planId: "old-400", carrierName: "Amil", planName: "Amil 400" }, null)?.id).toBe(operadora.id);
  });

  it("regra salva antes (sem carrierSource) é lida igual e continua valendo", () => {
    const antiga = { id: "00000000-0000-4000-8000-0000000000aa", carrierId: "old-amil", carrierName: "Amil", planId: null, planName: null, audience: "externo", effect: "primeira", updatedAt: "2026-11-30T10:00:00.000Z", updatedBy: null };
    const [lida] = parseAdvanceRules(JSON.stringify([antiga]));
    expect(lida).toEqual(antiga);
    expect(resolverRegraAdiantamento([lida!], { carrierId: "catalog:p-amil", planId: "p-1", carrierName: "Amil", planName: "Qualquer" }, "externo")?.id).toBe(antiga.id);
  });

  it("venda sem operadora identificável: nenhuma regra (livre)", () => {
    expect(resolverRegraAdiantamento([rule({})], { carrierId: null, planId: null, carrierName: null, planName: null }, null)).toBeNull();
    expect(resolverRegraAdiantamento([rule({})], { carrierId: null, planId: null, carrierName: "  ", planName: null }, null)).toBeNull();
  });
});
