"use server";

import "server-only";

import { randomUUID } from "node:crypto";
import { and, desc, eq, gte, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { hasEffectiveCapability } from "@/features/custom-roles/service";
import { enqueueMetaTemplateMessage, enqueuePostSaleSurveyWahaMessage, enqueuePostSaleTestWahaMessage, processMetaOutboundBatch } from "@/features/communication-channels/outbound-service";
import { getOwnBrokerPhone } from "@/features/broker-phone-change/queries";
import { FEATURE_FLAGS } from "@/shared/feature-flags/catalog";
import { getFeatureFlag, getSystemSetting, setSystemSetting } from "@/features/system-settings/queries";
import { isBusinessHours, nextBusinessOpening } from "@/features/team-notices/guard";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { getDatabase, schema } from "@/shared/db";
import { loadLatestPostSaleLeadSurvey, loadPostSaleAlertTarget, loadPostSaleBrokerSummary, loadPostSaleOpenAlerts, loadPostSaleSurveyRows } from "./queries";
import type { PostSaleSurveyRow } from "./overview";
import { postSaleAlertReasons } from "./alert-rules";
import type { PostSaleBrokerReportRow } from "./reporting";
import { firstName, findUnknownPostSaleOpeningVariables, renderPostSaleOpeningMessage } from "./rules";
import { postSaleAudienceSchema, POST_SALE_CAMPAIGN_MAX_LEADS, type PostSaleAudience } from "./rules";
import { buildPostSaleTestMessage, duplicatePostSaleCampaignDraft, POST_SALE_TEST_HOURLY_LIMIT, POST_SALE_TEST_KEY_PREFIX, POST_SALE_TEST_WINDOW_MS, postSaleTestIdempotencyKey, postSaleTestQuota } from "./campaign-test";
import { resolvePostSaleAudience } from "./audience";
import { canResumePostSaleNow } from "./conversation-rules";
import { sendPostSaleNudge } from "./conversation";
import { parseR0Settings, postSaleR0SettingKey, serializeR0Settings, type R0Settings } from "./r0-rules";
import { parsePostSaleHandoffSettings, postSaleHandoffSettingKey, serializePostSaleHandoffSettings, type PostSaleHandoffSettings } from "./handoff-rules";
import { POST_SALE_META_TEMPLATE, POST_SALE_WAHA_OPENING_DEFAULT } from "./template-contract";
import { AUTO_RULE_KEYS, autoRuleSettingsInputSchema, parsePostSaleRuleFilter, postSaleAutoDailyLimitKey, tenantAutoDailyLimitInputSchema, type AutoRuleSettings, type PostSaleRuleFilter } from "./auto-rules";
import { AutoRulesTableMissingError, loadAutoRules, saveAutoRule } from "./auto-rules-store";
import { forcePostSaleAutoRuleForMilestoneDay, loadTenantAutoDailyLimit, previewAutoRule, previewAutoRulesToday, type AutoRulePreview } from "./auto-sweep";
import { postSaleViewAuditId } from "./view-audit";
import { emptyPostSaleCampaignCounts, type PostSaleCampaignCounts, type PostSaleRetryResult } from "./campaign-retry";
import { loadPostSaleCampaignCounts, retryFailedPostSaleSurveys } from "./campaign-retry-service";
import { createTemplatesOnEveryWaba, listTenantMetaWabaNumbers } from "@/features/communication-channels/template-sync-service";
import { isTemplateAlreadyExistsError, POST_SALE_PACK_NAMES, POST_SALE_TEMPLATE_PACK, postSalePackStatus, postSalePackToSubmit, toPostSaleTemplatePayload, type PostSalePackStatus } from "./template-pack";
import { FOLLOW_THROUGH_LIMITS, followThroughInputSchema, followThroughSettingKey, parseFollowThroughSettings, type FollowThroughSettings } from "./follow-through";
import { AUTO_RULE_OPEN_STATUSES } from "./auto-rules";
import { loadPostSaleCoverage } from "./coverage-queries";
import type { PostSaleCoverage } from "./coverage";

const campaignInput = z.object({
  name: z.string().trim().min(2, "Informe o nome da campanha.").max(120),
  audience: z.unknown(),
  openingMessage: z.string().trim().min(20, "A apresentação precisa ter pelo menos 20 caracteres.").max(4096),
  draftId: z.string().trim().min(1).max(80).optional(),
});

const testInput = z.object({
  audience: z.unknown(),
  openingMessage: z.string().trim().min(20, "A apresentação precisa ter pelo menos 20 caracteres.").max(4096),
});

type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string };

class PostSaleActionError extends Error {}

async function authorizedContext() {
  if (await getFeatureFlag(FEATURE_FLAGS.POST_SALE_AUDIT).catch(() => "false") !== "true") {
    throw new PostSaleActionError("A auditoria de pós-venda está desligada.");
  }
  const context = await getRequiredTenantContext();
  if (context.role !== "director" && context.role !== "manager") throw new PostSaleActionError("Apenas diretores e gestores podem operar campanhas de pós-venda.");
  if (context.role === "manager" && !context.branchId) throw new PostSaleActionError("Seu usuário não tem unidade definida.");
  const canAccess = await hasEffectiveCapability({
    tenantId: context.tenantId,
    role: context.role,
    jobTitle: context.jobTitle,
    customRoleId: context.customRoleId ?? null,
    permission: "acessar_leads",
  });
  if (!canAccess) throw new PostSaleActionError("Seu perfil não tem acesso aos leads.");
  return context;
}

function safeFailure(error: unknown): string {
  if (error instanceof z.ZodError) return error.issues[0]?.message ?? "Confira os campos da campanha.";
  if (error instanceof PostSaleActionError) return error.message;
  if (error instanceof AutoRulesTableMissingError) return error.message;
  console.error("[post-sale-audit] action failed", error);
  return "Não foi possível concluir a operação agora.";
}

async function recordPostSaleAudit(input: {
  tenantId: string;
  userId: string;
  campaignId: string;
  action: string;
  metadata?: Record<string, unknown>;
}) {
  await recordPostSaleAuditEvent({
    tenantId: input.tenantId,
    userId: input.userId,
    entity: "post_sale_campaign",
    entityId: input.campaignId,
    action: input.action,
    metadata: input.metadata,
  });
}

async function recordPostSaleAuditEvent(input: {
  tenantId: string;
  userId: string;
  entity: string;
  entityId: string;
  action: string;
  metadata?: Record<string, unknown>;
}) {
  await getDatabase().insert(schema.auditLogs).values({
    id: randomUUID(),
    userId: input.userId,
    entidade: input.entity,
    entidadeId: input.entityId,
    acao: input.action,
    metadata: { source: "post_sale_audit", tenantId: input.tenantId, ...(input.metadata ?? {}) },
  });
}

/**
 * Auditoria de visualização com dedupe: no máximo uma linha por usuário, entidade e ação a cada hora
 * cheia (id determinístico + onConflictDoNothing), sem consulta extra.
 */
async function recordPostSaleViewAudit(input: {
  tenantId: string;
  userId: string;
  entity: string;
  entityId: string;
  action: string;
  metadata?: Record<string, unknown>;
}) {
  const now = new Date();
  await getDatabase().insert(schema.auditLogs).values({
    id: postSaleViewAuditId({ ...input, now }),
    userId: input.userId,
    entidade: input.entity,
    entidadeId: input.entityId,
    acao: input.action,
    metadata: { source: "post_sale_audit", tenantId: input.tenantId, ...(input.metadata ?? {}) },
    createdAt: now,
  }).onConflictDoNothing({ target: schema.auditLogs.id });
}

async function campaignIsInManagerBranch(tenantId: string, branchId: string | null, audience: ReturnType<typeof postSaleAudienceSchema.parse>) {
  if (!branchId) return false;
  const db = getDatabase();
  if (audience.kind === "broker") {
    const [membership] = await db.select({ userId: schema.tenantMemberships.userId }).from(schema.tenantMemberships).where(and(
      eq(schema.tenantMemberships.tenantId, tenantId), eq(schema.tenantMemberships.userId, audience.brokerId),
      eq(schema.tenantMemberships.role, "broker"), eq(schema.tenantMemberships.status, "active"), eq(schema.tenantMemberships.branchId, branchId),
    )).limit(1);
    return Boolean(membership);
  }
  if (audience.kind === "filters") {
    if (audience.branchId !== branchId) return false;
    if (!audience.queueId) return true;
    const [queue] = await db.select({ branchId: schema.leadQueues.branchId }).from(schema.leadQueues).where(and(
      eq(schema.leadQueues.id, audience.queueId), eq(schema.leadQueues.tenantId, tenantId), isNull(schema.leadQueues.deletedAt),
    )).limit(1);
    return Boolean(queue && (!queue.branchId || queue.branchId === branchId));
  }
  const ids = audience.kind === "lead" ? [audience.leadId] : audience.kind === "leadIds" ? [...new Set(audience.leadIds)] : [];
  if (!ids.length) return false;
  const rows = await db.select({ id: schema.leads.id }).from(schema.leads)
    .leftJoin(schema.leadQueues, and(eq(schema.leadQueues.id, schema.leads.queueId), eq(schema.leadQueues.tenantId, schema.leads.tenantId)))
    .where(and(eq(schema.leads.tenantId, tenantId), inArray(schema.leads.id, ids), sql`coalesce(${schema.leads.branchId}, ${schema.leadQueues.branchId}) = ${branchId}`));
  return rows.length === ids.length;
}

export async function previewPostSaleAudienceAction(rawAudience: unknown): Promise<ActionResult<{
  totalSelected: number;
  totalEligible: number;
  canStart: boolean;
  excluded: Record<string, number>;
  examples: Array<{ leadId: string; name: string; channelType: "waha" | "meta" }>;
}>> {
  try {
    const context = await authorizedContext();
    const audience = postSaleAudienceSchema.parse(rawAudience);
    const preview = await resolvePostSaleAudience(context, audience);
    await recordPostSaleAudit({
      tenantId: context.tenantId,
      userId: context.userId,
      campaignId: "preview",
      action: "post_sale_campaign.previewed",
      metadata: { totalSelected: preview.totalSelected, totalEligible: preview.totalEligible, excluded: preview.excluded },
    });
    return { ok: true, data: { totalSelected: preview.totalSelected, totalEligible: preview.totalEligible, canStart: preview.canStart, excluded: preview.excluded, examples: preview.examples } };
  } catch (error) {
    return { ok: false, error: safeFailure(error) };
  }
}

export async function createPostSaleCampaignAction(rawInput: unknown): Promise<ActionResult<{ id: string }>> {
  try {
    const context = await authorizedContext();
    const parsed = campaignInput.parse(rawInput);
    const requestedAudience = postSaleAudienceSchema.parse(parsed.audience);
    const audience = context.role === "manager" && requestedAudience.kind === "filters"
      ? { ...requestedAudience, branchId: context.branchId! }
      : requestedAudience;
    const unknownVariables = findUnknownPostSaleOpeningVariables(parsed.openingMessage);
    if (unknownVariables.length) throw new PostSaleActionError(`Variável não reconhecida: {{${unknownVariables[0]}}}.`);
    const preview = await resolvePostSaleAudience(context, audience);
    if (!preview.totalEligible) throw new PostSaleActionError("Nenhum lead está elegível para esta campanha.");
    if (!preview.canStart) throw new PostSaleActionError(`A campanha pode ter no máximo ${POST_SALE_CAMPAIGN_MAX_LEADS} leads elegíveis.`);
    // Rascunho vindo de "Duplicar": o disparo usa o mesmo registro, com o que estiver no formulário agora.
    if (parsed.draftId) {
      const [updated] = await getDatabase().update(schema.postSaleCampaigns).set({
        name: parsed.name,
        audience: { ...audience },
        openingMessage: parsed.openingMessage,
        totals: { selected: preview.totalSelected, eligible: preview.totalEligible },
      }).where(and(
        eq(schema.postSaleCampaigns.id, parsed.draftId),
        eq(schema.postSaleCampaigns.tenantId, context.tenantId),
        eq(schema.postSaleCampaigns.createdBy, context.userId),
        eq(schema.postSaleCampaigns.status, "draft"),
      )).returning({ id: schema.postSaleCampaigns.id });
      if (updated) return { ok: true, data: { id: updated.id } };
    }
    const id = randomUUID();
    await getDatabase().insert(schema.postSaleCampaigns).values({
      id,
      tenantId: context.tenantId,
      name: parsed.name,
      audience: { ...audience },
      openingMessage: parsed.openingMessage,
      createdBy: context.userId,
      status: "draft",
      totals: { selected: preview.totalSelected, eligible: preview.totalEligible },
      createdAt: new Date(),
    });
    await recordPostSaleAudit({ tenantId: context.tenantId, userId: context.userId, campaignId: id, action: "post_sale_campaign.created", metadata: { audienceKind: audience.kind } });
    return { ok: true, data: { id } };
  } catch (error) {
    return { ok: false, error: safeFailure(error) };
  }
}

function scheduledOpening(now: Date) {
  return isBusinessHours(now) ? undefined : nextBusinessOpening(now);
}

export async function startPostSaleCampaignAction(campaignId: string): Promise<ActionResult<{ queued: number; skipped: number; failed: number }>> {
  try {
    const context = await authorizedContext();
    const validId = z.string().trim().min(1).max(80).parse(campaignId);
    const db = getDatabase();
    const [campaign] = await db.select().from(schema.postSaleCampaigns).where(and(
      eq(schema.postSaleCampaigns.id, validId),
      eq(schema.postSaleCampaigns.tenantId, context.tenantId),
    )).limit(1);
    if (!campaign) throw new PostSaleActionError("Campanha não encontrada.");
    if (context.role === "manager" && campaign.createdBy !== context.userId) {
      const savedAudience = postSaleAudienceSchema.parse(campaign.audience);
      if (!(await campaignIsInManagerBranch(context.tenantId, context.branchId, savedAudience))) {
        throw new PostSaleActionError("Esta campanha não pertence à sua unidade.");
      }
    }
    if (campaign.status !== "draft" && campaign.status !== "running") throw new PostSaleActionError("Esta campanha não pode ser iniciada novamente.");
    const audience = postSaleAudienceSchema.parse(campaign.audience);
    const preview = await resolvePostSaleAudience(context, audience);
    if (!preview.totalEligible) throw new PostSaleActionError("Nenhum lead está elegível para esta campanha.");
    if (!preview.canStart) throw new PostSaleActionError(`A campanha pode ter no máximo ${POST_SALE_CAMPAIGN_MAX_LEADS} leads elegíveis.`);

    if (campaign.status === "draft") {
      const [started] = await db.update(schema.postSaleCampaigns).set({ status: "running", startedAt: new Date() }).where(and(
        eq(schema.postSaleCampaigns.id, campaign.id),
        eq(schema.postSaleCampaigns.tenantId, context.tenantId),
        eq(schema.postSaleCampaigns.status, "draft"),
      )).returning({ id: schema.postSaleCampaigns.id });
      if (!started) {
        const [current] = await db.select({ status: schema.postSaleCampaigns.status }).from(schema.postSaleCampaigns).where(and(eq(schema.postSaleCampaigns.id, campaign.id), eq(schema.postSaleCampaigns.tenantId, context.tenantId))).limit(1);
        if (current?.status !== "running") throw new PostSaleActionError("A campanha mudou de estado. Atualize e tente novamente.");
      }
    }

    const now = new Date();
    const [flags] = await db.select({ name: schema.tenants.name }).from(schema.tenants).where(eq(schema.tenants.id, context.tenantId)).limit(1);
    const [config] = await db.select({ assistantName: schema.aiQualificationConfigs.assistantName }).from(schema.aiQualificationConfigs).where(eq(schema.aiQualificationConfigs.tenantId, context.tenantId)).limit(1);
    const brokerIds = [...new Set([...preview.recipients, ...preview.skippedRecipients].map((recipient) => recipient.brokerId))];
    const brokerRows = brokerIds.length ? await db.select({ id: schema.user.id, name: schema.user.name })
      .from(schema.tenantMemberships)
      .innerJoin(schema.user, eq(schema.user.id, schema.tenantMemberships.userId))
      .where(and(
        eq(schema.tenantMemberships.tenantId, context.tenantId),
        inArray(schema.tenantMemberships.userId, brokerIds),
      )) : [];
    const brokerNames = new Map(brokerRows.map((broker) => [broker.id, firstName(broker.name)]));
    const companyName = flags?.name?.trim() || "nossa equipe";
    const assistantName = config?.assistantName?.trim() || "equipe de qualidade";
    const scheduledAt = scheduledOpening(now);
    let queued = 0;
    let skipped = 0;
    let failed = 0;

    for (const recipient of preview.skippedRecipients) {
      await db.insert(schema.postSaleSurveys).values({
        id: randomUUID(), tenantId: context.tenantId, campaignId: campaign.id, leadId: recipient.leadId, brokerId: recipient.brokerId,
        phone: recipient.phone, status: "skipped", step: 0, answers: {}, channelType: recipient.channelType, channelRef: recipient.channelRef,
        skipReason: recipient.reason === "template_unapproved" ? "template de pós-venda ainda não aprovado" : "número de origem indisponível", createdAt: now,
      }).onConflictDoNothing({ target: [schema.postSaleSurveys.tenantId, schema.postSaleSurveys.campaignId, schema.postSaleSurveys.leadId] });
      skipped += 1;
    }

    for (const recipient of preview.recipients) {
      const surveyId = randomUUID();
      await db.insert(schema.postSaleSurveys).values({
        id: surveyId, tenantId: context.tenantId, campaignId: campaign.id, leadId: recipient.leadId, brokerId: recipient.brokerId,
        phone: recipient.phone, status: "queued", step: 0, answers: {}, channelType: recipient.channelType, channelRef: recipient.channelRef, createdAt: now,
      }).onConflictDoNothing({ target: [schema.postSaleSurveys.tenantId, schema.postSaleSurveys.campaignId, schema.postSaleSurveys.leadId] });
      const idempotencyKey = `post-sale:${campaign.id}:${recipient.leadId}`;
      const brokerName = brokerNames.get(recipient.brokerId) ?? "nosso corretor";
      try {
        const outbound = recipient.channelType === "waha"
          ? await enqueuePostSaleSurveyWahaMessage({
            tenantId: context.tenantId,
            leadId: recipient.leadId,
            wahaNumberId: recipient.channelRef,
            destinationPhone: recipient.phone,
            body: renderPostSaleOpeningMessage(campaign.openingMessage || POST_SALE_WAHA_OPENING_DEFAULT, {
              nome: firstName(recipient.name), assistente: assistantName, empresa: companyName, corretor: brokerName,
            }),
            requestedBy: context.userId,
            idempotencyKey,
            scheduledAt,
          })
          : await enqueueMetaTemplateMessage({
            tenantId: context.tenantId,
            channelId: recipient.channelRef,
            recipientType: "lead",
            recipientId: recipient.leadId,
            destinationPhone: recipient.phone,
            purpose: "postSaleSurvey",
            variables: [firstName(recipient.name), companyName, brokerName],
            requestedBy: context.userId,
            idempotencyKey,
            scheduledAt,
            requireApprovedMetaTemplate: true,
            templateName: POST_SALE_META_TEMPLATE.name,
            strictSourceChannel: true,
          });
        await db.update(schema.postSaleSurveys).set({ outboundId: outbound.id }).where(and(
          eq(schema.postSaleSurveys.tenantId, context.tenantId),
          eq(schema.postSaleSurveys.campaignId, campaign.id),
          eq(schema.postSaleSurveys.leadId, recipient.leadId),
        ));
        if (["failed", "cancelled", "expired"].includes(outbound.status)) {
          await db.update(schema.postSaleSurveys).set({ status: "failed", skipReason: "falha ao enfileirar o canal de origem" }).where(and(eq(schema.postSaleSurveys.tenantId, context.tenantId), eq(schema.postSaleSurveys.campaignId, campaign.id), eq(schema.postSaleSurveys.leadId, recipient.leadId)));
          failed += 1;
        } else if (outbound.status === "skipped") {
          await db.update(schema.postSaleSurveys).set({ status: "skipped", skipReason: "número de origem indisponível" }).where(and(eq(schema.postSaleSurveys.tenantId, context.tenantId), eq(schema.postSaleSurveys.campaignId, campaign.id), eq(schema.postSaleSurveys.leadId, recipient.leadId)));
          skipped += 1;
        } else {
          queued += 1;
        }
      } catch (error) {
        const code = error && typeof error === "object" && "code" in error ? String((error as { code?: unknown }).code) : "";
        const reason = code === "POST_SALE_SOURCE_UNAVAILABLE" || code === "META_CHANNEL_UNAVAILABLE" || code === "FIRST_CONTACT_TEMPLATE_UNAVAILABLE"
          ? (code === "FIRST_CONTACT_TEMPLATE_UNAVAILABLE" ? "template de pós-venda ainda não aprovado" : "número de origem indisponível")
          : "falha ao enfileirar o canal de origem";
        const status = reason.includes("template") || reason.includes("número") ? "skipped" : "failed";
        await db.update(schema.postSaleSurveys).set({ status, skipReason: reason }).where(and(
          eq(schema.postSaleSurveys.tenantId, context.tenantId),
          eq(schema.postSaleSurveys.campaignId, campaign.id),
          eq(schema.postSaleSurveys.leadId, recipient.leadId),
        ));
        if (status === "skipped") skipped += 1;
        else failed += 1;
      }
    }

    const totals = { selected: preview.totalSelected, eligible: preview.totalEligible, queued, skipped, failed, excluded: preview.totalSelected - preview.totalEligible - preview.skippedRecipients.length };
    await db.update(schema.postSaleCampaigns).set({ totals }).where(and(eq(schema.postSaleCampaigns.id, campaign.id), eq(schema.postSaleCampaigns.tenantId, context.tenantId)));
    await recordPostSaleAudit({ tenantId: context.tenantId, userId: context.userId, campaignId: campaign.id, action: "post_sale_campaign.started", metadata: { ...totals } });
    return { ok: true, data: { queued, skipped, failed } };
  } catch (error) {
    return { ok: false, error: safeFailure(error) };
  }
}

/**
 * "Enviar teste para mim" (26/11): a abertura já montada com um cliente de exemplo do público vai para o celular do
 * perfil de quem testa, pelo mesmo canal do disparo (número WAHA ou canal Meta do exemplo). Até 3 por hora.
 */
export async function sendPostSaleTestAction(rawInput: unknown): Promise<ActionResult<{ channelType: "waha" | "meta"; exampleName: string; phone: string; remaining: number; body: string }>> {
  try {
    const context = await authorizedContext();
    const parsed = testInput.parse(rawInput);
    const requestedAudience = postSaleAudienceSchema.parse(parsed.audience);
    const audience = context.role === "manager" && requestedAudience.kind === "filters"
      ? { ...requestedAudience, branchId: context.branchId! }
      : requestedAudience;
    const unknownVariables = findUnknownPostSaleOpeningVariables(parsed.openingMessage);
    if (unknownVariables.length) throw new PostSaleActionError(`Variável não reconhecida: {{${unknownVariables[0]}}}.`);

    const db = getDatabase();
    const now = new Date();
    const recent = await db.select({ createdAt: schema.whatsappOutboundMessages.createdAt }).from(schema.whatsappOutboundMessages).where(and(
      eq(schema.whatsappOutboundMessages.tenantId, context.tenantId),
      eq(schema.whatsappOutboundMessages.requestedBy, context.userId),
      sql`${schema.whatsappOutboundMessages.idempotencyKey} like ${`${POST_SALE_TEST_KEY_PREFIX}%`}`,
      gte(schema.whatsappOutboundMessages.createdAt, new Date(now.getTime() - POST_SALE_TEST_WINDOW_MS)),
    )).limit(POST_SALE_TEST_HOURLY_LIMIT + 1);
    const quota = postSaleTestQuota(recent.map((row) => row.createdAt), now);
    if (quota.remaining === 0) {
      const at = quota.retryAt ? quota.retryAt.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }) : null;
      throw new PostSaleActionError(`Você já mandou ${POST_SALE_TEST_HOURLY_LIMIT} testes na última hora.${at ? ` Dá para mandar outro às ${at}.` : ""}`);
    }

    const own = await getOwnBrokerPhone(context);
    if (!own?.phone) throw new PostSaleActionError("Seu perfil não tem celular. Cadastre em Configurações, Minha conta.");

    const preview = await resolvePostSaleAudience(context, audience);
    const example = preview.recipients[0];
    if (!example) throw new PostSaleActionError("Nenhum cliente deste público pode receber agora. Ajuste o público para testar.");

    const [tenant] = await db.select({ name: schema.tenants.name }).from(schema.tenants).where(eq(schema.tenants.id, context.tenantId)).limit(1);
    const [config] = await db.select({ assistantName: schema.aiQualificationConfigs.assistantName }).from(schema.aiQualificationConfigs).where(eq(schema.aiQualificationConfigs.tenantId, context.tenantId)).limit(1);
    const [broker] = await db.select({ name: schema.user.name }).from(schema.user).where(eq(schema.user.id, example.brokerId)).limit(1);
    const message = buildPostSaleTestMessage({
      channelType: example.channelType,
      openingMessage: parsed.openingMessage,
      exampleName: example.name,
      companyName: tenant?.name,
      assistantName: config?.assistantName,
      brokerName: broker?.name,
    });
    const idempotencyKey = postSaleTestIdempotencyKey(context.userId, now);
    let outbound: { id: string; status: string };
    try {
      outbound = message.channelType === "waha"
        ? await enqueuePostSaleTestWahaMessage({ tenantId: context.tenantId, userId: context.userId, wahaNumberId: example.channelRef, destinationPhone: own.phone, body: message.body, idempotencyKey })
        : await enqueueMetaTemplateMessage({
          tenantId: context.tenantId,
          channelId: example.channelRef,
          recipientType: "user",
          recipientId: context.userId,
          destinationPhone: own.phone,
          purpose: "postSaleSurvey",
          variables: message.variables,
          requestedBy: context.userId,
          idempotencyKey,
          requireApprovedMetaTemplate: true,
          templateName: POST_SALE_META_TEMPLATE.name,
          strictSourceChannel: true,
        });
    } catch (error) {
      const code = error && typeof error === "object" && "code" in error ? String((error as { code?: unknown }).code) : "";
      if (code === "FIRST_CONTACT_TEMPLATE_UNAVAILABLE") throw new PostSaleActionError("O template pos_venda_apresentacao ainda não foi aprovado pela Meta.");
      if (code === "POST_SALE_SOURCE_UNAVAILABLE" || code === "META_CHANNEL_UNAVAILABLE") throw new PostSaleActionError("O número de origem deste público está indisponível agora.");
      throw error;
    }
    if (["failed", "cancelled", "expired", "skipped"].includes(outbound.status)) throw new PostSaleActionError("O canal não aceitou o teste agora.");
    // Pelo id exato: o teste sai na hora, sem esperar a fila dos disparos.
    await processMetaOutboundBatch(1, context.tenantId, outbound.id).catch(() => undefined);
    await recordPostSaleAudit({ tenantId: context.tenantId, userId: context.userId, campaignId: "test", action: "post_sale_campaign.test_sent", metadata: { channelType: message.channelType, exampleLeadId: example.leadId, outboundId: outbound.id } });
    return { ok: true, data: { channelType: message.channelType, exampleName: example.name, phone: own.phone, remaining: quota.remaining - 1, body: message.body } };
  } catch (error) {
    return { ok: false, error: safeFailure(error) };
  }
}

/** "Duplicar" no ⋯ de um envio do histórico (26/11): cria um rascunho igual (público e texto) para revisar e disparar. */
export async function duplicatePostSaleCampaignAction(campaignId: string): Promise<ActionResult<{ id: string; name: string; audience: PostSaleAudience; openingMessage: string }>> {
  try {
    const context = await authorizedContext();
    const validId = z.string().trim().min(1).max(80).parse(campaignId);
    const db = getDatabase();
    const [campaign] = await db.select().from(schema.postSaleCampaigns).where(and(
      eq(schema.postSaleCampaigns.id, validId),
      eq(schema.postSaleCampaigns.tenantId, context.tenantId),
    )).limit(1);
    if (!campaign) throw new PostSaleActionError("Campanha não encontrada.");
    const parsedAudience = postSaleAudienceSchema.safeParse(campaign.audience);
    if (!parsedAudience.success) throw new PostSaleActionError("O público desta campanha não pode ser copiado.");
    if (context.role === "manager" && campaign.createdBy !== context.userId && !(await campaignIsInManagerBranch(context.tenantId, context.branchId, parsedAudience.data))) {
      throw new PostSaleActionError("Esta campanha não pertence à sua unidade.");
    }
    const draft = duplicatePostSaleCampaignDraft({ name: campaign.name, audience: parsedAudience.data, openingMessage: campaign.openingMessage });
    const id = randomUUID();
    await db.insert(schema.postSaleCampaigns).values({
      id,
      tenantId: context.tenantId,
      name: draft.name,
      audience: { ...draft.audience },
      openingMessage: draft.openingMessage,
      createdBy: context.userId,
      status: "draft",
      totals: {},
      createdAt: new Date(),
    });
    await recordPostSaleAudit({ tenantId: context.tenantId, userId: context.userId, campaignId: id, action: "post_sale_campaign.duplicated", metadata: { sourceCampaignId: campaign.id } });
    return { ok: true, data: { id, ...draft } };
  } catch (error) {
    return { ok: false, error: safeFailure(error) };
  }
}

const postSalePeriodSchema = z.union([z.literal(7), z.literal(30), z.literal(90)]);

function postSaleWindow(periodDays: number, now = new Date()) {
  return { from: new Date(now.getTime() - periodDays * 86_400_000), to: new Date(now.getTime() + 1) };
}

export async function getPostSaleWorkspaceAction(rawPeriodDays: unknown = 30, rawRuleFilter: unknown = "all"): Promise<ActionResult<{
  brokers: Array<{ id: string; name: string }>;
  queues: Array<{ id: string; name: string }>;
  branches: Array<{ id: string; name: string }>;
  campaigns: Array<{ id: string; name: string; ruleKey: string | null; status: string; totals: Record<string, number>; createdAt: string; counts: PostSaleCampaignCounts }>;
  surveys: PostSaleSurveyRow[];
  alerts: Awaited<ReturnType<typeof loadPostSaleOpenAlerts>>;
  periodDays: number;
  r0: R0Settings & { canEdit: boolean };
  handoff: PostSaleHandoffSettings & { canEdit: boolean };
  ruleFilter: PostSaleRuleFilter;
  autoRules: { ready: boolean; canEdit: boolean; rules: AutoRuleSettings[]; tenantDailyLimit: number };
  /** Faixa Cobertura (10/12/2026); null quando a conta falhou (o resto da tela continua). */
  coverage: (PostSaleCoverage & { truncated: boolean }) | null;
}>> {
  try {
    const context = await authorizedContext();
    const periodDays = postSalePeriodSchema.parse(rawPeriodDays);
    const ruleFilter = parsePostSaleRuleFilter(rawRuleFilter);
    const window = postSaleWindow(periodDays);
    const db = getDatabase();
    const branchFilter = context.role === "manager" ? context.branchId : undefined;
    const r0Settings = parseR0Settings(await getSystemSetting(postSaleR0SettingKey(context.tenantId)).catch(() => null));
    const handoffSettings = parsePostSaleHandoffSettings(await getSystemSetting(postSaleHandoffSettingKey(context.tenantId)).catch(() => null));
    const [brokers, queues, campaigns, surveys, alerts, branches, autoRules] = await Promise.all([
      db.select({ id: schema.tenantMemberships.userId, name: schema.user.name }).from(schema.tenantMemberships)
        .innerJoin(schema.user, eq(schema.user.id, schema.tenantMemberships.userId))
        .where(and(eq(schema.tenantMemberships.tenantId, context.tenantId), eq(schema.tenantMemberships.role, "broker"), eq(schema.tenantMemberships.status, "active"), branchFilter ? eq(schema.tenantMemberships.branchId, branchFilter) : undefined))
        .orderBy(schema.user.name),
      db.select({ id: schema.leadQueues.id, name: schema.leadQueues.name }).from(schema.leadQueues).where(and(eq(schema.leadQueues.tenantId, context.tenantId), eq(schema.leadQueues.status, "active"), isNull(schema.leadQueues.deletedAt), branchFilter ? or(eq(schema.leadQueues.branchId, branchFilter), isNull(schema.leadQueues.branchId)) : undefined)).orderBy(schema.leadQueues.name),
      db.select({ id: schema.postSaleCampaigns.id, name: schema.postSaleCampaigns.name, ruleKey: schema.postSaleCampaigns.ruleKey, status: schema.postSaleCampaigns.status, totals: schema.postSaleCampaigns.totals, createdAt: schema.postSaleCampaigns.createdAt }).from(schema.postSaleCampaigns)
        .where(and(eq(schema.postSaleCampaigns.tenantId, context.tenantId), context.role === "manager" ? eq(schema.postSaleCampaigns.createdBy, context.userId) : undefined))
        .orderBy(desc(schema.postSaleCampaigns.createdAt)).limit(20),
      loadPostSaleSurveyRows(context, window),
      loadPostSaleOpenAlerts(context),
      db.select({ id: schema.branches.id, name: schema.branches.name }).from(schema.branches)
        .where(and(eq(schema.branches.tenantId, context.tenantId), eq(schema.branches.status, "active"), branchFilter ? eq(schema.branches.id, branchFilter) : undefined))
        .orderBy(schema.branches.name),
      loadAutoRules(context.tenantId),
    ]);
    const coverage = await loadPostSaleCoverage(context, window).catch((error) => {
      console.warn("[post-sale-audit] coverage_failed", { tenantId: context.tenantId, error: error instanceof Error ? error.message.slice(0, 160) : "unknown" });
      return null;
    });
    const tenantDailyLimit = await loadTenantAutoDailyLimit(context.tenantId);
    const campaignCounts = await loadPostSaleCampaignCounts(context.tenantId, campaigns.map((row) => row.id));
    await recordPostSaleViewAudit({ tenantId: context.tenantId, userId: context.userId, entity: "post_sale_report", entityId: "workspace", action: "post_sale_report.viewed", metadata: { periodDays, surveys: surveys.length, openAlerts: alerts.length } });
    return { ok: true, data: {
      brokers: brokers.map((row) => ({ id: row.id, name: row.name ?? "Corretor" })),
      queues,
      campaigns: campaigns.map((row) => ({ ...row, totals: row.totals as Record<string, number>, createdAt: row.createdAt.toISOString(), counts: campaignCounts[row.id] ?? emptyPostSaleCampaignCounts() })),
      surveys,
      alerts,
      periodDays,
      r0: { ...r0Settings, canEdit: context.role === "director" },
      handoff: { ...handoffSettings, canEdit: context.role === "director" },
      ruleFilter,
      branches,
      autoRules: { ready: autoRules.ready, canEdit: context.role === "director" && autoRules.ready, rules: autoRules.rules, tenantDailyLimit },
      coverage,
    } };
  } catch (error) {
    return { ok: false, error: safeFailure(error) };
  }
}

export async function getPostSaleBrokerSummaryAction(rawBrokerId: unknown, rawPeriodDays: unknown = 30): Promise<ActionResult<PostSaleBrokerReportRow | null>> {
  try {
    const context = await authorizedContext();
    const brokerId = z.string().trim().min(1).max(80).parse(rawBrokerId);
    const periodDays = postSalePeriodSchema.parse(rawPeriodDays);
    const report = await loadPostSaleBrokerSummary(context, brokerId, postSaleWindow(periodDays));
    await recordPostSaleViewAudit({ tenantId: context.tenantId, userId: context.userId, entity: "post_sale_report", entityId: brokerId, action: "post_sale_report.broker_viewed", metadata: { periodDays, available: Boolean(report) } });
    return { ok: true, data: report };
  } catch (error) {
    return { ok: false, error: safeFailure(error) };
  }
}

export async function getPostSaleLeadSurveyAction(rawLeadId: unknown): Promise<ActionResult<{
  id: string;
  status: string;
  outcome: string | null;
  rating: number | null;
  answers: Record<string, unknown>;
  sentAt: string | null;
  lastReplyAt: string | null;
  completedAt: string | null;
} | null>> {
  try {
    const context = await authorizedContext();
    const leadId = z.string().trim().min(1).max(80).parse(rawLeadId);
    const survey = await loadLatestPostSaleLeadSurvey(context, leadId);
    if (!survey) return { ok: true, data: null };
    await recordPostSaleViewAudit({ tenantId: context.tenantId, userId: context.userId, entity: "post_sale_survey", entityId: survey.id, action: "post_sale_survey.viewed", metadata: { leadId } });
    return { ok: true, data: {
      id: survey.id,
      status: survey.status,
      outcome: survey.outcome,
      rating: survey.rating,
      answers: survey.answers as Record<string, unknown>,
      sentAt: survey.sentAt?.toISOString() ?? null,
      lastReplyAt: survey.lastReplyAt?.toISOString() ?? null,
      completedAt: survey.completedAt?.toISOString() ?? null,
    } };
  } catch (error) {
    return { ok: false, error: safeFailure(error) };
  }
}

/** The WhatsApp messages of one survey's conversation (from 1 min before the send), for the answers list. */
export async function getPostSaleSurveyMessagesAction(rawSurveyId: unknown): Promise<ActionResult<Array<{ id: string; direction: "in" | "out"; body: string; sentAt: string; fromAssistant: boolean }>>> {
  try {
    const context = await authorizedContext();
    const surveyId = z.string().trim().min(1).max(80).parse(rawSurveyId);
    const db = getDatabase();
    const branchFilter = context.role === "manager" ? context.branchId : undefined;
    const [survey] = await db.select({ leadId: schema.postSaleSurveys.leadId, sentAt: schema.postSaleSurveys.sentAt, createdAt: schema.postSaleSurveys.createdAt })
      .from(schema.postSaleSurveys)
      .innerJoin(schema.leads, and(eq(schema.leads.id, schema.postSaleSurveys.leadId), eq(schema.leads.tenantId, schema.postSaleSurveys.tenantId)))
      .leftJoin(schema.leadQueues, and(eq(schema.leadQueues.id, schema.leads.queueId), eq(schema.leadQueues.tenantId, schema.leads.tenantId)))
      .where(and(
        eq(schema.postSaleSurveys.id, surveyId),
        eq(schema.postSaleSurveys.tenantId, context.tenantId),
        branchFilter ? sql`coalesce(${schema.leads.branchId}, ${schema.leadQueues.branchId}) = ${branchFilter}` : undefined,
      ))
      .limit(1);
    if (!survey) return { ok: false, error: "Pesquisa não encontrada." };
    const since = new Date((survey.sentAt ?? survey.createdAt).getTime() - 60_000);
    const rows = await db.select({ id: schema.whatsappMessages.id, direction: schema.whatsappMessages.direction, body: schema.whatsappMessages.body, mediaKind: schema.whatsappMessages.mediaKind, sentAt: schema.whatsappMessages.sentAt, senderRole: schema.whatsappMessages.senderRole })
      .from(schema.whatsappMessages)
      .where(and(eq(schema.whatsappMessages.tenantId, context.tenantId), eq(schema.whatsappMessages.leadId, survey.leadId), gte(schema.whatsappMessages.sentAt, since)))
      .orderBy(desc(schema.whatsappMessages.sentAt))
      .limit(80);
    rows.reverse(); // newest 80, shown oldest first: a long chat never cuts the survey answer (Vigia)
    await recordPostSaleViewAudit({ tenantId: context.tenantId, userId: context.userId, entity: "post_sale_survey", entityId: surveyId, action: "post_sale_survey.messages_viewed", metadata: { leadId: survey.leadId, messages: rows.length } });
    return { ok: true, data: rows
      .map((row) => ({
        id: row.id,
        direction: row.direction === "incoming" || row.direction === "inbound" ? "in" as const : "out" as const,
        body: row.body && row.body.trim() !== "[text]" ? row.body : row.mediaKind ? `[${row.mediaKind}]` : "",
        sentAt: row.sentAt.toISOString(),
        fromAssistant: row.senderRole === "assistant" || row.senderRole === "system",
      }))
      .filter((row) => row.body) };
  } catch (error) {
    return { ok: false, error: safeFailure(error) };
  }
}

const r0SettingsInput = z.object({
  enabled: z.boolean(),
  queueIds: z.array(z.string().trim().min(1).max(80)).max(100),
});

/**
 * Liga ou desliga a R0 (cliente que volta a escrever) e escolhe as filas do piloto. Só diretor.
 * Fica em system_settings (`post_sale_r0_<tenantId>`), desligada por padrão.
 */
export async function savePostSaleR0SettingsAction(raw: unknown): Promise<ActionResult<R0Settings>> {
  try {
    const context = await authorizedContext();
    if (context.role !== "director") throw new PostSaleActionError("Apenas diretores podem ligar a regra do cliente que volta a escrever.");
    const input = r0SettingsInput.parse(raw);
    const queueIds = [...new Set(input.queueIds)];
    if (input.enabled && !queueIds.length) throw new PostSaleActionError("Escolha pelo menos uma fila para o piloto.");
    if (queueIds.length) {
      const found = await getDatabase().select({ id: schema.leadQueues.id }).from(schema.leadQueues)
        .where(and(eq(schema.leadQueues.tenantId, context.tenantId), inArray(schema.leadQueues.id, queueIds), isNull(schema.leadQueues.deletedAt)));
      if (found.length !== queueIds.length) throw new PostSaleActionError("Uma das filas escolhidas não existe mais. Atualize a página.");
    }
    const settings: R0Settings = { enabled: input.enabled, queueIds };
    await setSystemSetting(postSaleR0SettingKey(context.tenantId), serializeR0Settings(settings));
    await recordPostSaleAuditEvent({ tenantId: context.tenantId, userId: context.userId, entity: "post_sale_rule", entityId: "R0", action: "post_sale.r0.settings_updated", metadata: { enabled: settings.enabled, queueCount: queueIds.length } });
    return { ok: true, data: settings };
  } catch (error) {
    return { ok: false, error: safeFailure(error) };
  }
}

/**
 * Liga ou desliga a troca automática de corretor pelo pós-venda (24/11): cliente sem contato ou sem
 * continuidade vai para outro corretor pela distribuição normal. Só diretor; desligada por padrão.
 * Fica em system_settings (`post_sale_handoff_<tenantId>`) e cada mudança é auditada.
 */
export async function savePostSaleHandoffSettingsAction(raw: unknown): Promise<ActionResult<PostSaleHandoffSettings>> {
  try {
    const context = await authorizedContext();
    if (context.role !== "director") throw new PostSaleActionError("Apenas diretores podem ligar a troca automática de corretor.");
    const settings: PostSaleHandoffSettings = { enabled: z.object({ enabled: z.boolean() }).parse(raw).enabled };
    await setSystemSetting(postSaleHandoffSettingKey(context.tenantId), serializePostSaleHandoffSettings(settings));
    await recordPostSaleAuditEvent({ tenantId: context.tenantId, userId: context.userId, entity: "post_sale_rule", entityId: "handoff", action: "post_sale.handoff.settings_updated", metadata: { enabled: settings.enabled } });
    return { ok: true, data: settings };
  } catch (error) {
    return { ok: false, error: safeFailure(error) };
  }
}

/** Estado atual da troca automática de corretor (para a tela e para o diretor conferir). */
export async function getPostSaleHandoffSettingsAction(): Promise<ActionResult<PostSaleHandoffSettings & { canEdit: boolean }>> {
  try {
    const context = await authorizedContext();
    const settings = parsePostSaleHandoffSettings(await getSystemSetting(postSaleHandoffSettingKey(context.tenantId)).catch(() => null));
    return { ok: true, data: { ...settings, canEdit: context.role === "director" } };
  } catch (error) {
    return { ok: false, error: safeFailure(error) };
  }
}

/**
 * "Retomar agora" (09/11): sends the reminder of one unanswered survey right away (opening again, or the
 * last question as free text). One per step: a second click on the same step returns the same message.
 */
export async function resumePostSaleSurveyAction(rawSurveyId: unknown): Promise<ActionResult<{ duplicate: boolean }>> {
  try {
    const context = await authorizedContext();
    const surveyId = z.string().trim().min(1).max(80).parse(rawSurveyId);
    const db = getDatabase();
    const branchFilter = context.role === "manager" ? context.branchId : undefined;
    const [row] = await db.select({ survey: schema.postSaleSurveys })
      .from(schema.postSaleSurveys)
      .innerJoin(schema.leads, and(eq(schema.leads.id, schema.postSaleSurveys.leadId), eq(schema.leads.tenantId, schema.postSaleSurveys.tenantId)))
      .leftJoin(schema.leadQueues, and(eq(schema.leadQueues.id, schema.leads.queueId), eq(schema.leadQueues.tenantId, schema.leads.tenantId)))
      .where(and(
        eq(schema.postSaleSurveys.id, surveyId),
        eq(schema.postSaleSurveys.tenantId, context.tenantId),
        branchFilter ? sql`coalesce(${schema.leads.branchId}, ${schema.leadQueues.branchId}) = ${branchFilter}` : undefined,
      )).limit(1);
    const survey = row?.survey;
    if (!survey) throw new PostSaleActionError("Pesquisa não encontrada.");
    if (!["sent", "answering"].includes(survey.status)) throw new PostSaleActionError("Esta pesquisa já foi encerrada.");
    if (survey.ruleKey === "R0") throw new PostSaleActionError("A conversa \"Cliente voltou a escrever\" não tem retomada manual.");
    if (!canResumePostSaleNow({ lastReplyAt: survey.lastReplyAt, channelType: survey.channelType, now: new Date() })) {
      throw new PostSaleActionError("A janela de 24 h do número oficial fechou. Só dá para retomar quando o cliente escrever de novo.");
    }
    const reference = survey.lastReplyAt ?? survey.sentAt ?? survey.createdAt;
    // Same key as the automatic reminder of this step: the button and the job never send two (Vigia).
    if (survey.reminderSentAt && survey.reminderSentAt >= reference) return { ok: true, data: { duplicate: true } };
    const outbound = await sendPostSaleNudge(survey, survey.lastReplyAt ? "question" : "opening", String(reference.getTime()));
    if (["failed", "cancelled", "expired", "skipped"].includes(outbound.status)) throw new PostSaleActionError("Não foi possível enviar pelo número de origem.");
    await recordPostSaleAuditEvent({ tenantId: context.tenantId, userId: context.userId, entity: "post_sale_survey", entityId: survey.id, action: "post_sale_survey.resumed", metadata: { leadId: survey.leadId, duplicate: Boolean(outbound.duplicate) } });
    return { ok: true, data: { duplicate: Boolean(outbound.duplicate) } };
  } catch (error) {
    return { ok: false, error: safeFailure(error) };
  }
}

export async function markPostSaleAlertHandledAction(rawSurveyId: unknown): Promise<ActionResult<{ changed: boolean }>> {
  try {
    const context = await authorizedContext();
    const surveyId = z.string().trim().min(1).max(80).parse(rawSurveyId);
    const target = await loadPostSaleAlertTarget(context, surveyId);
    if (!target) throw new PostSaleActionError("Alerta não encontrado ou fora do seu escopo.");
    if (target.alertsHandledAt) return { ok: true, data: { changed: false } };
    const reasons = postSaleAlertReasons(target);
    if (!reasons.length) return { ok: true, data: { changed: false } };

    const now = new Date();
    const managerScope = context.role === "manager" ? sql`exists (
      select 1
      from leads as post_sale_alert_lead
      left join lead_queues as post_sale_alert_queue
        on post_sale_alert_queue.id = post_sale_alert_lead.queue_id
        and post_sale_alert_queue.tenant_id = post_sale_alert_lead.tenant_id
      where post_sale_alert_lead.id = ${schema.postSaleSurveys.leadId}
        and post_sale_alert_lead.tenant_id = ${context.tenantId}
        and post_sale_alert_lead.deleted_at is null
        and coalesce(post_sale_alert_lead.branch_id, post_sale_alert_queue.branch_id) = ${context.branchId}
    )` : undefined;
    const changed = await getDatabase().transaction(async (tx) => {
      const [updated] = await tx.update(schema.postSaleSurveys).set({ alertsHandledAt: now }).where(and(
        eq(schema.postSaleSurveys.id, surveyId),
        eq(schema.postSaleSurveys.tenantId, context.tenantId),
        isNull(schema.postSaleSurveys.alertsHandledAt),
        managerScope,
      )).returning({ id: schema.postSaleSurveys.id });
      if (!updated) return false;

      await tx.update(schema.notifications).set({ readAt: now, message: "Alerta de pós-venda tratado pela gestão." }).where(and(
        eq(schema.notifications.tenantId, context.tenantId),
        eq(schema.notifications.leadId, target.leadId),
        eq(schema.notifications.type, "post_sale_alert"),
        sql`${schema.notifications.idempotencyKey} like ${`post-sale-alert:${surveyId}:%`}`,
        isNull(schema.notifications.readAt),
      ));
      await tx.insert(schema.auditLogs).values({
        id: randomUUID(),
        userId: context.userId,
        entidade: "post_sale_survey",
        entidadeId: surveyId,
        acao: "post_sale_alert.handled",
        metadata: { source: "post_sale_audit", tenantId: context.tenantId, leadId: target.leadId, reasons },
        createdAt: now,
      });
      return true;
    });
    return { ok: true, data: { changed } };
  } catch (error) {
    return { ok: false, error: safeFailure(error) };
  }
}


/** Confere que filas, unidades e corretores escolhidos existem nesta empresa. */
async function assertAutoRuleReferences(tenantId: string, input: { filters: { queueIds: string[]; branchIds: string[] }; pilot: { queueIds: string[]; brokerIds: string[] } }) {
  const db = getDatabase();
  const queueIds = [...new Set([...input.filters.queueIds, ...input.pilot.queueIds])];
  const branchIds = [...new Set(input.filters.branchIds)];
  const brokerIds = [...new Set(input.pilot.brokerIds)];
  const [queues, branches, brokers] = await Promise.all([
    queueIds.length ? db.select({ id: schema.leadQueues.id }).from(schema.leadQueues).where(and(eq(schema.leadQueues.tenantId, tenantId), inArray(schema.leadQueues.id, queueIds), isNull(schema.leadQueues.deletedAt))) : [],
    branchIds.length ? db.select({ id: schema.branches.id }).from(schema.branches).where(and(eq(schema.branches.tenantId, tenantId), inArray(schema.branches.id, branchIds))) : [],
    brokerIds.length ? db.select({ id: schema.tenantMemberships.userId }).from(schema.tenantMemberships).where(and(eq(schema.tenantMemberships.tenantId, tenantId), inArray(schema.tenantMemberships.userId, brokerIds))) : [],
  ]);
  if (queues.length !== queueIds.length) throw new PostSaleActionError("Uma das filas escolhidas não existe mais. Atualize a página.");
  if (branches.length !== branchIds.length) throw new PostSaleActionError("Uma das unidades escolhidas não existe mais. Atualize a página.");
  if (new Set(brokers.map((row) => row.id)).size !== brokerIds.length) throw new PostSaleActionError("Um dos corretores escolhidos não está mais na empresa. Atualize a página.");
}

/**
 * Régua automática (R1 a R5): liga ou desliga uma regra e ajusta atraso, filtros, limite e piloto.
 * Só diretor. Fica em `post_sale_rules`; sem a tabela, avisa que o SQL ainda não rodou.
 */
export async function savePostSaleAutoRuleAction(raw: unknown): Promise<ActionResult<AutoRuleSettings>> {
  try {
    const context = await authorizedContext();
    if (context.role !== "director") throw new PostSaleActionError("Apenas diretores podem alterar a régua automática.");
    const input = autoRuleSettingsInputSchema.parse(raw);
    await assertAutoRuleReferences(context.tenantId, input);
    const saved = await saveAutoRule(context.tenantId, input, context.userId);
    await recordPostSaleAuditEvent({ tenantId: context.tenantId, userId: context.userId, entity: "post_sale_rule", entityId: input.key, action: "post_sale.auto_rule.updated", metadata: {
      enabled: saved.enabled,
      delayBusinessDays: saved.delayBusinessDays,
      dailyLimit: saved.dailyLimit,
      filters: { queues: saved.filters.queueIds.length, branches: saved.filters.branchIds.length, leadTypes: saved.filters.leadTypes },
      pilot: { queues: saved.pilot.queueIds.length, brokers: saved.pilot.brokerIds.length },
    } });
    return { ok: true, data: saved };
  } catch (error) {
    return { ok: false, error: safeFailure(error) };
  }
}

/**
 * Limite da empresa por dia na régua automática (25/11): soma de R1 a R5, dividido entre as regras ligadas.
 * Só diretor. Fica em system_settings (`post_sale_auto_daily_limit_<tenantId>`) e cada mudança é auditada.
 */
export async function savePostSaleAutoDailyLimitAction(raw: unknown): Promise<ActionResult<{ limit: number }>> {
  try {
    const context = await authorizedContext();
    if (context.role !== "director") throw new PostSaleActionError("Apenas diretores podem alterar o limite da régua automática.");
    const { limit } = tenantAutoDailyLimitInputSchema.parse(raw);
    const previous = await loadTenantAutoDailyLimit(context.tenantId);
    await setSystemSetting(postSaleAutoDailyLimitKey(context.tenantId), String(limit));
    await recordPostSaleAuditEvent({ tenantId: context.tenantId, userId: context.userId, entity: "post_sale_rule", entityId: "daily_limit", action: "post_sale.auto_rule.daily_limit_updated", metadata: { previous, limit } });
    return { ok: true, data: { limit } };
  } catch (error) {
    return { ok: false, error: safeFailure(error) };
  }
}

/** Prévia "amanhã sairiam N mensagens" com as configurações em edição. Só diretor; não grava nada. */
export async function previewPostSaleAutoRuleAction(raw: unknown): Promise<ActionResult<AutoRulePreview>> {
  try {
    const context = await authorizedContext();
    if (context.role !== "director") throw new PostSaleActionError("Apenas diretores podem ver a prévia da régua automática.");
    const input = autoRuleSettingsInputSchema.parse(raw);
    const preview = await previewAutoRule(context, { ...input, updatedAt: null });
    return { ok: true, data: preview };
  } catch (error) {
    return { ok: false, error: safeFailure(error) };
  }
}

/**
 * "Reenviar as que falharam" (09/11): pesquisas de uma campanha manual que falharam no envio (outbox
 * failed/cancelled/expired, inclusive a abertura aceita e depois recusada pela Meta, ex. 131042) ou foram
 * puladas por canal/template. Reavalia o público só desses leads com as regras atuais e devolve a mesma
 * linha para a fila com uma chave nova no outbox. Diretor; gestor só na campanha da unidade dele.
 */
export async function retryFailedPostSaleCampaignAction(campaignId: string): Promise<ActionResult<PostSaleRetryResult>> {
  try {
    const context = await authorizedContext();
    const validId = z.string().trim().min(1).max(80).parse(campaignId);
    const [campaign] = await getDatabase().select().from(schema.postSaleCampaigns).where(and(
      eq(schema.postSaleCampaigns.id, validId),
      eq(schema.postSaleCampaigns.tenantId, context.tenantId),
    )).limit(1);
    if (!campaign) throw new PostSaleActionError("Campanha não encontrada.");
    if (context.role === "manager" && campaign.createdBy !== context.userId) {
      const savedAudience = postSaleAudienceSchema.parse(campaign.audience);
      if (!(await campaignIsInManagerBranch(context.tenantId, context.branchId, savedAudience))) {
        throw new PostSaleActionError("Esta campanha não pertence à sua unidade.");
      }
    }
    if (campaign.kind !== "manual" || campaign.ruleKey) throw new PostSaleActionError("Só campanhas manuais podem ser reenviadas por aqui.");
    if (campaign.status === "draft") throw new PostSaleActionError("Esta campanha ainda não foi iniciada.");
    const result = await retryFailedPostSaleSurveys(context, campaign);
    if (!result.retryable) throw new PostSaleActionError("Nenhuma pesquisa desta campanha está para reenviar.");
    const { retryable, ...data } = result;
    await recordPostSaleAudit({ tenantId: context.tenantId, userId: context.userId, campaignId: campaign.id, action: "post_sale_campaign.retried", metadata: { retryable, ...data } });
    return { ok: true, data };
  } catch (error) {
    return { ok: false, error: safeFailure(error) };
  }
}

/** "O que sai hoje": prévia por regra ligada, sem gravar nada. Diretor e gestor veem. */
export async function previewPostSaleTodayAction(): Promise<ActionResult<Awaited<ReturnType<typeof previewAutoRulesToday>>>> {
  try {
    const context = await authorizedContext();
    return { ok: true, data: await previewAutoRulesToday(context) };
  } catch (error) {
    return { ok: false, error: safeFailure(error) };
  }
}

const forceRuleInput = z.object({
  key: z.enum(AUTO_RULE_KEYS),
  milestoneDay: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Escolha o dia do marco."),
});

/**
 * Envio forçado de uma regra para os leads cujo marco caiu num dia (ex.: R1 de todos os aceitos ontem), sem o
 * limite diário. Só diretor, com a regra ligada. Mesmo seletor, canal, texto e idempotência do motor: quem já
 * recebeu não recebe de novo.
 */
export async function forcePostSaleAutoRuleAction(raw: unknown): Promise<ActionResult<{ started: number; eligible: number; alreadyStarted: number; failed: number }>> {
  try {
    const context = await authorizedContext();
    if (context.role !== "director") throw new PostSaleActionError("Apenas diretores podem forçar o envio da régua.");
    const input = forceRuleInput.parse(raw);
    const state = await loadAutoRules(context.tenantId);
    if (!state.rules.find((rule) => rule.key === input.key)?.enabled) throw new PostSaleActionError(`Ligue a ${input.key} em Automações antes de forçar o envio.`);
    const result = await forcePostSaleAutoRuleForMilestoneDay({ tenantId: context.tenantId, key: input.key, milestoneDay: input.milestoneDay });
    if ("lease" in result && result.lease === "busy") throw new PostSaleActionError("A régua está rodando agora. Tente de novo em 1 minuto.");
    const stats = result.rules[input.key];
    const data = { started: stats?.started ?? 0, eligible: stats?.eligible ?? 0, alreadyStarted: result.alreadyStarted, failed: result.enqueueFailed };
    await recordPostSaleAuditEvent({ tenantId: context.tenantId, userId: context.userId, entity: "post_sale_rule", entityId: input.key, action: "post_sale.auto_rule.forced", metadata: { milestoneDay: input.milestoneDay, ...data } });
    return { ok: true, data };
  } catch (error) {
    return { ok: false, error: safeFailure(error) };
  }
}

export type PostSaleTemplatePackNumber = {
  wabaId: string;
  numbers: string[];
  templates: Array<{ name: string; status: PostSalePackStatus; rejectedReason: string | null }>;
};

export type PostSaleTemplatePackView = {
  canSubmit: boolean;
  numbers: PostSaleTemplatePackNumber[];
  /** Resultado do último envio (só na resposta do envio). */
  failures?: Array<{ wabaId: string; name: string; error: string }>;
};

async function loadPostSaleTemplatePack(tenantId: string): Promise<PostSaleTemplatePackNumber[]> {
  const wabas = await listTenantMetaWabaNumbers(tenantId);
  if (!wabas.length) return [];
  const rows = await getDatabase().select({
    wabaId: schema.metaWhatsAppTemplates.wabaId,
    name: schema.metaWhatsAppTemplates.name,
    status: schema.metaWhatsAppTemplates.status,
    language: schema.metaWhatsAppTemplates.language,
    category: schema.metaWhatsAppTemplates.category,
    bodyText: schema.metaWhatsAppTemplates.bodyText,
    variables: schema.metaWhatsAppTemplates.variablesJson,
    buttons: schema.metaWhatsAppTemplates.buttonsJson,
    rejectedReason: schema.metaWhatsAppTemplates.rejectedReason,
  }).from(schema.metaWhatsAppTemplates).where(and(
    eq(schema.metaWhatsAppTemplates.tenantId, tenantId),
    inArray(schema.metaWhatsAppTemplates.wabaId, wabas.map((waba) => waba.wabaId)),
    inArray(schema.metaWhatsAppTemplates.name, POST_SALE_PACK_NAMES),
    eq(schema.metaWhatsAppTemplates.language, "pt_BR"),
    isNull(schema.metaWhatsAppTemplates.deletedAt),
  ));
  return wabas.map((waba) => ({
    wabaId: waba.wabaId,
    numbers: waba.numbers,
    templates: POST_SALE_TEMPLATE_PACK.map((template) => {
      const row = rows.find((item) => item.wabaId === waba.wabaId && item.name === template.name);
      return { name: template.name, status: postSalePackStatus(template, row), rejectedReason: row?.rejectedReason ?? null };
    }),
  }));
}

/** Modelos Meta do pós-venda em cada número oficial da empresa (10/12/2026). */
export async function getPostSaleTemplatePackAction(): Promise<ActionResult<PostSaleTemplatePackView>> {
  try {
    const context = await authorizedContext();
    return { ok: true, data: { canSubmit: context.role === "director", numbers: await loadPostSaleTemplatePack(context.tenantId) } };
  } catch (error) {
    return { ok: false, error: safeFailure(error) };
  }
}

/** Envia à Meta, em todos os números oficiais, os modelos do pós-venda que ainda não existem lá. Só a direção. */
export async function submitPostSaleTemplatePackAction(): Promise<ActionResult<PostSaleTemplatePackView>> {
  try {
    const context = await authorizedContext();
    if (context.role !== "director") throw new PostSaleActionError("Só a direção pode enviar modelos para a Meta.");
    const before = await loadPostSaleTemplatePack(context.tenantId);
    if (!before.length) throw new PostSaleActionError("Nenhum número oficial do WhatsApp ativo nesta empresa.");
    const results = await createTemplatesOnEveryWaba(
      context.tenantId,
      context.userId,
      (wabaId) => {
        const statuses = new Map((before.find((item) => item.wabaId === wabaId)?.templates ?? []).map((item) => [item.name, item.status] as const));
        return postSalePackToSubmit(statuses).map(toPostSaleTemplatePayload);
      },
      isTemplateAlreadyExistsError,
    );
    const failures = results.flatMap((result) => result.failed.map((failure) => ({ wabaId: result.wabaId, ...failure })));
    await recordPostSaleAuditEvent({
      tenantId: context.tenantId, userId: context.userId, entity: "post_sale_rule", entityId: "template_pack", action: "post_sale.template_pack.submitted",
      metadata: { created: results.reduce((sum, result) => sum + result.created.length, 0), alreadyThere: results.reduce((sum, result) => sum + result.alreadyThere.length, 0), failed: failures.length, wabas: results.length },
    });
    return { ok: true, data: { canSubmit: true, numbers: await loadPostSaleTemplatePack(context.tenantId), failures } };
  } catch (error) {
    return { ok: false, error: safeFailure(error) };
  }
}

/* ─── Ninguém sem retorno (10/12/2026): lembrete, tarefa ao corretor e vigia ─── */

export type PostSaleFollowThroughView = {
  canEdit: boolean;
  settings: FollowThroughSettings;
  contactRuleEnabled: boolean;
  closingRuleEnabled: boolean;
  /** Leads aceitos há mais de 36 h (até 7 dias), abertos, fora do fechamento e sem confirmação de contato. */
  missingContact: number;
  examples: Array<{ leadId: string; name: string; brokerName: string | null; assignedAt: string }>;
  /** Tarefas de confirmação vencidas há mais de 1 dia, ainda abertas. */
  overdueTasks: number;
};

async function loadFollowThrough(tenantId: string, canEdit: boolean, now = new Date()): Promise<PostSaleFollowThroughView> {
  const db = getDatabase();
  const settings = parseFollowThroughSettings(await getSystemSetting(followThroughSettingKey(tenantId)).catch(() => null));
  const rules = await loadAutoRules(tenantId).catch(() => ({ ready: false, rules: [] as AutoRuleSettings[] }));
  const from = new Date(now.getTime() - 7 * 86_400_000);
  const to = new Date(now.getTime() - FOLLOW_THROUGH_LIMITS.watcherAfterHours * 3_600_000);
  const missing = db.select({ leadId: schema.leads.id, name: schema.leads.nome, brokerName: schema.user.name, assignedAt: schema.leads.assignedAt })
    .from(schema.leads)
    .leftJoin(schema.user, eq(schema.user.id, schema.leads.corretorId))
    .where(and(
      eq(schema.leads.tenantId, tenantId),
      isNull(schema.leads.deletedAt),
      isNull(schema.leads.archivedAt),
      inArray(schema.leads.status, AUTO_RULE_OPEN_STATUSES.filter((status) => status !== "documentation_pending" && status !== "under_analysis")),
      eq(schema.leads.distributionStatus, "assigned"),
      gte(schema.leads.assignedAt, from),
      sql`${schema.leads.assignedAt} <= ${to}`,
      sql`${schema.leads.corretorId} is not null`,
      sql`not exists (select 1 from ${schema.postSaleSurveys} s where s.tenant_id = ${schema.leads.tenantId} and s.lead_id = ${schema.leads.id} and s.rule_key in ('R1', 'C2') and s.created_at >= ${schema.leads.assignedAt})`,
    ))
    .orderBy(schema.leads.assignedAt);
  const [rows, [overdue]] = await Promise.all([
    missing.limit(200),
    db.select({ count: sql<number>`count(*)::int` }).from(schema.leadTasks).where(and(
      eq(schema.leadTasks.tenantId, tenantId),
      sql`${schema.leadTasks.id} like 'post-sale-task:%'`,
      isNull(schema.leadTasks.completedAt),
      sql`${schema.leadTasks.dueAt} < ${new Date(now.getTime() - 86_400_000)}`,
    )),
  ]);
  return {
    canEdit,
    settings,
    contactRuleEnabled: rules.rules.some((rule) => rule.key === "R1" && rule.enabled),
    closingRuleEnabled: rules.rules.some((rule) => rule.key === "C2" && rule.enabled),
    missingContact: rows.length,
    examples: rows.slice(0, 8).map((row) => ({ leadId: row.leadId, name: row.name ?? "Lead sem nome", brokerName: row.brokerName ?? null, assignedAt: (row.assignedAt ?? now).toISOString() })),
    overdueTasks: overdue?.count ?? 0,
  };
}

export async function getPostSaleFollowThroughAction(): Promise<ActionResult<PostSaleFollowThroughView>> {
  try {
    const context = await authorizedContext();
    return { ok: true, data: await loadFollowThrough(context.tenantId, context.role === "director") };
  } catch (error) {
    return { ok: false, error: safeFailure(error) };
  }
}

export async function savePostSaleFollowThroughAction(raw: unknown): Promise<ActionResult<PostSaleFollowThroughView>> {
  try {
    const context = await authorizedContext();
    if (context.role !== "director") throw new PostSaleActionError("Só a direção pode alterar o lembrete e a tarefa do pós-venda.");
    const next = followThroughInputSchema.parse(raw);
    const previous = parseFollowThroughSettings(await getSystemSetting(followThroughSettingKey(context.tenantId)).catch(() => null));
    await setSystemSetting(followThroughSettingKey(context.tenantId), JSON.stringify(next));
    await recordPostSaleAuditEvent({ tenantId: context.tenantId, userId: context.userId, entity: "post_sale_rule", entityId: "follow_through", action: "post_sale.follow_through.updated", metadata: { previous, next } });
    return { ok: true, data: await loadFollowThrough(context.tenantId, true) };
  } catch (error) {
    return { ok: false, error: safeFailure(error) };
  }
}
