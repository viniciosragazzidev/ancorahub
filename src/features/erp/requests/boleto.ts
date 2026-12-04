import "server-only";

import { and, eq, sql } from "drizzle-orm";
import { pgTable, text } from "drizzle-orm/pg-core";

import { getDatabase } from "@/shared/db";

/**
 * Boleto da solicitação (04/12/2026): a tabela `commission_requests` vista só com as colunas da migração 0253.
 * Fica fora de `schema.ts` de propósito, como a carteira anterior (DEC-187): antes da migração, o resto das
 * solicitações continua lendo e gravando normalmente, e o boleto só é ignorado.
 */
const requestBoletos = pgTable("commission_requests", {
  id: text("id").primaryKey(),
  tenantId: text("tenant_id").notNull(),
  boletoKey: text("boleto_key"),
  boletoName: text("boleto_name"),
});

const READY_TTL_MS = 60_000;
let readyCache: { value: boolean; at: number } | null = null;

/** A migração 0253 já rodou? Cache curto, como as outras checagens de esquema. */
export async function isBoletoReady(now = Date.now()): Promise<boolean> {
  if (readyCache && now - readyCache.at < READY_TTL_MS) return readyCache.value;
  const value = await getDatabase()
    .execute(sql`select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'commission_requests' and column_name = 'boleto_key') as ready`)
    .then((result) => {
      const rows = (Array.isArray(result) ? result : (result as { rows?: unknown[] }).rows ?? []) as { ready?: boolean }[];
      return Boolean(rows[0]?.ready);
    })
    .catch(() => false);
  readyCache = { value, at: now };
  return value;
}

export async function saveRequestBoleto(tenantId: string, id: string, boleto: { key: string; name: string }) {
  if (!(await isBoletoReady())) return false;
  await getDatabase().update(requestBoletos).set({ boletoKey: boleto.key, boletoName: boleto.name })
    .where(and(eq(requestBoletos.id, id), eq(requestBoletos.tenantId, tenantId)));
  return true;
}

export async function readRequestBoleto(tenantId: string, id: string): Promise<{ key: string; name: string } | null> {
  if (!(await isBoletoReady())) return null;
  const [row] = await getDatabase().select({ key: requestBoletos.boletoKey, name: requestBoletos.boletoName }).from(requestBoletos)
    .where(and(eq(requestBoletos.id, id), eq(requestBoletos.tenantId, tenantId))).limit(1);
  return row?.key ? { key: row.key, name: row.name ?? "boleto.pdf" } : null;
}
