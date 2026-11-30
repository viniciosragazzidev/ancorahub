import "server-only";

import { sql } from "drizzle-orm";

import { getDatabase } from "@/shared/db";

/**
 * As tabelas do chat interno (migration 0247_internal_chat) existem no banco? (30/11/2026)
 * O deploy não roda migration: até o SQL ser aplicado no ancorahub-db, o chat fica desligado (sem item no menu,
 * sem aviso de mensagem, página com aviso) em vez de quebrar a tela. Guarda só o "sim": depois do SQL, a próxima
 * consulta já libera, sem reiniciar o servidor.
 */
export const INTERNAL_CHAT_TABLES = [
  "internal_chat_conversations",
  "internal_chat_members",
  "internal_chat_messages",
  "internal_chat_attachments",
] as const;

let ready = false;
/** Enquanto as tabelas não existem, pergunta de novo no máximo a cada minuto (o layout roda em toda navegação). */
const NOT_READY_RECHECK_MS = 60_000;
let checkedAt = 0;

/** Lê a contagem devolvida pelo banco (postgres-js devolve array; outros drivers, `{ rows }`). */
export function countFromResult(rows: unknown): number {
  const first = (Array.isArray(rows) ? rows[0] : (rows as { rows?: unknown[] } | null)?.rows?.[0]) as { total?: unknown } | undefined;
  return Number(first?.total ?? 0);
}

export async function isInternalChatReady() {
  if (ready) return true;
  if (Date.now() - checkedAt < NOT_READY_RECHECK_MS) return false;
  checkedAt = Date.now();
  try {
    const rows = await getDatabase().execute(sql`
      SELECT count(*)::int AS total FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name IN (${sql.join(INTERNAL_CHAT_TABLES.map((name) => sql`${name}`), sql`, `)})
    `);
    ready = countFromResult(rows) === INTERNAL_CHAT_TABLES.length;
  } catch {
    ready = false;
  }
  return ready;
}

/** Só para testes: volta a perguntar ao banco. */
export function resetInternalChatReadinessForTests() {
  ready = false;
  checkedAt = 0;
}
