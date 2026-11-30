"use server";

/**
 * Área "Sem resposta" (30/11/2026): "Perguntar se o corretor falou". A IA pergunta ao cliente, pelo número em que ele
 * escreveu, se o corretor já entrou em contato (conversa R0 do pós-venda, `startPostSaleR0ForLead` no modo manual, o
 * mesmo do "Continuar Atendimento IA"). Diretor, gestor e supervisor, só nos leads do escopo deles (o mesmo de /leads).
 * Nada sai sem o clique de uma pessoa. O retorno segue o `LiteActionOutcome`: ok só depois de gravado.
 */
import { and, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";

import { buildLeadScopeWhere } from "@/features/leads/lead-authorization";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { getDatabase, schema } from "@/shared/db";

import { canOpenAttention, summarizeAskResults, type AskSkipGroup } from "./attention-rules";

export type AskClientResult = { ok: true; message: string } | { ok: false; message: string; retryable?: boolean };
export type AskClientsResult =
  | { ok: true; asked: number; skipped: Partial<Record<AskSkipGroup, number>>; message: string }
  | { ok: false; message: string; retryable?: boolean };

const idsSchema = z.array(z.string().min(1).max(64)).min(1).max(100);

/** Ids do pedido que estão no escopo de quem pede. */
async function scopedLeadIds(ids: string[]) {
  const context = await getRequiredTenantContext();
  if (!canOpenAttention(context)) throw new Error("Só diretor, gestor e supervisor perguntam ao cliente.");
  const rows = await getDatabase().select({ id: schema.leads.id }).from(schema.leads)
    .where(and(buildLeadScopeWhere(context), isNull(schema.leads.deletedAt), inArray(schema.leads.id, ids)));
  return { context, ids: rows.map((row) => row.id) };
}

export async function askClientAboutBrokerAction(leadId: string): Promise<AskClientResult> {
  try {
    const [id] = idsSchema.parse([leadId]);
    const { context, ids } = await scopedLeadIds([id!]);
    if (!ids.length) return { ok: false, message: "Este lead está fora do seu escopo." };
    const { startPostSaleR0ForLead } = await import("@/features/post-sale-audit/r0-sweep");
    const started = await startPostSaleR0ForLead({ tenantId: context.tenantId, leadId: ids[0]!, actorUserId: context.userId });
    if (!started.started) return { ok: false, message: started.message, retryable: started.skip === "enqueue_failed" };
    return { ok: true, message: "A IA perguntou ao cliente se o corretor falou com ele." };
  } catch (error) {
    return { ok: false, message: error instanceof Error && error.message ? error.message : "Não foi possível perguntar agora.", retryable: true };
  }
}

/** "Perguntar a todos": um por vez, para não encher a fila de uma vez; os que não dão voltam com o motivo. */
export async function askClientsAboutBrokerAction(leadIds: string[]): Promise<AskClientsResult> {
  try {
    const { context, ids } = await scopedLeadIds([...new Set(idsSchema.parse(leadIds))]);
    if (!ids.length) return { ok: false, message: "Nenhum desses leads está no seu escopo." };
    const { startPostSaleR0ForLead } = await import("@/features/post-sale-audit/r0-sweep");
    const results: { started: boolean; skip?: string }[] = [];
    for (const leadId of ids) {
      try {
        const started = await startPostSaleR0ForLead({ tenantId: context.tenantId, leadId, actorUserId: context.userId });
        results.push(started.started ? { started: true } : { started: false, skip: started.skip });
      } catch {
        results.push({ started: false, skip: "enqueue_failed" });
      }
    }
    const outside = leadIds.length - ids.length;
    const summary = summarizeAskResults(results.concat(Array.from({ length: outside }, () => ({ started: false, skip: "out_of_scope" }))));
    return { ok: true, asked: summary.asked, skipped: summary.skipped, message: summary.message };
  } catch (error) {
    return { ok: false, message: error instanceof Error && error.message ? error.message : "Não foi possível perguntar agora.", retryable: true };
  }
}
