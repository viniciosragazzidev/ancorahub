import "server-only";

import { and, eq, isNull, sql } from "drizzle-orm";

import { getSystemSetting } from "@/features/system-settings/queries";
import { isBrokerOrTeamPhone } from "@/features/waha-cadence/inbound";
import { getDatabase, schema } from "@/shared/db";

import { channelLeadIntakeKey, parseChannelLeadIntake } from "./channel-lead-intake";
import { RECOVERY_MAX_CONTACTS, selectRecoveryCandidates, type RecoveryContactRow, type RecoveryResult } from "./channel-recovery-core";

/** Cada contato do número a partir de `since`, resumido (a primeira mensagem de cada lado, se já tem lead ou cliente). */
async function loadContacts(tenantId: string, channelId: string, since: Date): Promise<RecoveryContactRow[]> {
  const db = getDatabase();
  const m = schema.whatsappMessages;
  const rows = await db
    .select({
      phone: m.phone,
      firstAt: sql<Date>`min(${m.sentAt})`,
      firstIncomingAt: sql<Date | null>`min(${m.sentAt}) filter (where ${m.direction} in ('incoming', 'inbound'))`,
      firstIncomingMessageId: sql<string | null>`(array_agg(${m.messageId} order by ${m.sentAt}) filter (where ${m.direction} in ('incoming', 'inbound') and ${m.messageId} is not null))[1]`,
      hasLead: sql<boolean>`bool_or(${m.leadId} is not null)`,
      hasClient: sql<boolean>`bool_or(${m.clientId} is not null)`,
    })
    .from(m)
    .where(and(eq(m.tenantId, tenantId), eq(m.communicationChannelId, channelId)))
    .groupBy(m.phone)
    // Só chats com alguma mensagem depois do início: os outros não podem ter começado depois dele.
    .having(sql`max(${m.sentAt}) >= ${since.toISOString()}::timestamptz`);
  return rows.map((row) => ({
    phone: row.phone,
    firstAt: new Date(row.firstAt),
    firstIncomingAt: row.firstIncomingAt ? new Date(row.firstIncomingAt) : null,
    firstIncomingMessageId: row.firstIncomingMessageId,
    hasLead: Boolean(row.hasLead),
    hasClient: Boolean(row.hasClient),
  }));
}

async function readIntake(channelId: string) {
  return parseChannelLeadIntake(await getSystemSetting(channelLeadIntakeKey(channelId)));
}

async function queueName(tenantId: string, queueId: string | null) {
  if (!queueId) return null;
  const [queue] = await getDatabase().select({ name: schema.leadQueues.name }).from(schema.leadQueues)
    .where(and(eq(schema.leadQueues.id, queueId), eq(schema.leadQueues.tenantId, tenantId))).limit(1);
  return queue?.name ?? null;
}

/** Quantos contatos viram lead e para qual fila, antes de criar. */
export async function previewChannelRecovery(tenantId: string, channelId: string, since: Date) {
  const intake = await readIntake(channelId);
  const candidates = selectRecoveryCandidates(await loadContacts(tenantId, channelId, since), since);
  return {
    candidates: candidates.length,
    intakeReady: intake.enabled && Boolean(intake.queueId),
    queueName: await queueName(tenantId, intake.queueId),
  };
}

/**
 * Cria os leads dos contatos que escreveram desde `since` pela mesma entrada do número (fila e origem dela) e liga as
 * mensagens guardadas ao lead. Os novos entram sem a IA (a qualificação começa depois, por `qualifyRecoveredLeads`,
 * quando a entrada do número tem a IA ligada) e devolvem os ids para isso.
 */
export async function runChannelRecovery(tenantId: string, channelId: string, since: Date): Promise<RecoveryResult & { queueName: string | null; createdLeadIds: string[]; aiQualification: boolean }> {
  const intake = await readIntake(channelId);
  if (!intake.enabled || !intake.queueId) throw new Error("intake_off");
  const db = getDatabase();
  const all = selectRecoveryCandidates(await loadContacts(tenantId, channelId, since), since);
  const batch = all.slice(0, RECOVERY_MAX_CONTACTS);
  const { ingestChannelLead } = await import("./meta-ctwa-intake");
  const result: RecoveryResult = { created: 0, existing: 0, skipped: 0, remaining: all.length - batch.length };
  const createdLeadIds: string[] = [];

  for (const contact of batch) {
    if (await isBrokerOrTeamPhone(db, tenantId, contact.phone)) {
      result.skipped += 1;
      continue;
    }
    const outcome = await ingestChannelLead({
      tenantId,
      channelId,
      phone: contact.phone,
      providerMessageId: contact.firstIncomingMessageId!,
      receivedAt: contact.firstIncomingAt!,
      intake,
      skipAiQualification: true,
    });
    if (outcome.status === "ignored") {
      result.skipped += 1;
      continue;
    }
    if (outcome.status === "created") {
      result.created += 1;
      createdLeadIds.push(outcome.leadId);
    } else result.existing += 1;
    await db.update(schema.whatsappMessages).set({ leadId: outcome.leadId })
      .where(and(
        eq(schema.whatsappMessages.tenantId, tenantId),
        eq(schema.whatsappMessages.communicationChannelId, channelId),
        eq(schema.whatsappMessages.phone, contact.phone),
        isNull(schema.whatsappMessages.leadId),
      ));
  }

  return { ...result, queueName: await queueName(tenantId, intake.queueId), createdLeadIds, aiQualification: intake.aiQualification };
}

/**
 * IA qualificando os leads recuperados, dois por vez: cada um sai do corretor que ainda não atendeu e recebe a primeira
 * mensagem (livre dentro das 24 h, template depois). Roda em segundo plano: o envio e a IA levam alguns segundos por lead.
 */
export async function qualifyRecoveredLeads(tenantId: string, leadIds: readonly string[], actorUserId: string) {
  const { releaseForQualification, startRecoveredLeadQualification } = await import("./recovered-qualification");
  const { runWithConcurrency } = await import("@/utils/async/run-with-concurrency");
  const summary = { free: 0, template: 0, failed: 0, skipped: 0 };
  await runWithConcurrency([...leadIds], 2, async (leadId) => {
    try {
      await releaseForQualification(tenantId, leadId);
      const outcome = await startRecoveredLeadQualification({ tenantId, leadId, actorUserId });
      summary[outcome] += 1;
    } catch (error) {
      summary.failed += 1;
      console.error("[channel-recovery] qualification.failed", { error: error instanceof Error ? error.message.slice(0, 200) : "unknown_error" });
    }
  });
  console.info("[channel-recovery] qualification.done", { tenantId, ...summary });
  return summary;
}
