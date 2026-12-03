"use server";

import { createHash } from "node:crypto";
import { redirect } from "next/navigation";
import {
  createPlatformTenant,
  TenantCnpjAlreadyExistsError,
  createTenantAccess,
  setPlatformTenantStatus,
  terminateSession,
  purgeUserLGPD,
  getPlatformAuditLogs,
  getTenantAuditLogs,
  getAuditTenantOptions,
  normalizeAuditTenantId,
} from "@/features/platform-admin/service";
import { startPurgeJob, processPurgeJob } from "@/features/platform-admin/purge-job";

export type TenantCreateActionState = { error?: string };
import { getDatabase, schema } from "@/shared/db";
import { and, eq } from "drizzle-orm";
import { runSlaSweep } from "@/features/leads/sla";
import { sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { getRequiredPlatformAdmin } from "@/shared/auth/platform-admin";
import { getSystemSetting, setSystemSetting } from "@/features/system-settings/queries";
import { saveAiBudgetUsd } from "@/features/ai-gateway/anthropic-budget";
import { AI_BUDGET_SETTING } from "@/features/ai-gateway/anthropic-budget-domain";
import { z } from "zod";
import { provisionDefaultMarketingRole } from "@/features/custom-roles/service";
import { notificationCapabilities, notificationCapabilitySettingKey } from "@/features/notifications/catalog";
import { resetPlatformUserRouteOnboarding } from "@/features/onboarding/route-onboarding-service";
import { runLeadDistributionProcessor } from "@/features/lead-distribution/jobs";
import { FEATURE_FLAGS } from "@/shared/feature-flags/catalog";
import { runLeadEffectOutboxProcessor } from "@/features/leads/webhooks/services/lead-effect-outbox";
import { META_LEAD_ADS_PLATFORM_SETTINGS } from "@/features/communication-channels/meta-lead-ads-platform";
import { CLEAN_UI_FEATURE, CLEAN_UI_LEGACY_TENANTS_SETTING } from "@/features/clean-ui/feature";
import { REALTIME_SYNC_FEATURE } from "@/features/notifications/realtime-sync";
import { SYSTEM_REPORT_DESTINATION_KEY, SYSTEM_REPORT_ENABLED_KEY } from "@/features/system-report/message";
import { DEFAULT_META_OUTBOUND_STALE_AFTER_HOURS, META_OUTBOUND_STALE_AFTER_HOURS_SETTING } from "@/features/communication-channels/outbound-service";
import { directorLiteStyleSettingKey } from "@/features/director-lite/style-flag";
import { liveStatusSettingKey } from "@/features/live-status/flag";
import { brokerAdContextSettingKey } from "@/features/leads/broker-ad-context-flag";
import { acceptHandoffSettingKey } from "@/features/broker-workspace/whatsapp-handoff/flag";
import { customerWaitingSettingKey, customerWaitingSinceKey } from "@/features/customer-waiting/flag";
import { dutyShiftReminderSettingKey } from "@/features/lead-distribution/duty-shift-reminder-flag";
import { aiAudioTranscriptionSettingKey } from "@/features/ai-agent/audio-transcription/flag";
import { sasaDynamicAiSettingKey } from "@/features/sasa/dynamic-ai-flag";
import { AGENT_DIRECTOR_MODEL_SETTING, agentDirectorWritesSettingKey } from "@/features/agent/settings";
import { qualificationContextAnalysisSettingKeys } from "@/features/ai-agent/qualification-context-analysis-settings";
import { EXTENSION_PILOT_USERS_SETTING } from "@/features/browser-extension/pilot";

async function requirePlatformTenantTarget(tenantId: string) {
  const parsedTenantId = z.string().uuid().safeParse(tenantId);
  if (!parsedTenantId.success) throw new Error("Empresa inválida.");

  const [tenant] = await getDatabase()
    .select({ id: schema.tenants.id })
    .from(schema.tenants)
    .where(eq(schema.tenants.id, parsedTenantId.data))
    .limit(1);

  if (!tenant) throw new Error("Empresa não encontrada.");
  return tenant.id;
}

function boundedDistributionSetting(value: FormDataEntryValue | null, fallback: number, min: number, max: number) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= min && parsed <= max ? String(parsed) : String(fallback);
}

export async function updateLeadDistributionJobsSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const db = getDatabase();
  const now = new Date();
  const values = {
    enabled: formData.get("enabled") === "true" ? "true" : "false",
    batchSize: boundedDistributionSetting(formData.get("batchSize"), 25, 1, 100),
    maxAttempts: boundedDistributionSetting(formData.get("maxAttempts"), 8, 1, 20),
    retryBaseSeconds: boundedDistributionSetting(formData.get("retryBaseSeconds"), 60, 15, 3600),
    leaseSeconds: boundedDistributionSetting(formData.get("leaseSeconds"), 120, 30, 900),
    recoveryMinutes: boundedDistributionSetting(formData.get("recoveryMinutes"), 5, 1, 60),
  };
  await Promise.all([
    setSystemSetting("feature_lead_distribution_jobs_enabled", values.enabled, now),
    setSystemSetting("lead_distribution_jobs_batch_size", values.batchSize, now),
    setSystemSetting("lead_distribution_jobs_max_attempts", values.maxAttempts, now),
    setSystemSetting("lead_distribution_jobs_retry_base_seconds", values.retryBaseSeconds, now),
    setSystemSetting("lead_distribution_jobs_lease_seconds", values.leaseSeconds, now),
    setSystemSetting("lead_distribution_jobs_recovery_minutes", values.recoveryMinutes, now),
  ]);
  await db.insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(), actorUserId: admin.userId, action: "lead_distribution_jobs.settings_updated",
    targetType: "system_settings", targetId: "lead_distribution_jobs", metadata: values, createdAt: now,
  });
}

export async function runLeadDistributionJobsAction() {
  const admin = await getRequiredPlatformAdmin();
  const result = await runLeadDistributionProcessor();
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(), actorUserId: admin.userId, action: "lead_distribution_jobs.run_requested",
    targetType: "lead_distribution_jobs", targetId: "global", metadata: result, createdAt: new Date(),
  });
}

export async function resetUserRouteOnboardingAction(formData: FormData) {
  const userId = String(formData.get("userId") ?? "").trim();
  const tenantId = String(formData.get("tenantId") ?? "").trim();
  if (!userId || !tenantId) throw new Error("Usuário e corretora são obrigatórios.");
  await resetPlatformUserRouteOnboarding(userId, tenantId);
}

export async function updateCentralAtencaoSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const db = getDatabase();
  const enabled = formData.get("centralAtencaoEnabled") === "true" ? "true" : "false";
  const stagnantDaysRaw = Number(formData.get("stagnantDays"));
  const stagnantDays = Number.isInteger(stagnantDaysRaw) && stagnantDaysRaw >= 1 && stagnantDaysRaw <= 30 ? String(stagnantDaysRaw) : "3";
  const now = new Date();

  for (const [key, value] of [
    ["feature_central_atencao_enabled", enabled],
    ["feature_central_atencao_stagnant_days", stagnantDays],
  ] as const) {
    await setSystemSetting(key, value, now);
  }

  await db.insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(),
    actorUserId: admin.userId,
    action: "update_central_atencao_settings",
    targetType: "system_settings",
    targetId: "central_atencao",
    metadata: { enabled, stagnantDays },
    createdAt: now,
  });

}

export async function updateGlobalSearchSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const db = getDatabase();
  const enabled = formData.get("globalSearchEnabled") === "true" ? "true" : "false";
  const now = new Date();
  await setSystemSetting("feature_global_search_enabled", enabled, now);
  await db.insert(schema.platformAuditLogs).values({ id: crypto.randomUUID(), actorUserId: admin.userId, action: "update_global_search_settings", targetType: "system_settings", targetId: "global_search", metadata: { enabled }, createdAt: now });
}

export async function updateBrokerWorkspaceSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const enabled = formData.get("brokerWorkspaceEnabled") === "true" ? "true" : "false";
  const now = new Date();
  await setSystemSetting("feature_broker_workspace_enabled", enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(),
    actorUserId: admin.userId,
    action: "broker_workspace.global_feature_updated",
    targetType: "system_settings",
    targetId: "broker_workspace",
    metadata: { enabled },
    createdAt: now,
  });
}

export async function updateBrokerClientWalletLiteSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const input = z.object({ enabled: z.enum(["true", "false"]) }).parse({ enabled: formData.get("enabled") });
  const now = new Date();
  const flag = FEATURE_FLAGS.BROKER_CLIENT_WALLET_LITE;
  await setSystemSetting(flag.key, input.enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(),
    actorUserId: admin.userId,
    action: "broker_client_wallet_lite.global_feature_updated",
    targetType: "system_settings",
    targetId: flag.key,
    metadata: { enabled: input.enabled === "true" },
    createdAt: now,
  });
}

export async function updateBrokerSaleRegistrationV2SettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const input = z.object({ enabled: z.enum(["true", "false"]) }).parse({ enabled: formData.get("enabled") });
  const now = new Date();
  const flag = FEATURE_FLAGS.BROKER_SALE_REGISTRATION_V2;
  await setSystemSetting(flag.key, input.enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(),
    actorUserId: admin.userId,
    action: "broker_sale_registration_v2.global_feature_updated",
    targetType: "system_settings",
    targetId: flag.key,
    metadata: { enabled: input.enabled === "true" },
    createdAt: now,
  });
}

export async function updateConversationMediaSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const enabled = formData.get("conversationMediaEnabled") === "true" ? "true" : "false";
  const now = new Date();
  await setSystemSetting("feature_conversation_media_enabled", enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(),
    actorUserId: admin.userId,
    action: "conversation_media.global_feature_updated",
    targetType: "system_settings",
    targetId: "conversation_media",
    metadata: { enabled },
    createdAt: now,
  });
}

export async function updateBrokerAvailabilityOnboardingSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const enabled = formData.get("brokerAvailabilityOnboardingEnabled") === "true" ? "true" : "false";
  const now = new Date();
  await setSystemSetting("feature_broker_availability_onboarding_enabled", enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(),
    actorUserId: admin.userId,
    action: "broker_availability_onboarding.global_feature_updated",
    targetType: "system_settings",
    targetId: "broker_availability_onboarding",
    metadata: { enabled },
    createdAt: now,
  });
}

export async function updateWorkflowAutomationSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const enabled = formData.get("workflowAutomationEnabled") === "true" ? "true" : "false";
  const now = new Date();
  await setSystemSetting("feature_workflow_automation_enabled", enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(),
    actorUserId: admin.userId,
    action: "workflow_automation.global_feature_updated",
    targetType: "system_settings",
    targetId: "workflow_automation",
    metadata: { enabled },
    createdAt: now,
  });
}

export async function updateReportingCenterSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const enabled = formData.get("reportingCenterEnabled") === "true" ? "true" : "false";
  const now = new Date();
  await setSystemSetting("feature_reporting_center_enabled", enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(), actorUserId: admin.userId, action: "reporting_center.global_feature_updated",
    targetType: "system_settings", targetId: "reporting_center", metadata: { enabled }, createdAt: now,
  });
}

export async function updateNegotiationsAreaSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const rawEnabled = formData.get("enabled");
  const enabled = rawEnabled === null ? "false" : z.enum(["true", "false"]).parse(rawEnabled);
  const now = new Date();
  await setSystemSetting(FEATURE_FLAGS.NEGOTIATIONS_AREA.key, enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(),
    actorUserId: admin.userId,
    action: "negotiations_area.global_feature_updated",
    targetType: "system_settings",
    targetId: "negotiations_area",
    metadata: { enabled },
    createdAt: now,
  });
  revalidatePath("/negociacoes");
}

export async function updateLeadCommercialValuesSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const rawEnabled = formData.get("enabled");
  const enabled = rawEnabled === null ? "false" : z.enum(["true", "false"]).parse(rawEnabled);
  const now = new Date();
  const key = FEATURE_FLAGS.LEAD_COMMERCIAL_VALUES.key;
  await setSystemSetting(key, enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(),
    actorUserId: admin.userId,
    action: "lead_commercial_values.global_feature_updated",
    targetType: "system_settings",
    targetId: key,
    metadata: { enabled },
    createdAt: now,
  });
  revalidatePath("/leads");
  revalidatePath("/super-admin/settings");
}

export async function updateCleanUiOperationalSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const enabled = formData.get("cleanUiOperationalEnabled") === "true" ? "true" : "false";
  const now = new Date();
  await setSystemSetting(CLEAN_UI_FEATURE, enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(), actorUserId: admin.userId, action: "clean_ui_operational.global_feature_updated",
    targetType: "system_settings", targetId: "clean_ui_operational", metadata: { enabled }, createdAt: now,
  });
}

export async function updateCleanUiOperationalLegacyTenantAction(tenantId: string, formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const input = z.object({ enabled: z.enum(["true", "false"]) }).parse({ enabled: formData.get("enabled") });
  const targetTenantId = await requirePlatformTenantTarget(tenantId);
  const now = new Date();
  const current = await getSystemSetting(CLEAN_UI_LEGACY_TENANTS_SETTING);
  let tenantIds: string[] = [];
  try {
    const parsed: unknown = JSON.parse(current ?? "[]");
    if (Array.isArray(parsed)) tenantIds = parsed.filter((value): value is string => typeof value === "string");
  } catch { /* start from a safe empty exception list */ }
  const updated = input.enabled === "true" ? [...new Set([...tenantIds, targetTenantId])] : tenantIds.filter((storedTenantId) => storedTenantId !== targetTenantId);
  await setSystemSetting(CLEAN_UI_LEGACY_TENANTS_SETTING, JSON.stringify(updated), now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(), actorUserId: admin.userId, action: "clean_ui_operational.tenant_fallback_updated",
    targetType: "tenant", targetId: targetTenantId, metadata: { usingLegacyLayout: input.enabled === "true" }, createdAt: now,
  });
}

export async function updateInterfaceMotionSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const enabled = formData.get("interfaceMotionEnabled") === "true" ? "true" : "false";
  const now = new Date();

  await setSystemSetting("feature_interface_motion_enabled", enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(),
    actorUserId: admin.userId,
    action: "interface_motion_feature.updated",
    targetType: "system_settings",
    targetId: "interface_motion",
    metadata: { enabled },
    createdAt: now,
  });

}

export async function updateR2StorageSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const enabled = formData.get("r2StorageEnabled") === "true" ? "true" : "false";
  const now = new Date();
  await setSystemSetting("feature_r2_storage_enabled", enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(), actorUserId: admin.userId, action: "r2_storage_feature.updated",
    targetType: "system_settings", targetId: "r2_storage", metadata: { enabled }, createdAt: now,
  });
}

export async function updateInternalTeamChatSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const enabled = formData.get("internalTeamChatEnabled") === "true" ? "true" : "false";
  const now = new Date();
  await setSystemSetting(FEATURE_FLAGS.INTERNAL_TEAM_CHAT.key, enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(), actorUserId: admin.userId, action: "internal_team_chat_feature.updated",
    targetType: "system_settings", targetId: "internal_team_chat", metadata: { enabled }, createdAt: now,
  });
  revalidatePath("/super-admin/settings");
}
export async function updateMetaCloudWhatsAppSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const enabled = formData.get("metaCloudWhatsAppEnabled") === "true" ? "true" : "false";
  const now = new Date();
  await setSystemSetting("feature_whatsapp_meta_cloud_enabled", enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(), actorUserId: admin.userId, action: "meta_cloud_whatsapp_feature.updated",
    targetType: "system_settings", targetId: "whatsapp_meta_cloud", metadata: { enabled }, createdAt: now,
  });
}

export async function updateMetaLeadAdsSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const enabled = formData.get("metaLeadAdsEnabled") === "true" ? "true" : "false";
  const now = new Date();
  await setSystemSetting("feature_meta_lead_ads_enabled", enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(), actorUserId: admin.userId, action: "meta_lead_ads_feature.updated",
    targetType: "system_settings", targetId: "meta_lead_ads", metadata: { enabled }, createdAt: now,
  });
}

export async function updateSystemReportSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const enabled = formData.get("enabled") === "true" ? "true" : "false";
  const destination = String(formData.get("destination") ?? "").trim();
  const now = new Date();
  if (enabled === "true" && !destination) {
    throw new Error("Informe o WhatsApp de destino antes de ativar a central de report.");
  }
  await Promise.all([
    setSystemSetting(SYSTEM_REPORT_ENABLED_KEY, enabled, now),
    setSystemSetting(SYSTEM_REPORT_DESTINATION_KEY, destination, now),
  ]);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(),
    actorUserId: admin.userId,
    action: "system_report.settings_updated",
    targetType: "system_settings",
    targetId: "system_report",
    metadata: {
      enabled,
      destinationHash: destination ? createHash("sha256").update(destination.replace(/\D/g, "")).digest("hex") : null,
    },
    createdAt: now,
  });
}

export async function updateMetaLeadAdsPlatformIdentityAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const input = z.object({ partnerName: z.string().trim().min(2).max(80), businessId: z.string().trim().regex(/^\d{5,40}$/), supportWhatsApp: z.string().trim().min(8).max(32) }).parse({ partnerName: formData.get("partnerName"), businessId: formData.get("businessId"), supportWhatsApp: formData.get("supportWhatsApp") });
  const now = new Date();
  await Promise.all([
    setSystemSetting(META_LEAD_ADS_PLATFORM_SETTINGS.partnerName, input.partnerName, now),
    setSystemSetting(META_LEAD_ADS_PLATFORM_SETTINGS.businessId, input.businessId, now),
    setSystemSetting(META_LEAD_ADS_PLATFORM_SETTINGS.supportWhatsApp, input.supportWhatsApp, now),
  ]);
  await getDatabase().insert(schema.platformAuditLogs).values({ id: crypto.randomUUID(), actorUserId: admin.userId, action: "meta_lead_ads.platform_identity_updated", targetType: "system_settings", targetId: "meta_lead_ads_identity", metadata: input, createdAt: now });
}

export async function updateMetaLeadAdsPilotAction(tenantId: string, formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const input = z.object({ enabled: z.enum(["true", "false"]) }).parse({ enabled: formData.get("enabled") });
  const targetTenantId = await requirePlatformTenantTarget(tenantId);
  const key = META_LEAD_ADS_PLATFORM_SETTINGS.pilotTenantIds;
  const current = await getSystemSetting(key);
  let ids: string[] = [];
  try { const parsed: unknown = JSON.parse(current ?? "[]"); if (Array.isArray(parsed)) ids = parsed.filter((value): value is string => typeof value === "string"); } catch { /* recover to a safe empty pilot */ }
  const next = input.enabled === "true" ? [...new Set([...ids, targetTenantId])] : ids.filter((id) => id !== targetTenantId);
  const now = new Date();
  await setSystemSetting(key, JSON.stringify(next), now);
  await getDatabase().insert(schema.platformAuditLogs).values({ id: crypto.randomUUID(), actorUserId: admin.userId, action: "meta_lead_ads.tenant_pilot_updated", targetType: "tenant", targetId: targetTenantId, metadata: { enabled: input.enabled === "true" }, createdAt: now });
}

export async function updateDirectorLiteStylePilotAction(tenantId: string, formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const input = z.object({ enabled: z.enum(["true", "false"]) }).parse({ enabled: formData.get("enabled") });
  const targetTenantId = await requirePlatformTenantTarget(tenantId);
  const now = new Date();
  const key = directorLiteStyleSettingKey(targetTenantId);

  await setSystemSetting(key, input.enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(),
    actorUserId: admin.userId,
    action: "director_lite_style.tenant_pilot_updated",
    targetType: "tenant",
    targetId: targetTenantId,
    metadata: { enabled: input.enabled === "true" },
    createdAt: now,
  });
  revalidatePath(`/super-admin/tenants/${targetTenantId}`);
}

/** Faixa "Agora na operação" (status vivos, 27/10): liga e desliga por empresa, com auditoria. */
export async function updateLiveStatusPilotAction(tenantId: string, formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const input = z.object({ enabled: z.enum(["true", "false"]) }).parse({ enabled: formData.get("enabled") });
  const targetTenantId = await requirePlatformTenantTarget(tenantId);
  const now = new Date();

  await setSystemSetting(liveStatusSettingKey(targetTenantId), input.enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(),
    actorUserId: admin.userId,
    action: "live_status_strip.tenant_pilot_updated",
    targetType: "tenant",
    targetId: targetTenantId,
    metadata: { enabled: input.enabled === "true" },
    createdAt: now,
  });
  revalidatePath(`/super-admin/tenants/${targetTenantId}`);
}

/** Corretor vê o anúncio do lead (10/11): cartão "De onde veio", liga e desliga por empresa, com auditoria. */
export async function updateBrokerAdContextPilotAction(tenantId: string, formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const input = z.object({ enabled: z.enum(["true", "false"]) }).parse({ enabled: formData.get("enabled") });
  const targetTenantId = await requirePlatformTenantTarget(tenantId);
  const now = new Date();

  await setSystemSetting(brokerAdContextSettingKey(targetTenantId), input.enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(),
    actorUserId: admin.userId,
    action: "broker_ad_context.tenant_pilot_updated",
    targetType: "tenant",
    targetId: targetTenantId,
    metadata: { enabled: input.enabled === "true" },
    createdAt: now,
  });
  revalidatePath(`/super-admin/tenants/${targetTenantId}`);
}

/** Aceite com contador no Lite (11/11): piloto por empresa, com auditoria. */
export async function updateAcceptHandoffPilotAction(tenantId: string, formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const input = z.object({ enabled: z.enum(["true", "false"]) }).parse({ enabled: formData.get("enabled") });
  const targetTenantId = await requirePlatformTenantTarget(tenantId);
  const now = new Date();

  await setSystemSetting(acceptHandoffSettingKey(targetTenantId), input.enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(),
    actorUserId: admin.userId,
    action: "lite_accept_handoff.tenant_pilot_updated",
    targetType: "tenant",
    targetId: targetTenantId,
    metadata: { enabled: input.enabled === "true" },
    createdAt: now,
  });
  revalidatePath(`/super-admin/tenants/${targetTenantId}`);
}

/** Cliente aguardando o corretor (plano 04/11): desliga ou liga a observação por empresa, com auditoria. Ligar marca o início, sem acumulado. */
export async function updateCustomerWaitingModeAction(tenantId: string, formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const input = z.object({ mode: z.enum(["off", "observe"]) }).parse({ mode: formData.get("mode") });
  const targetTenantId = await requirePlatformTenantTarget(tenantId);
  const now = new Date();

  if (input.mode === "observe") await setSystemSetting(customerWaitingSinceKey(targetTenantId), now.toISOString(), now);
  await setSystemSetting(customerWaitingSettingKey(targetTenantId), input.mode, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(),
    actorUserId: admin.userId,
    action: "customer_waiting_guard.tenant_mode_updated",
    targetType: "tenant",
    targetId: targetTenantId,
    metadata: { mode: input.mode },
    createdAt: now,
  });
  revalidatePath(`/super-admin/tenants/${targetTenantId}`);
}

/** Liga ou desliga, por empresa, o lembrete WAHA 24 h antes do plantão. */
export async function updateDutyShiftReminderPilotAction(tenantId: string, formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const input = z.object({ enabled: z.enum(["true", "false"]) }).parse({ enabled: formData.get("enabled") });
  const targetTenantId = await requirePlatformTenantTarget(tenantId);
  const now = new Date();
  await setSystemSetting(dutyShiftReminderSettingKey(targetTenantId), input.enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(), actorUserId: admin.userId, action: "duty_shift_reminder_24h.tenant_pilot_updated",
    targetType: "tenant", targetId: targetTenantId, metadata: { enabled: input.enabled === "true" }, createdAt: now,
  });
  revalidatePath(`/super-admin/tenants/${targetTenantId}`);
}

/** Liga ou desliga, por empresa, a IA de qualificação ouvir os 2 primeiros áudios do lead. */
export async function updateAiAudioTranscriptionAction(tenantId: string, formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const input = z.object({ enabled: z.enum(["true", "false"]) }).parse({ enabled: formData.get("enabled") });
  const targetTenantId = await requirePlatformTenantTarget(tenantId);
  const now = new Date();
  await setSystemSetting(aiAudioTranscriptionSettingKey(targetTenantId), input.enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(), actorUserId: admin.userId, action: "ai_audio_transcription.tenant_updated",
    targetType: "tenant", targetId: targetTenantId, metadata: { enabled: input.enabled === "true" }, createdAt: now,
  });
  revalidatePath(`/super-admin/tenants/${targetTenantId}`);
}

/** Liga ou desliga, por empresa, a IA dinâmica do Sasá (respostas abertas que combinam leituras). Ligada por padrão. */
export async function updateSasaDynamicAiAction(tenantId: string, formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const input = z.object({ enabled: z.enum(["true", "false"]) }).parse({ enabled: formData.get("enabled") });
  const targetTenantId = await requirePlatformTenantTarget(tenantId);
  const now = new Date();
  await setSystemSetting(sasaDynamicAiSettingKey(targetTenantId), input.enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(), actorUserId: admin.userId, action: "sasa_dynamic_ai.tenant_updated",
    targetType: "tenant", targetId: targetTenantId, metadata: { enabled: input.enabled === "true" }, createdAt: now,
  });
  revalidatePath(`/super-admin/tenants/${targetTenantId}`);
}

/** Liga ou desliga, por empresa, as ações de escrita do Agente IA do diretor (desligadas por padrão até o piloto). */
export async function updateAgentDirectorWritesAction(tenantId: string, formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const input = z.object({ enabled: z.enum(["true", "false"]) }).parse({ enabled: formData.get("enabled") });
  const targetTenantId = await requirePlatformTenantTarget(tenantId);
  const now = new Date();
  await setSystemSetting(agentDirectorWritesSettingKey(targetTenantId), input.enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(), actorUserId: admin.userId, action: "agent_director_writes.tenant_updated",
    targetType: "tenant", targetId: targetTenantId, metadata: { enabled: input.enabled === "true" }, createdAt: now,
  });
  revalidatePath(`/super-admin/tenants/${targetTenantId}`);
}

/** Super-admin kill switches for contextual qualification analysis, by tenant and queue. */
export async function updateQualificationContextAnalysisTenantAction(tenantId: string, formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const input = z.object({ enabled: z.enum(["true", "false"]) }).parse({ enabled: formData.get("enabled") });
  const targetTenantId = await requirePlatformTenantTarget(tenantId);
  const now = new Date();
  const key = qualificationContextAnalysisSettingKeys(targetTenantId).tenant;
  await setSystemSetting(key, input.enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(), actorUserId: admin.userId, action: "qualification_context_analysis.tenant_updated",
    targetType: "tenant", targetId: targetTenantId, metadata: { enabled: input.enabled === "true" }, createdAt: now,
  });
  revalidatePath(`/super-admin/tenants/${targetTenantId}`);
}

export async function updateQualificationContextAnalysisQueueAction(tenantId: string, queueId: string, formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const input = z.object({ enabled: z.enum(["true", "false"]) }).parse({ enabled: formData.get("enabled") });
  const targetTenantId = await requirePlatformTenantTarget(tenantId);
  const parsedQueueId = z.string().trim().min(1).max(200).safeParse(queueId);
  if (!parsedQueueId.success) throw new Error("Fila inválida.");
  const [queue] = await getDatabase().select({ id: schema.leadQueues.id })
    .from(schema.leadQueues)
    .where(and(eq(schema.leadQueues.id, parsedQueueId.data), eq(schema.leadQueues.tenantId, targetTenantId)))
    .limit(1);
  if (!queue) throw new Error("Fila não encontrada para esta empresa.");
  const now = new Date();
  const key = qualificationContextAnalysisSettingKeys(targetTenantId, queue.id).queue!;
  await setSystemSetting(key, input.enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(), actorUserId: admin.userId, action: "qualification_context_analysis.queue_updated",
    targetType: "lead_queue", targetId: queue.id, metadata: { tenantId: targetTenantId, enabled: input.enabled === "true" }, createdAt: now,
  });
  revalidatePath(`/super-admin/tenants/${targetTenantId}`);
}

export async function updateNotificationCapabilityAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const capabilityId = String(formData.get("capabilityId") ?? "");
  const capability = notificationCapabilities.find((item) => item.id === capabilityId);
  if (!capability) throw new Error("Capacidade de notificação inválida.");
  const enabled = formData.get("enabled") === "true" ? "true" : "false";
  const now = new Date();
  await setSystemSetting(notificationCapabilitySettingKey(capability.id), enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(), actorUserId: admin.userId, action: "notification_capability.updated",
    targetType: "notification_capability", targetId: capability.id, metadata: { enabled }, createdAt: now,
  });
}

export async function createTenantAction(_: TenantCreateActionState, formData: FormData): Promise<TenantCreateActionState> {
  try {
    const tenantId = await createPlatformTenant(Object.fromEntries(formData));
    redirect(`/super-admin/tenants/${tenantId}`);
  } catch (error) {
    if (error instanceof TenantCnpjAlreadyExistsError) return { error: error.message };
    throw error;
  }
}

export async function updateLeadEffectOutboxSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const now = new Date();
  const values = {
    enabled: formData.get("enabled") === "true" ? "true" : "false",
    maxAttempts: boundedDistributionSetting(formData.get("maxAttempts"), 8, 1, 20),
    retryBaseSeconds: boundedDistributionSetting(formData.get("retryBaseSeconds"), 60, 15, 3600),
    leaseSeconds: boundedDistributionSetting(formData.get("leaseSeconds"), 120, 30, 900),
    staleAfterHours: boundedDistributionSetting(formData.get("staleAfterHours"), DEFAULT_META_OUTBOUND_STALE_AFTER_HOURS, 1, 168),
  };
  await Promise.all([
    setSystemSetting("feature_lead_intake_outbox_enabled", values.enabled, now),
    setSystemSetting("lead_intake_outbox_max_attempts", values.maxAttempts, now),
    setSystemSetting("lead_intake_outbox_retry_base_seconds", values.retryBaseSeconds, now),
    setSystemSetting("lead_intake_outbox_lease_seconds", values.leaseSeconds, now),
    setSystemSetting(META_OUTBOUND_STALE_AFTER_HOURS_SETTING, values.staleAfterHours, now),
  ]);
  await getDatabase().insert(schema.platformAuditLogs).values({ id: crypto.randomUUID(), actorUserId: admin.userId, action: "lead_effect_outbox.settings_updated", targetType: "system_settings", targetId: "lead_effect_outbox", metadata: values, createdAt: now });
}

export async function runLeadEffectOutboxAction() {
  const admin = await getRequiredPlatformAdmin();
  const result = await runLeadEffectOutboxProcessor();
  await getDatabase().insert(schema.platformAuditLogs).values({ id: crypto.randomUUID(), actorUserId: admin.userId, action: "lead_effect_outbox.run_requested", targetType: "lead_effect_outbox", targetId: "global", metadata: result, createdAt: new Date() });
}

export async function updateWahaCadenceSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const now = new Date();
  const values = {
    enabled: formData.get("enabled") === "true" ? "true" : "false",
    aiEnabled: formData.get("aiEnabled") === "true" ? "true" : "false",
    internalBrokerNotificationsEnabled: formData.get("internalBrokerNotificationsEnabled") === "true" ? "true" : "false",
    maxAttempts: boundedDistributionSetting(formData.get("maxAttempts"), 5, 1, 10),
    retryBaseSeconds: boundedDistributionSetting(formData.get("retryBaseSeconds"), 60, 15, 3600),
    leaseSeconds: boundedDistributionSetting(formData.get("leaseSeconds"), 120, 30, 900),
  };
  await Promise.all([
    setSystemSetting("feature_waha_cadence_enabled", values.enabled, now),
    setSystemSetting("feature_waha_ai_enabled", values.aiEnabled, now),
    setSystemSetting("feature_waha_internal_broker_notifications_enabled", values.internalBrokerNotificationsEnabled, now),
    setSystemSetting("waha_cadence_max_attempts", values.maxAttempts, now),
    setSystemSetting("waha_cadence_retry_base_seconds", values.retryBaseSeconds, now),
    setSystemSetting("waha_cadence_lease_seconds", values.leaseSeconds, now),
  ]);
  await getDatabase().insert(schema.platformAuditLogs).values({ id: crypto.randomUUID(), actorUserId: admin.userId, action: "waha_cadence.settings_updated", targetType: "system_settings", targetId: "waha_cadence", metadata: values, createdAt: now });
}

export async function updateWahaConnectionSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const enabled = formData.get("connectionsEnabled") === "true" ? "true" : "false";
  const now = new Date();
  await setSystemSetting("feature_waha_connections_enabled", enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({ id: crypto.randomUUID(), actorUserId: admin.userId, action: "waha_connections.settings_updated", targetType: "system_settings", targetId: "waha_connections", metadata: { enabled }, createdAt: now });
}

export async function setTenantStatusAction(formData: FormData) {
  const tenantId = String(formData.get("tenantId") ?? "");
  const status = String(formData.get("status") ?? "");
  if (status !== "active" && status !== "inactive") throw new Error("Status inválido.");
  await setPlatformTenantStatus(tenantId, status);
}

export async function createTenantAccessAction(formData: FormData) {
  await createTenantAccess(Object.fromEntries(formData));
  const tenantId = String(formData.get("tenantId") ?? "");
}

export async function terminateSessionAction(formData: FormData) {
  const sessionId = String(formData.get("sessionId") ?? "");
  await terminateSession(sessionId);
}

export async function purgeUserLGPDAction(formData: FormData) {
  const userId = String(formData.get("userId") ?? "");
  await purgeUserLGPD(userId);
}

export async function getLeadEvidenceReportAction(leadId: string) {
  await getRequiredPlatformAdmin();
  const db = getDatabase();

  const [lead] = await db.select({
    id: schema.leads.id,
    nome: schema.leads.nome,
    telefone: schema.leads.telefone,
    email: schema.leads.email,
    status: schema.leads.status,
    origem: schema.leads.origem,
    createdAt: schema.leads.createdAt,
  }).from(schema.leads).where(eq(schema.leads.id, leadId)).limit(1);

  if (!lead) return { error: "Lead não encontrado." };

  const timeline = await db.select({
    id: schema.leadInteractions.id,
    type: schema.leadInteractions.tipo,
    content: schema.leadInteractions.conteudo,
    createdAt: schema.leadInteractions.createdAt,
  }).from(schema.leadInteractions)
    .where(eq(schema.leadInteractions.leadId, leadId))
    .orderBy(schema.leadInteractions.createdAt);

  const documents = await db.select({
    id: schema.leadDocuments.id,
    fileName: schema.leadDocuments.filename,
    status: schema.leadDocuments.status,
    createdAt: schema.leadDocuments.createdAt,
  }).from(schema.leadDocuments)
    .where(eq(schema.leadDocuments.leadId, leadId))
    .orderBy(schema.leadDocuments.createdAt);

  return {
    success: true,
    report: {
      lead,
      timeline,
      documents,
      exportedAt: new Date().toISOString(),
    },
  };
}

export async function getPlatformAuditLogsAction(tenantId?: string | null) {
  return getPlatformAuditLogs(100, normalizeAuditTenantId(tenantId));
}

export async function getTenantAuditLogsAction(tenantId?: string | null) {
  return getTenantAuditLogs(normalizeAuditTenantId(tenantId));
}

/** Empresas para o filtro da auditoria. */
export async function getAuditTenantOptionsAction() {
  return getAuditTenantOptions();
}

// DEV TOOLS SERVER ACTIONS
export async function runDbQueryAction(tableName: string, limit: number = 20) {
  await getRequiredPlatformAdmin();
  const db = getDatabase();

  try {
    let result: unknown[] = [];
    switch (tableName) {
      case "tenants":
        result = await db.select().from(schema.tenants).limit(limit);
        break;
      case "user":
        result = await db.select().from(schema.user).limit(limit);
        break;
      case "leads":
        result = await db.select().from(schema.leads).limit(limit);
        break;
      case "auditLogs":
        result = await db.select({
          id: schema.auditLogs.id,
          userId: schema.auditLogs.userId,
          entidade: schema.auditLogs.entidade,
          entidadeId: schema.auditLogs.entidadeId,
          acao: schema.auditLogs.acao,
          createdAt: schema.auditLogs.createdAt,
        }).from(schema.auditLogs).limit(limit);
        break;
      case "platformAuditLogs":
        result = await db.select().from(schema.platformAuditLogs).limit(limit);
        break;
      case "session":
        result = await db.select().from(schema.session).limit(limit);
        break;
      case "leadInteractions":
        result = await db.select().from(schema.leadInteractions).limit(limit);
        break;
      case "leadDocuments":
        result = await db.select().from(schema.leadDocuments).limit(limit);
        break;
      default:
        throw new Error("Tabela desconhecida ou restrita.");
    }
    return { success: true, data: result };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Erro desconhecido ao executar query." };
  }
}

export async function triggerSlaCronAction() {
  await getRequiredPlatformAdmin();
  try {
    const result = await runSlaSweep();
    return { success: true, result };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Erro desconhecido no SLA cron." };
  }
}

export async function getSystemMetricsAction() {
  await getRequiredPlatformAdmin();
  const db = getDatabase();
  try {
    const dbSizeResult = await db.execute(sql`SELECT pg_size_pretty(pg_database_size(current_database())) as size`);
    const connectionsResult = await db.execute(sql`SELECT count(*) as active_connections FROM pg_stat_activity`);
    
    return {
      success: true,
      dbSize: String(dbSizeResult[0]?.size || "N/A"),
      activeConnections: Number(connectionsResult[0]?.active_connections || 0),
      env: process.env.NODE_ENV,
      authProvider: "BetterAuth (Local & Postgres Store)",
      databaseStatus: "Operacional (Conectado via Supabase)"
    };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Erro ao coletar métricas." };
  }
}

export async function updateAiSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const db = getDatabase();
  const now = new Date();

  const enabled = formData.get("aiEnabled") === "true" ? "true" : "false";
  const primaryProvider = String(formData.get("primaryProvider") ?? "groq").trim();
  const primaryModel = String(formData.get("primaryModel") ?? "").trim();
  const fallbackProvider = String(formData.get("fallbackProvider") ?? "none").trim();
  const fallbackModel = String(formData.get("fallbackModel") ?? "").trim();
  const learningModel = String(formData.get("learningModel") ?? "").trim().slice(0, 120);
  const agentDirectorModel = String(formData.get("agentDirectorModel") ?? "").trim().slice(0, 120);
  const temperature = String(formData.get("temperature") ?? "0.7").trim();
  const maxTokens = String(formData.get("maxTokens") ?? "1024").trim();
  const systemPrompt = String(formData.get("systemPrompt") ?? "").trim();
  const groqApiKey = String(formData.get("groqApiKey") ?? "").trim();
  const openaiApiKey = String(formData.get("openaiApiKey") ?? "").trim();
  const googleApiKey = String(formData.get("googleApiKey") ?? "").trim();
  const openrouterApiKey = String(formData.get("openrouterApiKey") ?? "").trim();

  await setSystemSetting("ai_enabled", enabled, now);
  await setSystemSetting("ai_primary_provider", primaryProvider, now);
  await setSystemSetting("ai_primary_model", primaryModel, now);
  await setSystemSetting("ai_fallback_provider", fallbackProvider, now);
  await setSystemSetting("ai_fallback_model", fallbackModel, now);
  await setSystemSetting("ai_learning_model", learningModel, now);
  await setSystemSetting(AGENT_DIRECTOR_MODEL_SETTING, agentDirectorModel, now);
  await setSystemSetting("ai_temperature", temperature, now);
  await setSystemSetting("ai_max_tokens", maxTokens, now);
  await setSystemSetting("ai_system_prompt", systemPrompt, now);

  if (groqApiKey) await setSystemSetting("ai_groq_api_key", groqApiKey, now);
  if (openaiApiKey) await setSystemSetting("ai_openai_api_key", openaiApiKey, now);
  if (googleApiKey) await setSystemSetting("ai_google_api_key", googleApiKey, now);
  if (openrouterApiKey) await setSystemSetting("ai_openrouter_api_key", openrouterApiKey, now);

  await db.insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(),
    actorUserId: admin.userId,
    action: "update_ai_settings",
    targetType: "system_settings",
    targetId: "ai_engine",
    metadata: { enabled, primaryProvider, primaryModel, fallbackProvider },
    createdAt: now,
  });

}

export async function updateAiWhatsAppQualificationSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const enabled = formData.get("aiWhatsAppQualificationEnabled") === "true" ? "true" : "false";
  const now = new Date();
  await setSystemSetting("feature_ai_whatsapp_qualification_enabled", enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(), actorUserId: admin.userId, action: "update_ai_whatsapp_qualification_settings",
    targetType: "system_settings", targetId: "ai_whatsapp_qualification", metadata: { enabled }, createdAt: now,
  });
}

export async function updateQuickReplySettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const enabled = formData.get("quickReplyEnabled") === "true" ? "true" : "false";
  const now = new Date();
  await setSystemSetting("feature_ai_quick_reply_enabled", enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(), actorUserId: admin.userId, action: "update_ai_quick_reply_settings",
    targetType: "system_settings", targetId: "ai_quick_reply", metadata: { enabled }, createdAt: now,
  });
}

const AI_MEMORY_RESET_MODES = ["never", "before_each_message", "before_each_session", "manual"] as const;

export async function updateAiMemoryResetSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const mode = String(formData.get("aiMemoryResetMode") ?? "before_each_session").trim();
  if (!(AI_MEMORY_RESET_MODES as readonly string[]).includes(mode)) {
    throw new Error("Modo de reset de memória inválido.");
  }
  const now = new Date();
  await setSystemSetting("ai_memory_reset_mode", mode, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(),
    actorUserId: admin.userId,
    action: "update_ai_memory_reset_settings",
    targetType: "system_settings",
    targetId: "ai_memory_reset_mode",
    metadata: { mode },
    createdAt: now,
  });
}

export async function updateAgentTrainingCenterSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const enabled = formData.get("agentTrainingCenterEnabled") === "true" ? "true" : "false";
  const now = new Date();

  await setSystemSetting("feature_agent_training_center_enabled", enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(),
    actorUserId: admin.userId,
    action: "agent_training_center.global_feature_updated",
    targetType: "system_settings",
    targetId: "agent_training_center",
    metadata: { enabled },
    createdAt: now,
  });

}

export async function updatePerformanceRankingSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const enabled = formData.get("performanceRankingEnabled") === "true" ? "true" : "false";
  const now = new Date();
  await setSystemSetting("feature_performance_ranking_enabled", enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(),
    actorUserId: admin.userId,
    action: "performance_ranking.global_feature_updated",
    targetType: "system_settings",
    targetId: "performance_ranking",
    metadata: { enabled },
    createdAt: now,
  });
}

export async function updateTeamMemberProfileSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const enabled = formData.get("teamMemberProfileEnabled") === "true" ? "true" : "false";
  const now = new Date();
  await setSystemSetting("feature_team_member_profile_enabled", enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(),
    actorUserId: admin.userId,
    action: "team_member_profile.global_feature_updated",
    targetType: "system_settings",
    targetId: "team_member_profile",
    metadata: { enabled },
    createdAt: now,
  });
}

export async function updateTeamInvitationResendSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const enabled = formData.get("teamInvitationResendEnabled") === "true" ? "true" : "false";
  const now = new Date();
  await setSystemSetting("feature_team_invitation_resend_enabled", enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(),
    actorUserId: admin.userId,
    action: "team_invitation_resend.global_feature_updated",
    targetType: "system_settings",
    targetId: "team_invitation_resend",
    metadata: { enabled },
    createdAt: now,
  });
}

export async function updateUserProfileSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const enabled = formData.get("userProfileEnabled") === "true" ? "true" : "false";
  const now = new Date();
  await setSystemSetting("feature_user_profile_enabled", enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(),
    actorUserId: admin.userId,
    action: "user_profile.global_feature_updated",
    targetType: "system_settings",
    targetId: "user_profile",
    metadata: { enabled },
    createdAt: now,
  });
}

export async function updateCustomRolesGlobalSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const enabled = formData.get("enabled") === "true" ? "true" : "false";
  const now = new Date();
  await setSystemSetting("feature_custom_roles_enabled", enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({ id: crypto.randomUUID(), actorUserId: admin.userId, action: "custom_roles.global_feature_updated", targetType: "system_settings", targetId: "custom_roles", metadata: { enabled }, createdAt: now });
}

export async function updateTenantCustomRolesPilotAction(tenantId: string, formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const input = z.object({ enabled: z.enum(["true", "false"]) }).parse({ enabled: formData.get("enabled") });
  const targetTenantId = await requirePlatformTenantTarget(tenantId);
  const now = new Date();
  if (input.enabled === "true") await provisionDefaultMarketingRole({ tenantId: targetTenantId, actorUserId: admin.userId });
  await getDatabase().insert(schema.tenantCustomRoleSettings).values({ tenantId: targetTenantId, enabled: input.enabled === "true", updatedBy: admin.userId, createdAt: now, updatedAt: now }).onConflictDoUpdate({ target: schema.tenantCustomRoleSettings.tenantId, set: { enabled: input.enabled === "true", updatedBy: admin.userId, updatedAt: now } });
  await getDatabase().insert(schema.platformAuditLogs).values({ id: crypto.randomUUID(), actorUserId: admin.userId, action: "custom_roles.tenant_pilot_updated", targetType: "tenant", targetId: targetTenantId, metadata: { enabled: input.enabled }, createdAt: now });
}

export async function updateRealtimeSyncSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const enabled = formData.get("realtimeSyncEnabled") === "true" ? "true" : "false";
  const now = new Date();
  await setSystemSetting(REALTIME_SYNC_FEATURE, enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(),
    actorUserId: admin.userId,
    action: "notification_realtime_sync.updated",
    targetType: "system_settings",
    targetId: REALTIME_SYNC_FEATURE,
    metadata: { enabled },
    createdAt: now,
  });
}

export async function updateExtensionGlobalSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const enabled = formData.get("extensionEnabled") === "true" ? "true" : "false";
  const pilotUsers = String(formData.get("extensionPilotUsers") ?? "").split(/[\r\n,]+/).map((userId) => userId.trim()).filter(Boolean);
  if (pilotUsers.length > 100 || pilotUsers.some((userId) => !/^[a-zA-Z0-9_-]{1,128}$/.test(userId))) {
    throw new Error("Informe até 100 IDs de usuário válidos, separados por vírgula.");
  }
  const uniquePilotUsers = [...new Set(pilotUsers)];
  const now = new Date();
  await setSystemSetting("feature_browser_extension_enabled", enabled, now);
  await setSystemSetting(EXTENSION_PILOT_USERS_SETTING, uniquePilotUsers.join(","), now);
  await getDatabase().insert(schema.platformAuditLogs).values({ id: crypto.randomUUID(), actorUserId: admin.userId, action: "update_browser_extension_global_settings", targetType: "system_settings", targetId: "browser_extension", metadata: { enabled, pilotUserCount: uniquePilotUsers.length }, createdAt: now });
}

export async function updateLeadManagementActionsSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const db = getDatabase();
  const enabled = formData.get("leadManagementActionsEnabled") === "true" ? "true" : "false";
  const now = new Date();

  await setSystemSetting("feature_lead_management_actions_enabled", enabled, now);

  await db.insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(),
    actorUserId: admin.userId,
    action: "update_lead_management_actions_settings",
    targetType: "system_settings",
    targetId: "lead_management_actions",
    metadata: { enabled },
    createdAt: now,
  });

}

export async function updateManualLeadAssignmentOfferChoiceSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const enabled = formData.get("manualLeadAssignmentOfferChoiceEnabled") === "true" ? "true" : "false";
  const now = new Date();
  await setSystemSetting("feature_manual_lead_assignment_offer_choice_enabled", enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(),
    actorUserId: admin.userId,
    action: "manual_lead_assignment_offer_choice.settings_updated",
    targetType: "system_settings",
    targetId: "feature_manual_lead_assignment_offer_choice_enabled",
    metadata: { enabled },
    createdAt: now,
  });
}

export async function updateDutyPresenceConfirmationSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const enabled = formData.get("dutyPresenceConfirmationEnabled") === "true" ? "true" : "false";
  const now = new Date();
  const key = FEATURE_FLAGS.DUTY_PRESENCE_CONFIRMATION.key;
  await setSystemSetting(key, enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(), actorUserId: admin.userId,
    action: "duty_presence_confirmation.settings_updated",
    targetType: "system_settings", targetId: key,
    metadata: { enabled: enabled === "true" }, createdAt: now,
  });
}

/** Plantão extra dos leads da noite (DEC-152): liga/desliga e horário de início, com auditoria. */
export async function updateDutyOvernightExtraSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const enabled = formData.get("dutyOvernightExtraEnabled") === "true" ? "true" : "false";
  const startsAtRaw = String(formData.get("dutyOvernightExtraStartsAt") ?? "").trim();
  const allowed = FEATURE_FLAGS.DUTY_OVERNIGHT_EXTRA_STARTS_AT.allowedValues;
  if (!allowed.includes(startsAtRaw as (typeof allowed)[number])) throw new Error("Escolha um horário válido para o plantão extra.");
  const now = new Date();
  await setSystemSetting(FEATURE_FLAGS.DUTY_OVERNIGHT_EXTRA_SHIFT.key, enabled, now);
  await setSystemSetting(FEATURE_FLAGS.DUTY_OVERNIGHT_EXTRA_STARTS_AT.key, startsAtRaw, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(), actorUserId: admin.userId,
    action: "duty_overnight_extra_shift.settings_updated",
    targetType: "system_settings", targetId: FEATURE_FLAGS.DUTY_OVERNIGHT_EXTRA_SHIFT.key,
    metadata: { enabled: enabled === "true", startsAt: startsAtRaw }, createdAt: now,
  });
  revalidatePath("/super-admin/settings");
}

/** Intervalo de início de plantão (11/11): liga/desliga global, com auditoria. */
export async function updateDutyStartOfferIntervalAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const enabled = formData.get("dutyStartOfferIntervalEnabled") === "true" ? "true" : "false";
  const now = new Date();
  await setSystemSetting(FEATURE_FLAGS.DUTY_START_OFFER_INTERVAL.key, enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(), actorUserId: admin.userId,
    action: "duty_start_offer_interval.settings_updated",
    targetType: "system_settings", targetId: FEATURE_FLAGS.DUTY_START_OFFER_INTERVAL.key,
    metadata: { enabled: enabled === "true" }, createdAt: now,
  });
  revalidatePath("/super-admin/settings");
}

/** Monthly budget of the Anthropic credit (28/10): 80% warns the directors, 100% slows the conversation analysis. */
export async function updateAiBudgetSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const value = Number(String(formData.get("aiBudgetUsd") ?? "").replace(",", "."));
  if (!Number.isFinite(value) || value < 1 || value > 100_000) throw new Error("Informe um orçamento entre US$ 1 e US$ 100.000.");
  const budgetUsd = Math.round(value * 100) / 100;
  const now = new Date();
  await saveAiBudgetUsd(budgetUsd, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(), actorUserId: admin.userId,
    action: "ai_budget.settings_updated",
    targetType: "system_settings", targetId: AI_BUDGET_SETTING,
    metadata: { budgetUsd }, createdAt: now,
  });
  revalidatePath("/super-admin/settings");
}

export async function updateAttendanceFlowsSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const enabled = formData.get("attendanceFlowsEnabled") === "true" ? "true" : "false";
  const now = new Date();
  const key = FEATURE_FLAGS.ATTENDANCE_FLOWS.key;
  await setSystemSetting(key, enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(), actorUserId: admin.userId,
    action: "attendance_flows.settings_updated",
    targetType: "system_settings", targetId: key,
    metadata: { enabled: enabled === "true" }, createdAt: now,
  });
}

export async function updateDutyMonthlySchedulingSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const enabled = formData.get("dutyMonthlySchedulingEnabled") === "true" ? "true" : "false";
  const now = new Date();
  const key = FEATURE_FLAGS.DUTY_MONTHLY_SCHEDULING.key;
  await setSystemSetting(key, enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(), actorUserId: admin.userId,
    action: "duty_monthly_scheduling.settings_updated",
    targetType: "system_settings", targetId: key,
    metadata: { enabled: enabled === "true" }, createdAt: now,
  });
}

export async function updateDutyInactiveBrokersSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const enabled = z.enum(["true", "false"]).parse(formData.get("dutyInactiveBrokersEnabled") ?? "false");
  const now = new Date();
  const key = FEATURE_FLAGS.DUTY_INACTIVE_BROKERS.key;
  await setSystemSetting(key, enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(), actorUserId: admin.userId,
    action: "duty_inactive_brokers.settings_updated",
    targetType: "system_settings", targetId: key,
    metadata: { enabled: enabled === "true" }, createdAt: now,
  });
}

export async function updateBrokerSelfUnitChangeSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const enabled = z.enum(["true", "false"]).parse(formData.get("brokerSelfUnitChangeEnabled") ?? "false");
  const now = new Date();
  const key = FEATURE_FLAGS.BROKER_SELF_UNIT_CHANGE.key;
  await setSystemSetting(key, enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(), actorUserId: admin.userId,
    action: "broker_self_unit_change.settings_updated",
    targetType: "system_settings", targetId: key,
    metadata: { enabled: enabled === "true" }, createdAt: now,
  });
  revalidatePath("/super-admin/settings");
}

export async function updateDutyOccurrenceHistorySettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const enabled = formData.get("dutyOccurrenceHistoryEnabled") === "true" ? "true" : "false";
  const now = new Date();
  const key = FEATURE_FLAGS.DUTY_OCCURRENCE_HISTORY.key;
  await setSystemSetting(key, enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(), actorUserId: admin.userId,
    action: "duty_occurrence_history.settings_updated",
    targetType: "system_settings", targetId: key,
    metadata: { enabled: enabled === "true" }, createdAt: now,
  });
}

export async function updateBrokerDutyCalendarEnabledSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const enabled = formData.get("brokerDutyCalendarEnabled") === "true" ? "true" : "false";
  const now = new Date();
  const key = FEATURE_FLAGS.BROKER_DUTY_CALENDAR.key;
  await setSystemSetting(key, enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(),
    actorUserId: admin.userId,
    action: "broker_lite_duty_calendar.enabled_updated",
    targetType: "system_settings",
    targetId: key,
    metadata: { enabled: enabled === "true" },
    createdAt: now,
  });
}

/** Switches of the broker news card (Central, jornada v1 e v2, ranking de equipes, campanhas, IA, supervisor). */
const BROKER_NEWS_FLAGS = [
  { field: "brokerNowFloatingEnabled", flag: FEATURE_FLAGS.BROKER_NOW_FLOATING },
  { field: "whatsappPlantaoNoticeEnabled", flag: FEATURE_FLAGS.WHATSAPP_PLANTAO_NOTICE },
  { field: "relationshipCenterEnabled", flag: FEATURE_FLAGS.RELATIONSHIP_CENTER },
  { field: "brokerEngagementEnabled", flag: FEATURE_FLAGS.BROKER_ENGAGEMENT },
  { field: "brokerAiAssistantsEnabled", flag: FEATURE_FLAGS.BROKER_AI_ASSISTANTS },
  { field: "callAncoraVisualEnabled", flag: FEATURE_FLAGS.CALL_ANCORA_VISUAL },
  { field: "supervisorTeamSignupEnabled", flag: FEATURE_FLAGS.SUPERVISOR_TEAM_SIGNUP },
  { field: "supervisorTeamScopeEnabled", flag: FEATURE_FLAGS.SUPERVISOR_TEAM_SCOPE },
  { field: "supervisorLiteEnabled", flag: FEATURE_FLAGS.SUPERVISOR_LITE },
  { field: "teamManagementEnabled", flag: FEATURE_FLAGS.TEAM_MANAGEMENT },
  { field: "brokerPerformanceLiteEnabled", flag: FEATURE_FLAGS.BROKER_PERFORMANCE_LITE },
  { field: "brokerJourneyEnabled", flag: FEATURE_FLAGS.BROKER_JOURNEY },
  { field: "brokerNavReorgEnabled", flag: FEATURE_FLAGS.BROKER_NAV_REORG },
  { field: "brokerHomeActionsEnabled", flag: FEATURE_FLAGS.BROKER_HOME_ACTIONS },
  { field: "brokerPriorClientsEnabled", flag: FEATURE_FLAGS.BROKER_PRIOR_CLIENTS },
  { field: "supervisorLeadImportEnabled", flag: FEATURE_FLAGS.SUPERVISOR_LEAD_IMPORT },
  { field: "brokerQuickSaleEnabled", flag: FEATURE_FLAGS.BROKER_QUICK_SALE },
  { field: "teamRankingEnabled", flag: FEATURE_FLAGS.TEAM_RANKING },
  { field: "engagementCampaignsEnabled", flag: FEATURE_FLAGS.ENGAGEMENT_CAMPAIGNS },
  { field: "welcomeVideoEnabled", flag: FEATURE_FLAGS.WELCOME_VIDEO },
  { field: "brokerLiteFinanceEnabled", flag: FEATURE_FLAGS.BROKER_LITE_FINANCE },
] as const;

export async function updateBrokerNewsSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const now = new Date();
  // Without the 0188 tables the two first switches stay as they are (the checkbox is disabled, so it is not sent).
  const tables = await getDatabase()
    .execute(sql`select to_regclass('public.relationship_broadcasts') is not null and to_regclass('public.engagement_point_events') is not null as ready`)
    .then((result) => Boolean((result as unknown as { ready: boolean }[])[0]?.ready))
    .catch(() => false);
  for (const { field, flag } of BROKER_NEWS_FLAGS) {
    if (!tables && (flag.key === FEATURE_FLAGS.RELATIONSHIP_CENTER.key || flag.key === FEATURE_FLAGS.BROKER_ENGAGEMENT.key)) continue;
    const enabled = formData.get(field) === "true" ? "true" : "false";
    await setSystemSetting(flag.key, enabled, now);
    await getDatabase().insert(schema.platformAuditLogs).values({
      id: crypto.randomUUID(),
      actorUserId: admin.userId,
      action: "broker_news.settings_updated",
      targetType: "system_settings",
      targetId: flag.key,
      metadata: { enabled: enabled === "true" },
      createdAt: now,
    });
  }
  revalidatePath("/super-admin/settings");
}

export async function updateBrokerDutyCalendarHorizonSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const key = FEATURE_FLAGS.BROKER_DUTY_CALENDAR_HORIZON_MONTHS.key;
  const horizon = String(formData.get("brokerDutyCalendarHorizonMonths") ?? "").trim();
  const allowedValues = FEATURE_FLAGS.BROKER_DUTY_CALENDAR_HORIZON_MONTHS.allowedValues;
  if (!allowedValues.includes(horizon as (typeof allowedValues)[number])) {
    throw new Error("Escolha um horizonte válido para a agenda de plantões.");
  }

  const now = new Date();
  await setSystemSetting(key, horizon, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(),
    actorUserId: admin.userId,
    action: "broker_lite_duty_calendar.horizon_updated",
    targetType: "system_settings",
    targetId: key,
    metadata: { horizonMonths: Number(horizon) },
    createdAt: now,
  });
}

export async function updateColdLeadReactivationSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const enabled = formData.get("coldLeadReactivationEnabled") === "true" ? "true" : "false";
  const now = new Date();
  const key = FEATURE_FLAGS.COLD_LEAD_REACTIVATION.key;
  await setSystemSetting(key, enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(),
    actorUserId: admin.userId,
    action: "cold_lead_reactivation.settings_updated",
    targetType: "system_settings",
    targetId: key,
    metadata: { enabled: enabled === "true" },
    createdAt: now,
  });
}

export async function updateUnlinkedConversationDeletionSettingsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const enabled = formData.get("unlinkedConversationDeletionEnabled") === "true" ? "true" : "false";
  const now = new Date();

  await setSystemSetting(FEATURE_FLAGS.UNLINKED_CONVERSATION_DELETION.key, enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(),
    actorUserId: admin.userId,
    action: "unlinked_conversation_deletion.settings_updated",
    targetType: "system_settings",
    targetId: FEATURE_FLAGS.UNLINKED_CONVERSATION_DELETION.key,
    metadata: { enabled },
    createdAt: now,
  });
}

export async function updateMetaShowPausedCampaignsWithActiveLeadsAction(formData: FormData) {
  const admin = await getRequiredPlatformAdmin();
  const enabled = formData.get("metaShowPausedCampaignsWithActiveLeadsEnabled") === "true" ? "true" : "false";
  const now = new Date();
  await setSystemSetting("feature_meta_show_paused_campaigns_with_active_leads_enabled", enabled, now);
  await getDatabase().insert(schema.platformAuditLogs).values({
    id: crypto.randomUUID(),
    actorUserId: admin.userId,
    action: "meta_show_paused_campaigns_with_active_leads_feature.updated",
    targetType: "system_settings",
    targetId: "meta_show_paused_campaigns_with_active_leads",
    metadata: { enabled },
    createdAt: now,
  });
}

export async function resetTenantOperationalDataAction(formData: FormData) {
  const rawTenantId = String(formData.get("tenantId") ?? "").trim();
  const confirmation = String(formData.get("confirmation") ?? "").trim();

  const parsed = z.string().uuid().safeParse(rawTenantId);
  if (!parsed.success) {
    throw new Error("ID da empresa é inválido.");
  }

  if (confirmation !== "RESET") {
    throw new Error('Confirmação inválida. Digite "RESET" para confirmar a operação.');
  }

  // Start async purge job — returns immediately
  const { jobId } = await startPurgeJob(parsed.data);

  // Kick an initial time-boxed slice; the /api/internal/jobs/purge cron
  // resumes any pending/running job until it reaches "completed".
  processPurgeJob(jobId, { timeBudgetMs: 45_000 }).catch((err) => {
    console.error("[purge-job] Background processing failed:", err);
  });


  return { jobId, started: true };
}

export async function getPurgeJobStatusAction(jobId: string) {
  const admin = await getRequiredPlatformAdmin();
  const db = getDatabase();
  const [job] = await db
    .select()
    .from(schema.platformPurgeJobs)
    .where(eq(schema.platformPurgeJobs.id, jobId))
    .limit(1);
  if (!job) throw new Error("Job não encontrado.");
  return {
    status: job.status,
    totalLeads: job.totalLeads,
    deletedLeads: job.deletedLeads,
    totalConversations: job.totalConversations,
    deletedConversations: job.deletedConversations,
    currentPhase: job.currentPhase,
    error: job.error,
    completedAt: job.completedAt,
  };
}
