import "server-only";

import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { boolean, index, jsonb, pgTable, real, text, timestamp } from "drizzle-orm/pg-core";

import { getDatabase } from "@/shared/db";
import { aiClassificationFeedback } from "./feedback-store";
import type { ReviewTrigger, TrainingExample } from "./training-core";

/**
 * Fila de revisão da IA de atendimento (migração 0259, 07/12/2026). Entra aqui o que a IA decidiu onde
 * ela mais pode errar: mudança para fechamento ou venda, discordância entre as duas leituras e uma amostra
 * das mudanças comuns. No máximo um caso aberto por lead: a análise nova substitui o retrato do caso aberto.
 */
export const aiReviewCases = pgTable("ai_review_cases", {
  id: text("id").primaryKey(),
  tenantId: text("tenant_id").notNull(),
  leadId: text("lead_id").notNull(),
  trigger: text("trigger").notNull(),
  /** pending | resolved */
  status: text("status").notNull().default("pending"),
  autoMoved: boolean("auto_moved").notNull().default(false),
  aiFromStatus: text("ai_from_status"),
  aiTargetStatus: text("ai_target_status"),
  aiConfidence: real("ai_confidence"),
  aiReason: text("ai_reason"),
  aiEvidence: jsonb("ai_evidence").$type<string[]>().notNull().default([]),
  aiStage: text("ai_stage"),
  aiSummary: text("ai_summary"),
  secondOpinion: jsonb("second_opinion"),
  /** right | wrong */
  verdict: text("verdict"),
  correctStatus: text("correct_status"),
  reasonCode: text("reason_code"),
  reasonNote: text("reason_note"),
  resolvedBy: text("resolved_by"),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("ai_review_cases_queue_idx").on(table.tenantId, table.status, table.createdAt),
]);

export type ReviewCaseRow = typeof aiReviewCases.$inferSelect;

function missingTable(error: unknown) {
  const found = error as { code?: string; cause?: { code?: string } } | null;
  return (found?.code ?? found?.cause?.code) === "42P01";
}

/** Abre (ou atualiza) o caso do lead. Nunca derruba a análise. */
export async function enqueueReviewCase(input: {
  tenantId: string;
  leadId: string;
  trigger: ReviewTrigger;
  autoMoved: boolean;
  aiFromStatus: string | null;
  aiTargetStatus: string | null;
  aiConfidence: number | null;
  aiReason: string | null;
  aiEvidence: readonly string[];
  aiStage: string | null;
  aiSummary: string | null;
  secondOpinion: unknown;
}) {
  try {
    const db = getDatabase();
    const now = new Date();
    const snapshot = {
      trigger: input.trigger,
      autoMoved: input.autoMoved,
      aiFromStatus: input.aiFromStatus,
      aiTargetStatus: input.aiTargetStatus,
      aiConfidence: input.aiConfidence,
      aiReason: input.aiReason,
      aiEvidence: [...input.aiEvidence].slice(0, 8),
      aiStage: input.aiStage,
      aiSummary: input.aiSummary,
      secondOpinion: input.secondOpinion ?? null,
      updatedAt: now,
    };
    const [open] = await db.select({ id: aiReviewCases.id }).from(aiReviewCases)
      .where(and(eq(aiReviewCases.leadId, input.leadId), eq(aiReviewCases.status, "pending"))).limit(1);
    if (open) await db.update(aiReviewCases).set(snapshot).where(eq(aiReviewCases.id, open.id));
    else await db.insert(aiReviewCases).values({ id: randomUUID(), tenantId: input.tenantId, leadId: input.leadId, status: "pending", createdAt: now, ...snapshot });
  } catch (error) {
    console.error(missingTable(error) ? "[ai-review] tabela ai_review_cases ausente (migração 0259)" : "[ai-review] não abriu o caso", error);
  }
}

/** Casos da empresa, abertos primeiro. Sem a tabela, lista vazia e `available: false`. */
export async function listReviewCases(tenantId: string, options: { status: "pending" | "resolved"; limit?: number }) {
  try {
    const rows = await getDatabase().select().from(aiReviewCases)
      .where(and(eq(aiReviewCases.tenantId, tenantId), eq(aiReviewCases.status, options.status)))
      .orderBy(desc(options.status === "pending" ? aiReviewCases.updatedAt : aiReviewCases.resolvedAt))
      .limit(options.limit ?? 100);
    return { available: true, rows };
  } catch (error) {
    if (missingTable(error)) return { available: false, rows: [] as ReviewCaseRow[] };
    throw error;
  }
}

export async function countPendingReviewCases(tenantId: string) {
  try {
    const [row] = await getDatabase().select({ total: sql<number>`count(*)::int` }).from(aiReviewCases)
      .where(and(eq(aiReviewCases.tenantId, tenantId), eq(aiReviewCases.status, "pending")));
    return row?.total ?? 0;
  } catch (error) {
    if (missingTable(error)) return 0;
    throw error;
  }
}

/**
 * Correções e revisões recentes da empresa que viram exemplos na leitura da IA. Sem as tabelas, nenhum
 * exemplo (a leitura segue como antes).
 */
export async function loadTrainingExampleRows(tenantId: string, limit = 60): Promise<TrainingExample[]> {
  const db = getDatabase();
  const examples: TrainingExample[] = [];
  try {
    const feedback = await db.select({
      decision: aiClassificationFeedback.decision,
      reasonCode: aiClassificationFeedback.reasonCode,
      reasonNote: aiClassificationFeedback.reasonNote,
      aiTargetStatus: aiClassificationFeedback.aiTargetStatus,
      aiReason: aiClassificationFeedback.aiReason,
      aiEvidence: aiClassificationFeedback.aiEvidence,
      correctStatus: aiClassificationFeedback.correctStatus,
      createdAt: aiClassificationFeedback.createdAt,
    }).from(aiClassificationFeedback)
      .where(and(eq(aiClassificationFeedback.tenantId, tenantId), inArray(aiClassificationFeedback.decision, ["undone", "rejected", "accepted", "reviewed_right", "reviewed_wrong"])))
      .orderBy(desc(aiClassificationFeedback.createdAt))
      .limit(limit);
    for (const row of feedback) examples.push({ ...row, aiEvidence: Array.isArray(row.aiEvidence) ? row.aiEvidence : [] });
  } catch (error) {
    if (!missingTable(error)) console.error("[ai-training] exemplos indisponíveis", error);
  }
  return examples;
}
