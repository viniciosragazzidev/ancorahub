import "server-only";

import { randomUUID } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";

import { startAiQualificationForLead } from "@/features/ai-qualification/service";
import { flowEffectHandlers } from "@/features/attendance-flows/handlers";
import { attendanceFlowsEnabled, startAttendanceRun } from "@/features/attendance-flows/runtime";
import { getSystemSetting } from "@/features/system-settings/queries";
import { getDatabase, schema } from "@/shared/db";

import { samePhone } from "@/features/communication-channels/service";
import { lockLeadCreationByPhone } from "@/features/leads/phone-dedup-lock";
import { lpFormPayloadSchema } from "../schemas/lp-form-payload.schema";
import type { ReceiveLeadWebhookResult } from "../types/lead-webhook.types";
import { hashNormalizedWebhookPayload, normalizeLeadEmail, normalizeLeadName, normalizeLeadPhone } from "../utils/lead-webhook.utils";
import { notifyLeadArrived } from "@/features/notifications/send-push-helper";
import { buildDeclinedLeadReleaseUpdate } from "@/features/leads/decline-policy";
import { enqueueLeadEffect, enqueueLeadEffectTx } from "./lead-effect-outbox";
import { decideReentryPath, isStaleOwnerOnReentry, parseStagnantDays, type ReentryPath } from "./reentry-stale-owner";
import { META_CTWA_ENTRY } from "@/features/communication-channels/meta-ctwa-referral";
import { resolveLeadWebhookIdempotency } from "./resolve-lead-webhook-idempotency";
import { resolveWebhookBranch, WebhookBranchNotFoundError } from "./resolve-webhook-branch";

/** The lead's origin keys of its first form, kept when the same person sends another one. */
const ORIGIN_METADATA_KEYS = ["campaignName", "pageId", "entry", "adsLabel", "withoutReferral", "adHeadline", "adUrl", "ctwaClid"];
function keepOrigin(metadata: Record<string, unknown>) {
  return Object.fromEntries(ORIGIN_METADATA_KEYS.filter((key) => metadata[key] !== undefined && metadata[key] !== null).map((key) => [key, metadata[key]]));
}

export type CreateLeadFromWebhookSyncInput = {
  tenantId: string;
  branchId: string | null;
  queueId?: string | null;
  credentialId: string;
  createdByUserId: string;
  payload: unknown;
  idempotencyKey: string | null;
  requestMetadata: { requestId: string; userAgent: string | null; receivedAt: Date };
  bypassPlantao?: boolean;
  /**
   * The lead is only received and distributed: the AI never talks to it
   * (e.g. a WhatsApp number with its own automation in the Business app).
   */
  skipAiQualification?: boolean;
  /** Answers the lead page already reads (cidade, bairro, idades, qtdVidas, tipoPlano): the public form (/formulario). */
  formData?: Record<string, string>;
  /** How many people, when the form knows it. */
  livesCount?: number | null;
  leadSource?: {
    channel: string;
    externalId: string;
    leadType?: "PF" | "PJ" | "PME";
    campaign?: string | null;
    ad?: string | null;
    adSet?: string | null;
    form?: string | null;
    page?: string | null;
    /** Hora real de captura no anúncio (ex.: created_time da Meta). Fallback: receivedAt. */
    capturedAt?: Date;
    /** `unmappedFormFields` lists Meta form question names the mapping did not recognize. */
    metadata?: Record<string, string | number | boolean | null | string[]>;
  };
};

/**
 * Commits the lead and all required operational intent together. Provider work
 * is intentionally deferred to the durable outbox, never run in this request.
 */
export async function createLeadFromWebhookSync(input: CreateLeadFromWebhookSyncInput): Promise<ReceiveLeadWebhookResult> {
  const { tenantId, credentialId, createdByUserId, payload, idempotencyKey, requestMetadata } = input;
  const { requestId, receivedAt } = requestMetadata;
  const db = getDatabase();
  const parsed = lpFormPayloadSchema.safeParse(payload);

  if (!parsed.success) {
    const payloadHash = hashNormalizedWebhookPayload(typeof payload === "object" && payload !== null ? payload as Record<string, unknown> : {});
    await db.insert(schema.webhookDeliveries).values({ id: randomUUID(), tenantId, credentialId, requestId, idempotencyKey, externalId: null, payloadHash, status: "rejected", errorCode: "INVALID_PAYLOAD", receivedAt }).onConflictDoNothing().catch(() => undefined);
    return { success: false, code: "INVALID_PAYLOAD", issues: parsed.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })) };
  }

  const data = parsed.data;
  // Only sources that ask it (the Meta form, our public form) set the lead type; PJ/PME goes to the PME queue.
  const metaLeadType = input.leadSource?.channel === "meta_lead_ads" || input.leadSource?.channel === "formulario" ? input.leadSource.leadType : undefined;
  const formData = input.formData && Object.keys(input.formData).length ? input.formData : null;
  const livesCount = typeof input.livesCount === "number" && Number.isInteger(input.livesCount) && input.livesCount > 0 ? input.livesCount : null;
  if (data.website && data.website.trim().length > 0) return { success: true, leadId: "honeypot-discarded", duplicate: false };

  let branchId: string | null = input.branchId;
  let queueId: string | null = null;
  let queueFlowId: string | null = null;
  try {
    if (input.queueId) {
      const [queue] = await db.select({ id: schema.leadQueues.id, branchId: schema.leadQueues.branchId, attendanceFlowId: schema.leadQueues.attendanceFlowId })
        .from(schema.leadQueues)
        .where(and(eq(schema.leadQueues.id, input.queueId), eq(schema.leadQueues.tenantId, tenantId), eq(schema.leadQueues.status, "active")))
        .limit(1);
      if (!queue) throw new WebhookBranchNotFoundError();
      queueId = queue.id;
      branchId = queue.branchId;
      queueFlowId = queue.attendanceFlowId;
    }
    const resolved = branchId ?? await resolveWebhookBranch(tenantId, null);
    if (!resolved) throw new WebhookBranchNotFoundError();
    branchId = resolved;
  } catch (error) {
    if (error instanceof WebhookBranchNotFoundError) {
      const payloadHash = hashNormalizedWebhookPayload(data as Record<string, unknown>);
      await db.insert(schema.webhookDeliveries).values({ id: randomUUID(), tenantId, credentialId, requestId, idempotencyKey, externalId: null, payloadHash, status: "rejected", errorCode: "BRANCH_NOT_FOUND", receivedAt }).onConflictDoNothing().catch(() => undefined);
      return { success: false, code: "BRANCH_NOT_FOUND" };
    }
    throw error;
  }

  if (!branchId) return { success: false, code: "BRANCH_NOT_FOUND" };

  const payloadHash = hashNormalizedWebhookPayload(data as Record<string, unknown>);
  const prior = await resolveLeadWebhookIdempotency(credentialId, idempotencyKey, null, payloadHash);
  if (prior.status === "replay") return { success: true, leadId: prior.leadId, duplicate: true };
  if (prior.status === "conflict") return { success: false, code: "IDEMPOTENCY_CONFLICT" };

  const normalizedName = normalizeLeadName(data.nome);
  const normalizedPhone = normalizeLeadPhone(data.telefone);
  // The payload has at least 10 digits; samePhone matches on the last 8 at least.
  const normalizedEmail = normalizeLeadEmail(data.email);
  const qualificationEngineEnabled = await getSystemSetting("feature_qualification_engine_enabled").then((value) => value === "true").catch(() => false);
  const bypassPlantao = input.bypassPlantao ?? (await getSystemSetting(`feature_${input.leadSource?.channel ?? "webhook"}_bypass_plantao`).then((v) => v === "true").catch(() => false));
  // DEC-127: a queue with an attendance flow (switch on) is attended by the flow; otherwise today's intake.
  const skipAi = input.skipAiQualification === true;
  const flowManaged = !skipAi && Boolean(queueFlowId) && !bypassPlantao && await attendanceFlowsEnabled().catch(() => false);
  const distStatus = bypassPlantao ? "unassigned" : "queued";
  const leadId = randomUUID();
  const now = new Date();

  const committed = await db.transaction(async (tx) => {
    const deliveryId = randomUUID();
    const reservation = await tx.insert(schema.webhookDeliveries).values({
      id: deliveryId, tenantId, credentialId, requestId, idempotencyKey, externalId: null, payloadHash, status: "received", receivedAt,
    }).onConflictDoNothing().returning({ id: schema.webhookDeliveries.id });

    if (!reservation.length) {
      const [existing] = await tx.select({ leadId: schema.webhookDeliveries.leadId, payloadHash: schema.webhookDeliveries.payloadHash })
        .from(schema.webhookDeliveries)
        .where(and(eq(schema.webhookDeliveries.credentialId, credentialId), eq(schema.webhookDeliveries.idempotencyKey, idempotencyKey ?? "")))
        .limit(1);
      if (existing?.payloadHash === payloadHash && existing.leadId) return { duplicate: true as const, leadId: existing.leadId };
      return { conflict: true as const };
    }
    // Meta delivers each message of a contact on its own: two arriving together
    // both read "no lead" and each created one. This phone's turn in the tenant
    // lasts until the transaction ends, so the second one finds the first lead.
    const phoneKey = await lockLeadCreationByPhone(tx, tenantId, normalizedPhone);
    const existingLeads = await tx
      .select({
        id: schema.leads.id, status: schema.leads.status, telefone: schema.leads.telefone, sourceMetadata: schema.leads.sourceMetadata,
        corretorId: schema.leads.corretorId, queueId: schema.leads.queueId, qualificationState: schema.leads.qualificationState,
        qualificationStatus: schema.leads.qualificationStatus,
        sourceChannel: schema.leads.sourceChannel, sourceCampaign: schema.leads.sourceCampaign, metaCampaignId: schema.leads.metaCampaignId,
        sourceAd: schema.leads.sourceAd, sourceForm: schema.leads.sourceForm, metaAdId: schema.leads.metaAdId, metaAdSetId: schema.leads.metaAdSetId,
        metaFormId: schema.leads.metaFormId, metaPageId: schema.leads.metaPageId, capturedAt: schema.leads.capturedAt,
        stageEnteredAt: schema.leads.stageEnteredAt, assignedAt: schema.leads.assignedAt, branchId: schema.leads.branchId,
      })
      .from(schema.leads)
      // Only this phone's candidates (same last 8 digits), not every lead of the tenant.
      .where(and(
        eq(schema.leads.tenantId, tenantId), isNull(schema.leads.deletedAt),
        sql`right(regexp_replace(${schema.leads.telefone}, '[^0-9]', '', 'g'), 8) = ${phoneKey}`,
      ));

    const existingLead = existingLeads.find((l) => l.telefone && samePhone(l.telefone, normalizedPhone));

    if (existingLead) {
      // The same person sent another form (maybe of another campaign): the
      // lead keeps where it first came from (only blanks are filled) and the
      // new form is recorded in a note. While no broker has it yet, it moves
      // to the new form's queue, so it is attended by the right team.
      const existingMetadata = existingLead.sourceMetadata && typeof existingLead.sourceMetadata === "object" && !Array.isArray(existingLead.sourceMetadata)
        ? existingLead.sourceMetadata as Record<string, unknown>
        : {};
      const newMetadata = input.leadSource?.metadata
        ? Object.fromEntries(Object.entries(input.leadSource.metadata).filter(([key, value]) =>
          value !== null && !(key === "tipoPlanoStatus" && typeof input.leadSource?.metadata?.tipoPlano !== "string"),
        ))
        : null;
      // A broker who left the lead stalled longer than the company's "lead
      // parado" limit loses it when the contact comes back: it is distributed
      // again, as if it had no broker (lead 21997539304, 23/11).
      const [tenantSla] = existingLead.corretorId
        ? await tx.select({ stagnantDays: schema.tenants.slaStagnantDays }).from(schema.tenants).where(eq(schema.tenants.id, tenantId)).limit(1)
        : [];
      const staleOwnerId = existingLead.corretorId && isStaleOwnerOnReentry(existingLead, now, parseStagnantDays(tenantSla?.stagnantDays))
        ? existingLead.corretorId
        : null;
      const reentry = decideReentryPath({
        fromWhatsAppMessage: input.leadSource?.metadata?.entry === META_CTWA_ENTRY,
        skipAi,
        corretorId: existingLead.corretorId,
        staleOwner: Boolean(staleOwnerId),
        status: existingLead.status,
        qualificationStatus: existingLead.qualificationStatus,
        qualificationState: existingLead.qualificationState,
      });
      // Baixa aptidão que volta: qualifica de novo na fila em que já estava (07/12/2026).
      const moveToQueue = Boolean(queueId) && queueId !== existingLead.queueId && (!existingLead.corretorId || Boolean(staleOwnerId))
        && !["converted", "lost"].includes(existingLead.status ?? "") && reentry !== "requalify_same_queue";
      const redistribute = moveToQueue || Boolean(staleOwnerId);
      await tx
        .update(schema.leads)
        .set({
          nome: normalizedName || undefined,
          email: normalizedEmail || undefined,
          ...(metaLeadType ? { tipo: metaLeadType } : {}),
          // The new answers fill the lead; what it already had and the form does not ask stays.
          ...(formData ? { formData: sql`coalesce(${schema.leads.formData}, '{}'::jsonb) || ${JSON.stringify(formData)}::jsonb` } : {}),
          ...(livesCount ? { livesCount } : {}),
          ...(input.leadSource ? {
            sourceChannel: existingLead.sourceChannel ?? input.leadSource.channel,
            sourceCampaign: existingLead.sourceCampaign ?? input.leadSource.campaign ?? null,
            metaCampaignId: existingLead.metaCampaignId ?? input.leadSource.campaign ?? null,
            sourceAd: existingLead.sourceAd ?? input.leadSource.ad ?? null,
            sourceForm: existingLead.sourceForm ?? input.leadSource.form ?? null,
            metaAdId: existingLead.metaAdId ?? input.leadSource.ad ?? null,
            metaAdSetId: existingLead.metaAdSetId ?? input.leadSource.adSet ?? null,
            metaFormId: existingLead.metaFormId ?? input.leadSource.form ?? null,
            metaPageId: existingLead.metaPageId ?? input.leadSource.page ?? null,
            capturedAt: existingLead.capturedAt ?? input.leadSource.capturedAt ?? receivedAt,
            // New answers (product, CNPJ type…) update the lead; where it came from stays.
            ...(newMetadata ? { sourceMetadata: { ...existingMetadata, ...newMetadata, ...keepOrigin(existingMetadata) } } : {}),
          } : {}),
          ...(moveToQueue ? { queueId, branchId, distributionUpdatedAt: now } : {}),
          ...(staleOwnerId ? { ...buildDeclinedLeadReleaseUpdate(now), redistributionCount: sql`${schema.leads.redistributionCount} + 1` } : {}),
          updatedAt: now,
        })
        .where(staleOwnerId
          // Guarded on the same owner: a broker who just took it back keeps it.
          ? and(eq(schema.leads.id, existingLead.id), eq(schema.leads.corretorId, staleOwnerId))
          : eq(schema.leads.id, existingLead.id));

      const newCampaign = input.leadSource?.campaign ?? null;
      // The public form always leaves a note: its answers just changed on the lead.
      if (input.leadSource && (redistribute || reentry !== "default" || input.leadSource.channel === "formulario" || (newCampaign && newCampaign !== existingLead.metaCampaignId))) {
        const [newQueue] = queueId ? await tx.select({ name: schema.leadQueues.name }).from(schema.leadQueues).where(eq(schema.leadQueues.id, queueId)).limit(1) : [];
        const campaignLabel = typeof newMetadata?.campaignName === "string" ? newMetadata.campaignName : newCampaign;
        const where = reentry === "requalify_same_queue"
          ? " Como era de baixa aptidão e não tinha corretor, continua na mesma fila e entra na qualificação de novo."
          : reentry === "post_sale_check"
          ? " O lead continua com o corretor, e o pós-venda vai perguntar ao cliente se ele já entrou em contato."
          : staleOwnerId
          ? ` O corretor estava sem avançar o lead há mais de ${parseStagnantDays(tenantSla?.stagnantDays)} dias, então ele voltou para a fila${moveToQueue ? ` "${newQueue?.name ?? "da campanha"}"` : ""} e será distribuído de novo.`
          : moveToQueue
          ? ` O lead foi movido para a fila "${newQueue?.name ?? "da campanha"}", porque ainda não tinha corretor.`
          : newQueue?.name && queueId !== existingLead.queueId
            ? ` A campanha vai para a fila "${newQueue.name}", mas o lead continua onde está porque já tem corretor.`
            : "";
        await tx.insert(schema.leadInteractions).values({
          id: randomUUID(), leadId: existingLead.id, userId: createdByUserId, tipo: "note",
          conteudo: `📝 Este contato preencheu um novo formulário${campaignLabel ? ` (campanha "${campaignLabel}")` : ""}. A origem original do lead foi mantida.${where}`,
        });
      }
      if (redistribute) {
        await tx.insert(schema.leadDistributionEvents).values(staleOwnerId ? {
          id: randomUUID(), tenantId, leadId: existingLead.id, fromBranchId: existingLead.branchId, toBranchId: moveToQueue ? branchId : existingLead.branchId,
          fromQueueId: existingLead.queueId, toQueueId: moveToQueue ? queueId : existingLead.queueId, previousOwnerId: staleOwnerId,
          action: "returned_to_queue", source: "webhook", strategy: "outbox",
          reason: "Novo formulário com o lead parado com o corretor; voltou para a fila para ser distribuído de novo.", actorId: createdByUserId, createdAt: now,
        } : {
          id: randomUUID(), tenantId, leadId: existingLead.id, toBranchId: branchId, fromQueueId: existingLead.queueId, toQueueId: queueId,
          action: "queue_changed_by_new_form", source: "webhook", strategy: "outbox",
          reason: "Novo formulário de outra campanha; o lead ainda não tinha corretor.", actorId: createdByUserId, createdAt: now,
        });
        // Mid-qualification the AI hands it over later, as usual.
        if (existingLead.qualificationState !== "IN_PROGRESS") {
          await enqueueLeadEffectTx(tx, { tenantId, leadId: existingLead.id, webhookDeliveryId: deliveryId, type: "DISTRIBUTE_LEAD", idempotencyKey: `lead-intake:${deliveryId}:distribution`, payload: { branchId: moveToQueue ? branchId : existingLead.branchId ?? branchId, leadName: normalizedName } });
        }
      }

      await tx.update(schema.webhookDeliveries).set({ status: "processed", leadId: existingLead.id, processedAt: now }).where(eq(schema.webhookDeliveries.id, deliveryId));
      return { duplicate: true as const, leadId: existingLead.id, reentry };
    }

    await tx.insert(schema.leads).values({
      id: leadId, tenantId, branchId, queueId, corretorId: null, nome: normalizedName, telefone: normalizedPhone, email: normalizedEmail,
      ...(metaLeadType ? { tipo: metaLeadType } : {}),
      ...(formData ? { formData } : {}),
      ...(livesCount ? { livesCount } : {}),
      // "IA Desativada": the AI neither starts nor answers this lead's messages.
      ...(skipAi ? { qualificationStatus: "ia_disabled" } : {}),
      origem: "webhook", distributionOrigin: "landing-page", status: "new", distributionStatus: distStatus,
      consentimentoLgpd: false, webhookCredentialId: credentialId, createdAt: now,
      ...(input.leadSource ? {
        externalId: input.leadSource.externalId,
        sourceChannel: input.leadSource.channel,
        sourceCampaign: input.leadSource.campaign ?? null,
        metaCampaignId: input.leadSource.campaign ?? null,
        sourceAd: input.leadSource.ad ?? null,
        sourceForm: input.leadSource.form ?? null,
        metaAdId: input.leadSource.ad ?? null,
        metaAdSetId: input.leadSource.adSet ?? null,
        metaFormId: input.leadSource.form ?? null,
        metaPageId: input.leadSource.page ?? null,
        sourceMetadata: input.leadSource.channel === "meta_lead_ads"
          ? {
            ...(input.leadSource.metadata ?? {}),
            tipoPlanoStatus: typeof input.leadSource.metadata?.tipoPlano === "string" ? "provided" : "not_provided",
          }
          : input.leadSource.metadata ?? null,
        capturedAt: input.leadSource.capturedAt ?? receivedAt,
      } : {}),
    });
    await tx.insert(schema.leadInteractions).values({
      id: randomUUID(), leadId, userId: createdByUserId, tipo: "note",
      conteudo: bypassPlantao ? "Lead recebido e direcionado diretamente para a lista geral de leads." : "Lead recebido via landing page; distribuição e notificações foram registradas para processamento seguro.",
    });
    await tx.insert(schema.auditLogs).values({ id: randomUUID(), userId: createdByUserId, entidade: "lead", entidadeId: leadId, acao: "lead.webhook.received" });
    await tx.insert(schema.leadDistributionEvents).values({
      id: randomUUID(), tenantId, leadId, toBranchId: branchId, toQueueId: queueId, action: distStatus, source: "webhook", strategy: "outbox",
      reason: bypassPlantao ? "Lead direcionado diretamente para a lista geral de leads." : "Lead recebido e aguardando distribuição.", actorId: createdByUserId, createdAt: now,
    });
    await tx.update(schema.webhookDeliveries).set({ status: "processed", leadId, processedAt: now }).where(eq(schema.webhookDeliveries.id, deliveryId));
    await enqueueLeadEffectTx(tx, { tenantId, leadId, webhookDeliveryId: deliveryId, type: "NOTIFY_LEAD_ARRIVED", idempotencyKey: `lead-intake:${deliveryId}:arrival`, payload: { branchId, leadName: normalizedName } });
    if ((skipAi || !qualificationEngineEnabled) && !bypassPlantao && !flowManaged) {
      await enqueueLeadEffectTx(tx, { tenantId, leadId, webhookDeliveryId: deliveryId, type: "DISTRIBUTE_LEAD", idempotencyKey: `lead-intake:${deliveryId}:distribution`, payload: { branchId, leadName: normalizedName } });
    }
    return { duplicate: false as const, leadId, deliveryId };
  });

  if ("conflict" in committed) return { success: false, code: "IDEMPOTENCY_CONFLICT" };
  if (committed.duplicate) {
    if ("reentry" in committed && committed.reentry) await runReentryFollowUp(tenantId, committed.leadId, committed.reentry);
    return { success: true, leadId: committed.leadId, duplicate: true };
  }

  void notifyLeadArrived(leadId, tenantId, branchId, normalizedName, `lead-arrived:${leadId}`).catch((err) => console.error("[createLeadFromWebhookSync] notifyLeadArrived error:", err));

  // Today's intake after the lead is saved. A flow's "Atendimento atual" block runs exactly this.
  const legacyIntake = async () => {
    if (flowManaged && !qualificationEngineEnabled && !bypassPlantao) {
      await enqueueLeadEffect({ tenantId, leadId, webhookDeliveryId: committed.deliveryId, type: "DISTRIBUTE_LEAD", idempotencyKey: `lead-intake:${committed.deliveryId}:distribution`, payload: { branchId, leadName: normalizedName } });
    }
    // Only received: already queued for distribution above, nothing to start.
    if (skipAi) return;
    let qualificationStart: { started: boolean } | null = null;
    try {
      qualificationStart = await startAiQualificationForLead({ tenantId, leadId, actorUserId: createdByUserId });
    } catch {
      qualificationStart = { started: false };
    }
    if (qualificationStart && !qualificationStart.started && !bypassPlantao) {
      await enqueueLeadEffect({ tenantId, leadId, type: "DISTRIBUTE_LEAD", idempotencyKey: `lead-intake:${leadId}:distribution-fallback`, payload: { branchId, leadName: normalizedName } }).catch(() => undefined);
    }
  };
  if (flowManaged) {
    const run = await startAttendanceRun({ tenantId, leadId, queueId }, flowEffectHandlers({ tenantId, leadId, actorUserId: createdByUserId, legacyIntake }))
      .catch(() => ({ started: false as const }));
    // The flow could not start (race, invalid version): the lead is never left without attendance.
    if (!run.started) await legacyIntake();
  } else {
    await legacyIntake();
  }
  return { success: true, leadId, duplicate: false };
}

/**
 * Depois de gravar o lead repetido (07/12/2026): a pergunta do pós-venda ou a nova qualificação. Uma falha aqui
 * nunca derruba o recebimento; o motivo fica numa nota no lead.
 */
async function runReentryFollowUp(tenantId: string, leadId: string, reentry: ReentryPath) {
  if (reentry === "default") return;
  try {
    const result = reentry === "post_sale_check"
      ? await (await import("@/features/post-sale-audit/auto-sweep")).askBrokerContactOnReentry({ tenantId, leadId })
      : await (await import("@/features/ai-qualification/cold-lead-requalification")).requalifyColdLeadOnReentry({ tenantId, leadId });
    if (result.started) return;
    const what = reentry === "post_sale_check" ? "A pergunta do pós-venda não saiu" : "A nova qualificação não começou";
    await getDatabase().insert(schema.leadInteractions).values({
      id: randomUUID(), leadId, userId: await (await import("@/shared/tenant/system-user")).resolveSystemUserId(tenantId), tipo: "note",
      conteudo: `📝 ${what}: ${result.reason}`,
    });
  } catch (error) {
    console.error("[createLeadFromWebhookSync] reentry_follow_up_failed", { tenantId, leadId, reentry, error: error instanceof Error ? error.message.slice(0, 160) : "unknown" });
  }
}
