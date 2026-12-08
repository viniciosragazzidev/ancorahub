/**
 * Regras de adiantamento (30/11/2026, "Regras" no Comercial). Puro, sem I/O, serve servidor e tela.
 *
 * Uma regra diz, para uma operadora inteira ou um plano dela, e para todos os corretores ou só internos ou só externos,
 * quanto da comissão da venda pode ser adiantado: tudo ("total"), só a 1ª parcela ("primeira") ou nada ("nenhum").
 * Precedência: plano vence operadora (2 pontos) e interno/externo vence "todos" (1 ponto); empate, a mais recente.
 * Sem regra aplicável o adiantamento fica livre, como antes das regras.
 *
 * Catálogo (30/11/2026): as operadoras e os planos vêm do mesmo catálogo do registro de venda (antigo `carriers` +
 * global liberado + privado da empresa, juntos pelo nome; `loadSaleCatalog`). Por isso a regra casa com a venda pelo
 * id OU pelo nome normalizado da operadora e do plano: a venda pode ter o plano no catálogo antigo, no novo ou só o
 * nome nas notas. Regras salvas antes (só id do catálogo antigo e nome) continuam valendo sem conversão.
 */
import { z } from "zod";

import type { SaleCatalog } from "@/features/post-sale/conversation-sale-core";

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
  /** De onde veio a operadora escolhida: catálogo antigo ou novo (global/privado). Regras antigas não têm. */
  carrierSource: z.enum(["legacy", "catalog"]).optional(),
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

/** Nome comparável: sem acento, minúsculo, só letras e números ("Amil  Saúde!" = "amil saude"). */
export function normalizarNome(text: string | null | undefined) {
  return (text ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

const mesmoNome = (a: string | null | undefined, b: string | null | undefined) => {
  const left = normalizarNome(a);
  return left.length > 0 && left === normalizarNome(b);
};

/** A operadora e o plano da venda, pelo id (de qualquer catálogo) e pelo nome. */
export type SaleAdvanceTarget = { carrierId: string | null; planId: string | null; carrierName?: string | null; planName?: string | null };

/** De onde a operadora da venda foi identificada (para a tela dizer). */
export type SaleCarrierSource = "venda" | "lead" | "notas";
export type SaleCarrierLookup = { carrierId: string | null; planId: string | null; carrierName: string | null; planName: string | null; source: SaleCarrierSource | null };
type CatalogPick = { carrierId: string | null; carrierName: string | null; planId: string | null; planName: string | null };

/**
 * "Registrada pela conversa... Operadora: Amil, plano Amil 400." (notas da venda, post-sale/actions.ts): o único lugar
 * onde fica a operadora escolhida quando ela não está em nenhum catálogo ligado à venda.
 */
export function lerOperadoraDasNotas(notes: string | null | undefined): { carrierName: string; planName: string | null } | null {
  const match = /Operadora:\s*([^,.\n]+?)(?:,\s*plano\s+([^.\n]+?))?\.(?:\s|$)/i.exec(notes ?? "");
  const carrierName = match?.[1]?.trim();
  if (!carrierName) return null;
  return { carrierName, planName: match?.[2]?.trim() || null };
}

/**
 * A operadora e o plano da venda, na ordem em que a venda os guarda (30/11/2026):
 * 1) `sales.carrier_plan_id` (catálogo antigo, a FK que liga as comissões);
 * 2) `leads.plan_id` (plano escolhido em qualquer catálogo no registro: privado, global ou antigo);
 * 3) o nome da operadora nas notas da venda.
 * Nada disso: sem operadora identificável (as regras não se aplicam e o valor fica livre).
 */
export function identificarOperadoraDaVenda(input: { venda: CatalogPick | null; planoDoLead: CatalogPick | null; notas: string | null }): SaleCarrierLookup {
  const usable = (pick: CatalogPick | null) => Boolean(pick && (pick.carrierId || pick.carrierName));
  if (usable(input.venda)) return { ...input.venda!, source: "venda" };
  if (usable(input.planoDoLead)) return { ...input.planoDoLead!, source: "lead" };
  const fromNotes = lerOperadoraDasNotas(input.notas);
  if (fromNotes) return { carrierId: null, carrierName: fromNotes.carrierName, planId: null, planName: fromNotes.planName, source: "notas" };
  return { carrierId: null, carrierName: null, planId: null, planName: null, source: null };
}

/** A venda tem operadora para casar com as regras? */
export function vendaTemOperadora(sale: SaleAdvanceTarget) {
  return Boolean(sale.carrierId || normalizarNome(sale.carrierName));
}

/** A regra que vale para a venda e o vínculo do corretor, ou null (livre). Sem vínculo, só pegam regras "todos". */
export function resolverRegraAdiantamento(rules: readonly AdvanceRule[], sale: SaleAdvanceTarget, bond: BrokerBond | null): AdvanceRule | null {
  if (!vendaTemOperadora(sale)) return null;
  let best: { rule: AdvanceRule; score: number } | null = null;
  for (const rule of rules) {
    const sameCarrier = (sale.carrierId !== null && rule.carrierId === sale.carrierId) || mesmoNome(rule.carrierName, sale.carrierName);
    if (!sameCarrier) continue;
    if (rule.planId !== null && rule.planId !== sale.planId && !mesmoNome(rule.planName, sale.planName)) continue;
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

export type RuleCatalogCarrier = { id: string; name: string; source: "legacy" | "catalog"; plans: Array<{ id: string; name: string }> };

/**
 * As operadoras e os planos que as regras oferecem: o catálogo do registro de venda (antigo + global liberado +
 * privado, juntos pelo nome em `mergeSaleCatalog`). Operadora só do catálogo novo vem com id `catalog:<id>`.
 */
export function catalogoDasRegras(catalog: SaleCatalog, privateCarriers: ReadonlyArray<{ id: string; name: string; plans?: ReadonlyArray<{ id: string; name: string }> }> = []): RuleCatalogCarrier[] {
  const carriers: RuleCatalogCarrier[] = catalog.carriers.map((carrier) => ({
    id: carrier.id,
    name: carrier.name,
    source: carrier.legacyId ? "legacy" : "catalog",
    plans: carrier.plans.map((plan) => ({ id: plan.id, name: plan.name })),
  }));
  // Operadora privada sem plano ativo (planos importados ficam em rascunho até a Revisão) não vem do catálogo da venda,
  // mas a regra "operadora inteira" vale para ela: entra sem planos, pelo nome, sem repetir.
  // Desde 08/12/2026 os planos em rascunho (cadastrados sozinhos pelas importações) também entram, só nas regras.
  for (const carrier of privateCarriers) {
    const key = normalizarNome(carrier.name);
    if (!key) continue;
    let target = carriers.find((item) => normalizarNome(item.name) === key);
    if (!target) {
      target = { id: `catalog:${carrier.id}`, name: carrier.name.trim(), source: "catalog", plans: [] };
      carriers.push(target);
    }
    for (const plan of carrier.plans ?? []) {
      const planKey = normalizarNome(plan.name);
      if (!planKey || target.plans.some((item) => item.id === plan.id || normalizarNome(item.name) === planKey)) continue;
      target.plans.push({ id: plan.id, name: plan.name.trim() });
    }
    target.plans.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  }
  return carriers.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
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
