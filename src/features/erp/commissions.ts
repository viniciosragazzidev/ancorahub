import "server-only";
import { and, asc, count, desc, eq, ilike, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { getDatabase, schema } from "@/shared/db";
import { alias } from "drizzle-orm/pg-core";
import { auditErp, canSeeAgencyBooks, erpScopeSql, getErpEffectiveAccess, hasAgencyScope, requireErpAccess } from "./access";
import type { ErpAccess } from "./records";
import { ErpError, recordIdSchema } from "./contracts";
import { deterministicUuid, DIVERGENCE_LABELS, legacyDivergence, numericToCents, scheduleDueOn } from "./commission-core";
import { financialTransaction, likePattern, prepareFinancialEntryInTransaction } from "./finance";
import { canPurgeErp } from "./purge";
import { settledCents } from "./ledger";
import { PAGE_SIZE, pageSchema, periodSchema } from "./shared";

const filtersSchema = z.object({ competence: periodSchema.optional(), q: z.string().trim().max(100).optional().default(""), page: pageSchema });

/** Legacy schedule (previsto) side by side with the conferred ERP fact (conferido/pago). */
export async function getCommissionOverview(raw: unknown) {
  const filters = filtersSchema.parse(raw);
  const auth = await requireErpAccess("finance", "erp_view_finance"); const db = getDatabase();
  const scoped = and(eq(schema.commissionSchedule.tenantId, auth.context.tenantId), eq(schema.sales.tenantId, auth.context.tenantId),
    erpScopeSql(auth.scope, schema.leads.branchId, schema.sales.brokerId), filters.competence ? eq(schema.commissionSchedule.referenceMonth, filters.competence) : undefined);
  const pattern = likePattern(filters.q);
  const conditions = and(scoped, filters.q ? or(ilike(schema.leads.nome, pattern), ilike(schema.user.name, pattern)) : undefined);
  const base = db.select({ id: schema.commissionSchedule.id, saleId: schema.sales.id, monthNumber: schema.commissionSchedule.monthNumber, referenceMonth: schema.commissionSchedule.referenceMonth,
    percentage: schema.commissionSchedule.percentage, amount: schema.commissionSchedule.amount, legacyStatus: schema.commissionSchedule.status, clientName: schema.leads.nome,
    brokerId: schema.sales.brokerId, brokerName: schema.user.name, saleStatus: schema.sales.status })
    .from(schema.commissionSchedule).innerJoin(schema.sales, and(eq(schema.sales.id, schema.commissionSchedule.saleId), eq(schema.sales.tenantId, auth.context.tenantId)))
    .innerJoin(schema.leads, and(eq(schema.leads.id, schema.sales.leadId), eq(schema.leads.tenantId, auth.context.tenantId), isNull(schema.leads.deletedAt)))
    .leftJoin(schema.user, eq(schema.user.id, schema.sales.brokerId));
  // One extra row tells whether a next page exists; the 3-table count only runs when the first page is full or on later pages.
  const fetched = await base.where(conditions).orderBy(desc(schema.commissionSchedule.referenceMonth), asc(schema.leads.nome), asc(schema.commissionSchedule.monthNumber), asc(schema.commissionSchedule.id))
    .limit(PAGE_SIZE + 1).offset((filters.page - 1) * PAGE_SIZE);
  const rows = fetched.slice(0, PAGE_SIZE);
  const needsCount = filters.page > 1 || fetched.length > PAGE_SIZE;
  const countQuery = needsCount ? db.select({ value: count() }).from(schema.commissionSchedule)
    .innerJoin(schema.sales, and(eq(schema.sales.id, schema.commissionSchedule.saleId), eq(schema.sales.tenantId, auth.context.tenantId)))
    .innerJoin(schema.leads, and(eq(schema.leads.id, schema.sales.leadId), eq(schema.leads.tenantId, auth.context.tenantId), isNull(schema.leads.deletedAt)))
    .leftJoin(schema.user, eq(schema.user.id, schema.sales.brokerId)).where(conditions) : null;
  // Numbers of the month and scope (search does not change them): expected installments and how many reached the ERP.
  const conferred = sql`EXISTS (SELECT 1 FROM erp_financial_entries e WHERE e.tenant_id = ${auth.context.tenantId} AND e.origin_commission_id = ${schema.commissionSchedule.id} AND e.status IN ('submitted', 'approved'))`;
  // 04/12/2026: comissão que saiu pela solicitação do corretor (SOL-) não volta a pagar pelo cronograma.
  const byRequest = sql`EXISTS (SELECT 1 FROM erp_financial_entries e WHERE e.tenant_id = ${auth.context.tenantId} AND e.sale_id = ${schema.sales.id} AND e.kind = 'broker_commission' AND e.origin_commission_id IS NULL AND e.reference LIKE 'SOL-%' AND e.status <> 'rejected')`;
  const summaryQuery = db.select({
    installments: sql<number>`count(*)::int`.mapWith(Number),
    expectedCents: sql<number>`coalesce(sum(round(${schema.commissionSchedule.amount} * 100)), 0)::bigint`.mapWith(Number),
    conferred: sql<number>`count(*) FILTER (WHERE ${conferred})::int`.mapWith(Number),
    pendingLegacy: sql<number>`count(*) FILTER (WHERE ${schema.commissionSchedule.status} = 'pending' AND ${schema.sales.status} = 'active' AND NOT ${conferred} AND NOT ${byRequest})::int`.mapWith(Number),
  }).from(schema.commissionSchedule)
    .innerJoin(schema.sales, and(eq(schema.sales.id, schema.commissionSchedule.saleId), eq(schema.sales.tenantId, auth.context.tenantId)))
    .innerJoin(schema.leads, and(eq(schema.leads.id, schema.sales.leadId), eq(schema.leads.tenantId, auth.context.tenantId), isNull(schema.leads.deletedAt))).where(scoped);
  const ids = rows.map((row) => row.id);
  const saleIds = [...new Set(rows.map((row) => row.saleId))];
  const [counted, entries, [summary], requestEntries] = await Promise.all([
    countQuery ?? Promise.resolve(null),
    ids.length ? db.select().from(schema.erpFinancialEntries)
      .where(and(eq(schema.erpFinancialEntries.tenantId, auth.context.tenantId), inArray(schema.erpFinancialEntries.originCommissionId, ids))) : Promise.resolve([]),
    summaryQuery,
    saleIds.length ? db.select({ saleId: schema.erpFinancialEntries.saleId, reference: schema.erpFinancialEntries.reference, status: schema.erpFinancialEntries.status }).from(schema.erpFinancialEntries)
      .where(and(eq(schema.erpFinancialEntries.tenantId, auth.context.tenantId), inArray(schema.erpFinancialEntries.saleId, saleIds), eq(schema.erpFinancialEntries.kind, "broker_commission"),
        isNull(schema.erpFinancialEntries.originCommissionId), ilike(schema.erpFinancialEntries.reference, "SOL-%"), ne(schema.erpFinancialEntries.status, "rejected"))) : Promise.resolve([]),
  ]);
  const requestBySale = new Map(requestEntries.map((entry) => [entry.saleId, { reference: entry.reference, status: entry.status }]));
  const total = counted ? Number(counted[0]?.value ?? 0) : rows.length;
  const entryIds = entries.map((entry) => entry.id);
  const [movements, offsets] = entryIds.length ? await Promise.all([
    db.select().from(schema.erpSettlements).where(and(eq(schema.erpSettlements.tenantId, auth.context.tenantId), inArray(schema.erpSettlements.entryId, entryIds))),
    db.select().from(schema.erpOffsets).where(and(eq(schema.erpOffsets.tenantId, auth.context.tenantId), inArray(schema.erpOffsets.commissionEntryId, entryIds))),
  ]) : [[], []];
  const requests = await requestCommissions(auth, filters);
  const access = await getErpEffectiveAccess(auth.context);
  const agency = canSeeAgencyBooks(auth.context) && auth.scope.mode !== "owners";
  const canBring = agency && !auth.context.viewAs && access.capabilities.has("erp_prepare_finance");
  const canPurge = agency && access.capabilities.has("erp_approve_finance") && canPurgeErp(auth.context);
  await auditErp(db, { tenantId: auth.context.tenantId, actorId: auth.context.viewAs?.adminUserId ?? auth.context.userId, action: "erp.commissions.viewed", entityType: "erp_access", entityId: "commissions", metadata: { count: rows.length, page: filters.page } });
  const entryByCommission = new Map(entries.map((entry) => [entry.originCommissionId, entry]));
  return { filters, total, pageSize: PAGE_SIZE, agency, canBring, canPurge,
    summary: { installments: (summary?.installments ?? 0) + requests.length, expectedCents: (summary?.expectedCents ?? 0) + requests.reduce((sum, row) => sum + (row.outsideSchedule ? row.amountCents : 0), 0),
      conferred: (summary?.conferred ?? 0) + requests.length, pendingLegacy: summary?.pendingLegacy ?? 0 },
    requests,
    rows: rows.map((row) => {
    const entry = entryByCommission.get(row.id);
    const paid = entry ? settledCents(movements.filter((movement) => movement.entryId === entry.id)) : 0;
    const offset = entry ? settledCents(offsets.filter((item) => item.commissionEntryId === entry.id)) : 0;
    const expected = numericToCents(row.amount);
    const divergence = legacyDivergence(row.legacyStatus, entry ? { status: entry.status, amountCents: entry.amountCents, settledCents: paid + offset } : null);
    return { ...row, expectedCents: expected, paidByRequest: entry ? null : requestBySale.get(row.saleId) ?? null, entry: entry ? { id: entry.id, reference: entry.reference, status: entry.status, amountCents: entry.amountCents } : null,
      paidCents: paid, offsetCents: offset, divergence, divergenceLabel: divergence ? DIVERGENCE_LABELS[divergence] : null };
  }) };
}

/**
 * Comissões pedidas pelo corretor (04/12/2026): o lançamento SOL- nasce da solicitação, sem parcela do cronograma.
 * Antes não apareciam aqui e a tela dizia zero com comissão já lançada. Entram nos números do mês; o previsto só soma
 * as que não têm cronograma na venda, para não contar duas vezes.
 */
async function requestCommissions(auth: ErpAccess, filters: z.infer<typeof filtersSchema>) {
  const db = getDatabase(); const tenantId = auth.context.tenantId;
  const beneficiary = alias(schema.user, "request_commission_broker");
  const pattern = likePattern(filters.q);
  const rows = await db.select({
    id: schema.erpFinancialEntries.id, reference: schema.erpFinancialEntries.reference, description: schema.erpFinancialEntries.description,
    competence: schema.erpFinancialEntries.competence, status: schema.erpFinancialEntries.status, amountCents: schema.erpFinancialEntries.amountCents,
    brokerName: beneficiary.name,
    outsideSchedule: sql<boolean>`NOT EXISTS (SELECT 1 FROM commission_schedule c WHERE c.tenant_id = ${tenantId} AND c.sale_id = ${schema.erpFinancialEntries.saleId})`,
  }).from(schema.erpFinancialEntries).leftJoin(beneficiary, eq(beneficiary.id, schema.erpFinancialEntries.beneficiaryId))
    .where(and(eq(schema.erpFinancialEntries.tenantId, tenantId), eq(schema.erpFinancialEntries.kind, "broker_commission"), isNull(schema.erpFinancialEntries.originCommissionId),
      ilike(schema.erpFinancialEntries.reference, "SOL-%"), ne(schema.erpFinancialEntries.status, "rejected"),
      erpScopeSql(auth.scope, schema.erpFinancialEntries.branchId, schema.erpFinancialEntries.ownerId),
      hasAgencyScope(auth) ? undefined : eq(schema.erpFinancialEntries.beneficiaryId, auth.context.userId),
      filters.competence ? eq(schema.erpFinancialEntries.competence, filters.competence) : undefined,
      filters.q ? or(ilike(schema.erpFinancialEntries.description, pattern), ilike(beneficiary.name, pattern), ilike(schema.erpFinancialEntries.reference, pattern)) : undefined))
    .orderBy(desc(schema.erpFinancialEntries.competence), desc(schema.erpFinancialEntries.createdAt)).limit(200);
  const ids = rows.map((row) => row.id);
  const [movements, offsets] = ids.length ? await Promise.all([
    db.select().from(schema.erpSettlements).where(and(eq(schema.erpSettlements.tenantId, tenantId), inArray(schema.erpSettlements.entryId, ids))),
    db.select().from(schema.erpOffsets).where(and(eq(schema.erpOffsets.tenantId, tenantId), inArray(schema.erpOffsets.commissionEntryId, ids))),
  ]) : [[], []];
  return rows.map((row) => ({ ...row, amountCents: Number(row.amountCents), outsideSchedule: Boolean(row.outsideSchedule),
    paidCents: settledCents(movements.filter((movement) => movement.entryId === row.id)), offsetCents: settledCents(offsets.filter((item) => item.commissionEntryId === row.id)) }));
}

/** Brings a sale's pending legacy installments into the ERP as submitted entries (idempotent per installment). */
export async function bringScheduleToConference(raw: unknown) {
  const input = z.object({ saleId: recordIdSchema }).strict().parse(raw);
  return financialTransaction("erp_prepare_finance", async (tx, auth) => {
    if (!canSeeAgencyBooks(auth.context) || auth.scope.mode === "owners") throw new ErpError("A conferência do cronograma exige delegação financeira.");
    const [sale] = await tx.select({ id: schema.sales.id, brokerId: schema.sales.brokerId, status: schema.sales.status }).from(schema.sales)
      .innerJoin(schema.leads, and(eq(schema.leads.id, schema.sales.leadId), eq(schema.leads.tenantId, auth.context.tenantId), isNull(schema.leads.deletedAt)))
      .where(and(eq(schema.sales.id, input.saleId), eq(schema.sales.tenantId, auth.context.tenantId), erpScopeSql(auth.scope, schema.leads.branchId, schema.sales.brokerId))).limit(1);
    if (!sale || sale.status !== "active") throw new ErpError("Venda ativa não encontrada no seu escopo.");
    const installments = await tx.select().from(schema.commissionSchedule).where(and(eq(schema.commissionSchedule.tenantId, auth.context.tenantId), eq(schema.commissionSchedule.saleId, sale.id), eq(schema.commissionSchedule.status, "pending")))
      .orderBy(asc(schema.commissionSchedule.monthNumber)).for("update");
    let created = 0; let skipped = 0;
    for (const installment of installments) {
      const cents = numericToCents(installment.amount);
      if (cents <= 0) { skipped += 1; continue; }
      const [existing] = await tx.select({ id: schema.erpFinancialEntries.id }).from(schema.erpFinancialEntries).where(and(eq(schema.erpFinancialEntries.tenantId, auth.context.tenantId), eq(schema.erpFinancialEntries.originCommissionId, installment.id))).limit(1);
      if (existing) { skipped += 1; continue; }
      await prepareFinancialEntryInTransaction(tx, auth, { requestId: deterministicUuid(`erp:schedule:${auth.context.tenantId}:${installment.id}`), reference: `cronograma:${installment.id}`.slice(0, 100), kind: "broker_commission",
        saleId: sale.id, branchId: null, beneficiaryId: sale.brokerId, amountCents: cents, dueOn: scheduleDueOn(installment.dueDate, installment.referenceMonth), competence: installment.referenceMonth,
        description: `Parcela ${installment.monthNumber} do cronograma (${installment.percentage}%)`, evidenceDocumentId: null }, installment.id);
      created += 1;
    }
    await auditErp(tx, { tenantId: auth.context.tenantId, actorId: auth.context.userId, action: "erp.commissions.schedule_brought", entityType: "sale", entityId: sale.id, metadata: { created, skipped } });
    return { created, skipped };
  });
}

/** Legacy screens must not mark an installment paid/unpaid once the ERP controls it. */
let erpLedgerKnownReady = false;
/** True once migration 0230 created the ERP ledger. Before that no installment can be ERP-controlled, so legacy actions keep working. */
export async function isErpLedgerReady() {
  if (erpLedgerKnownReady) return true;
  const [row] = await getDatabase().execute(sql`SELECT to_regclass('public.erp_financial_entries') IS NOT NULL AS ready`);
  erpLedgerKnownReady = (row as { ready?: boolean } | undefined)?.ready === true;
  return erpLedgerKnownReady;
}

export async function isInstallmentControlledByErp(tenantId: string, scheduleId: string) {
  if (!(await isErpLedgerReady())) return false;
  const [row] = await getDatabase().select({ id: schema.erpFinancialEntries.id }).from(schema.erpFinancialEntries)
    .where(and(eq(schema.erpFinancialEntries.tenantId, tenantId), eq(schema.erpFinancialEntries.originCommissionId, scheduleId), inArray(schema.erpFinancialEntries.status, ["submitted", "approved"]))).limit(1);
  return !!row;
}
