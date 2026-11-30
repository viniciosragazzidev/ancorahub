import "server-only";
/**
 * Regras de adiantamento no servidor: guarda as regras por empresa em system settings (sem tabela), lê a venda
 * (operadora, plano e parcelas de comissão) e o vínculo do corretor, e decide o limite. A coluna
 * `broker_profiles.vinculo` vem da migração 0247, que o deploy não roda: até o SQL rodar, o vínculo é null para todos
 * (só valem as regras "todos") e nada quebra.
 */
import { and, asc, eq, inArray, sql } from "drizzle-orm";

import { getSystemSetting, setSystemSetting } from "@/features/system-settings/queries";
import { getDatabase, schema } from "@/shared/db";

import { requireErpAccess, type ErpDatabase } from "../access";
import { numericToCents } from "../commission-core";
import {
  avaliarAdiantamento,
  descreverLimite,
  limiteAdiantamento,
  parseAdvanceRules,
  parseBond,
  resolverRegraAdiantamento,
  type AdvanceCheck,
  type AdvanceLimit,
  type AdvanceRule,
  type BrokerBond,
  type CommissionInstallment,
} from "./advance-rules";

/** Chave por empresa em system settings. */
export function advanceRulesKey(tenantId: string) {
  return `erp_rules_adiantamento:${tenantId}`;
}

export async function getAdvanceRules(tenantId: string): Promise<AdvanceRule[]> {
  return parseAdvanceRules(await getSystemSetting(advanceRulesKey(tenantId)).catch(() => null));
}

/** Quantas regras a empresa tem, para o botão "Regras" (quem vê o Financeiro). Falha vira 0. */
export async function countAdvanceRulesForViewer() {
  try {
    const auth = await requireErpAccess("finance", "erp_view_finance");
    return (await getAdvanceRules(auth.context.tenantId)).length;
  } catch {
    return 0;
  }
}

export async function saveAdvanceRules(tenantId: string, rules: readonly AdvanceRule[]) {
  await setSystemSetting(advanceRulesKey(tenantId), JSON.stringify(rules));
}

let bondColumnReady = false;
/** A coluna `broker_profiles.vinculo` existe? Consulta segura dentro de qualquer transação; guarda só o "sim". */
export async function isBrokerBondReady(db: ErpDatabase = getDatabase()) {
  if (bondColumnReady) return true;
  try {
    const rows = await db.execute(sql`SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'broker_profiles' AND column_name = 'vinculo') AS ready`);
    const first = (Array.isArray(rows) ? rows[0] : (rows as { rows?: unknown[] }).rows?.[0]) as { ready?: boolean } | undefined;
    bondColumnReady = first?.ready === true;
  } catch {
    bondColumnReady = false;
  }
  return bondColumnReady;
}

/** Só para testes: volta a perguntar ao banco se a coluna existe. */
export function resetBrokerBondCacheForTests() {
  bondColumnReady = false;
}

function firstRow<T>(rows: unknown): T | undefined {
  return (Array.isArray(rows) ? rows[0] : (rows as { rows?: unknown[] }).rows?.[0]) as T | undefined;
}

/** O vínculo do corretor na empresa, ou null (sem coluna ainda, sem perfil ou não definido). */
export async function getBrokerBond(db: ErpDatabase, tenantId: string, userId: string | null): Promise<BrokerBond | null> {
  if (!userId || !(await isBrokerBondReady(db))) return null;
  const row = firstRow<{ vinculo?: unknown }>(await db.execute(sql`SELECT vinculo FROM broker_profiles WHERE tenant_id = ${tenantId} AND user_id = ${userId} LIMIT 1`));
  return parseBond(row?.vinculo);
}

/** Grava o vínculo (null limpa). Exige a coluna: sem ela devolve false e nada muda. */
export async function setBrokerBond(tenantId: string, userId: string, bond: BrokerBond | null) {
  const db = getDatabase();
  if (!(await isBrokerBondReady(db))) return false;
  await db.execute(sql`UPDATE broker_profiles SET vinculo = ${bond}, updated_at = now() WHERE tenant_id = ${tenantId} AND user_id = ${userId}`);
  return true;
}

export type SaleAdvanceFacts = {
  saleId: string;
  brokerId: string | null;
  carrierId: string | null;
  carrierName: string | null;
  planId: string | null;
  planName: string | null;
  installments: CommissionInstallment[];
};

/** Operadora, plano e parcelas de comissão da venda (sem escopo: quem chama já conferiu a venda). */
export async function getSaleAdvanceFacts(db: ErpDatabase, tenantId: string, saleId: string): Promise<SaleAdvanceFacts | null> {
  const [sale] = await db.select({
    id: schema.sales.id,
    brokerId: schema.sales.brokerId,
    planId: schema.carrierPlans.id,
    planName: schema.carrierPlans.name,
    carrierId: schema.carriers.id,
    carrierName: schema.carriers.name,
  }).from(schema.sales)
    .leftJoin(schema.carrierPlans, and(eq(schema.carrierPlans.id, schema.sales.carrierPlanId), eq(schema.carrierPlans.tenantId, tenantId)))
    .leftJoin(schema.carriers, and(eq(schema.carriers.id, schema.carrierPlans.carrierId), eq(schema.carriers.tenantId, tenantId)))
    .where(and(eq(schema.sales.id, saleId), eq(schema.sales.tenantId, tenantId))).limit(1);
  if (!sale) return null;
  const schedule = await db.select({ monthNumber: schema.commissionSchedule.monthNumber, amount: schema.commissionSchedule.amount })
    .from(schema.commissionSchedule)
    .where(and(eq(schema.commissionSchedule.tenantId, tenantId), eq(schema.commissionSchedule.saleId, saleId)))
    .orderBy(asc(schema.commissionSchedule.monthNumber));
  const installments: CommissionInstallment[] = [];
  for (const row of schedule) {
    try {
      installments.push({ monthNumber: row.monthNumber ?? 0, amountCents: numericToCents(row.amount) });
    } catch {
      // Parcela ilegível não entra na conta; o limite usa as que dá para ler.
    }
  }
  return { saleId: sale.id, brokerId: sale.brokerId, carrierId: sale.carrierId, carrierName: sale.carrierName, planId: sale.planId, planName: sale.planName, installments };
}

export type AdvanceEvaluation = {
  rule: AdvanceRule | null;
  limit: AdvanceLimit;
  check: AdvanceCheck;
  bond: BrokerBond | null;
  description: string;
  sale: Pick<SaleAdvanceFacts, "carrierName" | "planName">;
};

/** Regra, limite e decisão para um adiantamento ligado à venda. O vínculo é o de quem recebe (ou o corretor da venda). */
export async function evaluateAdvanceForSale(db: ErpDatabase, tenantId: string, input: { saleId: string; beneficiaryId: string | null; amountCents: number | null }): Promise<AdvanceEvaluation | null> {
  const facts = await getSaleAdvanceFacts(db, tenantId, input.saleId);
  if (!facts) return null;
  const [rules, bond] = await Promise.all([
    getAdvanceRules(tenantId),
    getBrokerBond(db, tenantId, input.beneficiaryId ?? facts.brokerId),
  ]);
  const rule = resolverRegraAdiantamento(rules, { carrierId: facts.carrierId, planId: facts.planId }, bond);
  const limit = limiteAdiantamento(rule, facts.installments);
  return { rule, limit, check: avaliarAdiantamento(limit, input.amountCents), bond, description: descreverLimite(rule, limit), sale: { carrierName: facts.carrierName, planName: facts.planName } };
}

/** Operadoras ativas e seus planos ativos, para o formulário da regra. */
export async function getCarrierCatalog(tenantId: string) {
  const db = getDatabase();
  const [carriers, plans] = await Promise.all([
    db.select({ id: schema.carriers.id, name: schema.carriers.name, status: schema.carriers.status }).from(schema.carriers)
      .where(eq(schema.carriers.tenantId, tenantId)).orderBy(asc(schema.carriers.name)),
    db.select({ id: schema.carrierPlans.id, name: schema.carrierPlans.name, carrierId: schema.carrierPlans.carrierId, active: schema.carrierPlans.active }).from(schema.carrierPlans)
      .where(eq(schema.carrierPlans.tenantId, tenantId)).orderBy(asc(schema.carrierPlans.name)),
  ]);
  return carriers
    .filter((carrier) => carrier.status !== "inactive")
    .map((carrier) => ({
      id: carrier.id,
      name: carrier.name,
      plans: plans.filter((plan) => plan.carrierId === carrier.id && plan.active !== false).map((plan) => ({ id: plan.id, name: plan.name })),
    }));
}

/** Exceções gravadas para estes lançamentos: id → motivo. */
export async function getAdvanceExceptions(db: ErpDatabase, tenantId: string, entryIds: readonly string[]) {
  if (!entryIds.length) return new Map<string, string>();
  const rows = await db.select({ entityId: schema.erpEvents.entityId, metadata: schema.erpEvents.metadata }).from(schema.erpEvents)
    .where(and(eq(schema.erpEvents.tenantId, tenantId), eq(schema.erpEvents.action, ADVANCE_EXCEPTION_ACTION), inArray(schema.erpEvents.entityId, [...entryIds])));
  const map = new Map<string, string>();
  for (const row of rows) {
    const reason = (row.metadata as { reason?: unknown } | null)?.reason;
    map.set(row.entityId, typeof reason === "string" ? reason : "Exceção à regra");
  }
  return map;
}

export const ADVANCE_EXCEPTION_ACTION = "erp.finance.advance_rule_exception";

