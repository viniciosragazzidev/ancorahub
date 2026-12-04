/**
 * Conferência obrigatória da Adm (03/12/2026, pedido do diretor): o Financeiro cria e aprova o lançamento sozinho,
 * a menos que uma destas regras bata. Quando bate, o Financeiro só envia para conferência e o servidor bloqueia a
 * aprovação direta. Cada regra junta condições com "e" (todas precisam bater); condição vazia não restringe.
 * Puro: serve à tela, ao servidor e aos testes.
 *
 * Valem hoje: valor acima de X, tipo, operadora, unidade, adiantamento fora da regra ou com exceção.
 * Estrutura pronta (sem tela ainda): corretor, solicitação sem venda ou sem lead, vencimento fora do prazo.
 */
import { z } from "zod";

import { sameCarrierName } from "../requests/rules-check";

export const REVIEW_KINDS = ["advance", "broker_commission"] as const;
export type ReviewKind = (typeof REVIEW_KINDS)[number];
export const REVIEW_KIND_LABELS: Record<ReviewKind, string> = { advance: "Adiantamento", broker_commission: "Comissão" };

export type ReviewConditions = {
  /** Valor acima deste, em centavos. */
  minAmountCents: number | null;
  /** Vazio: qualquer tipo. */
  kinds: ReviewKind[];
  carrierId: string | null;
  carrierName: string | null;
  branchId: string | null;
  branchName: string | null;
  /** Adiantamento fora da regra de adiantamento ou que passou por exceção. */
  advanceException: boolean;
  /** Estrutura pronta: corretor, sem venda ou lead, vencimento depois de N dias. */
  brokerId: string | null;
  brokerName: string | null;
  withoutSaleOrLead: boolean;
  dueAfterDays: number | null;
};

export type ReviewRule = {
  id: string;
  name: string;
  active: boolean;
  conditions: ReviewConditions;
  updatedAt: string;
  updatedBy: string | null;
};

/** O que o servidor sabe do lançamento na hora de aprovar. */
export type ReviewFacts = {
  amountCents: number;
  kind: ReviewKind;
  carrierName: string | null;
  branchId: string | null;
  advanceException: boolean;
  brokerId: string;
  hasSale: boolean;
  hasLead: boolean;
  /** Dias entre hoje e o vencimento (negativo: vencido). */
  dueInDays: number | null;
};

const EMPTY_CONDITIONS: ReviewConditions = {
  minAmountCents: null, kinds: [], carrierId: null, carrierName: null, branchId: null, branchName: null, advanceException: false,
  brokerId: null, brokerName: null, withoutSaleOrLead: false, dueAfterDays: null,
};

export const reviewRuleInputSchema = z.object({
  id: z.string().uuid().nullable(),
  name: z.string().trim().min(2, "Escreva o nome da regra.").max(60, "Nome muito longo."),
  active: z.boolean(),
  minAmountCents: z.number().int().positive("Informe um valor maior que zero.").nullable(),
  kinds: z.array(z.enum(REVIEW_KINDS)).max(2),
  carrierId: z.string().min(1).nullable(),
  branchId: z.string().min(1).nullable(),
  advanceException: z.boolean(),
}).superRefine((input, ctx) => {
  if (input.minAmountCents == null && !input.kinds.length && !input.carrierId && !input.branchId && !input.advanceException) {
    ctx.addIssue({ code: "custom", path: ["name"], message: "Escolha ao menos uma condição. Sem condição, a regra pegaria tudo." });
  }
});
export type ReviewRuleInput = z.infer<typeof reviewRuleInputSchema>;

const storedRule = z.object({
  id: z.string(),
  name: z.string(),
  active: z.boolean().catch(true),
  conditions: z.object({
    minAmountCents: z.number().nullable().catch(null),
    kinds: z.array(z.enum(REVIEW_KINDS)).catch([]),
    carrierId: z.string().nullable().catch(null),
    carrierName: z.string().nullable().catch(null),
    branchId: z.string().nullable().catch(null),
    branchName: z.string().nullable().catch(null),
    advanceException: z.boolean().catch(false),
    brokerId: z.string().nullable().catch(null),
    brokerName: z.string().nullable().catch(null),
    withoutSaleOrLead: z.boolean().catch(false),
    dueAfterDays: z.number().nullable().catch(null),
  }).partial().transform((value) => ({ ...EMPTY_CONDITIONS, ...value })),
  updatedAt: z.string().catch(""),
  updatedBy: z.string().nullable().catch(null),
});

export function parseReviewRules(value: string | null | undefined): ReviewRule[] {
  if (!value) return [];
  try {
    const parsed = z.array(z.unknown()).parse(JSON.parse(value));
    return parsed.flatMap((item) => {
      const rule = storedRule.safeParse(item);
      return rule.success ? [rule.data as ReviewRule] : [];
    });
  } catch {
    return [];
  }
}

export function upsertReviewRule(rules: readonly ReviewRule[], rule: ReviewRule): ReviewRule[] {
  const index = rules.findIndex((item) => item.id === rule.id);
  if (index < 0) return [...rules, rule];
  return rules.map((item, at) => (at === index ? rule : item));
}

/** Uma regra bate quando todas as condições preenchidas batem. Regra sem condição nunca bate. */
export function reviewRuleMatches(rule: ReviewRule, facts: ReviewFacts): boolean {
  if (!rule.active) return false;
  const c = rule.conditions;
  const checks: boolean[] = [];
  if (c.minAmountCents != null) checks.push(facts.amountCents > c.minAmountCents);
  if (c.kinds.length) checks.push(c.kinds.includes(facts.kind));
  if (c.carrierId || c.carrierName) checks.push(sameCarrierName(c.carrierName, facts.carrierName));
  if (c.branchId) checks.push(facts.branchId === c.branchId);
  if (c.advanceException) checks.push(facts.kind === "advance" && facts.advanceException);
  if (c.brokerId) checks.push(facts.brokerId === c.brokerId);
  if (c.withoutSaleOrLead) checks.push(!facts.hasSale || !facts.hasLead);
  if (c.dueAfterDays != null) checks.push(facts.dueInDays != null && facts.dueInDays > c.dueAfterDays);
  return checks.length > 0 && checks.every(Boolean);
}

/** A primeira regra ligada que bate (ordem da lista), ou nada. */
export function firstReviewRule(rules: readonly ReviewRule[], facts: ReviewFacts): ReviewRule | null {
  return rules.find((rule) => reviewRuleMatches(rule, facts)) ?? null;
}

function brl(cents: number) {
  return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/** "Acima de R$ 5.000,00 · Adiantamento · Bradesco" para a linha da gaveta e para o "!". */
export function describeReviewConditions(c: ReviewConditions): string {
  const parts: string[] = [];
  if (c.minAmountCents != null) parts.push(`Acima de ${brl(c.minAmountCents)}`);
  if (c.kinds.length) parts.push(c.kinds.map((kind) => REVIEW_KIND_LABELS[kind]).join(" ou "));
  if (c.carrierName) parts.push(c.carrierName);
  if (c.branchName) parts.push(`Unidade ${c.branchName}`);
  if (c.advanceException) parts.push("Adiantamento fora da regra ou com exceção");
  if (c.brokerName) parts.push(`Corretor ${c.brokerName}`);
  if (c.withoutSaleOrLead) parts.push("Sem venda ou sem lead");
  if (c.dueAfterDays != null) parts.push(`Vencimento depois de ${c.dueAfterDays} dias`);
  return parts.join(" · ");
}
