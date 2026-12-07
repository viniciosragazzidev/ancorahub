import "server-only";

import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";

import { LEAD_STATUS_LABELS } from "@/features/leads/lead-status-constants";
import { resolveReportDataScope } from "@/features/reports/metrics/metric-scope";
import type { TenantContext } from "@/shared/auth/types";
import { isContextUnit } from "@/shared/auth/unit-scope";
import { getDatabase, schema } from "@/shared/db";
import type { AiAutoMove } from "./ai-move";
import { canReviewAi, REVIEW_TRIGGER_LABEL, type ReviewTrigger } from "./training-core";
import { aiReviewCases, enqueueReviewCase, type ReviewCaseRow } from "./training-store";

/**
 * Dados da tela "Treinar a IA" (/ia/treinar) e da revisão aberta pela conversa (07/12/2026, artifact
 * "IA · Treinar a IA"). Diretor vê a empresa; gestor só os leads das unidades dele (mesmo escopo dos relatórios).
 */
export type ReviewCaseView = {
  id: string;
  leadId: string;
  leadName: string;
  branchId: string | null;
  branchName: string | null;
  brokerName: string | null;
  triggerLabel: string;
  autoMoved: boolean;
  fromStatus: string | null;
  fromLabel: string | null;
  targetStatus: string | null;
  targetLabel: string | null;
  confidence: number | null;
  aiReason: string | null;
  evidence: string[];
  secondOpinion: { agree: boolean; reason: string } | null;
  leadStatus: string;
  leadStatusLabel: string;
  /** Quando o lead entrou na etapa em que está (marca a correção na conversa). */
  leadStageAt: string | null;
  /** Errado ainda pode voltar o lead: a IA moveu sozinha e ele continua onde ela pôs. */
  canRevert: boolean;
  decidedAt: string;
  status: "pending" | "resolved";
  verdict: "right" | "wrong" | null;
  correctStatus: string | null;
  reasonCode: string | null;
  reasonNote: string | null;
  resolvedByName: string | null;
  resolvedAt: string | null;
};

export type ReviewScreenData = {
  available: boolean;
  pending: ReviewCaseView[];
  pendingTotal: number;
  resolved: ReviewCaseView[];
  resolvedTotal: number;
  accuracy: { right: number; total: number };
  units: { id: string; name: string }[];
};

const LIST_LIMIT = 100;
const ACCURACY_DAYS = 30;

function missingTable(error: unknown) {
  const found = error as { code?: string; cause?: { code?: string } } | null;
  return (found?.code ?? found?.cause?.code) === "42P01";
}

const label = (status: string | null) => (status ? LEAD_STATUS_LABELS[status] ?? status : null);

function caseSelection() {
  return {
    row: aiReviewCases,
    leadName: schema.leads.nome,
    leadStatus: schema.leads.status,
    leadStageAt: schema.leads.stageEnteredAt,
    branchId: schema.leads.branchId,
    branchName: schema.branches.name,
    brokerName: schema.user.name,
  };
}

type JoinedRow = { row: ReviewCaseRow; leadName: string; leadStatus: string; leadStageAt: Date | null; branchId: string | null; branchName: string | null; brokerName: string | null };

function toView(joined: JoinedRow, resolvers: Map<string, string>): ReviewCaseView {
  const { row } = joined;
  const opinion = row.secondOpinion as { agree?: unknown; reason?: unknown } | null;
  return {
    id: row.id,
    leadId: row.leadId,
    leadName: joined.leadName,
    branchId: joined.branchId,
    branchName: joined.branchName,
    brokerName: joined.brokerName,
    triggerLabel: REVIEW_TRIGGER_LABEL[row.trigger as ReviewTrigger] ?? "Conferência por amostra",
    autoMoved: row.autoMoved,
    fromStatus: row.aiFromStatus,
    fromLabel: label(row.aiFromStatus),
    targetStatus: row.aiTargetStatus,
    targetLabel: label(row.aiTargetStatus),
    confidence: row.aiConfidence,
    aiReason: row.aiReason,
    evidence: Array.isArray(row.aiEvidence) ? row.aiEvidence.filter((item): item is string => typeof item === "string" && item.trim() !== "") : [],
    secondOpinion: opinion && typeof opinion.agree === "boolean" ? { agree: opinion.agree, reason: typeof opinion.reason === "string" ? opinion.reason : "" } : null,
    leadStatus: joined.leadStatus,
    leadStatusLabel: label(joined.leadStatus) ?? joined.leadStatus,
    leadStageAt: joined.leadStageAt ? joined.leadStageAt.toISOString() : null,
    canRevert: row.autoMoved && Boolean(row.aiTargetStatus) && joined.leadStatus === row.aiTargetStatus,
    decidedAt: row.updatedAt.toISOString(),
    status: row.status === "resolved" ? "resolved" : "pending",
    verdict: row.verdict === "right" || row.verdict === "wrong" ? row.verdict : null,
    correctStatus: row.correctStatus,
    reasonCode: row.reasonCode,
    reasonNote: row.reasonNote,
    resolvedByName: row.resolvedBy ? resolvers.get(row.resolvedBy) ?? null : null,
    resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
  };
}

async function resolverNames(rows: readonly JoinedRow[]) {
  const ids = [...new Set(rows.map((item) => item.row.resolvedBy).filter((id): id is string => Boolean(id)))];
  if (!ids.length) return new Map<string, string>();
  const people = await getDatabase().select({ id: schema.user.id, name: schema.user.name }).from(schema.user)
    .where(inArray(schema.user.id, ids));
  return new Map(people.map((person) => [person.id, person.name]));
}

async function listScoped(context: TenantContext, status: "pending" | "resolved", leadScope: ReturnType<typeof and>) {
  const db = getDatabase();
  const where = and(eq(aiReviewCases.tenantId, context.tenantId), eq(aiReviewCases.status, status), leadScope);
  const rows = await db.select(caseSelection()).from(aiReviewCases)
    .innerJoin(schema.leads, eq(schema.leads.id, aiReviewCases.leadId))
    .leftJoin(schema.branches, eq(schema.branches.id, schema.leads.branchId))
    .leftJoin(schema.user, eq(schema.user.id, schema.leads.corretorId))
    .where(where)
    .orderBy(desc(status === "pending" ? aiReviewCases.updatedAt : aiReviewCases.resolvedAt))
    .limit(LIST_LIMIT) as JoinedRow[];
  const [count] = await db.select({ total: sql<number>`count(*)::int` }).from(aiReviewCases)
    .innerJoin(schema.leads, eq(schema.leads.id, aiReviewCases.leadId))
    .where(where);
  return { rows, total: count?.total ?? 0 };
}

export async function loadReviewScreen(context: TenantContext): Promise<ReviewScreenData> {
  const empty: ReviewScreenData = { available: false, pending: [], pendingTotal: 0, resolved: [], resolvedTotal: 0, accuracy: { right: 0, total: 0 }, units: [] };
  const { leadScope } = await resolveReportDataScope(context);
  try {
    const [pending, resolved] = await Promise.all([listScoped(context, "pending", leadScope), listScoped(context, "resolved", leadScope)]);
    const since = new Date(Date.now() - ACCURACY_DAYS * 24 * 60 * 60 * 1000);
    const [accuracy] = await getDatabase().select({
      right: sql<number>`count(*) filter (where ${aiReviewCases.verdict} = 'right')::int`,
      total: sql<number>`count(*)::int`,
    }).from(aiReviewCases)
      .innerJoin(schema.leads, eq(schema.leads.id, aiReviewCases.leadId))
      .where(and(eq(aiReviewCases.tenantId, context.tenantId), eq(aiReviewCases.status, "resolved"), gte(aiReviewCases.resolvedAt, since), leadScope));
    const names = await resolverNames([...pending.rows, ...resolved.rows]);
    const units = new Map<string, string>();
    for (const item of [...pending.rows, ...resolved.rows]) if (item.branchId && item.branchName) units.set(item.branchId, item.branchName);
    return {
      available: true,
      pending: pending.rows.map((item) => toView(item, names)),
      pendingTotal: pending.total,
      resolved: resolved.rows.map((item) => toView(item, names)),
      resolvedTotal: resolved.total,
      accuracy: { right: accuracy?.right ?? 0, total: accuracy?.total ?? 0 },
      units: [...units].map(([id, name]) => ({ id, name })).sort((left, right) => left.name.localeCompare(right.name, "pt-BR")),
    };
  } catch (error) {
    if (missingTable(error)) return empty;
    throw error;
  }
}

export type ConversationReview =
  | { state: "unavailable" }
  | { state: "none" }
  /** A IA mudou a etapa e ninguém revisou, mas o caso só nasce quando alguém abre a revisão. */
  | { state: "fresh"; move: { targetLabel: string; at: string; backLabel: string | null; backAt: string | null } }
  | { state: "pending" | "reviewed"; review: ReviewCaseView };

async function loadCase(where: ReturnType<typeof and>, order: "updated" | "resolved") {
  const rows = await getDatabase().select(caseSelection()).from(aiReviewCases)
    .innerJoin(schema.leads, eq(schema.leads.id, aiReviewCases.leadId))
    .leftJoin(schema.branches, eq(schema.branches.id, schema.leads.branchId))
    .leftJoin(schema.user, eq(schema.user.id, schema.leads.corretorId))
    .where(where)
    .orderBy(desc(order === "updated" ? aiReviewCases.updatedAt : aiReviewCases.resolvedAt))
    .limit(1) as JoinedRow[];
  return rows[0] ?? null;
}

/**
 * Revisão aberta pela conversa: o caso aberto do lead; sem ele, a última mudança da IA que ninguém revisou vira caso
 * na hora ("Aberto pela conversa"); sem mudança nova, a última revisão; sem nada, "none".
 */
export async function loadConversationReview(context: TenantContext, leadId: string, options: { create: boolean }): Promise<ConversationReview | { error: string }> {
  if (!canReviewAi(context.role, context.jobTitle)) return { error: "Só diretor ou gestor revisa a IA." };
  const db = getDatabase();
  const [lead] = await db.select({ id: schema.leads.id, status: schema.leads.status, stageAt: schema.leads.stageEnteredAt, branchId: schema.leads.branchId, details: schema.leads.qualificationDetails })
    .from(schema.leads).where(and(eq(schema.leads.id, leadId), eq(schema.leads.tenantId, context.tenantId))).limit(1);
  if (!lead) return { error: "Lead não encontrado." };
  if (context.role === "manager" && !isContextUnit(context, lead.branchId)) return { error: "Este lead não é da sua unidade." };
  try {
    const forLead = (status: "pending" | "resolved") => and(eq(aiReviewCases.tenantId, context.tenantId), eq(aiReviewCases.leadId, lead.id), eq(aiReviewCases.status, status));
    let pending = await loadCase(forLead("pending"), "updated");
    const resolved = pending ? null : await loadCase(forLead("resolved"), "resolved");
    if (!pending) {
      const details = (lead.details ?? {}) as Record<string, unknown>;
      const move = details.aiLastAutoMove as AiAutoMove | undefined;
      const movedAt = move?.at ? Date.parse(move.at) : NaN;
      const fresh = move?.toStatus && !move.undoneAt && Number.isFinite(movedAt) && (!resolved?.row.resolvedAt || movedAt > resolved.row.resolvedAt.getTime());
      if (fresh && !options.create) return { state: "fresh", move: { targetLabel: label(move!.toStatus) ?? move!.toStatus, at: new Date(movedAt).toISOString(), backLabel: lead.status === move!.toStatus ? null : label(lead.status) ?? lead.status, backAt: lead.status === move!.toStatus || !lead.stageAt ? null : lead.stageAt.toISOString() } };
      if (fresh) {
        const intelligence = (details.aiIntelligence ?? {}) as { statusReason?: unknown; evidence?: unknown; conversationStage?: unknown; summary?: unknown };
        const text = (value: unknown) => (typeof value === "string" && value.trim() ? value : null);
        await enqueueReviewCase({
          tenantId: context.tenantId,
          leadId: lead.id,
          trigger: "conversation_request",
          autoMoved: true,
          aiFromStatus: move!.fromStatus ?? null,
          aiTargetStatus: move!.toStatus,
          aiConfidence: typeof move!.confidence === "number" ? move!.confidence : null,
          aiReason: text(intelligence.statusReason),
          aiEvidence: Array.isArray(intelligence.evidence) ? intelligence.evidence.filter((item): item is string => typeof item === "string") : [],
          aiStage: text(intelligence.conversationStage),
          aiSummary: text(intelligence.summary),
          secondOpinion: details.aiSecondOpinion ?? null,
        });
        pending = await loadCase(forLead("pending"), "updated");
      }
    }
    const found = pending ?? resolved;
    if (!found) return { state: "none" };
    const names = await resolverNames([found]);
    return { state: pending ? "pending" : "reviewed", review: toView(found, names) };
  } catch (error) {
    if (missingTable(error)) return { state: "unavailable" };
    throw error;
  }
}
