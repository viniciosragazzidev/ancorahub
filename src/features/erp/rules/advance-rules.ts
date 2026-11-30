/**
 * Regras de adiantamento (30/11/2026, "Regras" no Comercial). Puro, sem I/O, serve servidor e tela.
 *
 * Uma regra diz, para uma operadora inteira ou um plano dela, e para todos os corretores ou só internos ou só externos,
 * quanto da comissão da venda pode ser adiantado: tudo ("total"), só a 1ª parcela ("primeira") ou nada ("nenhum").
 * Precedência: plano vence operadora (2 pontos) e interno/externo vence "todos" (1 ponto); empate, a mais recente.
 * Sem regra aplicável o adiantamento fica livre, como antes das regras.
 */
import { z } from "zod";

export const ADVANCE_EFFECTS = ["total", "primeira", "nenhum"] as const;
export type AdvanceEffect = (typeof ADVANCE_EFFECTS)[number];
export const BROKER_BONDS = ["interno", "externo"] as const;
export type BrokerBond = (typeof BROKER_BONDS)[number];
export const RULE_AUDIENCES = ["todos", "interno", "externo"] as const;
export type RuleAudience = (typeof RULE_AUDIENCES)[number];
export const MAX_ADVANCE_RULES = 300;

export const EFFECT_LABELS: Record<AdvanceEffect, string> = { total: "Total", primeira: "Só a 1ª parcela", nenhum: "Sem adiantamento" };
export const EFFECT_HINTS: Record<AdvanceEffect, string> = {
  total: "Até a soma de todas as parcelas de comissão da venda.",
  primeira: "Até o valor da 1ª parcela de comissão da venda.",
  nenhum: "Não adianta nada para esta venda.",
};
export const AUDIENCE_LABELS: Record<RuleAudience, string> = { todos: "Todos os corretores", interno: "Internos", externo: "Externos" };
export const BOND_LABELS: Record<BrokerBond, string> = { interno: "Interno", externo: "Externo" };

const id = z.string().trim().min(1).max(120);
export const advanceRuleSchema = z.object({
  id: z.string().uuid(),
  carrierId: id,
  carrierName: z.string().trim().max(160).default(""),
  /** null: a operadora inteira. */
  planId: id.nullable(),
  planName: z.string().trim().max(200).nullable().default(null),
  audience: z.enum(RULE_AUDIENCES),
  effect: z.enum(ADVANCE_EFFECTS),
  updatedAt: z.string().min(1).max(40),
  updatedBy: z.string().max(120).nullable().default(null),
});
export type AdvanceRule = z.infer<typeof advanceRuleSchema>;

/** O que o diretor manda ao salvar uma regra (o servidor completa nomes, data e autor). */
export const advanceRuleInputSchema = z.object({
  id: z.string().uuid().nullable().optional(),
  carrierId: id,
  planId: id.nullable(),
  audience: z.enum(RULE_AUDIENCES),
  effect: z.enum(ADVANCE_EFFECTS),
}).strict();
export type AdvanceRuleInput = z.infer<typeof advanceRuleInputSchema>;

/** Lê o JSON guardado sem quebrar: entradas inválidas caem fora, repetidas (mesmo id) ficam só uma vez. */
export function parseAdvanceRules(value: string | null | undefined): AdvanceRule[] {
  if (!value) return [];
  let data: unknown;
  try {
    data = JSON.parse(value);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  const seen = new Set<string>();
  const rules: AdvanceRule[] = [];
  for (const item of data) {
    const parsed = advanceRuleSchema.safeParse(item);
    if (!parsed.success || seen.has(parsed.data.id)) continue;
    seen.add(parsed.data.id);
    rules.push(parsed.data);
    if (rules.length >= MAX_ADVANCE_RULES) break;
  }
  return rules;
}

/** Duas regras para o mesmo alvo (operadora/plano e público) não convivem: a nova substitui a antiga. */
export function sameTarget(a: Pick<AdvanceRule, "carrierId" | "planId" | "audience">, b: Pick<AdvanceRule, "carrierId" | "planId" | "audience">) {
  return a.carrierId === b.carrierId && (a.planId ?? null) === (b.planId ?? null) && a.audience === b.audience;
}

/** Junta a regra salva às outras: troca a de mesmo id ou de mesmo alvo, senão acrescenta. */
export function upsertAdvanceRule(rules: readonly AdvanceRule[], rule: AdvanceRule): AdvanceRule[] {
  const rest = rules.filter((item) => item.id !== rule.id && !sameTarget(item, rule));
  return [...rest, rule];
}

export type SaleAdvanceTarget = { carrierId: string | null; planId: string | null };

/** A regra que vale para a venda e o vínculo do corretor, ou null (livre). Sem vínculo, só pegam regras "todos". */
export function resolverRegraAdiantamento(rules: readonly AdvanceRule[], sale: SaleAdvanceTarget, bond: BrokerBond | null): AdvanceRule | null {
  if (!sale.carrierId) return null;
  let best: { rule: AdvanceRule; score: number } | null = null;
  for (const rule of rules) {
    if (rule.carrierId !== sale.carrierId) continue;
    if (rule.planId !== null && rule.planId !== sale.planId) continue;
    if (rule.audience !== "todos" && rule.audience !== bond) continue;
    const score = (rule.planId !== null ? 2 : 0) + (rule.audience !== "todos" ? 1 : 0);
    if (!best || score > best.score || (score === best.score && rule.updatedAt > best.rule.updatedAt)) best = { rule, score };
  }
  return best?.rule ?? null;
}

export type CommissionInstallment = { monthNumber: number; amountCents: number };
export type AdvanceLimit =
  | { kind: "livre" }
  | { kind: "nenhum" }
  | { kind: "limite"; cents: number; basis: "total" | "primeira" }
  /** A regra pede um limite e a venda não tem parcelas de comissão para calcular. */
  | { kind: "sem_parcelas"; basis: "total" | "primeira" };

/** Quanto pode ser adiantado pela regra, com as parcelas de comissão da venda. */
export function limiteAdiantamento(rule: AdvanceRule | null, installments: readonly CommissionInstallment[]): AdvanceLimit {
  if (!rule) return { kind: "livre" };
  if (rule.effect === "nenhum") return { kind: "nenhum" };
  const valid = installments.filter((item) => Number.isFinite(item.amountCents) && item.amountCents > 0);
  if (!valid.length) return { kind: "sem_parcelas", basis: rule.effect };
  if (rule.effect === "total") return { kind: "limite", cents: valid.reduce((sum, item) => sum + item.amountCents, 0), basis: "total" };
  const first = [...valid].sort((a, b) => a.monthNumber - b.monthNumber)[0]!;
  return { kind: "limite", cents: first.amountCents, basis: "primeira" };
}

export type AdvanceCheck =
  | { status: "livre" }
  | { status: "dentro"; limitCents: number }
  | { status: "bloqueado"; motivo: "nenhum" | "acima" | "sem_parcelas"; limitCents: number | null };

/** O valor pedido cabe na regra? `amountCents` null: ainda sem valor digitado (só mostra o limite). */
export function avaliarAdiantamento(limit: AdvanceLimit, amountCents: number | null): AdvanceCheck {
  if (limit.kind === "livre") return { status: "livre" };
  if (limit.kind === "nenhum") return { status: "bloqueado", motivo: "nenhum", limitCents: 0 };
  if (limit.kind === "sem_parcelas") return { status: "bloqueado", motivo: "sem_parcelas", limitCents: null };
  if (amountCents !== null && amountCents > limit.cents) return { status: "bloqueado", motivo: "acima", limitCents: limit.cents };
  return { status: "dentro", limitCents: limit.cents };
}

const money = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);

/** "Operadora A · Plano Essencial · externos" */
export function descreverAlvo(rule: Pick<AdvanceRule, "carrierName" | "planName" | "planId" | "audience">) {
  const plano = rule.planId ? rule.planName || "plano" : "todos os planos";
  const quem = rule.audience === "todos" ? "todos os corretores" : rule.audience === "interno" ? "internos" : "externos";
  return `${rule.carrierName || "Operadora"} · ${plano} · ${quem}`;
}

/** A linha que o formulário mostra: "Até R$ 480,00 · 1ª parcela · regra Operadora A · Plano Essencial · externos". */
export function descreverLimite(rule: AdvanceRule | null, limit: AdvanceLimit): string {
  if (!rule || limit.kind === "livre") return "Sem regra para esta venda: o valor é livre.";
  const regra = `regra ${descreverAlvo(rule)}`;
  if (limit.kind === "nenhum") return `Sem adiantamento · ${regra}`;
  const base = limit.basis === "total" ? "todas as parcelas" : "1ª parcela";
  if (limit.kind === "sem_parcelas") return `Limite pela ${base}, mas a venda não tem parcelas de comissão · ${regra}`;
  return `Até ${money(limit.cents)} · ${base} · ${regra}`;
}

/** O porquê do bloqueio, em uma frase, para o erro do servidor e a tela. */
export function motivoDoBloqueio(check: Extract<AdvanceCheck, { status: "bloqueado" }>): string {
  if (check.motivo === "nenhum") return "A regra desta venda não permite adiantamento.";
  if (check.motivo === "sem_parcelas") return "A venda não tem parcelas de comissão para calcular o limite da regra.";
  return `Acima do limite da regra (${money(check.limitCents ?? 0)}).`;
}

export const EXCEPTION_MIN = 5;
export const EXCEPTION_MAX = 300;
/** O motivo da exceção, limpo; null quando não veio ou é curto demais. */
export function normalizarExcecao(raw: unknown): string | null {
  const text = typeof raw === "string" ? raw.trim().replace(/\s+/g, " ") : "";
  if (text.length < EXCEPTION_MIN) return null;
  return text.slice(0, EXCEPTION_MAX);
}

/** Vínculo guardado no banco (texto livre na coluna) para o tipo: só "interno" ou "externo" valem. */
export function parseBond(raw: unknown): BrokerBond | null {
  return raw === "interno" || raw === "externo" ? raw : null;
}

/**
 * O que o servidor faz ao preparar um adiantamento ligado à venda: segue (sem exceção), segue com a exceção do diretor
 * (motivo gravado) ou recusa com a causa. Só bloqueio pede exceção; livre e dentro do limite seguem direto.
 */
export function decidirPreparoAdiantamento(input: { check: AdvanceCheck; director: boolean; exception: unknown }):
  | { ok: true; exception: string | null }
  | { ok: false; message: string } {
  if (input.check.status !== "bloqueado") return { ok: true, exception: null };
  const motivo = motivoDoBloqueio(input.check);
  if (!input.director) return { ok: false, message: `${motivo} Só o diretor libera uma exceção.` };
  const reason = normalizarExcecao(input.exception);
  if (!reason) return { ok: false, message: `${motivo} Escreva o motivo da exceção para liberar.` };
  return { ok: true, exception: reason };
}
