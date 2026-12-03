import { describe, expect, it } from "vitest";

import type { AdvanceRule } from "@/features/erp/rules/advance-rules";

import { checkRequestRules, matchAdvanceRule, sameCarrierName, type CommissionRuleFact } from "./rules-check";

const rule = (over: Partial<AdvanceRule>): AdvanceRule => ({
  id: "00000000-0000-4000-8000-000000000001", carrierId: "c1", carrierName: "Bradesco Saúde", planId: null, planName: null,
  audience: "todos", effect: "total", updatedAt: "2026-11-30T10:00:00Z", updatedBy: null, ...over,
});
const commission: CommissionRuleFact = { id: "r1", name: "Bradesco escalonada", carrierName: "Bradesco Saúde", planName: null, appliesToAll: false, type: "escalonada", percentages: [100, 50] };
const data = { carrierName: "BRADESCO SAÚDE S.A. SPG", planName: "Efetivo III", monthlyValue: 1000, documentKind: "proposta" as const };

describe("conferência com as regras do comercial", () => {
  it("casa a operadora pelo nome sem as palavras comuns", () => {
    expect(sameCarrierName("Bradesco Saúde", "BRADESCO SAUDE S.A. SPG")).toBe(true);
    expect(sameCarrierName("SulAmérica", "Sul América Seguro Saúde")).toBe(true);
    expect(sameCarrierName("Amil", "Leve Saúde")).toBe(false);
    expect(sameCarrierName("Saúde", "Leve Saúde")).toBe(false);
  });

  it("interno ou externo vence a regra para todos; sem vínculo só vale a de todos", () => {
    const rules = [rule({}), rule({ id: "00000000-0000-4000-8000-000000000002", audience: "externo", effect: "nenhum" })];
    expect(matchAdvanceRule(rules, data.carrierName, data.planName, "externo")?.effect).toBe("nenhum");
    expect(matchAdvanceRule(rules, data.carrierName, data.planName, "interno")?.effect).toBe("total");
    expect(matchAdvanceRule(rules, data.carrierName, data.planName, null)?.effect).toBe("total");
  });

  it("adiantamento: limite pela comissão; regra 'nenhum' bloqueia", () => {
    const ok = checkRequestRules({ kind: "advance", data, bond: "interno", advanceRules: [rule({})], commissionRules: [commission] });
    expect(ok.verdict).toBe("pode");
    expect(ok.lines[0]!.text.replace(/\u00a0/g, " ")).toContain("R$ 1.500,00");
    const first = checkRequestRules({ kind: "advance", data, bond: "interno", advanceRules: [rule({ effect: "primeira" })], commissionRules: [commission] });
    expect(first.lines[0]!.text.replace(/\u00a0/g, " ")).toContain("R$ 1.000,00");
    const blocked = checkRequestRules({ kind: "advance", data, bond: "externo", advanceRules: [rule({ audience: "externo", effect: "nenhum" })], commissionRules: [commission] });
    expect(blocked.verdict).toBe("nao_pode");
  });

  it("comissão sem regra pede conferência; cotação e operadora não lida também", () => {
    expect(checkRequestRules({ kind: "commission", data, bond: null, advanceRules: [], commissionRules: [] }).verdict).toBe("atencao");
    expect(checkRequestRules({ kind: "commission", data, bond: null, advanceRules: [], commissionRules: [commission] }).verdict).toBe("pode");
    expect(checkRequestRules({ kind: "commission", data: { ...data, documentKind: "cotacao" }, bond: null, advanceRules: [], commissionRules: [commission] }).verdict).toBe("atencao");
    expect(checkRequestRules({ kind: "advance", data: { ...data, carrierName: null }, bond: null, advanceRules: [rule({})], commissionRules: [] }).verdict).toBe("atencao");
  });
});
