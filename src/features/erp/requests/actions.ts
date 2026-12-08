"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { registerApprovedRequestSaleAction } from "@/features/post-sale/actions";

import { AUTHORIZER_ROLES, REQUEST_KINDS, RETURN_CATEGORY_VALUES, requestDataSchema, type RequestData } from "./contracts";
import { erpAction } from "../action-result";
import type { ErpActionResult } from "../contracts";
import { purgeCommissionRequest } from "../purge";

import { isFinance } from "./access";
import { importEmailWithBroker } from "./email-import/run";
import { disconnectGmail } from "./email-import/gmail-connection";

import { requestFailure, requestViewer as viewer } from "./errors";
import { decideRequest, emailBodyFor, markRequestsPaid, retryRequestEntry, submitRequest, updatePayment } from "./service";

export type RequestActionResult<T = object> = ({ ok: true } & T) | { ok: false; error: string };

function failure(error: unknown, fallback: string): { ok: false; error: string } {
  return { ok: false, error: requestFailure(error, fallback) };
}

function refresh() {
  for (const path of ["/solicitacoes", "/equipe/solicitacoes", "/financeiro/solicitacoes", "/financeiro/pagamentos", "/autorizacoes", "/financeiro/comissoes", "/financeiro/adiantamentos"]) revalidatePath(path);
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
  z.object({ type: z.literal("approve"), paymentDueDate: isoDate.optional(), advanceRange: z.object({ from: z.number().int().min(1).max(60), to: z.number().int().min(1).max(60) }).optional() }),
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

/**
 * Financeiro, "Criar e aprovar o lançamento": registra a venda que faltou (cria o cliente se precisar), cria o
 * lançamento no ERP e aprova, salvo regra de conferência obrigatória. Com `review`, só cria e pede a conferência da Adm.
 */
export async function retryRequestEntryAction(input: { id: string; review?: string }): Promise<RequestActionResult<{ warning: string | null; approved: boolean; review: string | null }>> {
  try {
    const parsed = z.object({ id: z.string().min(1), review: z.string().trim().max(300).optional() }).parse(input);
    const plan = parsed.review !== undefined ? { mode: "review" as const, reason: parsed.review } : { mode: "approve" as const };
    const result = await retryRequestEntry(await viewer(), parsed.id, registerApprovedSale, plan);
    refresh();
    return { ok: true, warning: result.saleError ?? result.error, approved: result.approved, review: result.review };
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

/** Diretor apaga a solicitação, o histórico e o lançamento que ela gerou. A venda registrada fica. */
export async function purgeRequestAction(id: string): Promise<ErpActionResult> {
  return erpAction(async () => { await purgeCommissionRequest({ id }); refresh(); for (const path of ["/financeiro/lancamentos", "/financeiro"]) revalidatePath(path); return { message: "Solicitação apagada." }; });
}

/** Financeiro marca um ou vários pagamentos como pagos, sem conferência (04/12/2026). */
export async function markRequestsPaidAction(input: { ids: string[]; paidOn: string }): Promise<RequestActionResult<{ paid: string[]; failed: Array<{ id: string; error: string }> }>> {
  try {
    const parsed = z.object({ ids: z.array(z.string().min(1)).min(1).max(200), paidOn: isoDate }).parse(input);
    const result = await markRequestsPaid(await viewer(), parsed, registerApprovedSale);
    refresh();
    for (const path of ["/financeiro/lancamentos", "/financeiro"]) revalidatePath(path);
    return { ok: true, ...result };
  } catch (error) {
    return failure(error, "Não consegui marcar como pago agora.");
  }
}

/** Adiantamento por e-mail (04/12/2026): o financeiro escolhe o corretor de um e-mail que ficou sem corretor. */
export async function importEmailWithBrokerAction(input: { importId: string; brokerId: string }): Promise<RequestActionResult<{ result: string }>> {
  try {
    const parsed = z.object({ importId: z.string().min(1).max(80), brokerId: z.string().min(1).max(80) }).parse(input);
    const current = await viewer();
    if (!isFinance(current)) return { ok: false, error: "Só o financeiro cria solicitação a partir do e-mail." };
    const result = await importEmailWithBroker({ tenantId: current.tenantId, importId: parsed.importId, brokerId: parsed.brokerId, actorId: current.userId });
    refresh();
    return { ok: true, result };
  } catch (error) {
    return failure(error, "Não consegui criar a solicitação agora. O e-mail continua na lista.");
  }
}

/** Corpo do e-mail que virou a solicitação, para a gaveta de detalhes (08/12/2026). */
export async function emailBodyAction(id: string): Promise<RequestActionResult<{ body: string | null }>> {
  try {
    const parsed = z.string().min(1).max(80).parse(id);
    return { ok: true, body: await emailBodyFor(await viewer(), parsed) };
  } catch (error) {
    return failure(error, "Não consegui ler o e-mail agora.");
  }
}

/** Desconecta a conta Google da caixa de adiantamentos (07/12/2026): revoga no Google e apaga o token guardado. */
export async function disconnectGmailAction(): Promise<RequestActionResult> {
  try {
    const current = await viewer();
    if (!isFinance(current)) return { ok: false, error: "Só o financeiro ou a diretoria desconecta a caixa de e-mail." };
    await disconnectGmail(current.tenantId);
    refresh();
    return { ok: true };
  } catch (error) {
    return failure(error, "Não consegui desconectar agora. A conta continua conectada.");
  }
}
