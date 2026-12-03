import "server-only";

import { randomUUID } from "node:crypto";
import { and, eq, or } from "drizzle-orm";
import { z } from "zod";

import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { assertTenantAccess } from "@/shared/auth/authorization";
import { hasPermission } from "@/shared/auth/permissions";
import { AuthorizationError } from "@/shared/auth/errors";
import { getDatabase, schema } from "@/shared/db";
import { getFeatureFlag } from "@/features/system-settings/queries";
import { FEATURE_FLAGS } from "@/shared/feature-flags/catalog";
import { publishNotification } from "@/features/notifications/send-push-helper";
import { publishDomainInvalidation } from "@/features/notifications/realtime-sync";
import type { TenantContext } from "@/shared/auth/types";
import {
  LEAD_STATUS_LABELS,
  LEAD_STATUS_ORDER,
  MOTIVOS_PERDA,
  MOTIVO_PERDA_LABELS,
  normalizeMotivoPerda,
  VALID_TRANSITIONS,
} from "./lead-status-constants";
import type { MotivoPerda } from "./lead-status-constants";
import { recordStageChange, stageActorType } from "./stage-history";
import { isStageRegression } from "./stage-history-core";
import { entersClosingStage, leavesClosingStage } from "./closing-outcome-core";
import { cleanObservation, MISSING_CONTACT_OBSERVATION, missingContactObservation, OBSERVATION_MAX_LENGTH, stageChangeTimelineText } from "./contact-observation";
import { isContextUnit } from "@/shared/auth/unit-scope";

// ─── Tipos ────────────────────────────────────────────────────────────

export type LeadStatus = (typeof schema.leadStatusValues)[number];

export type ChangeLeadStatusInput = {
  leadId: string;
  newStatus: string;
  motivoPerda?: string | null;
  justificativaRegressao?: string | null;
  /** Observação do registro (24/11): como foi o contato. Obrigatória em "Entrei em contato" feito por pessoa. */
  observacao?: string | null;
  expectedVersion?: number;
};

/**
 * A change made by the system on behalf of the IA (conversation analysis) or
 * a revert of it. Skips the role checks (the caller already checked scope),
 * keeps the transition, qualification and audit rules, and records its own
 * timeline text and metadata.
 */
export type SystemStatusChange = {
  /** Who signs the timeline and audit rows (the broker or the tenant system user). */
  actorUserId: string;
  /** Timeline text that replaces the default "Status alterado" line. */
  interactionContent: string;
  interactionMetadata?: Record<string, unknown>;
  auditAction: string;
  /** Reverting an IA move may go back to a stage VALID_TRANSITIONS does not list. */
  skipTransitionCheck?: boolean;
  /** Only applies when the lead is still in this status (a broker change meanwhile wins). */
  expectedStatus?: string;
  /** Quem mudou, no histórico de etapas (05/11): IA, regra de chat parado ou sistema. Padrão: IA. */
  actorType?: "ai" | "rule" | "system";
  /** Motivo curto para o histórico de etapas. */
  reason?: string;
  /** "Manter na etapa": a regra de chat parado não mexe no lead até esta data. */
  holdUntil?: Date | null;
  /** Venda vista pela IA: sinais e trecho da conversa, para o aviso "Venda fechada para a direção". */
  saleEvidence?: { signals: readonly string[]; quote: string | null };
};

export type ChangeLeadStatusResult = {
  success: true;
  previousStatus: string;
  newStatus: string;
  reopened: boolean;
};

// ─── Validação do input ───────────────────────────────────────────────

const changeStatusInput = z.object({
  leadId: z.string().min(1, "ID do lead é obrigatório."),
  newStatus: z.enum(
    schema.leadStatusValues as unknown as [string, ...string[]],
    { message: "Status inválido." },
  ),
  motivoPerda: z.string().optional().nullable(),
  justificativaRegressao: z.string().optional().nullable(),
  observacao: z.string().trim().max(OBSERVATION_MAX_LENGTH, `A observação pode ter até ${OBSERVATION_MAX_LENGTH} caracteres.`).optional().nullable(),
  expectedVersion: z.number().int().positive().optional(),
});

/**
 * Avalia se o lead foi diagnosticado pela IA como uma possível venda / alta oportunidade.
 */
export function isAiPotentialSale(qualificationDetails: unknown): {
  isPotentialSale: boolean;
  reason?: string;
} {
  if (!qualificationDetails || typeof qualificationDetails !== "object") {
    return { isPotentialSale: false };
  }
  const qual = qualificationDetails as Record<string, any>;
  const ai = qual.aiIntelligence;
  if (!ai || typeof ai !== "object") {
    return { isPotentialSale: false };
  }

  // 1. Alta ou altíssima intenção de compra
  if (ai.customerIntent === "VERY_HIGH" || ai.customerIntent === "HIGH") {
    return {
      isPotentialSale: true,
      reason: `Intenção de compra avaliada pela IA como '${ai.customerIntent}'`,
    };
  }

  // 2. Sinais de compra detectados
  if (Array.isArray(ai.buyingSignals) && ai.buyingSignals.length > 0) {
    return {
      isPotentialSale: true,
      reason: `Sinais de compra detectados pela IA: "${ai.buyingSignals.slice(0, 2).join(", ")}"`,
    };
  }

  // 3. Estágio avançado de negociação ou fechamento
  if (
    ai.conversationStage === "NEGOTIATION" ||
    ai.conversationStage === "DOCUMENT_COLLECTION" ||
    ai.conversationStage === "CLOSING"
  ) {
    return {
      isPotentialSale: true,
      reason: `Estágio da conversa diagnosticado pela IA como '${ai.conversationStage}'`,
    };
  }

  return { isPotentialSale: false };
}

// ─── Serviço principal ────────────────────────────────────────────────

async function assertCanChangeStatus(
  context: TenantContext,
  lead: { tenantId: string; corretorId: string | null; branchId: string | null; status?: string },
) {
  assertTenantAccess(context, lead.tenantId);

  if (!hasPermission(context.role, "alterar_status_lead")) {
    throw new AuthorizationError("Seu papel não pode alterar status de leads.");
  }

  // Se o lead tem um corretor responsável, apenas esse corretor pode alterar o status
  if (lead.corretorId) {
    if (context.userId !== lead.corretorId) {
      throw new AuthorizationError("Apenas o corretor responsável por este lead pode alterar o seu status.");
    }
  } else {
    // Se não tem corretor, apenas gestores/diretores podem alterar (corretores não)
    if (context.role === "broker") {
      throw new AuthorizationError("Este lead não está atribuído a você.");
    }
  }

  if (context.role === "broker" && lead.status === "distributed") {
    throw new AuthorizationError("Inicie o atendimento antes de alterar o status deste lead.");
  }

  // Gestor: só pode alterar leads da sua filial (caso não haja corretor atribuído)
  if (context.role === "manager" && !lead.corretorId) {
    if (!lead.branchId || !context.branchId || !isContextUnit(context, lead.branchId)) {
      throw new AuthorizationError("Você só pode alterar status de leads da sua filial.");
    }
  }
}

async function assertCanReopen(context: TenantContext) {
  if (!hasPermission(context.role, "reabrir_lead_perdido")) {
    throw new AuthorizationError(
      "Apenas gestores e diretores podem reabrir leads perdidos.",
    );
  }
}

export async function changeLeadStatus(
  rawInput: ChangeLeadStatusInput,
  contextOverride?: TenantContext,
  system?: SystemStatusChange,
  audit?: { action: string; metadata: Record<string, unknown> },
): Promise<ChangeLeadStatusResult> {
  const input = changeStatusInput.parse(rawInput);
  const context = contextOverride ?? await getRequiredTenantContext();
  const db = getDatabase();

  // Buscar o lead
  const [lead] = await db
    .select({
      id: schema.leads.id,
      tenantId: schema.leads.tenantId,
      corretorId: schema.leads.corretorId,
      branchId: schema.leads.branchId,
      status: schema.leads.status,
      qualificationStatus: schema.leads.qualificationStatus,
      qualificationDetails: schema.leads.qualificationDetails,
      version: schema.leads.version,
      nome: schema.leads.nome,
      stageEnteredAt: schema.leads.stageEnteredAt,
      queueId: schema.leads.queueId,
      sourceChannel: schema.leads.sourceChannel,
      metaCampaignId: schema.leads.metaCampaignId,
      metaAdId: schema.leads.metaAdId,
      metaFormId: schema.leads.metaFormId,
    })
    .from(schema.leads)
    .where(and(eq(schema.leads.id, input.leadId), eq(schema.leads.tenantId, context.tenantId)))
    .limit(1);

  if (!lead) {
    throw new Error("Lead não encontrado.");
  }

  const previousStatus = lead.status;
  const newStatus = input.newStatus;
  const canonicalMotivoPerda = normalizeMotivoPerda(input.motivoPerda);
  const observacao = cleanObservation(input.observacao);
  if (input.expectedVersion !== undefined && input.expectedVersion !== lead.version) {
    throw new Error("CONFLICT_VERSION");
  }
  if (system?.expectedStatus && system.expectedStatus !== previousStatus) {
    throw new Error("CONFLICT_STATUS");
  }

  // 1. validação de transição do pipeline
  const allowedNext = VALID_TRANSITIONS[previousStatus];
  if (!system?.skipTransitionCheck && allowedNext && !allowedNext.includes(newStatus)) {
    throw new Error(
      `Transição inválida: ${LEAD_STATUS_LABELS[previousStatus] ?? previousStatus} → ${LEAD_STATUS_LABELS[newStatus] ?? newStatus}.`,
    );
  }

  // 2. Entrei em contato (24/11): quem registra conta como foi o contato.
  if (newStatus === "contacted" && previousStatus !== "contacted"
    && (await getFeatureFlag(FEATURE_FLAGS.LEAD_CONTACTED_STAGE).catch(() => "true")) === "false") {
    throw new Error("A etapa \"Entrei em contato\" está desativada pelo Super-admin.");
  }
  if (missingContactObservation({ newStatus, observation: observacao, bySystem: Boolean(system) })) {
    throw new Error(MISSING_CONTACT_OBSERVATION);
  }

  // 3. Validação de obrigatoriedade de qualificação
  const { validateLeadStatusChangeQualification } = await import("./qualification-guard");
  const qualificationValidation = await validateLeadStatusChangeQualification({
    tenantId: context.tenantId,
    leadId: lead.id,
    newStatus,
    currentQualificationStatus: lead.qualificationStatus,
  });

  // 4. perdido: exige motivo
  if (newStatus === "lost") {
    if (!canonicalMotivoPerda || !(MOTIVOS_PERDA as readonly string[]).includes(canonicalMotivoPerda)) {
      throw new Error(
        "É obrigatório informar um motivo de perda válido para marcar o lead como perdido.",
      );
    }
    if (!system) await assertCanChangeStatus(context, lead);
  }

  // 4.1. Proteção de Regressão da IA (bloqueia perda ou recuo de leads com alta intenção de compra sem justificativa)
  const isLost = newStatus === "lost";
  // Sair de "Aguardando retorno" para a etapa anterior não é recuo (o cliente voltou a responder).
  const isRegression = isLost || isStageRegression({ previousStatus, newStatus, order: LEAD_STATUS_ORDER });

  const potentialSaleCheck = isAiPotentialSale(lead.qualificationDetails);

  if (isRegression && potentialSaleCheck.isPotentialSale && !system) {
    const justification = (input.justificativaRegressao ?? "").trim();
    if (justification.length < 15) {
      throw new Error(
        `PROTECAO_REGRESSAO_IA: A IA identificou este atendimento como uma possível venda (${potentialSaleCheck.reason}). Para regredir a etapa ou descartar o lead, é obrigatório fornecer uma justificativa detalhada com no mínimo 15 caracteres para a supervisão.`,
      );
    }
  }

  // 5. Reabertura (saindo de lost)
  const isReopening = previousStatus === "lost" && newStatus !== "lost";

  if (system) {
    // The caller checked scope; the IA never reopens a lost lead.
    if (isReopening && !system.skipTransitionCheck) throw new Error("A IA não reabre lead perdido.");
  } else if (isReopening && context.role === "broker") {
    // 26/11/2026: o corretor responsável reabre o próprio lead perdido quando o cliente volta a falar.
    await assertCanChangeStatus(context, lead);
  } else if (isReopening) {
    await assertCanReopen(context);
  } else {
    await assertCanChangeStatus(context, lead);
  }
  const actorUserId = system?.actorUserId ?? context.userId;

  // ─── Executar mudança ───────────────────────────────────────────────
  const now = new Date();
  const motivoPerda = newStatus === "lost" ? canonicalMotivoPerda! : null;
  const actorType = stageActorType({ systemActor: system ? (system.actorType ?? "ai") : null, role: context.role });
  const leavingClosing = leavesClosingStage(previousStatus, newStatus);
  const enteringClosing = entersClosingStage(previousStatus, newStatus);

  await db.transaction(async (tx) => {
    // Atualizar lead
    const updated = await tx
      .update(schema.leads)
      .set({
        status: newStatus as LeadStatus,
        stageEnteredAt: now,
        motivoPerda,
        // Aguardando retorno (05/11): guarda a etapa de onde veio, para voltar se o cliente responder.
        stageBeforeAwaiting: newStatus === "awaiting_reply"
          ? (previousStatus === "awaiting_reply" ? undefined : previousStatus as LeadStatus)
          : null,
        ...(system?.holdUntil !== undefined
          ? { stageHoldUntil: system.holdUntil }
          // Saiu do fechamento: a data prevista do "Continua em análise" (desfecho, 09/11) deixa de valer.
          // Entrou no fechamento: um "Manter na etapa" da regra de chat parado não pode esconder o desfecho
          // pendente; dentro do fechamento a data só vem do "Continua em análise" (Vigia, 09/11).
          : leavingClosing || enteringClosing ? { stageHoldUntil: null } : {}),
        ...(qualificationValidation.newQualificationStatus
          ? { qualificationStatus: qualificationValidation.newQualificationStatus }
          : {}),
        version: lead.version + 1,
      })
      .where(and(
        eq(schema.leads.id, lead.id),
        ...(input.expectedVersion === undefined ? [] : [eq(schema.leads.version, input.expectedVersion)]),
        ...(system?.expectedStatus ? [eq(schema.leads.status, system.expectedStatus as LeadStatus)] : []),
      ))
      .returning({ id: schema.leads.id });
    if (updated.length !== 1) throw new Error("CONFLICT_VERSION");

    // Criar interação na timeline
    const interactionContent = isReopening
      ? `Lead reaberto (${previousStatus} → ${LEAD_STATUS_LABELS[newStatus] ?? newStatus}) por ${context.role === "director" ? "Diretor" : "Gestor"}.`
      : newStatus === "lost"
        ? `Status alterado: ${LEAD_STATUS_LABELS[previousStatus] ?? previousStatus} → Perdido. Motivo: ${MOTIVO_PERDA_LABELS[canonicalMotivoPerda as MotivoPerda] ?? canonicalMotivoPerda}`
        : stageChangeTimelineText({ previousStatus, newStatus, observation: observacao });

    await tx.insert(schema.leadInteractions).values({
      id: randomUUID(),
      leadId: lead.id,
      userId: actorUserId,
      tipo: "status_change",
      conteudo: system?.interactionContent ?? interactionContent,
      ...(system?.interactionMetadata
        ? { metadata: system.interactionMetadata }
        : observacao ? { metadata: { observation: observacao, fromStatus: previousStatus, toStatus: newStatus } } : {}),
      createdAt: now,
    });

    // Se houve regressão justificada em lead de alta intenção, registrar alerta e justificativa
    if (isRegression && potentialSaleCheck.isPotentialSale && input.justificativaRegressao) {
      await tx.insert(schema.leadInteractions).values({
        id: randomUUID(),
        leadId: lead.id,
        userId: context.userId,
        tipo: "system_alert",
        conteudo: `[Proteção de Regressão IA] Justificativa do usuário para recuo de lead com alta intenção: "${input.justificativaRegressao.trim()}". (${potentialSaleCheck.reason})`,
        metadata: {
          source: "AI_REGRESSION_PROTECTION",
          aiReason: potentialSaleCheck.reason,
          justification: input.justificativaRegressao.trim(),
          fromStatus: previousStatus,
          toStatus: newStatus,
        },
        createdAt: now,
      });

      await tx.insert(schema.auditLogs).values({
        id: randomUUID(),
        userId: context.userId,
        entidade: "lead_regression_protection",
        entidadeId: lead.id,
        acao: `regression.overridden:${previousStatus}->${newStatus}`,
        createdAt: now,
      });
    }

    // Histórico de etapas e marco do funil (05/11), na mesma transação.
    await recordStageChange(tx, {
      tenantId: lead.tenantId,
      leadId: lead.id,
      fromStatus: previousStatus,
      toStatus: newStatus,
      changedAt: now,
      actorType,
      actorUserId: system ? (system.actorType === "rule" || system.actorType === "system" ? null : actorUserId) : context.userId,
      reason: system?.reason ?? (newStatus === "lost" ? (MOTIVO_PERDA_LABELS[canonicalMotivoPerda as MotivoPerda] ?? canonicalMotivoPerda ?? null) : (observacao ?? (input.justificativaRegressao?.trim() || null))),
      lossCode: newStatus === "lost" ? canonicalMotivoPerda ?? null : null,
      previousStageEnteredAt: lead.stageEnteredAt ?? null,
      lead: { branchId: lead.branchId, queueId: lead.queueId, sourceChannel: lead.sourceChannel, metaCampaignId: lead.metaCampaignId, metaAdId: lead.metaAdId, metaFormId: lead.metaFormId },
    });

    // Criar auditoria
    const auditAction = system?.auditAction ?? audit?.action ?? (isReopening
      ? "reabriu"
      : newStatus === "lost"
        ? "perdeu"
        : "alterou");

    await tx.insert(schema.auditLogs).values({
      id: randomUUID(),
      userId: actorUserId,
      entidade: "lead",
      entidadeId: lead.id,
      acao: auditAction,
      ...(audit ? { metadata: audit.metadata } : {}),
    });
  });

  // ─── Notificações fora da transação (push pode falhar sem efeito colateral) ───

  // Sinal opaco de invalidação de domínio (DEC-081/DEC-077): diretores e gestores
  // elegíveis, o corretor responsável e o autor veem listas e detalhes atualizados
  // sem F5. Best-effort; a mutação já está persistida.
  {
    const watcherScope = lead.branchId
      ? or(eq(schema.tenantMemberships.role, "director"), and(eq(schema.tenantMemberships.role, "manager"), eq(schema.tenantMemberships.branchId, lead.branchId)))
      : eq(schema.tenantMemberships.role, "director");
    const watchers = await db
      .select({ userId: schema.tenantMemberships.userId })
      .from(schema.tenantMemberships)
      .where(and(eq(schema.tenantMemberships.tenantId, lead.tenantId), eq(schema.tenantMemberships.status, "active"), watcherScope))
      .groupBy(schema.tenantMemberships.userId)
      .limit(20);
    const targets = watchers
      .map((watcher) => watcher.userId)
      .filter((userId) => userId !== context.userId);
    // A system change has no author on screen: the broker sees it too.
    if (lead.corretorId && (system || lead.corretorId !== context.userId)) targets.push(lead.corretorId);
    void publishDomainInvalidation(
      targets.map((userId) => ({ tenantId: lead.tenantId, userId })),
      "leads",
    ).catch(() => { /* non-blocking */ });
  }

  if (newStatus === "lost") {
    const scope = lead.branchId
      ? or(eq(schema.tenantMemberships.role, "director"), and(eq(schema.tenantMemberships.role, "manager"), eq(schema.tenantMemberships.branchId, lead.branchId)))
      : eq(schema.tenantMemberships.role, "director");
    const supervisors = await db
      .select({ userId: schema.tenantMemberships.userId })
      .from(schema.tenantMemberships)
      .where(and(eq(schema.tenantMemberships.tenantId, lead.tenantId), eq(schema.tenantMemberships.status, "active"), scope))
      .groupBy(schema.tenantMemberships.userId)
      .limit(5);

    await Promise.allSettled([
      // Notify the broker
      ...(lead.corretorId
        ? [publishNotification({
            capability: "lead_lost",
            tenantId: lead.tenantId,
            recipientUserId: lead.corretorId,
            leadId: lead.id,
            type: "lead_lost",
            title: "Lead perdido",
            message: `${lead.nome} foi marcado como perdido. Motivo: ${MOTIVO_PERDA_LABELS[canonicalMotivoPerda as MotivoPerda] ?? canonicalMotivoPerda}`,
            pushTitle: "Lead Perdido 💔",
            pushBody: `${lead.nome} — ${MOTIVO_PERDA_LABELS[canonicalMotivoPerda as MotivoPerda] ?? canonicalMotivoPerda}.`,
            url: `/leads/${lead.id}`,
            tag: `lead-${lead.id}`,
          })]
        : []),
      // Notify managers and directors
      ...supervisors.map((supervisor) =>
        publishNotification({
          capability: "lead_lost",
          tenantId: lead.tenantId,
          recipientUserId: supervisor.userId,
          leadId: lead.id,
          type: "lead_lost",
          title: "Lead perdido",
          message: `${lead.nome} foi perdido. Motivo: ${MOTIVO_PERDA_LABELS[canonicalMotivoPerda as MotivoPerda] ?? canonicalMotivoPerda}`,
          pushTitle: "Lead Perdido! 📉",
          pushBody: `${lead.nome} foi perdido — ${MOTIVO_PERDA_LABELS[canonicalMotivoPerda as MotivoPerda] ?? canonicalMotivoPerda}.`,
          url: `/leads/${lead.id}`,
          tag: `lead-${lead.id}`,
        }),
      ),
    ].map((p) => p.catch(() => { /* non-blocking */ })));
  }

  if (isReopening) {
    const roleLabel = context.role === "director" ? "Diretor" : "Gestor";
    const newStatusLabel = LEAD_STATUS_LABELS[newStatus] ?? newStatus;

    // Notify the broker (if they exist and it's not the re-opening user)
    if (lead.corretorId && lead.corretorId !== context.userId) {
      void publishNotification({
        capability: "lead_reopened",
        tenantId: lead.tenantId,
        recipientUserId: lead.corretorId,
        leadId: lead.id,
        type: "lead_reopened",
        title: "Lead reaberto",
        message: `${lead.nome} foi reaberto por ${roleLabel} e está agora em "${newStatusLabel}".`,
        pushTitle: "Lead Reaberto! 🔄",
        pushBody: `${lead.nome} foi reaberto por ${roleLabel} — status: ${newStatusLabel}.`,
        url: `/leads/${lead.id}`,
        tag: `lead-${lead.id}`,
      }).catch(() => { /* non-blocking */ });
    }

    // Notify managers and directors
    const scope = lead.branchId
      ? or(eq(schema.tenantMemberships.role, "director"), and(eq(schema.tenantMemberships.role, "manager"), eq(schema.tenantMemberships.branchId, lead.branchId)))
      : eq(schema.tenantMemberships.role, "director");
    const supervisors = await db
      .select({ userId: schema.tenantMemberships.userId })
      .from(schema.tenantMemberships)
      .where(and(eq(schema.tenantMemberships.tenantId, lead.tenantId), eq(schema.tenantMemberships.status, "active"), scope))
      .groupBy(schema.tenantMemberships.userId)
      .limit(5);

    await Promise.allSettled(
      supervisors
        .filter((s) => s.userId !== context.userId)
        .map((supervisor) =>
          publishNotification({
            capability: "lead_reopened",
            tenantId: lead.tenantId,
            recipientUserId: supervisor.userId,
            leadId: lead.id,
            type: "lead_reopened",
            title: "Lead reaberto",
            message: `${lead.nome} foi reaberto por ${roleLabel} e está em "${newStatusLabel}".`,
            pushTitle: "Lead Reaberto! 🔄",
            pushBody: `${lead.nome} foi reaberto — novo status: ${newStatusLabel}.`,
            url: `/leads/${lead.id}`,
            tag: `lead-${lead.id}`,
          }).catch(() => { /* non-blocking */ }),
        ),
    );
  }

  // The stale-chat rule moving a lead out and back (client replied) is not progress (06/11, Jeronymo:
  // back to "Em análise" after a 28-day silence sent "chegou ao fechamento" to the direction).
  const ruleMove = system?.actorType === "rule";
  if (!ruleMove) {
    // Entering the closing stage: congratulations and the registration checklist to the broker, once per lead.
    const { notifyBrokerClosingStage } = await import("./closing-stage-notice");
    void notifyBrokerClosingStage({
      tenantId: lead.tenantId,
      leadId: lead.id,
      leadName: lead.nome,
      brokerId: lead.corretorId,
      previousStatus,
      newStatus,
    });
    // And the direction (numbers set in Avisos da equipe): client, broker and the conversation summary.
    const { notifyDirectorsClosingStage } = await import("./closing-director-alert");
    void notifyDirectorsClosingStage({ tenantId: lead.tenantId, leadId: lead.id, previousStatus, newStatus });
  }

  // Venda fechada para a direção (11/11): virou Convertido, pela IA ou por uma pessoa; uma vez por lead e número.
  if (newStatus === "converted" && previousStatus !== "converted") {
    const { notifyDirectorsLeadConverted } = await import("./lead-converted-director-alert");
    // Só a detecção de venda da IA manda saleEvidence; aceitar a sugestão "Convertido" é ato da pessoa.
    const byAi = Boolean(system?.saleEvidence);
    void notifyDirectorsLeadConverted({
      tenantId: lead.tenantId,
      leadId: lead.id,
      previousStatus,
      newStatus,
      previousStageEnteredAt: lead.stageEnteredAt ?? null,
      convertedAt: now,
      origin: byAi
        ? { kind: "ai", signals: system!.saleEvidence?.signals ?? [], quote: system!.saleEvidence?.quote ?? null }
        : { kind: "person", actorUserId },
    });
    // Sequência de pós-venda (26/11): tarefas D+1, D+15 e D+30 para o corretor dono. Fora da transação e sem lançar.
    void import("./post-sale-sequence")
      .then(({ startPostSaleSequence }) => startPostSaleSequence({ tenantId: lead.tenantId, leadId: lead.id, convertedAt: now, actorUserId }))
      .catch((error) => console.warn("[post-sale-sequence] import_failed", error instanceof Error ? error.message : error));
  }

  // Desfecho do fechamento (09/11): saiu de Documentação ou Em análise por uma pessoa, a direção fica sabendo.
  if (leavingClosing) {
    const { notifyDirectorsClosingOutcome } = await import("./closing-outcome-notice");
    void notifyDirectorsClosingOutcome({
      tenantId: lead.tenantId,
      leadId: lead.id,
      previousStatus,
      newStatus,
      actorType,
      actorUserId,
      changedAt: now,
      previousStageEnteredAt: lead.stageEnteredAt ?? null,
      lossCode: motivoPerda,
    });
  }

  if (newStatus === "lost") {
    const { triggerInstantAutomation } = await import("@/features/automations/engine");
    void triggerInstantAutomation(lead.tenantId, lead.id, "lead_perdido").catch(console.error);
  } else if (newStatus === "distributed" || newStatus === "novo") {
    const { triggerInstantAutomation } = await import("@/features/automations/engine");
    void triggerInstantAutomation(lead.tenantId, lead.id, "alerta_primeiro_atendimento").catch(console.error);
  }

  return {
    success: true,
    previousStatus,
    newStatus,
    reopened: isReopening,
  };
}
