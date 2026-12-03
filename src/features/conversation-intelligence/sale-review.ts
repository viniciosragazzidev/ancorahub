import "server-only";

import { and, asc, eq, gt, isNull, sql } from "drizzle-orm";

import { runGateway } from "@/features/ai-gateway/gateway";
import { conversationMessageBody } from "@/features/conversations/message-media-text";
import { changeLeadStatus } from "@/features/leads/change-lead-status";
import { LEAD_STATUS_LABELS } from "@/features/leads/lead-status-constants";
import type { TenantContext } from "@/shared/auth/types";
import { getDatabase, schema } from "@/shared/db";
import { resolveSystemUserId } from "@/shared/tenant/system-user";

import {
  SALE_REVIEW_SYSTEM_PROMPT,
  SaleReviewSchema,
  buildSaleReviewTranscript,
  decideSaleReview,
  revertTarget,
  type ReviewTranscriptMessage,
  type SaleReview,
  type SaleReviewAction,
  type SaleReviewOutcome,
} from "./sale-review-core";

export type SaleReviewRow = {
  leadId: string;
  name: string;
  broker: string | null;
  convertedAt: string | null;
  convertedBy: "ai" | "person" | "system" | null;
  outcome: SaleReviewOutcome;
  action: SaleReviewAction;
  /** Para onde voltou (ou voltaria) o lead que a IA converteu sem prova. */
  backTo: string | null;
  reason: string;
  quote: string | null;
};

export type SaleReviewRun = {
  apply: boolean;
  checked: number;
  rows: SaleReviewRow[];
  /** Continue com ?depois=<next>; null quando acabou. */
  next: string | null;
};

const PERSON_ACTORS = new Set(["broker", "manager", "director", "supervisor", "user"]);
/** Folga para a rota de 300 s: para antes e devolve o cursor. */
const TIME_BUDGET_MS = 230_000;

/**
 * Relê cada lead Convertido sem venda ativa registrada (03/12). Prévia por padrão: só lista. Com apply, o que a IA
 * converteu sem prova volta para a etapa anterior pelo sistema, sem aviso a ninguém, e o marcador de venda da IA sai
 * (uma venda real depois converte de novo). O que uma pessoa marcou nunca muda: entra na lista para conferir.
 */
export async function reviewConvertedLeads(input: { apply: boolean; after?: string | null; limit?: number; tenantId?: string | null }): Promise<SaleReviewRun> {
  const db = getDatabase();
  const startedAt = Date.now();
  const limit = Math.min(Math.max(input.limit ?? 40, 1), 200);
  const conditions = [
    eq(schema.leads.status, "converted"),
    isNull(schema.leads.deletedAt),
    sql`not exists (select 1 from ${schema.sales} s where s.tenant_id = ${schema.leads.tenantId} and s.lead_id = ${schema.leads.id} and s.status = 'active')`,
  ];
  if (input.after) conditions.push(gt(schema.leads.id, input.after));
  if (input.tenantId) conditions.push(eq(schema.leads.tenantId, input.tenantId));

  const leads = await db.select({
    id: schema.leads.id,
    tenantId: schema.leads.tenantId,
    name: schema.leads.nome,
    version: schema.leads.version,
    details: schema.leads.qualificationDetails,
    broker: schema.user.name,
  })
    .from(schema.leads)
    .leftJoin(schema.user, eq(schema.user.id, schema.leads.corretorId))
    .where(and(...conditions))
    .orderBy(asc(schema.leads.id))
    .limit(limit + 1);

  const rows: SaleReviewRow[] = [];
  let next: string | null = null;
  for (const [index, lead] of leads.entries()) {
    if (index === limit || Date.now() - startedAt > TIME_BUDGET_MS) { next = rows.at(-1)?.leadId ?? input.after ?? null; break; }
    rows.push(await reviewLead(lead, input.apply));
  }
  if (!next && leads.length > limit) next = rows.at(-1)?.leadId ?? null;
  return { apply: input.apply, checked: rows.length, rows, next };
}

async function reviewLead(
  lead: { id: string; tenantId: string; name: string; version: number; details: unknown; broker: string | null },
  apply: boolean,
): Promise<SaleReviewRow> {
  const db = getDatabase();
  const [conversion] = await db.select({
    actorType: schema.leadStageHistory.actorType,
    fromStatus: schema.leadStageHistory.fromStatus,
    changedAt: schema.leadStageHistory.changedAt,
  })
    .from(schema.leadStageHistory)
    .where(and(eq(schema.leadStageHistory.leadId, lead.id), eq(schema.leadStageHistory.toStatus, "converted")))
    .orderBy(sql`${schema.leadStageHistory.changedAt} desc`)
    .limit(1);
  const details = (lead.details ?? {}) as Record<string, unknown>;
  const marker = details.aiSaleDetected && typeof details.aiSaleDetected === "object" ? details.aiSaleDetected as { status?: string; fromStatus?: string } : null;
  const aiMarker = Boolean(marker && (marker.status === undefined || marker.status === "converted"));
  const convertedBy: SaleReviewRow["convertedBy"] = conversion
    ? conversion.actorType === "ai" ? "ai" : PERSON_ACTORS.has(conversion.actorType) ? "person" : aiMarker ? "ai" : "system"
    : aiMarker ? "ai" : null;
  const backTo = revertTarget(conversion?.fromStatus ?? marker?.fromStatus ?? null);

  const raw = await db.select({
    direction: schema.whatsappMessages.direction,
    senderRole: schema.whatsappMessages.senderRole,
    body: schema.whatsappMessages.body,
    mediaKind: schema.whatsappMessages.mediaKind,
    mediaFilename: schema.whatsappMessages.mediaFilename,
    sentAt: schema.whatsappMessages.sentAt,
  })
    .from(schema.whatsappMessages)
    .where(and(eq(schema.whatsappMessages.tenantId, lead.tenantId), eq(schema.whatsappMessages.leadId, lead.id)))
    .orderBy(asc(schema.whatsappMessages.sentAt));
  const messages: ReviewTranscriptMessage[] = raw.filter((row) => row.sentAt).map((row) => ({
    sender: row.direction === "incoming" ? "customer" : row.senderRole === "assistant" || row.senderRole === "system" ? "system" : "broker",
    text: conversationMessageBody(row),
    at: row.sentAt!,
  }));

  let review: SaleReview | null = null;
  let failure = "";
  if (!messages.some((message) => message.sender === "customer")) {
    review = { verdict: "not_sold", reason: "Sem conversa do cliente no CRM.", evidence: [] };
  } else {
    const result = await runGateway({
      profile: "json-structured",
      purpose: "sale_review",
      tenantId: lead.tenantId,
      userId: `sale-review:${lead.id}`,
      leadId: lead.id,
      sensitive: true,
      maskPersonalData: true,
      temperature: 0,
      maxTokens: 800,
      timeoutMs: 45_000,
      schema: SaleReviewSchema,
      messages: [
        { role: "system", content: SALE_REVIEW_SYSTEM_PROMPT },
        { role: "user", content: buildSaleReviewTranscript({ leadName: lead.name, convertedAt: conversion?.changedAt ?? null, messages }) },
      ],
    });
    if (result.ok) review = result.value;
    else failure = `IA indisponível (${result.reason}).`;
  }

  const decision = decideSaleReview({ review, messages, convertedBy, apply });
  const row: SaleReviewRow = {
    leadId: lead.id,
    name: lead.name,
    broker: lead.broker,
    convertedAt: conversion?.changedAt?.toISOString() ?? null,
    convertedBy,
    outcome: decision.outcome,
    action: decision.action,
    backTo: decision.action === "reverted" || decision.action === "would_revert" ? backTo : null,
    reason: review?.reason || failure,
    quote: decision.validated[0]?.quote ?? null,
  };
  if (decision.action !== "reverted") return row;

  try {
    const actorUserId = await resolveSystemUserId(lead.tenantId);
    const context: TenantContext = { userId: actorUserId, tenantId: lead.tenantId, role: "director", jobTitle: "system", branchId: null };
    const why = review?.reason ? ` ${review.reason}` : "";
    await changeLeadStatus({ leadId: lead.id, newStatus: backTo as never, expectedVersion: lead.version }, context, {
      actorUserId,
      actorType: "system",
      expectedStatus: "converted",
      skipTransitionCheck: true,
      reason: "Reavaliação: venda não comprovada na conversa",
      auditAction: `ai_sale_review.reverted:converted->${backTo}`,
      interactionContent: `Reavaliação da venda: a conversa não comprova que esta venda aconteceu. Convertido → ${LEAD_STATUS_LABELS[backTo] ?? backTo}.${why}`,
      interactionMetadata: { source: "AI_SALE_REVIEW", fromStatus: "converted", toStatus: backTo, verdict: review?.verdict ?? null },
    });
    // Sem o marcador, uma venda real mais tarde converte de novo; a trilha fica em aiSaleReview.
    const reviewNote = { at: new Date().toISOString(), verdict: review?.verdict ?? null, reason: review?.reason ?? null, revertedTo: backTo };
    await db.update(schema.leads)
      .set({ qualificationDetails: sql`(coalesce(${schema.leads.qualificationDetails}, '{}'::jsonb) - 'aiSaleDetected' - 'aiSaleEvidence') || jsonb_build_object('aiSaleReview', ${JSON.stringify(reviewNote)}::jsonb)` })
      .where(and(eq(schema.leads.id, lead.id), eq(schema.leads.tenantId, lead.tenantId)));
    return row;
  } catch (error) {
    return { ...row, action: "skipped", reason: `Não voltou: ${error instanceof Error ? error.message.slice(0, 160) : "erro"}` };
  }
}
