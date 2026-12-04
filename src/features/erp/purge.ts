import "server-only";

import { and, count, eq, inArray, or, sql } from "drizzle-orm";
import { z } from "zod";

import { schema } from "@/shared/db";
import type { TenantContext } from "@/shared/auth/types";

import { auditActor, auditErp, type ErpTransaction } from "./access";
import { ErpError } from "./contracts";

/**
 * Exclusão pelo diretor (04/12/2026): solicitações, lançamentos, parcelas de comissão e adiantamentos somem de vez,
 * com o que estiver ligado (baixas, compensações, itens de repasse e comprovantes do ERP). A auditoria (erp_events)
 * guarda o que foi apagado, por quem e quando. As travas do banco só cedem dentro desta transação (migração 0254).
 */
export function canPurgeErp(context: Pick<TenantContext, "role" | "jobTitle" | "viewAs">) {
  return context.role === "director" && context.jobTitle !== "plantao" && !context.viewAs;
}

export function assertCanPurge(context: Pick<TenantContext, "role" | "jobTitle" | "viewAs">) {
  if (!canPurgeErp(context)) throw new ErpError("Só o diretor apaga itens do financeiro.");
}

/** Liga a exceção das travas só nesta transação. */
export async function openPurge(tx: ErpTransaction) {
  await tx.execute(sql`SELECT set_config('ancorahub.erp_purge', 'on', true)`);
}

/** Apaga documentos um a um num savepoint: um comprovante usado em outro lugar fica, sem derrubar a exclusão. */
async function dropDocuments(tx: ErpTransaction, tenantId: string, ids: readonly (string | null)[]) {
  for (const id of new Set(ids.filter((value): value is string => Boolean(value)))) {
    await tx.transaction(async (savepoint) => {
      await savepoint.delete(schema.erpDocuments).where(and(eq(schema.erpDocuments.tenantId, tenantId), eq(schema.erpDocuments.id, id)));
    }).catch(() => undefined);
  }
}

/** Apaga um lançamento e tudo o que depende dele. Repasse que fica sem nenhum item também sai. */
export async function purgeEntryInTransaction(tx: ErpTransaction, input: { tenantId: string; entryId: string; actor: TenantContext; reason: string }) {
  const { tenantId, entryId } = input;
  const [entry] = await tx.select().from(schema.erpFinancialEntries)
    .where(and(eq(schema.erpFinancialEntries.tenantId, tenantId), eq(schema.erpFinancialEntries.id, entryId))).limit(1);
  if (!entry) return false;
  const [recurring] = await tx.select({ id: schema.erpRecurringExpenses.id }).from(schema.erpRecurringExpenses)
    .where(eq(schema.erpRecurringExpenses.originEntryId, entryId)).limit(1);
  if (recurring) throw new ErpError("Este lançamento é a origem de uma despesa de todo mês. Pare a recorrência antes de apagar.");
  await auditErp(tx, { tenantId, actorId: auditActor(input.actor), action: "erp.finance.purged", entityType: "erp_financial_entry", entityId: entryId,
    metadata: { reason: input.reason, kind: entry.kind, reference: entry.reference, status: entry.status, amountCents: Number(entry.amountCents), beneficiaryId: entry.beneficiaryId, saleId: entry.saleId } });

  const payoutIds = (await tx.select({ id: schema.erpPayoutItems.payoutId }).from(schema.erpPayoutItems)
    .where(and(eq(schema.erpPayoutItems.tenantId, tenantId), eq(schema.erpPayoutItems.entryId, entryId)))).map((row) => row.id);
  const settlements = await tx.select({ id: schema.erpSettlements.id, evidence: schema.erpSettlements.evidenceDocumentId }).from(schema.erpSettlements)
    .where(and(eq(schema.erpSettlements.tenantId, tenantId), eq(schema.erpSettlements.entryId, entryId)));
  const documents: Array<string | null> = [entry.evidenceDocumentId, ...settlements.map((row) => row.evidence)];

  await tx.delete(schema.erpOffsets).where(and(eq(schema.erpOffsets.tenantId, tenantId), or(eq(schema.erpOffsets.advanceEntryId, entryId), eq(schema.erpOffsets.commissionEntryId, entryId))));
  await tx.delete(schema.erpSettlements).where(and(eq(schema.erpSettlements.tenantId, tenantId), eq(schema.erpSettlements.entryId, entryId)));
  await tx.delete(schema.erpPayoutItems).where(and(eq(schema.erpPayoutItems.tenantId, tenantId), eq(schema.erpPayoutItems.entryId, entryId)));
  for (const payoutId of new Set(payoutIds)) {
    const [left] = await tx.select({ value: count() }).from(schema.erpPayoutItems).where(and(eq(schema.erpPayoutItems.tenantId, tenantId), eq(schema.erpPayoutItems.payoutId, payoutId)));
    if (Number(left?.value ?? 0) > 0) continue;
    const payoutSettlements = await tx.select({ evidence: schema.erpSettlements.evidenceDocumentId }).from(schema.erpSettlements)
      .where(and(eq(schema.erpSettlements.tenantId, tenantId), eq(schema.erpSettlements.payoutId, payoutId)));
    const [payout] = await tx.select({ evidence: schema.erpPayouts.evidenceDocumentId }).from(schema.erpPayouts)
      .where(and(eq(schema.erpPayouts.tenantId, tenantId), eq(schema.erpPayouts.id, payoutId))).limit(1);
    const payoutDocs = await tx.select({ id: schema.erpDocuments.id }).from(schema.erpDocuments)
      .where(and(eq(schema.erpDocuments.tenantId, tenantId), eq(schema.erpDocuments.payoutId, payoutId)));
    documents.push(...payoutSettlements.map((row) => row.evidence), payout?.evidence ?? null, ...payoutDocs.map((row) => row.id));
    await tx.delete(schema.erpSettlements).where(and(eq(schema.erpSettlements.tenantId, tenantId), eq(schema.erpSettlements.payoutId, payoutId)));
    await tx.update(schema.erpPayouts).set({ evidenceDocumentId: null }).where(and(eq(schema.erpPayouts.tenantId, tenantId), eq(schema.erpPayouts.id, payoutId)));
    await tx.delete(schema.erpPayouts).where(and(eq(schema.erpPayouts.tenantId, tenantId), eq(schema.erpPayouts.id, payoutId)));
  }
  await tx.delete(schema.erpRecurringExpenseRuns).where(eq(schema.erpRecurringExpenseRuns.entryId, entryId));
  await tx.update(schema.erpFinancialEntries).set({ evidenceDocumentId: null }).where(and(eq(schema.erpFinancialEntries.tenantId, tenantId), eq(schema.erpFinancialEntries.id, entryId)));
  const entryDocs = await tx.select({ id: schema.erpDocuments.id }).from(schema.erpDocuments)
    .where(and(eq(schema.erpDocuments.tenantId, tenantId), eq(schema.erpDocuments.financialEntryId, entryId)));
  await tx.update(schema.erpDocuments).set({ financialEntryId: null })
    .where(and(eq(schema.erpDocuments.tenantId, tenantId), inArray(schema.erpDocuments.id, entryDocs.length ? entryDocs.map((row) => row.id) : ["-"])));
  await tx.delete(schema.erpFinancialEntries).where(and(eq(schema.erpFinancialEntries.tenantId, tenantId), eq(schema.erpFinancialEntries.id, entryId)));
  await dropDocuments(tx, tenantId, [...documents, ...entryDocs.map((row) => row.id)]);
  return true;
}

/** Lançamentos e Adiantamentos: o diretor apaga o lançamento aberto no painel. */
export async function purgeFinancialEntry(raw: unknown) {
  const { financialTransaction } = await import("./finance");
  const { scopedFinancialEntry } = await import("./records");
  const input = z.object({ id: z.string().min(1).max(64), reason: z.string().trim().max(300).optional() }).parse(raw);
  return financialTransaction("erp_approve_finance", async (tx, auth) => {
    assertCanPurge(auth.context);
    await scopedFinancialEntry(tx, auth, input.id, true);
    await openPurge(tx);
    await purgeEntryInTransaction(tx, { tenantId: auth.context.tenantId, entryId: input.id, actor: auth.context, reason: input.reason || "Apagado pelo diretor" });
    return input.id;
  });
}

/** Comissões: o diretor apaga a parcela do cronograma e o lançamento dela, se houver. */
export async function purgeScheduleInstallment(raw: unknown) {
  const { financialTransaction } = await import("./finance");
  const input = z.object({ id: z.string().min(1).max(64) }).parse(raw);
  return financialTransaction("erp_approve_finance", async (tx, auth) => {
    assertCanPurge(auth.context);
    const tenantId = auth.context.tenantId;
    const [installment] = await tx.select({ id: schema.commissionSchedule.id, saleId: schema.commissionSchedule.saleId, monthNumber: schema.commissionSchedule.monthNumber, amount: schema.commissionSchedule.amount })
      .from(schema.commissionSchedule).where(and(eq(schema.commissionSchedule.tenantId, tenantId), eq(schema.commissionSchedule.id, input.id))).limit(1);
    if (!installment) throw new ErpError("Parcela não encontrada.");
    await openPurge(tx);
    const [entry] = await tx.select({ id: schema.erpFinancialEntries.id }).from(schema.erpFinancialEntries)
      .where(and(eq(schema.erpFinancialEntries.tenantId, tenantId), eq(schema.erpFinancialEntries.originCommissionId, installment.id))).limit(1);
    if (entry) await purgeEntryInTransaction(tx, { tenantId, entryId: entry.id, actor: auth.context, reason: "Parcela do cronograma apagada pelo diretor" });
    await auditErp(tx, { tenantId, actorId: auditActor(auth.context), action: "erp.commissions.installment_purged", entityType: "commission_schedule", entityId: installment.id,
      metadata: { saleId: installment.saleId, monthNumber: installment.monthNumber, amount: installment.amount } });
    await tx.delete(schema.commissionSchedule).where(and(eq(schema.commissionSchedule.tenantId, tenantId), eq(schema.commissionSchedule.id, installment.id)));
    return installment.id;
  });
}

/** Solicitações: o diretor apaga a solicitação, o histórico dela e o lançamento que ela gerou. A venda registrada fica. */
export async function purgeCommissionRequest(raw: unknown) {
  const { financialTransaction } = await import("./finance");
  const input = z.object({ id: z.string().min(1).max(64) }).parse(raw);
  return financialTransaction("erp_approve_finance", async (tx, auth) => {
    assertCanPurge(auth.context);
    const tenantId = auth.context.tenantId;
    const [request] = await tx.select({ id: schema.commissionRequests.id, kind: schema.commissionRequests.kind, status: schema.commissionRequests.status, clientName: schema.commissionRequests.clientName, brokerId: schema.commissionRequests.brokerId, amountCents: schema.commissionRequests.amountCents, saleId: schema.commissionRequests.saleId })
      .from(schema.commissionRequests).where(and(eq(schema.commissionRequests.tenantId, tenantId), eq(schema.commissionRequests.id, input.id))).limit(1);
    if (!request) throw new ErpError("Solicitação não encontrada.");
    await openPurge(tx);
    const entries = await tx.select({ id: schema.erpFinancialEntries.id }).from(schema.erpFinancialEntries)
      .where(and(eq(schema.erpFinancialEntries.tenantId, tenantId), eq(schema.erpFinancialEntries.requestId, request.id)));
    for (const entry of entries) await purgeEntryInTransaction(tx, { tenantId, entryId: entry.id, actor: auth.context, reason: "Solicitação apagada pelo diretor" });
    await auditErp(tx, { tenantId, actorId: auditActor(auth.context), action: "erp.requests.purged", entityType: "commission_request", entityId: request.id,
      metadata: { kind: request.kind, status: request.status, clientName: request.clientName, brokerId: request.brokerId, amountCents: Number(request.amountCents), saleId: request.saleId } });
    await tx.delete(schema.commissionRequests).where(and(eq(schema.commissionRequests.tenantId, tenantId), eq(schema.commissionRequests.id, request.id)));
    return request.id;
  });
}
