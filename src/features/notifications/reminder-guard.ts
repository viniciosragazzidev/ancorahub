import "server-only";

import { and, eq, inArray } from "drizzle-orm";

import { getSystemSetting, setSystemSetting } from "@/features/system-settings/queries";
import { getDatabase, schema } from "@/shared/db";

import { parseSince, REMINDERS_SINCE_KEY } from "./reminder-guard-core";

/**
 * Marca "desde" da tarefa de lembretes. Sem marca (primeira rodada, ou valor perdido), grava `now` e devolve `now`:
 * nada que nasceu antes vale, então a primeira rodada não manda o acumulado antigo.
 */
export async function getRemindersSince(now = new Date()): Promise<Date> {
  const stored = parseSince(await getSystemSetting(REMINDERS_SINCE_KEY).catch(() => null));
  if (stored) return stored;
  await setSystemSetting(REMINDERS_SINCE_KEY, now.toISOString(), now);
  return now;
}

/** Chaves já gravadas em notifications (o lembrete já saiu). */
export async function existingNotificationKeys(tenantId: string, keys: readonly string[]): Promise<Set<string>> {
  if (!keys.length) return new Set();
  const rows = await getDatabase()
    .select({ key: schema.notifications.idempotencyKey })
    .from(schema.notifications)
    .where(and(eq(schema.notifications.tenantId, tenantId), inArray(schema.notifications.idempotencyKey, [...keys])));
  return new Set(rows.map((row) => row.key).filter((key): key is string => Boolean(key)));
}

/** Liga o WhatsApp do lembrete de feedback (padrão desligado: só sino e push). */
export function feedbackWhatsAppKey(tenantId: string) {
  return `reminders_feedback_whatsapp_${tenantId}`;
}

export async function isFeedbackWhatsAppEnabled(tenantId: string) {
  return (await getSystemSetting(feedbackWhatsAppKey(tenantId)).catch(() => null)) === "true";
}
