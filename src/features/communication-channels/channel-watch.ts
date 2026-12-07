import "server-only";

import { and, eq, isNotNull } from "drizzle-orm";

import { isNotificationCapabilityEnabled } from "@/features/notifications/queries";
import { publishNotification } from "@/features/notifications/send-push-helper";
import { getSystemSetting, setSystemSetting } from "@/features/system-settings/queries";
import { getDatabase, schema } from "@/shared/db";

import { channelLeadIntakeKey, parseChannelLeadIntake } from "./channel-lead-intake";
import {
  channelWatchKey,
  decideChannelWatch,
  isChannelWatchRecipient,
  parseChannelWatchMemory,
  recoveredAlertText,
  silenceAlertText,
} from "./channel-watch-core";
import { META_CLOUD_PROVIDER } from "./types";

const CAPABILITY = "whatsapp_channel_silent" as const;
const NOTIFICATION_TYPE = "whatsapp_channel_silent";
const WHATSAPP_PURPOSE = "whatsappChannelSilent";

export type ChannelWatchSummary = { active: boolean; watched: number; alerted: number; recovered: number };

async function directorsOf(tenantId: string) {
  return getDatabase()
    .select({ userId: schema.tenantMemberships.userId, phone: schema.brokerProfiles.phone })
    .from(schema.tenantMemberships)
    .leftJoin(schema.brokerProfiles, and(eq(schema.brokerProfiles.userId, schema.tenantMemberships.userId), eq(schema.brokerProfiles.tenantId, tenantId)))
    .where(and(eq(schema.tenantMemberships.tenantId, tenantId), eq(schema.tenantMemberships.role, "director"), eq(schema.tenantMemberships.status, "active")));
}

async function queueNameOf(tenantId: string, channelId: string) {
  const intake = parseChannelLeadIntake(await getSystemSetting(channelLeadIntakeKey(channelId)));
  if (!intake.enabled || !intake.queueId) return null;
  const [queue] = await getDatabase().select({ name: schema.leadQueues.name }).from(schema.leadQueues)
    .where(and(eq(schema.leadQueues.id, intake.queueId), eq(schema.leadQueues.tenantId, tenantId))).limit(1);
  return queue?.name ?? null;
}

/** Aviso no app (com push) e no WhatsApp da empresa para cada diretor. Idempotente pela chave da queda. */
async function notifyDirectors(input: { tenantId: string; key: string; title: string; message: string; whatsapp: string }) {
  const { enqueueMetaTextMessage } = await import("./outbound-service");
  // Só o diretor escolhido (07/12): os outros diretores não recebem.
  const recipients = (await directorsOf(input.tenantId)).filter((director) => isChannelWatchRecipient(director.phone));
  for (const director of recipients) {
    const created = await publishNotification({
      capability: CAPABILITY,
      tenantId: input.tenantId,
      recipientUserId: director.userId,
      type: NOTIFICATION_TYPE,
      title: input.title,
      message: input.message,
      url: "/integrations/whatsapp",
      tag: input.key,
      idempotencyKey: `${input.key}:${director.userId}`,
    });
    if (!created || !director.phone) continue;
    await enqueueMetaTextMessage({
      tenantId: input.tenantId,
      recipientType: "user",
      recipientId: director.userId,
      destinationPhone: director.phone,
      body: input.whatsapp,
      purpose: WHATSAPP_PURPOSE,
      idempotencyKey: `${input.key}:${director.userId}:whatsapp`,
    }).catch((error) => {
      console.error("[channel-watch] whatsapp.failed", { error: error instanceof Error ? error.message.slice(0, 160) : "unknown_error" });
    });
  }
}

/**
 * Vigia dos números da Meta (oficial e aplicativo): sem evento por 3 h no horário comercial (8 h à noite), avisa a
 * direção uma vez; quando volta a chegar evento, avisa que voltou e como recuperar quem escreveu no intervalo.
 */
export async function runChannelWatch(now: Date = new Date()): Promise<ChannelWatchSummary> {
  if (!(await isNotificationCapabilityEnabled(CAPABILITY))) return { active: false, watched: 0, alerted: 0, recovered: 0 };
  const db = getDatabase();
  const channels = await db
    .select({
      id: schema.communicationChannels.id,
      tenantId: schema.communicationChannels.tenantId,
      displayPhoneNumber: schema.communicationChannels.displayPhoneNumber,
      verifiedName: schema.communicationChannels.verifiedName,
      lastWebhookAt: schema.communicationChannels.lastWebhookAt,
    })
    .from(schema.communicationChannels)
    .where(and(eq(schema.communicationChannels.provider, META_CLOUD_PROVIDER), eq(schema.communicationChannels.status, "active"), isNotNull(schema.communicationChannels.lastWebhookAt)));

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL?.trim() || process.env.APP_URL?.trim() || "https://crm.ancorasaude.cloud";
  const summary: ChannelWatchSummary = { active: true, watched: channels.length, alerted: 0, recovered: 0 };

  for (const channel of channels) {
    const key = channelWatchKey(channel.id);
    const memory = parseChannelWatchMemory(await getSystemSetting(key));
    const lastEventAt = channel.lastWebhookAt ? new Date(channel.lastWebhookAt) : null;
    const decision = decideChannelWatch({ lastEventAt, now, memory });
    if (decision === "none") continue;
    const phone = channel.displayPhoneNumber ?? channel.verifiedName ?? "da empresa";
    const queueName = await queueNameOf(channel.tenantId, channel.id);

    if (decision === "alert" && lastEventAt) {
      const text = silenceAlertText({ phone, queueName, lastEventAt, baseUrl });
      await setSystemSetting(key, JSON.stringify({ alertedAt: now.toISOString(), silentSince: lastEventAt.toISOString() }));
      await notifyDirectors({ tenantId: channel.tenantId, key: `channel-silent:${channel.id}:${lastEventAt.toISOString()}`, ...text });
      summary.alerted += 1;
    } else if (decision === "recovered" && memory) {
      const silentSince = memory.silentSince ? new Date(memory.silentSince) : null;
      const text = recoveredAlertText({ phone, queueName, silentSince, baseUrl });
      await setSystemSetting(key, "");
      await notifyDirectors({ tenantId: channel.tenantId, key: `channel-back:${channel.id}:${memory.alertedAt}`, ...text });
      summary.recovered += 1;
    }
  }
  return summary;
}
