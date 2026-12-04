"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { erpAction, erpValidationMessage } from "./action-result";
import { ErpError, parseMoneyCents, type ErpActionResult } from "./contracts";
import {
  getFinancialEntry, markEntryPaid, prepareSettlement, prepareSettlementReversal, reviewFinancialEntry, reviewSettlement,
  searchFinanceBeneficiaries, searchFinanceSales,
} from "./finance";
import { prepareFinancialEntryWithRecurrence, startRecurringExpense, stopRecurringExpense } from "./recurring-expenses";
import { prepareOffset, prepareOffsetReversal, reviewOffset } from "./offsets";
import { prepareClosing, reviewClosing } from "./closing";
import { purgeFinancialEntry } from "./purge";

function refresh(id?: string) { revalidatePath("/financeiro", "layout"); if (id) revalidatePath(`/financeiro/lancamentos/${id}`); }

export type ErpReadResult<T> = { ok: true; data: T } | { ok: false; message: string };
/** Read-only server calls used by drawers and searches: the service checks access; errors come back as pt-BR text. */
async function erpRead<T>(work: () => Promise<T>): Promise<ErpReadResult<T>> {
  try {
    return { ok: true, data: await work() };
  } catch (error) {
    if (error instanceof ErpError) return { ok: false, message: error.message };
    if (error instanceof z.ZodError) return { ok: false, message: erpValidationMessage(error) };
    console.error("erp.read_failed", { errorType: error instanceof Error ? error.name : "unknown" });
    return { ok: false, message: "Não foi possível carregar. Atualize a página e tente novamente." };
  }
}

/** Marcar como pago num passo (04/12/2026): sem conferência, com as regras do ERP. */
export async function markEntryPaidAction(entryId: string, paidOn: string): Promise<ErpActionResult> {
  return erpAction(async () => {
    await markEntryPaid({ entryId, paidOn });
    const { syncPaymentsFromErp } = await import("./requests/finance-entry");
    const { requireErpAccess } = await import("./access");
    const auth = await requireErpAccess("finance", "erp_approve_finance");
    await syncPaymentsFromErp(auth.context.tenantId).catch(() => undefined);
    refresh();
    for (const path of ["/financeiro/pagamentos", "/financeiro/solicitacoes", "/solicitacoes"]) revalidatePath(path);
    return { message: "Marcado como pago." };
  });
}

/** Diretor apaga o lançamento (Lançamentos e Adiantamentos), com o que estiver ligado a ele. */
export async function purgeFinancialEntryAction(id: string): Promise<ErpActionResult> {
  return erpAction(async () => { await purgeFinancialEntry({ id }); refresh(); return { message: "Lançamento apagado." }; });
}

export async function loadFinancialEntryAction(id: string) {
  return erpRead(() => getFinancialEntry(id));
}
export async function searchFinanceSalesAction(query: string) {
  return erpRead(() => searchFinanceSales(query));
}
export async function searchFinanceBeneficiariesAction(query: string) {
  return erpRead(() => searchFinanceBeneficiaries(query));
}
export async function startRecurringExpenseAction(id: string): Promise<ErpActionResult> {
  return erpAction(async () => { await startRecurringExpense(id); refresh(id); return { id, message: "Pronto. Esta despesa vai se repetir todo mês." }; });
}
export async function stopRecurringExpenseAction(id: string): Promise<ErpActionResult> {
  return erpAction(async () => { const result = await stopRecurringExpense(id); refresh(id); return { id, message: result.stopped ? "Pronto. Esta despesa não se repete mais. Os meses já gerados continuam na lista." : "Esta despesa já não se repetia." }; });
}
export async function prepareFinancialEntryAction(_previous: ErpActionResult, form: FormData): Promise<ErpActionResult> {
  const repeatMonthly = form.get("kind") === "expense" && form.get("repeatMonthly") === "on";
  return erpAction(async () => { const id = await prepareFinancialEntryWithRecurrence({ requestId: form.get("requestId"), reference: form.get("reference"), kind: form.get("kind"), saleId: form.get("saleId") || null, branchId: form.get("branchId") || null, beneficiaryId: form.get("beneficiaryId") || null, amountCents: parseMoneyCents(String(form.get("amount") ?? "")), dueOn: form.get("dueOn"), competence: form.get("competence"), description: form.get("description"), evidenceDocumentId: null }, repeatMonthly, { advanceException: form.get("advanceException") }); refresh(id); return { id, message: form.get("advanceException") && form.get("kind") === "advance" ? "Adiantamento preparado. A exceção à regra ficou registrada. Envie a evidência e solicite aprovação independente." : repeatMonthly ? "Despesa preparada e marcada para repetir todo mês. Envie a evidência e solicite aprovação independente." : "Lançamento preparado. Envie a evidência e solicite aprovação independente." }; });
}
export async function reviewFinancialEntryAction(_previous: ErpActionResult, form: FormData): Promise<ErpActionResult> {
  return erpAction(async () => { const id = await reviewFinancialEntry({ id: form.get("id"), expectedVersion: Number(form.get("version")), decision: form.get("decision"), reason: form.get("reason") }); refresh(id); return { id, message: "Revisão registrada." }; });
}
export async function prepareSettlementAction(_previous: ErpActionResult, form: FormData): Promise<ErpActionResult> {
  return erpAction(async () => { const id = await prepareSettlement({ requestId: form.get("requestId"), entryId: form.get("entryId"), amountCents: parseMoneyCents(String(form.get("amount") ?? "")), occurredOn: form.get("occurredOn"), evidenceDocumentId: form.get("evidenceDocumentId"), reason: form.get("reason") }); refresh(String(form.get("entryId"))); return { id, message: "Liquidação preparada. Outra pessoa autorizada deve conferir e confirmar." }; });
}
export async function reviewSettlementAction(_previous: ErpActionResult, form: FormData): Promise<ErpActionResult> {
  return erpAction(async () => { const id = await reviewSettlement({ id: form.get("id"), decision: form.get("decision"), reason: form.get("reason") }); refresh(id); return { id, message: "Revisão da liquidação registrada." }; });
}
export async function reverseSettlementAction(_previous: ErpActionResult, form: FormData): Promise<ErpActionResult> {
  return erpAction(async () => { const id = await prepareSettlementReversal({ requestId: form.get("requestId"), settlementId: form.get("settlementId"), occurredOn: form.get("occurredOn"), evidenceDocumentId: form.get("evidenceDocumentId"), reason: form.get("reason") }); refresh(String(form.get("entryId"))); return { id, message: "Estorno preparado para conferência independente." }; });
}
export async function prepareOffsetAction(_previous: ErpActionResult, form: FormData): Promise<ErpActionResult> {
  return erpAction(async () => { const id = await prepareOffset({ requestId: form.get("requestId"), advanceEntryId: form.get("advanceEntryId"), commissionEntryId: form.get("commissionEntryId"), amountCents: parseMoneyCents(String(form.get("amount") ?? "")), occurredOn: form.get("occurredOn"), reason: form.get("reason") }); refresh(); return { id, message: "Compensação preparada para revisão independente." }; });
}
export async function reviewOffsetAction(_previous: ErpActionResult, form: FormData): Promise<ErpActionResult> {
  return erpAction(async () => { const id = await reviewOffset({ id: form.get("id"), decision: form.get("decision"), reason: form.get("reason") }); refresh(); return { id, message: "Revisão da compensação registrada." }; });
}
export async function reverseOffsetAction(_previous: ErpActionResult, form: FormData): Promise<ErpActionResult> {
  return erpAction(async () => { const id = await prepareOffsetReversal({ id: form.get("id"), requestId: form.get("requestId"), occurredOn: form.get("occurredOn"), reason: form.get("reason") }); refresh(); return { id, message: "Estorno da compensação preparado para revisão independente." }; });
}
export async function prepareClosingAction(_previous: ErpActionResult, form: FormData): Promise<ErpActionResult> {
  return erpAction(async () => { const id = await prepareClosing({ competence: form.get("competence"), expectedVersion: Number(form.get("version")), reason: form.get("reason") }); refresh(); return { id, message: "Prévia de fechamento preparada para revisão independente." }; });
}
export async function reviewClosingAction(_previous: ErpActionResult, form: FormData): Promise<ErpActionResult> {
  return erpAction(async () => { const id = await reviewClosing({ competence: form.get("competence"), expectedVersion: Number(form.get("version")), reason: form.get("reason"), decision: form.get("decision") }); refresh(); return { id, message: "Revisão do fechamento registrada." }; });
}
