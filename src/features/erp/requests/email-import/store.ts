import "server-only";

import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

import { getDatabase } from "@/shared/db";

/**
 * Adiantamento por e-mail (04/12/2026): uma linha por mensagem lida (migração 0256). Fica fora de `schema.ts`, como o
 * boleto (DEC-187): antes da migração a tarefa só pula e as telas não mudam.
 */
export const advanceEmailImports = pgTable("advance_email_imports", {
  id: text("id").primaryKey(),
  tenantId: text("tenant_id").notNull(),
  gmailMessageId: text("gmail_message_id").notNull(),
  threadId: text("thread_id"),
  messageIdHeader: text("message_id_header"),
  referencesHeader: text("references_header"),
  mailbox: text("mailbox").notNull(),
  subject: text("subject").notNull().default(""),
  fromEmail: text("from_email"),
  cc: text("cc"),
  receivedAt: timestamp("received_at", { withTimezone: true }),
  status: text("status").notNull().default("processing"),
  reviewReason: text("review_reason"),
  requestId: text("request_id"),
  brokerCode: text("broker_code"),
  attempts: integer("attempts").notNull().default(0),
  lastError: text("last_error"),
  repliedAt: timestamp("replied_at", { withTimezone: true }),
  replyStatus: text("reply_status"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type EmailImportRow = typeof advanceEmailImports.$inferSelect;
export type EmailImportStatus = "processing" | "imported" | "needs_review" | "failed";

export const MAX_ATTEMPTS = 3;
/** Uma rodada que caiu no meio deixa "processing"; depois disso, outra rodada pode tentar de novo. */
const STALE_PROCESSING_MS = 15 * 60_000;

const READY_TTL_MS = 60_000;
let readyCache: { value: boolean; at: number } | null = null;

export async function isEmailImportReady(now = Date.now()): Promise<boolean> {
  if (readyCache && now - readyCache.at < READY_TTL_MS) return readyCache.value;
  const value = await getDatabase()
    .execute(sql`select to_regclass('public.advance_email_imports') is not null as ready`)
    .then((result) => {
      const rows = (Array.isArray(result) ? result : (result as { rows?: unknown[] }).rows ?? []) as { ready?: boolean }[];
      return Boolean(rows[0]?.ready);
    })
    .catch(() => false);
  readyCache = { value, at: now };
  return value;
}

/**
 * Reserva a mensagem para esta rodada. Devolve a linha quando é nova, falhou antes (até 3 vezes, sem solicitação
 * criada) ou ficou presa em "processing"; null quando já foi tratada. É isto que impede duplicar.
 */
export async function claimMessage(input: { tenantId: string; gmailMessageId: string; mailbox: string }, now = new Date()): Promise<EmailImportRow | null> {
  const db = getDatabase();
  const [created] = await db.insert(advanceEmailImports)
    .values({ id: randomUUID(), tenantId: input.tenantId, gmailMessageId: input.gmailMessageId, mailbox: input.mailbox, status: "processing", attempts: 1 })
    .onConflictDoNothing()
    .returning();
  if (created) return created;
  const staleBefore = new Date(now.getTime() - STALE_PROCESSING_MS);
  const [retry] = await db.update(advanceEmailImports)
    .set({ status: "processing", attempts: sql`${advanceEmailImports.attempts} + 1`, updatedAt: now })
    .where(and(
      eq(advanceEmailImports.tenantId, input.tenantId),
      eq(advanceEmailImports.gmailMessageId, input.gmailMessageId),
      isNull(advanceEmailImports.requestId),
      sql`${advanceEmailImports.attempts} < ${MAX_ATTEMPTS}`,
      sql`(${advanceEmailImports.status} = 'failed' or (${advanceEmailImports.status} = 'processing' and ${advanceEmailImports.updatedAt} < ${staleBefore.toISOString()}::timestamptz))`,
    ))
    .returning();
  return retry ?? null;
}

export async function updateImport(id: string, patch: Partial<Omit<EmailImportRow, "id" | "tenantId" | "gmailMessageId">>) {
  await getDatabase().update(advanceEmailImports).set({ ...patch, updatedAt: new Date() }).where(eq(advanceEmailImports.id, id));
}

export async function findImport(tenantId: string, id: string) {
  const [row] = await getDatabase().select().from(advanceEmailImports).where(and(eq(advanceEmailImports.tenantId, tenantId), eq(advanceEmailImports.id, id))).limit(1);
  return row ?? null;
}

export async function importForRequest(tenantId: string, requestId: string) {
  if (!(await isEmailImportReady())) return null;
  const [row] = await getDatabase().select().from(advanceEmailImports)
    .where(and(eq(advanceEmailImports.tenantId, tenantId), eq(advanceEmailImports.requestId, requestId))).limit(1);
  return row ?? null;
}

/** Origem "Por e-mail" das solicitações de uma lista. */
export async function importsForRequests(tenantId: string, requestIds: readonly string[]) {
  const map = new Map<string, EmailImportRow>();
  if (!requestIds.length || !(await isEmailImportReady())) return map;
  const rows = await getDatabase().select().from(advanceEmailImports)
    .where(and(eq(advanceEmailImports.tenantId, tenantId), inArray(advanceEmailImports.requestId, [...requestIds])));
  for (const row of rows) if (row.requestId) map.set(row.requestId, row);
  return map;
}

/** E-mails que não viraram solicitação (corretor não achado, ou falha nas 3 tentativas): o financeiro resolve. */
export async function pendingImports(tenantId: string) {
  if (!(await isEmailImportReady())) return [];
  return getDatabase().select().from(advanceEmailImports)
    .where(and(eq(advanceEmailImports.tenantId, tenantId), isNull(advanceEmailImports.requestId), sql`(${advanceEmailImports.status} = 'needs_review' or (${advanceEmailImports.status} = 'failed' and ${advanceEmailImports.attempts} >= ${MAX_ATTEMPTS}))`))
    .orderBy(desc(advanceEmailImports.createdAt))
    .limit(50);
}
