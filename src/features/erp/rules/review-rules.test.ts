import { describe, expect, it } from "vitest";

import { canActAlone } from "../contracts";
import { describeReviewConditions, firstReviewRule, parseReviewRules, reviewRuleInputSchema, reviewRuleMatches, type ReviewFacts, type ReviewRule } from "./review-rules";

const facts = (over: Partial<ReviewFacts> = {}): ReviewFacts => ({
  amountCents: 300_000, kind: "advance", carrierName: "BRADESCO SAUDE S.A.", branchId: "b1", advanceException: false,
  brokerId: "u1", hasSale: true, hasLead: true, dueInDays: 5, ...over,
});

const rule = (conditions: Partial<ReviewRule["conditions"]>, over: Partial<ReviewRule> = {}): ReviewRule => ({
  id: "r1", name: "Regra", active: true, updatedAt: "", updatedBy: null,
  conditions: { minAmountCents: null, kinds: [], carrierId: null, carrierName: null, branchId: null, branchName: null, advanceException: false, brokerId: null, brokerName: null, withoutSaleOrLead: false, dueAfterDays: null, ...conditions },
  ...over,
});

describe("conferência obrigatória da Adm", () => {
  it("valor acima de X, tipo, operadora, unidade e exceção: todas as condições precisam bater", () => {
    expect(reviewRuleMatches(rule({ minAmountCents: 500_000 }), facts())).toBe(false);
    expect(reviewRuleMatches(rule({ minAmountCents: 200_000 }), facts())).toBe(true);
    expect(reviewRuleMatches(rule({ minAmountCents: 200_000, kinds: ["broker_commission"] }), facts())).toBe(false);
    expect(reviewRuleMatches(rule({ carrierId: "c1", carrierName: "Bradesco Saúde" }), facts())).toBe(true);
    expect(reviewRuleMatches(rule({ carrierId: "c2", carrierName: "Amil" }), facts())).toBe(false);
    expect(reviewRuleMatches(rule({ branchId: "b2" }), facts())).toBe(false);
    expect(reviewRuleMatches(rule({ advanceException: true }), facts())).toBe(false);
    expect(reviewRuleMatches(rule({ advanceException: true }), facts({ advanceException: true }))).toBe(true);
    expect(reviewRuleMatches(rule({ advanceException: true }), facts({ kind: "broker_commission", advanceException: true }))).toBe(false);
  });

  it("regra desligada ou sem condição nunca bate", () => {
    expect(reviewRuleMatches(rule({ minAmountCents: 1 }, { active: false }), facts())).toBe(false);
    expect(reviewRuleMatches(rule({}), facts())).toBe(false);
    expect(reviewRuleInputSchema.safeParse({ id: null, name: "Tudo", active: true, minAmountCents: null, kinds: [], carrierId: null, branchId: null, advanceException: false }).success).toBe(false);
  });

  it("estrutura pronta: corretor, sem venda ou lead e vencimento", () => {
    expect(reviewRuleMatches(rule({ brokerId: "u1" }), facts())).toBe(true);
    expect(reviewRuleMatches(rule({ withoutSaleOrLead: true }), facts({ hasLead: false }))).toBe(true);
    expect(reviewRuleMatches(rule({ dueAfterDays: 30 }), facts({ dueInDays: 45 }))).toBe(true);
  });

  it("a primeira regra que bate é a dita no aviso", () => {
    const list = [rule({ minAmountCents: 900_000 }, { id: "a", name: "Acima de 9 mil" }), rule({ kinds: ["advance"] }, { id: "b", name: "Todo adiantamento" })];
    expect(firstReviewRule(list, facts())?.name).toBe("Todo adiantamento");
    expect(describeReviewConditions(list[0]!.conditions)).toMatch(/^Acima de R\$\s?9\.000,00$/);
  });

  it("lista guardada estragada não quebra; campos novos ganham padrão", () => {
    expect(parseReviewRules("{")).toEqual([]);
    expect(parseReviewRules(JSON.stringify([{ id: "x", name: "Velha", conditions: { minAmountCents: 100 } }]))[0]!.conditions.kinds).toEqual([]);
  });

  it("aprova sozinho: Financeiro, Gerente Financeiro e diretor; Plantão, suporte e gestor não", () => {
    expect(canActAlone({ role: "manager", jobTitle: "finance" })).toBe(true);
    expect(canActAlone({ role: "director", jobTitle: "finance_manager" })).toBe(true);
    expect(canActAlone({ role: "director", jobTitle: "director" })).toBe(true);
    expect(canActAlone({ role: "director", jobTitle: "plantao" })).toBe(false);
    expect(canActAlone({ role: "director", jobTitle: "director", viewAs: { adminUserId: "x" } })).toBe(false);
    expect(canActAlone({ role: "manager", jobTitle: "manager" })).toBe(false);
  });
});

import { assertIndependentReview, commissionSourceConflict } from "../contracts";

describe("Financeiro libera sozinho (04/12/2026)", () => {
  it("duas pessoas só para quem não é do financeiro", () => {
    expect(() => assertIndependentReview("u1", "u1", { role: "manager", jobTitle: "finance" })).not.toThrow();
    expect(() => assertIndependentReview("u1", "u1", { role: "manager", jobTitle: "admin_manager" })).toThrow();
    expect(() => assertIndependentReview("u1", "u1")).toThrow();
  });

  it("a mesma venda não paga a comissão pela solicitação e pelo cronograma", () => {
    expect(commissionSourceConflict({ reference: "cronograma:1", fromSchedule: true }, [{ reference: "SOL-AB12CD34", fromSchedule: false }])).toMatch(/SOL-AB12CD34/);
    expect(commissionSourceConflict({ reference: "SOL-AB12CD34", fromSchedule: false }, [{ reference: "cronograma:1", fromSchedule: true }])).toMatch(/cronograma/);
    expect(commissionSourceConflict({ reference: "cronograma:2", fromSchedule: true }, [{ reference: "cronograma:1", fromSchedule: true }])).toBeNull();
  });
});
