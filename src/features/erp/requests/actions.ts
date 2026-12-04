"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { registerApprovedRequestSaleAction } from "@/features/post-sale/actions";

import { AUTHORIZER_ROLES, REQUEST_KINDS, RETURN_CATEGORY_VALUES, requestDataSchema, type RequestData } from "./contracts";
import { requestFailure, requestViewer as viewer } from "./errors";
import { decideRequest, retryRequestEntry, submitRequest, updatePayment } from "./service";

export type RequestActionResult<T = object> = ({ ok: true } & T) | { ok: false; error: string };

function failure(error: unknown, fallback: string): { ok: false; error: string } {
  return { ok: false, error: requestFailure(error, fallback) };
}

function refresh() {
  for (const path of ["/solicitacoes", "/equipe/solicitacoes", "/financeiro/solicitacoes", "/financeiro/pagamentos", "/autorizacoes"]) revalidatePath(path);
}

export async function submitRequestAction(input: { id: string; kind: string; data: RequestData }): Promise<RequestActionResult<{ status: string; supervisorId: string | null }>> {
  try {
    const parsed = z.object({ id: z.string().min(1), kind: z.enum(REQUEST_KINDS), data: requestDataSchema }).parse(input);
    const result = await submitRequest(await viewer(), parsed);
    refresh();
    return { ok: true, ...result };
  } catch (error) {
    return failure(error, "Não consegui enviar agora. A solicitação continua salva.");
  }
}

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe uma data válida.");
const reason = z.string().trim().min(3, "Escreva o motivo.").max(600, "Motivo muito longo.");

const decisionInput = z.discriminatedUnion("type", [
  z.object({ type: z.literal("approve"), paymentDueDate: isoDate.optional() }),
  z.object({ type: z.literal("return"), category: z.enum(RETURN_CATEGORY_VALUES), reason }),
  z.object({ type: z.literal("request_authorization"), authorizer: z.enum(AUTHORIZER_ROLES), reason, paymentDueDate: isoDate.optional() }),
  z.object({ type: z.literal("refuse"), category: z.enum(RETURN_CATEGORY_VALUES), reason }),
]);

/**
 * Venda só na aprovação final (03/12/2026): com lead, o mesmo registro de sempre; sem lead, o titular vira cliente
 * do corretor. Quem aprova registra em nome do corretor; o que faltar vira pendência na linha, sem travar.
 */
async function registerApprovedSale(row: { id: string }) {
  return registerApprovedRequestSaleAction(row.id);
}

export async function decideRequestAction(input: { id: string; decision: unknown }): Promise<RequestActionResult<{ status: string; saleError: string | null; entryError: string | null }>> {
  try {
    const id = z.string().min(1).parse(input.id);
    const decision = decisionInput.parse(input.decision);
    const result = await decideRequest(await viewer(), { id, decision }, registerApprovedSale);
    refresh();
    return { ok: true, status: result.status, saleError: result.saleError, entryError: result.entryError };
  } catch (error) {
    return failure(error, "Não consegui salvar a decisão agora. A solicitação continua pendente.");
  }
}

/** Financeiro, "Tentar de novo": registra a venda que faltou (cria o cliente se precisar) e o lançamento no ERP. */
export async function retryRequestEntryAction(input: { id: string }): Promise<RequestActionResult<{ warning: string | null }>> {
  try {
    const result = await retryRequestEntry(await viewer(), z.string().min(1).parse(input.id), registerApprovedSale);
    refresh();
    return { ok: true, warning: result.saleError ?? result.error };
  } catch (error) {
    return failure(error, "Não consegui criar o lançamento agora.");
  }
}

export async function updatePaymentAction(input: { id: string; action: "paid" | "reschedule"; paymentDueDate?: string }): Promise<RequestActionResult> {
  try {
    const parsed = z.object({ id: z.string().min(1), action: z.enum(["paid", "reschedule"]), paymentDueDate: isoDate.optional() }).parse(input);
    await updatePayment(await viewer(), parsed);
    refresh();
    return { ok: true };
  } catch (error) {
    return failure(error, "Não consegui atualizar o pagamento agora.");
  }
}
