"use server";

import { randomInt, randomUUID } from "node:crypto";
import { and, eq, inArray, isNull, ne } from "drizzle-orm";
import { z } from "zod";

import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { getDatabase, schema } from "@/shared/db";
import { decryptChannelSecret, encryptChannelSecret } from "./secret-crypto";
import {
  discoverMetaWabaAndPhone,
  exchangeEmbeddedSignupCode,
  getMetaPhoneCoexistence,
  getMetaPhoneNumber,
  getMetaWaba,
  listMetaWabaCoexistencePhones,
  MetaCloudApiError,
  registerMetaPhoneNumber,
  requestMetaSmbAppDataSync,
  subscribeWabaToApp,
} from "./meta-cloud-client";
import { getMetaCloudServerConfig } from "./meta-cloud-config";
import { isMetaCloudWhatsAppEnabled } from "./service";
import { getMetaCloudChannelActivationError } from "./channel-lifecycle";
import { channelLeadIntakeKey, defaultChannelLeadLabel } from "./channel-lead-intake";
import { resolveMetaChannelDefault, selectUnconnectedCoexistencePhoneId } from "./meta-coexistence-domain";
import { META_CLOUD_PROVIDER, type MetaEmbeddedSignupPayload } from "./types";

const signupInput = z.object({
  code: z.string().trim().min(12).max(4096),
  businessId: z.string().trim().regex(/^\d{5,40}$/).optional(),
  wabaId: z.string().trim().regex(/^\d{5,40}$/).optional(),
  phoneNumberId: z.string().trim().regex(/^\d{5,40}$/).optional(),
  branchId: z.string().uuid().optional(),
  /** "coexistence": a number that stays in the WhatsApp Business app. */
  mode: z.enum(["cloud_api", "coexistence"]).default("cloud_api"),
});

function requireSignupValue(value: string | undefined, label: string) {
  if (!value) throw new Error(`A Meta não retornou ${label}. Refaça o cadastro.`);
  return value;
}

function generateRegistrationPin() {
  return randomInt(0, 1_000_000).toString().padStart(6, "0");
}

async function registerChannelPhone(input: {
  channelId: string;
  tenantId: string;
  actorUserId: string;
  phoneNumberId: string;
  accessToken: string;
  registrationPin: string;
}) {
  const db = getDatabase();
  const now = new Date();
  let registrationSucceeded = false;
  let lastErrorMessage = "";

  try {
    await registerMetaPhoneNumber(input.phoneNumberId, input.accessToken, input.registrationPin);
    registrationSucceeded = true;
  } catch (error) {
    const isAlreadyRegistered =
      (error instanceof MetaCloudApiError && (error.code === 133015 || error.code === 100)) ||
      (error instanceof Error && (error.message.toLowerCase().includes("already registered") || error.message.toLowerCase().includes("já registrado")));

    if (isAlreadyRegistered) {
      registrationSucceeded = true;
    } else {
      try {
        const phone = await getMetaPhoneNumber(input.phoneNumberId, input.accessToken);
        if (phone?.id === input.phoneNumberId && (phone.verified_name || phone.display_phone_number)) {
          registrationSucceeded = true;
        }
      } catch {
        // Ignora erro de verificação secundária
      }

      if (!registrationSucceeded) {
        const errorCode = error instanceof Error && "code" in error && typeof error.code === "number" ? String(error.code) : "unknown";
        lastErrorMessage = error instanceof Error ? error.message : "Erro na chamada da Cloud API.";
        await db.transaction(async (tx) => {
          await tx.update(schema.communicationChannels).set({ status: "pending", registrationStatus: "failed", registrationErrorCode: errorCode, updatedAt: new Date() }).where(and(eq(schema.communicationChannels.id, input.channelId), eq(schema.communicationChannels.tenantId, input.tenantId)));
          await tx.insert(schema.auditLogs).values({ id: randomUUID(), userId: input.actorUserId, entidade: "communication_channel", entidadeId: input.channelId, acao: "meta_cloud_channel_registration_failed" });
        });
        throw new Error(`A Meta não concluiu o registro da Cloud API: ${lastErrorMessage}`);
      }
    }
  }

  await db.transaction(async (tx) => {
    await tx.update(schema.communicationChannels).set({ status: "active", registrationStatus: "registered", registrationErrorCode: null, registeredAt: now, activatedAt: now, updatedAt: now }).where(and(eq(schema.communicationChannels.id, input.channelId), eq(schema.communicationChannels.tenantId, input.tenantId)));
    await tx.insert(schema.auditLogs).values({ id: randomUUID(), userId: input.actorUserId, entidade: "communication_channel", entidadeId: input.channelId, acao: "meta_cloud_channel_registered" });
  });
}

export async function completeMetaEmbeddedSignupAction(rawInput: MetaEmbeddedSignupPayload) {
  const input = signupInput.parse(rawInput);
  const context = await getRequiredTenantContext();
  if (context.role !== "director") throw new Error("Somente o Diretor pode conectar um canal oficial da corretora.");
  if (!(await isMetaCloudWhatsAppEnabled())) throw new Error("A integração oficial está desativada pelo Super-admin.");
  if (input.branchId) throw new Error("O canal oficial é corporativo e deve ser conectado pela matriz.");
  const code = requireSignupValue(input.code, "o código de autorização");
  const coexistence = input.mode === "coexistence";
  const db = getDatabase();

  const token = await exchangeEmbeddedSignupCode(code);
  const accessToken = requireSignupValue(token.access_token, "o token de autorização");

  let businessId = input.businessId;
  let wabaId = input.wabaId;
  let phoneNumberId = input.phoneNumberId;

  if (coexistence && !phoneNumberId) {
    if (!wabaId) {
      const discovered = await discoverMetaWabaAndPhone(accessToken);
      businessId = businessId || discovered.businessId;
      wabaId = wabaId || discovered.wabaId;
    }
    if (!wabaId) throw new Error("A Meta não retornou a conta WhatsApp Business. Refaça o cadastro.");
    // The coexistence finish event carries only the WABA: take its number
    // that is kept in the app and not connected yet, never the first listed.
    const connected = await db.select({ phoneNumberId: schema.communicationChannels.phoneNumberId }).from(schema.communicationChannels)
      .where(inArray(schema.communicationChannels.provider, [META_CLOUD_PROVIDER, "meta_cloud_api"]));
    const connectedIds = new Set(connected.map((row) => row.phoneNumberId).filter((id): id is string => Boolean(id)));
    const candidates = await listMetaWabaCoexistencePhones(wabaId, accessToken);
    phoneNumberId = selectUnconnectedCoexistencePhoneId({ candidates, connectedPhoneNumberIds: connectedIds }) ?? undefined;
    if (!phoneNumberId) {
      throw new Error(candidates.length
        ? "Todos os números desta conta já estão conectados."
        : "A Meta não encontrou números do aplicativo WhatsApp Business nesta conta.");
    }
  }
  if (!wabaId || !phoneNumberId || !businessId) {
    const discovered = await discoverMetaWabaAndPhone(accessToken);
    businessId = businessId || discovered.businessId;
    wabaId = wabaId || discovered.wabaId;
    phoneNumberId = phoneNumberId || discovered.phoneNumberId;
  }

  const [waba, phone] = await Promise.all([getMetaWaba(wabaId, accessToken), getMetaPhoneNumber(phoneNumberId, accessToken)]);
  if (waba.id !== wabaId || phone.id !== phoneNumberId) throw new Error("A Meta retornou uma conta diferente da selecionada no cadastro.");
  if (coexistence) {
    const state = await getMetaPhoneCoexistence(phoneNumberId, accessToken).catch(() => null);
    if (state && state.is_on_biz_app === false) throw new Error("A Meta não confirmou este número como usado no aplicativo WhatsApp Business. Refaça a conexão confirmando no aplicativo, ou use \"Conectar número novo\".");
  }
  await subscribeWabaToApp(wabaId, accessToken);

  const [existing] = await db.select().from(schema.communicationChannels).where(and(inArray(schema.communicationChannels.provider, [META_CLOUD_PROVIDER, "meta_cloud_api"]), eq(schema.communicationChannels.phoneNumberId, phoneNumberId))).limit(1);
  if (existing && existing.tenantId !== context.tenantId) throw new Error("Este número oficial já está vinculado a outra corretora.");
  const [currentDefault] = await db.select({ id: schema.communicationChannels.id }).from(schema.communicationChannels).where(and(eq(schema.communicationChannels.tenantId, context.tenantId), inArray(schema.communicationChannels.provider, [META_CLOUD_PROVIDER, "meta_cloud_api"]), isNull(schema.communicationChannels.branchId), ne(schema.communicationChannels.onboardingMode, "coexistence"), eq(schema.communicationChannels.isDefault, true))).limit(1);
  // A coexistence number joins as an additional number; the default one keeps
  // the notices and templates. A new standard number still replaces nothing.
  if (!coexistence && currentDefault && currentDefault.id !== existing?.id) throw new Error("Esta corretora já possui um canal oficial ativo. Desconecte-o antes de trocar o número.");
  // Reconnecting an official channel restores it as default only when the tenant
  // has no other official default. Coex stays additional even in that case.
  const isDefault = resolveMetaChannelDefault({
    coexistence,
    existingIsDefault: existing?.isDefault ?? false,
    currentDefaultExists: Boolean(currentDefault),
  });
  const config = getMetaCloudServerConfig();
  const now = new Date();
  const common = { tenantId: context.tenantId, branchId: null, ownerUserId: null, provider: META_CLOUD_PROVIDER, channelType: "shared", businessId, wabaId, phoneNumberId, displayPhoneNumber: phone.display_phone_number ?? null, verifiedName: phone.verified_name ?? null, qualityRating: phone.quality_rating ?? null, messagingLimit: phone.messaging_limit_tier ?? null, registrationErrorCode: null, accessTokenCiphertext: encryptChannelSecret(accessToken, config.tokenEncryptionKey), tokenKeyVersion: "v1", tokenExpiresAt: token.expires_in ? new Date(now.getTime() + token.expires_in * 1000) : null, updatedAt: now };
  const channelId = existing?.id ?? randomUUID();

  if (coexistence) {
    // Meta: the number is already registered by the app — never call /register.
    const values = { ...common, status: "active", onboardingMode: "coexistence", registrationStatus: "registered", registrationPinCiphertext: null, registeredAt: now, activatedAt: now, syncStatus: "pending", syncError: null };
    if (existing) await db.update(schema.communicationChannels).set({ ...values, isDefault }).where(eq(schema.communicationChannels.id, existing.id));
    else await db.insert(schema.communicationChannels).values({ id: channelId, ...values, isDefault, createdBy: context.userId, createdAt: now });
    await db.insert(schema.auditLogs).values({ id: randomUUID(), userId: context.userId, entidade: "communication_channel", entidadeId: channelId, acao: existing ? "meta_cloud_channel_coexistence_reconnected" : "meta_cloud_channel_coexistence_connected" });
    const sync = await requestCoexistenceSync({ channelId, tenantId: context.tenantId, phoneNumberId, accessToken });
    return { success: true, channelId, displayPhoneNumber: phone.display_phone_number ?? null, registrationStatus: "registered", syncStatus: sync.status };
  }

  const registrationPin = existing?.registrationPinCiphertext
    ? decryptChannelSecret(existing.registrationPinCiphertext, config.tokenEncryptionKey)
    : generateRegistrationPin();
  const values = { ...common, status: "pending", onboardingMode: "cloud_api", registrationStatus: "registering", registrationPinCiphertext: encryptChannelSecret(registrationPin, config.tokenEncryptionKey), registeredAt: null, activatedAt: null };
  if (existing) await db.update(schema.communicationChannels).set({ ...values, isDefault: true }).where(eq(schema.communicationChannels.id, existing.id));
  else {
    await db.insert(schema.communicationChannels).values({ id: channelId, ...values, isDefault: true, createdBy: context.userId, createdAt: now });
  }
  await db.insert(schema.auditLogs).values({ id: randomUUID(), userId: context.userId, entidade: "communication_channel", entidadeId: channelId, acao: existing ? "meta_cloud_channel_reconnected" : "meta_cloud_channel_signup_received" });

  await registerChannelPhone({ channelId, tenantId: context.tenantId, actorUserId: context.userId, phoneNumberId, accessToken, registrationPin });
  return { success: true, channelId, displayPhoneNumber: phone.display_phone_number ?? null, registrationStatus: "registered" };
}

/**
 * Requests the one-time contacts and history sync (Meta allows it once, within
 * 24h of onboarding). History is only shared when the business allowed it in
 * the app, so its refusal does not fail the contacts sync.
 */
async function requestCoexistenceSync(input: { channelId: string; tenantId: string; phoneNumberId: string; accessToken: string }) {
  const db = getDatabase();
  const errors: string[] = [];
  for (const syncType of ["smb_app_state_sync", "history"] as const) {
    try {
      await requestMetaSmbAppDataSync(input.phoneNumberId, input.accessToken, syncType);
    } catch (error) {
      errors.push(`${syncType === "history" ? "Histórico" : "Contatos"}: ${error instanceof Error ? error.message.slice(0, 200) : "falha"}`);
    }
  }
  const status = errors.length === 2 ? "failed" : "requested";
  await db.update(schema.communicationChannels).set({ syncStatus: status, syncRequestedAt: new Date(), syncError: errors.length ? errors.join(" | ").slice(0, 480) : null, updatedAt: new Date() })
    .where(and(eq(schema.communicationChannels.id, input.channelId), eq(schema.communicationChannels.tenantId, input.tenantId)));
  return { status };
}

/** Retries the coexistence sync while Meta's 24h window is open. */
/**
 * Lead intake of a number dedicated to ads: a new contact that writes to it
 * becomes a lead with this origin, in this queue (director only).
 */
export type ChannelLeadIntakeSaveResult = { success: true } | { success: false; error: string };

/** Validation errors come back as a result: a thrown error reaches the browser as a generic render error. */
export async function saveChannelLeadIntakeAction(input: { channelId: string; enabled: boolean; queueId: string | null; label: string | null; aiQualification: boolean }): Promise<ChannelLeadIntakeSaveResult> {
  const context = await getRequiredTenantContext();
  if (context.role !== "director") return { success: false, error: "Somente o Diretor pode configurar a entrada de leads do número." };
  const db = getDatabase();
  const [channel] = await db.select({ id: schema.communicationChannels.id, displayPhoneNumber: schema.communicationChannels.displayPhoneNumber }).from(schema.communicationChannels)
    .where(and(eq(schema.communicationChannels.id, input.channelId), eq(schema.communicationChannels.tenantId, context.tenantId), eq(schema.communicationChannels.provider, META_CLOUD_PROVIDER))).limit(1);
  if (!channel) return { success: false, error: "Número não encontrado." };
  if (input.queueId) {
    const [queue] = await db.select({ id: schema.leadQueues.id }).from(schema.leadQueues)
      .where(and(eq(schema.leadQueues.id, input.queueId), eq(schema.leadQueues.tenantId, context.tenantId), eq(schema.leadQueues.status, "active"))).limit(1);
    if (!queue) return { success: false, error: "Escolha uma fila ativa." };
  }
  if (input.enabled && !input.queueId) return { success: false, error: "Escolha a fila para onde vão os leads deste número." };
  // Without an ad account chosen, the origin is the number itself: the lead still gets a clear origin.
  const typedLabel = input.label?.replace(/\s+/g, " ").trim().slice(0, 80) || null;
  const label = typedLabel ?? (input.enabled ? defaultChannelLeadLabel(channel.displayPhoneNumber) : null);
  const { setSystemSetting } = await import("@/features/system-settings/queries");
  await setSystemSetting(channelLeadIntakeKey(channel.id), JSON.stringify({ enabled: input.enabled, queueId: input.queueId, label, aiQualification: input.aiQualification === true }));
  await db.insert(schema.auditLogs).values({ id: randomUUID(), userId: context.userId, entidade: "communication_channel", entidadeId: channel.id, acao: input.enabled ? "channel_lead_intake.enabled" : "channel_lead_intake.disabled" });
  return { success: true };
}

export async function retryCoexistenceSyncAction(channelId: string) {
  const context = await getRequiredTenantContext();
  if (context.role !== "director") throw new Error("Somente o Diretor pode sincronizar o canal oficial.");
  const db = getDatabase();
  const [channel] = await db.select().from(schema.communicationChannels).where(and(eq(schema.communicationChannels.id, channelId), eq(schema.communicationChannels.tenantId, context.tenantId), eq(schema.communicationChannels.provider, META_CLOUD_PROVIDER))).limit(1);
  if (!channel || channel.onboardingMode !== "coexistence" || !channel.phoneNumberId || !channel.accessTokenCiphertext) throw new Error("Este canal não está em coexistência.");
  const accessToken = decryptChannelSecret(channel.accessTokenCiphertext, getMetaCloudServerConfig().tokenEncryptionKey);
  return requestCoexistenceSync({ channelId: channel.id, tenantId: context.tenantId, phoneNumberId: channel.phoneNumberId, accessToken });
}

/** Completes registration for a legacy signup without asking the user to repeat Meta's phone verification. */
export async function completeMetaCloudChannelRegistrationAction(channelId: string) {
  const context = await getRequiredTenantContext();
  if (context.role !== "director") throw new Error("Somente o Diretor pode concluir a ativação do canal oficial.");
  if (!(await isMetaCloudWhatsAppEnabled())) throw new Error("A integração oficial está desativada pelo Super-admin.");
  const db = getDatabase();
  const [channel] = await db.select().from(schema.communicationChannels).where(and(eq(schema.communicationChannels.id, channelId), eq(schema.communicationChannels.tenantId, context.tenantId), eq(schema.communicationChannels.provider, META_CLOUD_PROVIDER), isNull(schema.communicationChannels.branchId))).limit(1);
  if (!channel?.phoneNumberId || !channel.accessTokenCiphertext) throw new Error("Este canal não possui as credenciais necessárias. Reconecte-o pela Meta.");
  const config = getMetaCloudServerConfig();
  const accessToken = decryptChannelSecret(channel.accessTokenCiphertext, config.tokenEncryptionKey);
  const registrationPin = channel.registrationPinCiphertext
    ? decryptChannelSecret(channel.registrationPinCiphertext, config.tokenEncryptionKey)
    : generateRegistrationPin();
  await db.update(schema.communicationChannels).set({ status: "pending", registrationStatus: "registering", registrationPinCiphertext: encryptChannelSecret(registrationPin, config.tokenEncryptionKey), registrationErrorCode: null, updatedAt: new Date() }).where(and(eq(schema.communicationChannels.id, channel.id), eq(schema.communicationChannels.tenantId, context.tenantId)));
  try {
    await registerChannelPhone({ channelId: channel.id, tenantId: context.tenantId, actorUserId: context.userId, phoneNumberId: channel.phoneNumberId, accessToken, registrationPin });
  } catch (error) {
    throw error;
  }
  return { success: true };
}

export async function setMetaCloudChannelStatusAction(channelId: string, active: boolean) {
  const context = await getRequiredTenantContext();
  if (context.role !== "director") throw new Error("Somente o Diretor pode alterar canais oficiais.");
  const db = getDatabase();
  const [channel] = await db.select({
    id: schema.communicationChannels.id,
    phoneNumberId: schema.communicationChannels.phoneNumberId,
    registrationStatus: schema.communicationChannels.registrationStatus,
    accessTokenCiphertext: schema.communicationChannels.accessTokenCiphertext,
  }).from(schema.communicationChannels).where(and(eq(schema.communicationChannels.id, channelId), eq(schema.communicationChannels.tenantId, context.tenantId), eq(schema.communicationChannels.provider, META_CLOUD_PROVIDER))).limit(1);
  if (!channel) throw new Error("Canal oficial não encontrado.");
  if (active) {
    const activationError = getMetaCloudChannelActivationError({
      phoneNumberId: channel.phoneNumberId,
      registrationStatus: channel.registrationStatus,
      hasCredentials: Boolean(channel.accessTokenCiphertext),
    });
    if (activationError) throw new Error(activationError);
  }
  await db.update(schema.communicationChannels).set({ status: active ? "active" : "inactive", updatedAt: new Date() }).where(eq(schema.communicationChannels.id, channelId));
  await db.insert(schema.auditLogs).values({ id: randomUUID(), userId: context.userId, entidade: "communication_channel", entidadeId: channel.id, acao: active ? "meta_cloud_channel_activated" : "meta_cloud_channel_deactivated" });
}

/** Disconnects the CRM while retaining auditable conversation history. */
export async function disconnectMetaCloudChannelAction(channelId: string) {
  const context = await getRequiredTenantContext();
  if (context.role !== "director") throw new Error("Somente o Diretor pode desconectar canais oficiais.");
  const db = getDatabase();
  const [channel] = await db.select({ id: schema.communicationChannels.id }).from(schema.communicationChannels).where(and(
    eq(schema.communicationChannels.id, channelId),
    eq(schema.communicationChannels.tenantId, context.tenantId),
    eq(schema.communicationChannels.provider, META_CLOUD_PROVIDER),
  )).limit(1);
  if (!channel) throw new Error("Canal oficial não encontrado.");

  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.update(schema.communicationChannels).set({
      status: "inactive", isDefault: false, accessTokenCiphertext: null,
      tokenKeyVersion: null, tokenExpiresAt: null, registrationPinCiphertext: null, updatedAt: now,
    }).where(eq(schema.communicationChannels.id, channel.id));
    await tx.insert(schema.auditLogs).values({
      id: randomUUID(), userId: context.userId, entidade: "communication_channel",
      entidadeId: channel.id, acao: "meta_cloud_channel_disconnected", createdAt: now,
    });
  });
  return { success: true };
}

export type ChannelRecoveryPreviewResult =
  | { success: true; candidates: number; intakeReady: boolean; queueName: string | null }
  | { success: false; error: string };
export type ChannelRecoveryRunResult = { success: true; message: string } | { success: false; error: string };

/** Só o Diretor, só número da Meta do próprio tenant. */
async function recoveryChannel(channelId: string) {
  const context = await getRequiredTenantContext();
  if (context.role !== "director") return { error: "Somente o Diretor pode recuperar contatos do número." } as const;
  const [channel] = await getDatabase().select({ id: schema.communicationChannels.id }).from(schema.communicationChannels)
    .where(and(eq(schema.communicationChannels.id, channelId), eq(schema.communicationChannels.tenantId, context.tenantId), eq(schema.communicationChannels.provider, META_CLOUD_PROVIDER))).limit(1);
  if (!channel) return { error: "Número não encontrado." } as const;
  return { context, channel } as const;
}

/** Prévia da recuperação: quantos contatos viram lead e para qual fila. */
export async function previewChannelRecoveryAction(input: { channelId: string; since: string }): Promise<ChannelRecoveryPreviewResult> {
  const found = await recoveryChannel(input.channelId);
  if ("error" in found) return { success: false, error: found.error! };
  const since = new Date(input.since);
  const { recoverySinceError } = await import("./channel-recovery-core");
  const invalid = recoverySinceError(since, new Date());
  if (invalid) return { success: false, error: invalid };
  const { previewChannelRecovery } = await import("./channel-recovery");
  return { success: true, ...(await previewChannelRecovery(found.context.tenantId, found.channel.id, since)) };
}

/** Cria os leads de quem escreveu no número desde o início escolhido e ainda não virou lead. */
export async function runChannelRecoveryAction(input: { channelId: string; since: string }): Promise<ChannelRecoveryRunResult> {
  const found = await recoveryChannel(input.channelId);
  if ("error" in found) return { success: false, error: found.error! };
  const since = new Date(input.since);
  const { recoverySinceError, recoveryResultText } = await import("./channel-recovery-core");
  const invalid = recoverySinceError(since, new Date());
  if (invalid) return { success: false, error: invalid };
  const { runChannelRecovery } = await import("./channel-recovery");
  try {
    const result = await runChannelRecovery(found.context.tenantId, found.channel.id, since);
    await getDatabase().insert(schema.auditLogs).values({ id: randomUUID(), userId: found.context.userId, entidade: "communication_channel", entidadeId: found.channel.id, acao: "channel_lead_intake.recovered" });
    const text = recoveryResultText(result, result.queueName);
    if (!result.aiQualification || !result.createdLeadIds.length) return { success: true, message: text };
    await qualifyInBackground(found.context.tenantId, result.createdLeadIds, found.context.userId);
    return { success: true, message: `${text} A IA está começando a conversa com eles; acompanhe em Conversas.` };
  } catch (error) {
    if (error instanceof Error && error.message === "intake_off") return { success: false, error: "Ligue a entrada de leads e escolha a fila antes de recuperar." };
    console.error("[channel-recovery] failed", { error: error instanceof Error ? error.message.slice(0, 200) : "unknown_error" });
    return { success: false, error: "Não deu para recuperar agora. Os contatos continuam guardados. Tente de novo." };
  }
}

/** A IA começa com os leads em segundo plano (alguns segundos por lead), sem prender a tela. */
async function qualifyInBackground(tenantId: string, leadIds: string[], actorUserId: string) {
  const { qualifyRecoveredLeads } = await import("./channel-recovery");
  const run = () => qualifyRecoveredLeads(tenantId, leadIds, actorUserId).then(() => undefined).catch((error) => {
    console.error("[channel-recovery] qualification.batch_failed", { error: error instanceof Error ? error.message.slice(0, 200) : "unknown_error" });
  });
  const { after } = await import("next/server");
  try {
    after(run);
  } catch {
    void run();
  }
}

/**
 * Qualificar os leads que a recuperação já criou com a IA desligada: os que o corretor ainda não atendeu saem dele e
 * a IA começa a conversa; os já atendidos ficam com o corretor.
 */
export async function qualifyRecoveredLeadsAction(input: { channelId: string; since: string }): Promise<ChannelRecoveryRunResult> {
  const found = await recoveryChannel(input.channelId);
  if ("error" in found) return { success: false, error: found.error! };
  const since = new Date(input.since);
  const { recoverySinceError } = await import("./channel-recovery-core");
  const invalid = recoverySinceError(since, new Date());
  if (invalid) return { success: false, error: invalid };
  const { getSystemSetting } = await import("@/features/system-settings/queries");
  const { parseChannelLeadIntake } = await import("./channel-lead-intake");
  const intake = parseChannelLeadIntake(await getSystemSetting(channelLeadIntakeKey(found.channel.id)));
  if (!intake.enabled || !intake.queueId) return { success: false, error: "Ligue a entrada de leads e escolha a fila antes." };
  if (!intake.aiQualification) return { success: false, error: "Ligue a Qualificação pela IA deste número e salve antes." };
  const { recoveredLeadsAwaitingQualification } = await import("./recovered-qualification");
  const { ready, attended } = await recoveredLeadsAwaitingQualification(found.context.tenantId, found.channel.id, intake.queueId, since);
  if (!ready.length) return { success: false, error: attended ? `Nenhum lead para a IA: os ${attended} recuperados já estão em cotação ou em conversa com o corretor.` : "Nenhum lead recuperado sem a IA nesse período." };
  await qualifyInBackground(found.context.tenantId, ready.map((lead) => lead.id), found.context.userId);
  await getDatabase().insert(schema.auditLogs).values({ id: randomUUID(), userId: found.context.userId, entidade: "communication_channel", entidadeId: found.channel.id, acao: "channel_lead_intake.recovered_qualification" });
  const kept = attended ? ` ${attended} já ${attended === 1 ? "estava" : "estavam"} em cotação ou em conversa e ${attended === 1 ? "fica" : "ficam"} com o corretor.` : "";
  return { success: true, message: `A IA está começando a conversa com ${ready.length} ${ready.length === 1 ? "lead" : "leads"}: mensagem livre para quem escreveu nas últimas 24 h, template para o resto.${kept} Acompanhe em Conversas.` };
}
