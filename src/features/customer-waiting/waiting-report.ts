import "server-only";

/**
 * Leitura da linha "Clientes que esperaram mais de 2 h" (27/11/2026): leads com corretor que tiveram mensagem do
 * cliente na janela do relatório, mensagens de 3 dias antes até o fim da janela, regra pura em `waiting-report-rules.ts`.
 * O corretor é o dono do lead. O tempo é o da direção na configuração da empresa (padrão 2 h úteis).
 */
import { sql } from "drizzle-orm";

import { getDatabase } from "@/shared/db";

import { onBrokerWhatsappSql } from "./broker-side-sql";
import type { CustomerWaitingMessage } from "./domain";
import { groupWaitedByBroker, waitedOverThreshold, type WaitedBrokerLine } from "./waiting-report-rules";
import { getResponseGuardSettings } from "./waiting-list";

/** Um ciclo que passou do tempo no começo da janela pode ter começado até 3 dias antes (fim de semana). */
const LOOKBACK_MS = 3 * 24 * 60 * 60 * 1000;

type Row = {
  lead_id: string;
  broker_name: string | null;
  assigned_at: Date | string | null;
  direction: string;
  sender_role: string | null;
  body: string | null;
  media_kind: string | null;
  sent_at: Date | string;
};

function rowsOf(result: unknown) {
  return (Array.isArray(result) ? result : (result as { rows?: unknown[] }).rows ?? []) as Row[];
}

export type WaitedReport = { thresholdMinutes: number; lines: WaitedBrokerLine[] };

export async function loadWaitedOverReport(tenantId: string, window: { since: Date; until: Date }): Promise<WaitedReport> {
  const settings = await getResponseGuardSettings(tenantId);
  const from = new Date(window.since.getTime() - LOOKBACK_MS).toISOString();
  const since = window.since.toISOString();
  const until = window.until.toISOString();
  const result = await getDatabase().execute(sql`
    with candidates as materialized (
      select l.id, l.assigned_at, u.name as broker_name
      from leads l
      left join "user" u on u.id = l.corretor_id
      where l.tenant_id = ${tenantId}
        and l.corretor_id is not null
        and l.deleted_at is null
        and exists (
          select 1 from whatsapp_messages i
          where i.tenant_id = ${tenantId} and i.lead_id = l.id and i.direction = 'incoming'
            and i.sent_at >= ${from}::timestamptz and i.sent_at < ${until}::timestamptz
            and not ${onBrokerWhatsappSql("i")}
        )
    )
    select c.id as lead_id, c.broker_name, c.assigned_at,
      m.direction, m.sender_role, m.body, m.media_kind, m.sent_at
    from candidates c
    inner join whatsapp_messages m on m.lead_id = c.id and m.tenant_id = ${tenantId}
    where m.sent_at >= ${from}::timestamptz and m.sent_at < ${until}::timestamptz
      -- 02/12/2026: o cliente no WhatsApp do corretor fica fora da vigia (só o número da empresa conta).
      and not (m.direction = 'incoming' and ${onBrokerWhatsappSql("m")})
    order by c.id, m.sent_at
  `);
  const byLead = new Map<string, { brokerName: string | null; assignedAt: Date | string | null; messages: CustomerWaitingMessage[] }>();
  for (const row of rowsOf(result)) {
    const entry = byLead.get(row.lead_id) ?? { brokerName: row.broker_name, assignedAt: row.assigned_at, messages: [] };
    entry.messages.push({ direction: row.direction, senderRole: row.sender_role, body: row.body, mediaKind: row.media_kind, sentAt: row.sent_at });
    byLead.set(row.lead_id, entry);
  }
  const waited = [...byLead.values()].filter((lead) => waitedOverThreshold({
    messages: lead.messages,
    assignedAt: lead.assignedAt,
    thresholdMinutes: settings.directorMinutes,
    since: new Date(since),
    until: new Date(until),
  }));
  return { thresholdMinutes: settings.directorMinutes, lines: groupWaitedByBroker(waited) };
}
