import "server-only";
/**
 * Solicitação aprovada vira lançamento no livro do ERP (03/12/2026), pelo mesmo caminho do Financeiro:
 * prepara o lançamento (adiantamento ou comissão do corretor, ligado à venda) e anexa o comprovante como evidência.
 * A conferência do ERP (outra pessoa aprova, repasse, baixa) continua igual: nada é pulado e nada é pago duas vezes.
 * Idempotente: o id da solicitação é o `request_id` do lançamento (único por empresa), então repetir devolve o mesmo.
 */
import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";

import { getDatabase, schema } from "@/shared/db";
import { downloadR2Object } from "@/shared/storage/r2-storage";

import { confirmedSettledSql, notInOpenPayoutSql } from "../balances";
import { uploadErpEvidence } from "../documents";
import { activePayoutFor, financialTransaction, prepareFinancialEntryInTransaction } from "../finance";
import { KIND_LABEL, type RequestKind } from "./contracts";
import { notifyRequest } from "./notify";

const EVIDENCE_MAX_BYTES = 5 * 1024 * 1024;

export type RequestEntryRow = {
  id: string;
  tenantId: string;
  kind: RequestKind;
  saleId: string | null;
  brokerId: string;
  clientName: string;
  amountCents: number;
  paymentDueDate: string | null;
  proofKey: string | null;
  proofName: string | null;
};

export type RequestEntryStatus = { entryId: string; status: string; hasEvidence: boolean; payoutId: string | null } | null;

export function entryReference(requestId: string) {
  return `SOL-${requestId.slice(0, 8).toUpperCase()}`;
}

/** O lançamento do ERP desta solicitação, se já existe. */
export async function findRequestEntry(tenantId: string, requestId: string): Promise<RequestEntryStatus> {
  const db = getDatabase();
  const [entry] = await db.select({ id: schema.erpFinancialEntries.id, status: schema.erpFinancialEntries.status, evidence: schema.erpFinancialEntries.evidenceDocumentId })
    .from(schema.erpFinancialEntries)
    .where(and(eq(schema.erpFinancialEntries.tenantId, tenantId), eq(schema.erpFinancialEntries.requestId, requestId)))
    .limit(1);
  if (!entry) return null;
  return { entryId: entry.id, status: entry.status, hasEvidence: Boolean(entry.evidence), payoutId: await activePayoutFor(db, tenantId, entry.id) };
}

function message(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

/** Prepara o lançamento e anexa o comprovante. Nunca derruba a aprovação: devolve o erro para a tela mostrar. */
export async function prepareRequestEntry(row: RequestEntryRow): Promise<{ entryId: string | null; error: string | null }> {
  // Adiantamento entra sem venda (a regra da operadora só vale com a venda ligada); comissão precisa da venda (regra do ERP).
  if (!row.saleId && row.kind === "commission") return { entryId: null, error: "Comissão sem venda ligada: registre a venda para criar o lançamento." };
  if (!row.paymentDueDate) return { entryId: null, error: "Sem data prevista: defina a data para criar o lançamento." };
  if (!(row.amountCents > 0)) return { entryId: null, error: "Sem valor: confira o valor da solicitação." };
  let entryId: string;
  try {
    entryId = await financialTransaction("erp_prepare_finance", (tx, auth) => prepareFinancialEntryInTransaction(tx, auth, {
      requestId: row.id,
      reference: entryReference(row.id),
      kind: row.kind === "advance" ? "advance" : "broker_commission",
      saleId: row.saleId,
      branchId: null,
      beneficiaryId: row.brokerId,
      amountCents: row.amountCents,
      dueOn: row.paymentDueDate,
      competence: row.paymentDueDate!.slice(0, 7),
      description: `${KIND_LABEL[row.kind]} · ${row.clientName || "Cliente"} (solicitação)`.slice(0, 180),
      evidenceDocumentId: null,
    }));
  } catch (error) {
    console.error("[erp-requests] lançamento no ERP falhou", error);
    return { entryId: null, error: `Lançamento não criado: ${message(error, "tente de novo.")}` };
  }
  const evidenceError = await attachProof(row, entryId);
  return { entryId, error: evidenceError };
}

/** O comprovante do corretor vira a evidência do lançamento (só enquanto ele está aguardando conferência). */
async function attachProof(row: RequestEntryRow, entryId: string): Promise<string | null> {
  const current = await findRequestEntry(row.tenantId, row.id).catch(() => null);
  if (!current || current.hasEvidence || current.status !== "submitted") return null;
  if (!row.proofKey) return "Lançamento criado sem evidência: anexe o comprovante no ERP.";
  try {
    const blob = await downloadR2Object(row.proofKey);
    if (blob.size > EVIDENCE_MAX_BYTES) return "Lançamento criado, mas o comprovante passa de 5 MB: anexe uma versão menor no ERP.";
    const file = new File([await blob.arrayBuffer()], row.proofName || "comprovante.pdf", { type: "application/pdf" });
    await uploadErpEvidence({ module: "finance", leadId: null, entryId, payoutId: null }, file);
    return null;
  } catch (error) {
    console.error("[erp-requests] evidência no ERP falhou", error);
    return `Lançamento criado sem evidência: ${message(error, "anexe o comprovante no ERP.")}`;
  }
}

/** Mudou a previsão: o lançamento ainda em conferência acompanha a data. Depois de aprovado no ERP, fica como está. */
export async function followDueDate(tenantId: string, requestId: string, dueOn: string) {
  await getDatabase().update(schema.erpFinancialEntries)
    .set({ dueOn, competence: dueOn.slice(0, 7), version: sql`${schema.erpFinancialEntries.version} + 1` })
    .where(and(eq(schema.erpFinancialEntries.tenantId, tenantId), eq(schema.erpFinancialEntries.requestId, requestId), eq(schema.erpFinancialEntries.status, "submitted")));
}

export type RequestEntryLink = { entryId: string; status: string; inPayout: boolean; settledCents: number; amountCents: number };

/** Lançamentos do ERP de várias solicitações, para a tela de Pagamentos mostrar onde cada uma está no ERP. */
export async function entriesForRequests(tenantId: string, requestIds: readonly string[]): Promise<Map<string, RequestEntryLink>> {
  const map = new Map<string, RequestEntryLink>();
  if (!requestIds.length) return map;
  const rows = await getDatabase()
    .select({
      requestId: schema.erpFinancialEntries.requestId,
      entryId: schema.erpFinancialEntries.id,
      status: schema.erpFinancialEntries.status,
      amountCents: schema.erpFinancialEntries.amountCents,
      settledCents: confirmedSettledSql(tenantId),
      inPayout: sql<boolean>`NOT ${notInOpenPayoutSql(tenantId)}`,
    })
    .from(schema.erpFinancialEntries)
    .where(and(eq(schema.erpFinancialEntries.tenantId, tenantId), inArray(schema.erpFinancialEntries.requestId, [...requestIds])));
  for (const row of rows) map.set(row.requestId, { entryId: row.entryId, status: row.status, inPayout: Boolean(row.inPayout), amountCents: Number(row.amountCents), settledCents: Number(row.settledCents) });
  return map;
}

/**
 * O ERP manda no pagamento (03/12/2026): lançamento quitado no ERP (baixa confirmada, inclusive pelo repasse) deixa a
 * solicitação "Paga" e avisa o corretor; estorno no ERP volta para "Aprovada". Roda ao abrir as telas; idempotente.
 */
export async function syncPaymentsFromErp(tenantId: string) {
  const db = getDatabase();
  const table = schema.commissionRequests;
  const rows = await db
    .select({
      id: table.id, status: table.status, kind: table.kind, clientName: table.clientName, brokerId: table.brokerId, supervisorId: table.supervisorId,
      branchId: table.branchId, leadId: table.leadId, paymentDueDate: table.paymentDueDate,
      entryId: schema.erpFinancialEntries.id, entryAmount: schema.erpFinancialEntries.amountCents, settled: confirmedSettledSql(tenantId),
    })
    .from(table)
    .innerJoin(schema.erpFinancialEntries, and(eq(schema.erpFinancialEntries.tenantId, table.tenantId), eq(schema.erpFinancialEntries.requestId, table.id)))
    .where(and(eq(table.tenantId, tenantId), inArray(table.status, ["approved", "paid"])));
  for (const row of rows) {
    const quitado = Number(row.settled) >= Number(row.entryAmount);
    if ((row.status === "approved") === !quitado) continue;
    const next = quitado ? "paid" : "approved";
    const [last] = await db.select({ reviewedBy: schema.erpSettlements.reviewedBy, createdBy: schema.erpSettlements.createdBy, occurredOn: schema.erpSettlements.occurredOn })
      .from(schema.erpSettlements)
      .where(and(eq(schema.erpSettlements.tenantId, tenantId), eq(schema.erpSettlements.entryId, row.entryId), eq(schema.erpSettlements.status, "confirmed")))
      .orderBy(desc(schema.erpSettlements.reviewedAt)).limit(1);
    const actorId = last?.reviewedBy ?? last?.createdBy;
    if (!actorId) continue;
    const changed = await db.transaction(async (tx) => {
      const updated = await tx.update(table)
        .set({ status: next, paidAt: quitado ? new Date(`${last!.occurredOn}T12:00:00Z`) : null, updatedAt: new Date(), version: sql`${table.version} + 1` })
        .where(and(eq(table.id, row.id), eq(table.status, row.status))).returning({ id: table.id });
      if (!updated.length) return false;
      await tx.insert(schema.commissionRequestEvents).values({
        id: randomUUID(), tenantId, requestId: row.id, actorId, stage: "finance", action: quitado ? "paid" : "payment_reversed",
        category: null, reason: quitado ? "Baixa confirmada no ERP" : "Baixa estornada no ERP", paymentDueDate: null,
      });
      return true;
    });
    if (changed && quitado) {
      await notifyRequest({ event: "paid", tenantId, requestId: row.id, status: "paid", kind: row.kind, clientName: row.clientName, brokerId: row.brokerId, supervisorId: row.supervisorId, branchId: row.branchId, leadId: row.leadId, paymentDueDate: row.paymentDueDate })
        .catch((error) => console.error("[erp-requests] aviso falhou", error));
    }
  }
}
