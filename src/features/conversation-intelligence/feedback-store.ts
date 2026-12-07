import "server-only";

import { randomUUID } from "node:crypto";
import { boolean, index, jsonb, pgTable, real, text, timestamp } from "drizzle-orm/pg-core";

import { getDatabase } from "@/shared/db";
import { aiDecisionSnapshot, type AiFeedbackDecision, type AiFeedbackReason } from "./feedback-core";

/**
 * Correções das pessoas sobre a IA de atendimento (migração 0258, 07/12/2026). Uma linha por decisão
 * (desfez, recusou, aceitou), com o que a IA disse e o motivo. A conversa não é copiada para cá: as próximas
 * fases releem as mensagens do lead até `ai_analyzed_at` e mascaram os dados pessoais.
 */
export const aiClassificationFeedback = pgTable("ai_classification_feedback", {
  id: text("id").primaryKey(),
  tenantId: text("tenant_id").notNull(),
  leadId: text("lead_id").notNull(),
  decision: text("decision").notNull(),
  reasonCode: text("reason_code"),
  reasonNote: text("reason_note"),
  /** Etapa certa dita na revisão (migração 0259). */
  correctStatus: text("correct_status"),
  aiFromStatus: text("ai_from_status"),
  aiTargetStatus: text("ai_target_status"),
  aiConfidence: real("ai_confidence"),
  aiReason: text("ai_reason"),
  aiEvidence: jsonb("ai_evidence").$type<string[]>().notNull().default([]),
  aiStage: text("ai_stage"),
  aiSummary: text("ai_summary"),
  aiAnalyzedAt: timestamp("ai_analyzed_at", { withTimezone: true }),
  secondOpinion: jsonb("second_opinion"),
  usedAsExample: boolean("used_as_example").notNull().default(false),
  createdBy: text("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("ai_classification_feedback_tenant_idx").on(table.tenantId, table.createdAt),
  index("ai_classification_feedback_lead_idx").on(table.leadId),
]);

/**
 * Guarda a correção. Nunca derruba a ação da pessoa: sem a tabela (migração ainda não aplicada) ou com erro,
 * só registra no log e segue.
 */
export async function recordAiFeedback(input: {
  tenantId: string;
  leadId: string;
  userId: string;
  decision: AiFeedbackDecision;
  kind: "move" | "suggestion";
  details: Record<string, any>;
  reasonCode: AiFeedbackReason | null;
  note: string | null;
  correctStatus?: string | null;
}) {
  try {
    const snapshot = aiDecisionSnapshot(input.details, input.kind);
    await getDatabase().insert(aiClassificationFeedback).values({
      id: randomUUID(),
      tenantId: input.tenantId,
      leadId: input.leadId,
      decision: input.decision,
      reasonCode: input.reasonCode,
      reasonNote: input.note,
      ...(input.correctStatus ? { correctStatus: input.correctStatus } : {}),
      aiFromStatus: snapshot.aiFromStatus,
      aiTargetStatus: snapshot.aiTargetStatus,
      aiConfidence: snapshot.aiConfidence,
      aiReason: snapshot.aiReason,
      aiEvidence: snapshot.aiEvidence,
      aiStage: snapshot.aiStage,
      aiSummary: snapshot.aiSummary,
      aiAnalyzedAt: snapshot.aiAnalyzedAt ? new Date(snapshot.aiAnalyzedAt) : null,
      secondOpinion: snapshot.secondOpinion,
      createdBy: input.userId,
    });
  } catch (error) {
    const code = (error as { code?: string; cause?: { code?: string } })?.code ?? (error as { cause?: { code?: string } })?.cause?.code;
    console.error(code === "42P01" ? "[ai-feedback] tabela ai_classification_feedback ausente (migração 0258)" : "[ai-feedback] não gravou a correção", error);
  }
}
