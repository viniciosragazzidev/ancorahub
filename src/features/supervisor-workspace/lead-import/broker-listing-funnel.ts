import "server-only";

/**
 * "Leads Listagem" no perfil do corretor (01/12/2026): o funil dos leads das listas importadas pela supervisão que
 * caíram para o corretor. Histórico completo, no escopo da página (gestor = unidade, supervisor = equipe, conferido
 * pela própria página). Só contagens: nada de nome ou telefone de lead que a gestão ainda não pode ver.
 * - Recebidos: leads da lista com este corretor.
 * - Mandou mensagem: com pelo menos uma mensagem enviada no WhatsApp.
 * - Responderam: com pelo menos uma mensagem do cliente.
 * - Qualificados: responderam e a IA marcou como Qualificado, Quente ou Morno depois da conversa.
 */
import { sql } from "drizzle-orm";

import { getDatabase } from "@/shared/db";

import { TEAM_LIST_SOURCE } from "./team-list-sql";

export type BrokerListingFunnel = { received: number; messaged: number; replied: number; qualified: number };

export const LISTING_QUALIFIED_STATUSES = ["qualified", "hot", "warm"] as const;

type Row = Record<string, unknown>;
const rowsOf = (result: unknown) => (Array.isArray(result) ? result : (result as { rows?: unknown[] }).rows ?? []) as Row[];

export async function getBrokerListingFunnel(tenantId: string, brokerId: string): Promise<BrokerListingFunnel | null> {
  try {
    const qualified = sql.join(LISTING_QUALIFIED_STATUSES.map((status) => sql`${status}`), sql`, `);
    const [row] = rowsOf(await getDatabase().execute(sql`
      with base as (
        select l.id, l.qualification_status,
          exists (select 1 from whatsapp_messages wm where wm.tenant_id = l.tenant_id and wm.lead_id = l.id and wm.direction in ('outgoing', 'outbound')) as messaged,
          exists (select 1 from whatsapp_messages wm where wm.tenant_id = l.tenant_id and wm.lead_id = l.id and wm.direction in ('incoming', 'inbound')) as replied
        from leads l
        where l.tenant_id = ${tenantId} and l.corretor_id = ${brokerId} and l.source_channel = ${TEAM_LIST_SOURCE} and l.deleted_at is null
      )
      select count(*)::int as received,
        count(*) filter (where messaged)::int as messaged,
        count(*) filter (where replied)::int as replied,
        count(*) filter (where replied and qualification_status in (${qualified}))::int as qualified
      from base`));
    if (!row) return { received: 0, messaged: 0, replied: 0, qualified: 0 };
    return { received: Number(row.received ?? 0), messaged: Number(row.messaged ?? 0), replied: Number(row.replied ?? 0), qualified: Number(row.qualified ?? 0) };
  } catch (error) {
    console.error("[team-list] broker_listing_funnel_failed", { error: error instanceof Error ? error.message.slice(0, 160) : "unknown" });
    return null;
  }
}

