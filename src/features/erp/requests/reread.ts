import "server-only";

import { and, asc, eq, isNotNull, sql } from "drizzle-orm";

import { getDatabase, schema } from "@/shared/db";
import { downloadR2Object } from "@/shared/storage/r2-storage";

import { requestDataSchema } from "./contracts";
import { readRequestDocuments, RequestReadError } from "./extract";
import { fillMissing, READ_VERSION } from "./reread-core";

export type RereadSummary = { read: number; filled: number; failed: number; left: number };

async function bytesOf(key: string) {
  return new Uint8Array(await (await downloadR2Object(key)).arrayBuffer());
}

const notYet = sql`coalesce((${schema.commissionRequests.extracted} ->> 'readVersion')::int, 0) < ${READ_VERSION}`;

/**
 * Lê de novo, com a leitura atual, as propostas lidas pela leitura antiga (08/12/2026). Guarda a leitura nova em
 * `extracted` com `readVersion` e completa só os campos vazios do que está na tela (`reviewed`). Poucas por rodada:
 * cada uma é uma chamada de IA. Quem já está na versão atual não é lido de novo.
 */
export async function rereadOldRequests(options: { max?: number; budgetMs?: number } = {}): Promise<RereadSummary> {
  const db = getDatabase();
  const started = Date.now();
  const budget = options.budgetMs ?? 200_000;
  const rows = await db.select({
    id: schema.commissionRequests.id, tenantId: schema.commissionRequests.tenantId, brokerId: schema.commissionRequests.brokerId,
    proposalKey: schema.commissionRequests.proposalKey, proofKey: schema.commissionRequests.proofKey,
    extracted: schema.commissionRequests.extracted, reviewed: schema.commissionRequests.reviewed,
  }).from(schema.commissionRequests)
    .where(and(isNotNull(schema.commissionRequests.proposalKey), isNotNull(schema.commissionRequests.proofKey), notYet))
    .orderBy(asc(schema.commissionRequests.createdAt))
    .limit(options.max ?? 5);
  const summary: RereadSummary = { read: 0, filled: 0, failed: 0, left: 0 };
  for (const row of rows) {
    if (Date.now() - started > budget) break;
    try {
      const [proposal, proof] = await Promise.all([bytesOf(row.proposalKey!), bytesOf(row.proofKey!)]);
      const fresh = await readRequestDocuments({ proposal, proof }, { tenantId: row.tenantId, userId: row.brokerId });
      const current = requestDataSchema.safeParse(row.reviewed);
      const update: { extracted: unknown; reviewed?: unknown; updatedAt: Date } = { extracted: { ...fresh, readVersion: READ_VERSION }, updatedAt: new Date() };
      if (current.success) {
        const { data, filled } = fillMissing(current.data, fresh);
        if (filled.length) { update.reviewed = data; summary.filled += 1; }
      }
      await db.update(schema.commissionRequests).set(update).where(and(eq(schema.commissionRequests.id, row.id), eq(schema.commissionRequests.tenantId, row.tenantId)));
      summary.read += 1;
    } catch (error) {
      summary.failed += 1;
      console.error("[request-reread] falhou", row.id, error instanceof RequestReadError ? error.message : error);
      // Documento que não se lê (foto sem texto, arquivo apagado): marca a versão para não tentar para sempre.
      if (error instanceof RequestReadError) {
        const previous = row.extracted && typeof row.extracted === "object" ? row.extracted : {};
        await db.update(schema.commissionRequests).set({ extracted: { ...previous, readVersion: READ_VERSION } })
          .where(eq(schema.commissionRequests.id, row.id)).catch(() => undefined);
      }
    }
  }
  const [left] = await db.select({ count: sql<number>`count(*)::int` }).from(schema.commissionRequests)
    .where(and(isNotNull(schema.commissionRequests.proposalKey), isNotNull(schema.commissionRequests.proofKey), notYet));
  summary.left = left?.count ?? 0;
  return summary;
}
