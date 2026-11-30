import "server-only";

import { sql } from "drizzle-orm";

import {
  COLD_LEAD_REQUALIFICATION_OUTBOUND_PREFIX,
  coldSinceAt,
  isEligibleColdLeadForManualRequalification,
} from "@/features/ai-qualification/cold-lead-requalification-policy";
import { notStatusBroadcastSql } from "@/features/conversations/status-broadcast";
import { loadLiveColdLeadRows } from "@/features/live-status/loaders";
import { liveLeadScope, resolveLiveScope } from "@/features/live-status/scope";
import type { TenantContext } from "@/shared/auth/types";
import { getDatabase, schema } from "@/shared/db";

import { summarizeRequalification, type PeriodColdLeadRow, type RequalificationSummary } from "./requalification-summary";

const PERIOD_LIMIT = 5000;
const iso = (date: Date) => sql`${date.toISOString()}::timestamptz`;
const toDate = (value: unknown) => (value === null || value === undefined ? null : new Date(value as string));

/**
 * Leads do período (mesmo recorte de papel das telas) que esfriaram: os ainda frios e os que receberam tentativa do
 * requalificador. Tentativa = saída do outbox do requalificador, da reativação antiga ou do 2º toque da régua turbo
 * (as mesmas chaves do status "Frios recuperados"). Respondeu = mensagem do lead depois da 1ª tentativa. Recuperado =
 * respondeu e a qualificação marcou morno ou quente depois da tentativa, e ele segue morno ou quente.
 */
function periodQuery(input: { tenantId: string; scope: ReturnType<typeof liveLeadScope>; since: Date; until: Date; queueId: string | null }) {
  const requalificationKey = sql`(
    o.idempotency_key like ${`${COLD_LEAD_REQUALIFICATION_OUTBOUND_PREFIX}%`}
    or o.idempotency_key like 'cold-lead-reactivation:%'
    or o.idempotency_key like 'qualification-turbo:%:t2:%'
  )`;
  const queue = input.queueId ? sql`and leads.queue_id = ${input.queueId}` : sql``;
  return sql`
    with period_leads as (
      select leads.id, leads.queue_id, leads.qualification_status, leads.qualification_state, leads.qualification_completed_at,
        leads.corretor_id, leads.status, leads.distribution_status, leads.distribution_removed_at, leads.archived_at,
        leads.deleted_at, leads.created_at,
        (select max(e.created_at) from lead_distribution_events e
          where e.tenant_id = leads.tenant_id and e.lead_id = leads.id and e.action = 'qualification_timeout_manual_hold') as timeout_hold_at
      from leads
      where leads.tenant_id = ${input.tenantId}
        and leads.created_at >= ${iso(input.since)}
        and leads.created_at <= ${iso(input.until)}
        and leads.deleted_at is null
        and leads.archived_at is null
        and ${input.scope}
        ${queue}
    ), attempts as (
      select o.recipient_id as lead_id, count(*)::int as attempts, min(coalesce(o.sent_at, o.created_at)) as first_at
      from whatsapp_outbound_messages o
      where o.tenant_id = ${input.tenantId}
        and o.recipient_type = 'lead'
        and o.created_at >= ${iso(input.since)}
        and ${requalificationKey}
        and o.status not in ('cancelled', 'expired', 'skipped')
        and o.recipient_id in (select id from period_leads)
      group by o.recipient_id
    )
    select p.*, coalesce(a.attempts, 0) as attempts,
      (a.first_at is not null and exists (
        select 1 from whatsapp_messages
        where whatsapp_messages.tenant_id = ${input.tenantId}
          and whatsapp_messages.lead_id = p.id
          and whatsapp_messages.direction in ('incoming', 'inbound')
          and whatsapp_messages.sent_at >= a.first_at
          and ${notStatusBroadcastSql(schema.whatsappMessages.messageId)}
          and not (whatsapp_messages.media_kind is null and lower(trim(coalesce(whatsapp_messages.body, ''))) in ('', '[text]'))
      )) as responded,
      (a.first_at is not null and p.qualification_status in ('warm', 'hot') and exists (
        select 1 from audit_logs
        where audit_logs.entidade = 'lead_qualification'
          and audit_logs.entidade_id = p.id
          and audit_logs.created_at >= a.first_at
          and (audit_logs.acao like 'qualification.%:warm' or audit_logs.acao like 'qualification.%:hot')
      )) as turned_good
    from period_leads p
    left join attempts a on a.lead_id = p.id
    where p.qualification_status = 'cold' or a.attempts > 0
    limit ${PERIOD_LIMIT}
  `;
}

export function toPeriodColdLeadRow(row: Record<string, unknown>): PeriodColdLeadRow {
  const lead = {
    id: String(row.id),
    createdAt: new Date(row.created_at as string),
    qualificationStatus: (row.qualification_status as string | null) ?? null,
    qualificationState: (row.qualification_state as string | null) ?? null,
    qualificationCompletedAt: toDate(row.qualification_completed_at),
    corretorId: (row.corretor_id as string | null) ?? null,
    status: String(row.status ?? ""),
    distributionStatus: (row.distribution_status as string | null) ?? null,
    distributionRemovedAt: toDate(row.distribution_removed_at),
    archivedAt: toDate(row.archived_at),
    deletedAt: toDate(row.deleted_at),
    queueId: (row.queue_id as string | null) ?? null,
  };
  const responded = row.responded === true || row.responded === "t" || row.responded === "true";
  const turnedGood = row.turned_good === true || row.turned_good === "t" || row.turned_good === "true";
  return {
    queueId: lead.queueId,
    coldNow: isEligibleColdLeadForManualRequalification(lead),
    coldSince: coldSinceAt(lead, toDate(row.timeout_hold_at)),
    attempts: Number(row.attempts ?? 0),
    responded,
    recovered: responded && turnedGood ? (lead.qualificationStatus === "hot" ? "hot" : "warm") : null,
  };
}

/** A área "Requalificação dos frios" do Painel, no período e na fila escolhidos. Sem escopo de papel, sem área. */
export async function getRequalificationPanel(
  context: TenantContext,
  input: { since: Date; until: Date; queueId: string | null; queues: ReadonlyArray<{ id: string; name: string }> },
  now = new Date(),
): Promise<RequalificationSummary | null> {
  const scope = resolveLiveScope(context);
  if (!scope) return null;
  const [result, live] = await Promise.all([
    getDatabase().execute(periodQuery({ tenantId: context.tenantId, scope: liveLeadScope(scope), since: input.since, until: input.until, queueId: input.queueId })),
    loadLiveColdLeadRows(scope, now),
  ]);
  const rows = (Array.isArray(result) ? result : (result as { rows?: unknown[] }).rows ?? []) as Array<Record<string, unknown>>;
  const summary = summarizeRequalification({
    rows: rows.map(toPeriodColdLeadRow),
    live,
    now,
    queueId: input.queueId,
    queueNames: new Map(input.queues.map((queue) => [queue.id, queue.name])),
  });
  return { ...summary, truncated: summary.truncated || rows.length === PERIOD_LIMIT };
}
