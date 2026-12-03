import "server-only";
/**
 * Solicitação aprovada vira lançamento no livro do ERP (03/12/2026), pelo mesmo caminho do Financeiro:
 * prepara o lançamento (adiantamento ou comissão do corretor, ligado à venda) e anexa o comprovante como evidência.
 * A conferência do ERP (outra pessoa aprova, repasse, baixa) continua igual: nada é pulado e nada é pago duas vezes.
 * Idempotente: o id da solicitação é o `request_id` do lançamento (único por empresa), então repetir devolve o mesmo.
 */
import { and, eq, sql } from "drizzle-orm";

import { getDatabase, schema } from "@/shared/db";
import { downloadR2Object } from "@/shared/storage/r2-storage";

import { uploadErpEvidence } from "../documents";
import { activePayoutFor, financialTransaction, prepareFinancialEntryInTransaction } from "../finance";
import { KIND_LABEL, type RequestKind } from "./contracts";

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
  if (!row.saleId) return { entryId: null, error: "Sem venda registrada, o lançamento no ERP fica para depois." };
  if (!row.paymentDueDate) return { entryId: null, error: "Sem previsão de pagamento, o lançamento no ERP fica para depois." };
  if (!(row.amountCents > 0)) return { entryId: null, error: "Sem valor, o lançamento no ERP fica para depois." };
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
    return { entryId: null, error: `Lançamento no ERP não criado: ${message(error, "tente de novo.")}` };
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
