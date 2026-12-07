"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { changeLeadStatus } from "@/features/leads/change-lead-status";
import { LEAD_STATUS_LABELS } from "@/features/leads/lead-status-constants";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { isContextUnit } from "@/shared/auth/unit-scope";
import { getDatabase, schema } from "@/shared/db";
import { parseAiFeedbackInput } from "./feedback-core";
import { recordAiFeedback } from "./feedback-store";
import { canReviewAi } from "./training-core";
import { aiReviewCases } from "./training-store";
import { loadConversationReview, type ConversationReview } from "./training-screen";

const resolveSchema = z.object({
  caseId: z.string().uuid(),
  verdict: z.enum(["right", "wrong"]),
  correctStatus: z.string().max(40).optional(),
  reasonCode: z.string().max(40).optional(),
  note: z.string().max(400).optional(),
  /** Errado e o lead ainda está onde a IA pôs: voltar para a etapa certa (ou a de antes). */
  revertLead: z.boolean().optional(),
});

export type ResolveReviewResult = { ok: true; message: string } | { ok: false; reason: string };

/**
 * "Treinar a IA" (07/12/2026): diretor ou gestor diz se a IA acertou. Vira exemplo na próxima leitura
 * (ai_classification_feedback) e, se pedir, o lead volta para a etapa certa. Devolve o motivo em vez de
 * lançar erro: em produção o Next esconde a mensagem.
 */
export async function resolveReviewCaseAction(input: unknown): Promise<ResolveReviewResult> {
  const parsed = resolveSchema.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "Dados inválidos para revisar." };
  try {
    const context = await getRequiredTenantContext();
    if (!canReviewAi(context.role, context.jobTitle)) return { ok: false, reason: "Só diretor ou gestor revisa a IA." };
    const db = getDatabase();
    const [reviewCase] = await db.select().from(aiReviewCases)
      .where(and(eq(aiReviewCases.id, parsed.data.caseId), eq(aiReviewCases.tenantId, context.tenantId))).limit(1);
    if (!reviewCase) return { ok: false, reason: "Caso não encontrado." };
    if (reviewCase.status !== "pending") {
      const [who] = reviewCase.resolvedBy
        ? await db.select({ name: schema.user.name }).from(schema.user).where(eq(schema.user.id, reviewCase.resolvedBy)).limit(1)
        : [];
      const at = reviewCase.resolvedAt
        ? new Intl.DateTimeFormat("pt-BR", { hour: "numeric", minute: "2-digit", timeZone: "America/Sao_Paulo" }).format(reviewCase.resolvedAt).replace(":", "h")
        : null;
      return { ok: false, reason: who?.name && at ? `Este caso já foi revisado por ${who.name.split(" ")[0]} às ${at}.` : "Este caso já foi revisado." };
    }
    const [lead] = await db.select({ id: schema.leads.id, status: schema.leads.status, version: schema.leads.version, branchId: schema.leads.branchId })
      .from(schema.leads).where(and(eq(schema.leads.id, reviewCase.leadId), eq(schema.leads.tenantId, context.tenantId))).limit(1);
    if (!lead) return { ok: false, reason: "Lead não encontrado." };
    if (context.role === "manager" && !isContextUnit(context, lead.branchId)) return { ok: false, reason: "Este lead não é da sua unidade." };

    const wrong = parsed.data.verdict === "wrong";
    const reason = parseAiFeedbackInput({ reasonCode: parsed.data.reasonCode, note: parsed.data.note });
    const correctStatus = wrong && parsed.data.correctStatus && LEAD_STATUS_LABELS[parsed.data.correctStatus] ? parsed.data.correctStatus : null;

    let reverted = false;
    // A etapa certa vale mesmo se o lead já saiu de onde a IA deixou (ex.: a reavaliação devolveu para a etapa errada).
    const atAiTarget = reviewCase.autoMoved && Boolean(reviewCase.aiTargetStatus) && lead.status === reviewCase.aiTargetStatus;
    if (wrong && parsed.data.revertLead && (correctStatus || atAiTarget)) {
      const back = correctStatus ?? reviewCase.aiFromStatus;
      if (back && back !== lead.status) {
        const label = (status: string) => LEAD_STATUS_LABELS[status] ?? status;
        await changeLeadStatus({ leadId: lead.id, newStatus: back, expectedVersion: lead.version }, context, {
          actorUserId: context.userId,
          expectedStatus: lead.status,
          skipTransitionCheck: true,
          auditAction: `ai_review.reverted:${lead.status}->${back}`,
          interactionContent: `Revisão da IA: a etapa certa é ${label(back)}. ${label(lead.status)} → ${label(back)}.`,
          interactionMetadata: { source: "AI_REVIEW_REVERTED", fromStatus: lead.status, toStatus: back, reviewedBy: context.userId },
        });
        reverted = true;
      }
    }

    const now = new Date();
    await db.update(aiReviewCases).set({
      status: "resolved",
      verdict: parsed.data.verdict,
      correctStatus,
      reasonCode: reason.reasonCode,
      reasonNote: reason.note,
      resolvedBy: context.userId,
      resolvedAt: now,
      updatedAt: now,
    }).where(eq(aiReviewCases.id, reviewCase.id));

    await recordAiFeedback({
      tenantId: context.tenantId,
      leadId: lead.id,
      userId: context.userId,
      decision: wrong ? "reviewed_wrong" : "reviewed_right",
      kind: "move",
      details: {
        aiIntelligence: { statusReason: reviewCase.aiReason, evidence: reviewCase.aiEvidence, conversationStage: reviewCase.aiStage, summary: reviewCase.aiSummary },
        aiLastAutoMove: { fromStatus: reviewCase.aiFromStatus, toStatus: reviewCase.aiTargetStatus, confidence: reviewCase.aiConfidence },
        aiSecondOpinion: reviewCase.secondOpinion,
      },
      reasonCode: reason.reasonCode,
      note: reason.note,
      correctStatus,
    });

    revalidatePath("/ia/treinar");
    revalidatePath("/ia");
    revalidatePath(`/leads/${lead.id}`);
    return { ok: true, message: wrong ? (reverted ? "Anotado e o lead mudou para a etapa certa." : "Anotado. A IA vai aprender com este caso.") : "Anotado como acerto." };
  } catch (error) {
    console.error("[ai-review] revisão falhou", error);
    const message = error instanceof Error && error.message.startsWith("CONFLICT") ? "O lead mudou de etapa enquanto você revisava. Atualize a tela." : "Não consegui salvar a revisão agora.";
    return { ok: false, reason: message };
  }
}

export type ConversationReviewResult = ({ ok: true } & ConversationReview) | { ok: false; reason: string };

/**
 * Botão "Treinar a IA" da conversa (07/12/2026): a última decisão da IA sobre o lead. Ao abrir a conversa só consulta
 * (`open` falso: o ponto e o aviso); ao abrir a revisão (`open`), a mudança que ninguém revisou vira caso.
 */
export async function loadConversationReviewAction(leadId: unknown, options?: { open?: boolean }): Promise<ConversationReviewResult> {
  const parsed = z.string().min(1).max(80).safeParse(leadId);
  if (!parsed.success) return { ok: false, reason: "Lead inválido." };
  try {
    const context = await getRequiredTenantContext();
    const result = await loadConversationReview(context, parsed.data, { create: options?.open === true });
    if ("error" in result) return { ok: false, reason: result.error };
    return { ok: true, ...result };
  } catch (error) {
    console.error("[ai-review] revisão da conversa falhou", error);
    return { ok: false, reason: "Não consegui carregar a decisão da IA agora." };
  }
}

/**
 * Caso já revisado como Errado em que o lead não está na etapa certa (revisado antes do interruptor existir, ou a
 * reavaliação devolveu para outra etapa): leva o lead para a etapa que quem revisou escolheu.
 */
export async function moveToReviewedStageAction(caseId: string): Promise<ResolveReviewResult> {
  if (!z.string().uuid().safeParse(caseId).success) return { ok: false, reason: "Caso inválido." };
  try {
    const context = await getRequiredTenantContext();
    if (!canReviewAi(context.role, context.jobTitle)) return { ok: false, reason: "Só diretor ou gestor revisa a IA." };
    const db = getDatabase();
    const [reviewCase] = await db.select().from(aiReviewCases)
      .where(and(eq(aiReviewCases.id, caseId), eq(aiReviewCases.tenantId, context.tenantId))).limit(1);
    if (!reviewCase) return { ok: false, reason: "Caso não encontrado." };
    const target = reviewCase.verdict === "wrong" ? reviewCase.correctStatus : null;
    if (!target || !LEAD_STATUS_LABELS[target]) return { ok: false, reason: "Este caso não tem etapa certa marcada." };
    const [lead] = await db.select({ id: schema.leads.id, status: schema.leads.status, version: schema.leads.version, branchId: schema.leads.branchId })
      .from(schema.leads).where(and(eq(schema.leads.id, reviewCase.leadId), eq(schema.leads.tenantId, context.tenantId))).limit(1);
    if (!lead) return { ok: false, reason: "Lead não encontrado." };
    if (context.role === "manager" && !isContextUnit(context, lead.branchId)) return { ok: false, reason: "Este lead não é da sua unidade." };
    const label = (status: string) => LEAD_STATUS_LABELS[status] ?? status;
    if (lead.status === target) return { ok: true, message: `O lead já está em ${label(target)}.` };
    await changeLeadStatus({ leadId: lead.id, newStatus: target, expectedVersion: lead.version }, context, {
      actorUserId: context.userId,
      expectedStatus: lead.status,
      skipTransitionCheck: true,
      auditAction: `ai_review.reverted:${lead.status}->${target}`,
      interactionContent: `Revisão da IA: a etapa certa é ${label(target)}. ${label(lead.status)} → ${label(target)}.`,
      interactionMetadata: { source: "AI_REVIEW_REVERTED", fromStatus: lead.status, toStatus: target, reviewedBy: context.userId },
    });
    revalidatePath("/ia/treinar");
    revalidatePath(`/leads/${lead.id}`);
    return { ok: true, message: `O lead foi para ${label(target)}.` };
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    return { ok: false, reason: message.startsWith("CONFLICT") ? "O lead mudou de etapa agora há pouco. Abra de novo e confira." : "Não consegui mover o lead agora." };
  }
}
