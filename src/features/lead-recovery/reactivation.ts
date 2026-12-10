import "server-only";

import { sql } from "drizzle-orm";
import { getSystemSetting, setSystemSetting } from "@/features/system-settings/queries";
import { getDatabase } from "@/shared/db";
import {
  parseReactivationSettings,
  reactivationSettingKey,
  recoverableLossReason,
  summarizeReactivation,
  type ReactivationCandidate,
  type ReactivationGroup,
  type ReactivationPreview,
  type ReactivationSettings,
} from "./reactivation-core";

export async function getReactivationSettings(tenantId: string): Promise<ReactivationSettings> {
  return parseReactivationSettings(await getSystemSetting(reactivationSettingKey(tenantId)).catch(() => null));
}

export async function saveReactivationSettings(tenantId: string, settings: ReactivationSettings) {
  await setSystemSetting(reactivationSettingKey(tenantId), JSON.stringify(parseReactivationSettings(JSON.stringify(settings))));
}

const CANDIDATE_LIMIT = 20_000;

function rowsOf<T>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  return ((result as { rows?: T[] }).rows ?? []) as T[];
}

/**
 * Quem a reativação alcançaria hoje (10/12/2026, plano §10). Cada lead cai num grupo só, na ordem: pós-venda sem
 * retorno, perdido com motivo que tem solução, parado com corretor, frio da qualificação. Lead de mais de 1 ano fica
 * de fora. Só leitura: nada é enviado daqui.
 */
export async function loadReactivationCandidates(tenantId: string, now = new Date()): Promise<{ candidates: ReactivationCandidate[]; truncated: boolean }> {
  const result = await getDatabase().execute(sql`
    with base as (
      select l.id, l.status::text as status, l.corretor_id, l.created_at, l.assigned_at, l.stage_entered_at,
        l.motivo_perda, l.loss_category, l.qualification_details->'recovery'->>'state' as recovery_state,
        (l.qualification_details->'turbo'->>'firstContactAt') is not null and (l.qualification_details->'turbo'->>'stoppedAt') is null as turbo_active,
        (select max(m.sent_at) from whatsapp_messages m where m.tenant_id = l.tenant_id and m.lead_id = l.id) as last_message_at,
        (select max(m.sent_at) from whatsapp_messages m where m.tenant_id = l.tenant_id and m.lead_id = l.id and m.direction in ('incoming', 'inbound')) as last_inbound_at,
        (select s.status from post_sale_surveys s where s.tenant_id = l.tenant_id and s.lead_id = l.id and s.rule_key in ('R1', 'C2') order by s.created_at desc limit 1) as confirm_status,
        (select s.sent_at from post_sale_surveys s where s.tenant_id = l.tenant_id and s.lead_id = l.id and s.rule_key in ('R1', 'C2') order by s.created_at desc limit 1) as confirm_sent_at,
        exists (select 1 from post_sale_surveys s where s.tenant_id = l.tenant_id and s.lead_id = l.id and s.status in ('queued', 'sent', 'answering')) as open_conversation,
        exists (select 1 from ai_conversations c where c.tenant_id = l.tenant_id and c.lead_id = l.id and c.opt_out_at is not null)
          or exists (select 1 from post_sale_opt_outs o where o.tenant_id = l.tenant_id and o.lead_id = l.id)
          or l.qualification_details->'recovery'->>'state' = 'do_not_contact' as opted_out,
        exists (select 1 from ai_conversations c where c.tenant_id = l.tenant_id and c.lead_id = l.id and c.wrong_number_at is not null) as wrong_number,
        exists (select 1 from lead_recovery_touches t where t.tenant_id = l.tenant_id and t.lead_id = l.id and t.status = 'sent' and t.created_at > ${now.toISOString()}::timestamptz - interval '30 days')
          or exists (select 1 from post_sale_surveys s where s.tenant_id = l.tenant_id and s.lead_id = l.id and s.sent_at > ${now.toISOString()}::timestamptz - interval '30 days') as recent_cadence
      from leads l
      where l.tenant_id = ${tenantId} and l.deleted_at is null and l.archived_at is null
        and l.created_at > ${now.toISOString()}::timestamptz - interval '365 days'
        and l.status::text <> 'converted'
    )
    select * from base
    where
      (confirm_status = 'no_reply' and confirm_sent_at < ${now.toISOString()}::timestamptz - interval '30 days' and (last_inbound_at is null or last_inbound_at < confirm_sent_at))
      or (status = 'lost' and stage_entered_at < ${now.toISOString()}::timestamptz - interval '30 days')
      or (corretor_id is not null and status <> 'lost' and coalesce(last_message_at, assigned_at, created_at) < ${now.toISOString()}::timestamptz - interval '30 days')
      or (corretor_id is null and status <> 'lost' and not turbo_active and created_at < ${now.toISOString()}::timestamptz - interval '7 days'
        and (last_inbound_at is null or last_inbound_at < ${now.toISOString()}::timestamptz - interval '30 days'))
    limit ${CANDIDATE_LIMIT + 1}
  `);
  const rows = rowsOf<Record<string, unknown>>(result);
  const day = 86_400_000;
  const at = (value: unknown) => (value == null ? null : new Date(value as string | Date));
  const candidates: ReactivationCandidate[] = [];
  for (const row of rows.slice(0, CANDIDATE_LIMIT)) {
    const status = String(row.status);
    const confirmSent = at(row.confirm_sent_at);
    const lastInbound = at(row.last_inbound_at);
    let group: ReactivationGroup | null = null;
    if (row.confirm_status === "no_reply" && confirmSent && now.getTime() - confirmSent.getTime() > 30 * day && (!lastInbound || lastInbound < confirmSent)) group = "postSaleNoReply";
    else if (status === "lost") group = recoverableLossReason(row.loss_category as string | null, row.motivo_perda as string | null) ? "lostRecoverable" : null;
    else if (row.corretor_id) group = "stalledWithBroker";
    else group = "coldQualification";
    if (!group) continue;
    candidates.push({
      leadId: String(row.id),
      group,
      touches: 0,
      lastTouchAt: null,
      notNowAt: null,
      optedOut: Boolean(row.opted_out),
      wrongNumber: Boolean(row.wrong_number) || status === "lost" && /\b(numero|telefone) (errado|invalido)\b/i.test(String(row.motivo_perda ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "")),
      openConversation: Boolean(row.open_conversation),
      inNurture: row.recovery_state === "nurture" || row.recovery_state === "bad_moment",
      recentCadence: Boolean(row.recent_cadence),
    });
  }
  return { candidates, truncated: rows.length > CANDIDATE_LIMIT };
}

export async function loadReactivationPreview(tenantId: string, settings: ReactivationSettings, now = new Date()): Promise<ReactivationPreview & { truncated: boolean }> {
  const { candidates, truncated } = await loadReactivationCandidates(tenantId, now);
  return { ...summarizeReactivation(candidates, settings, now), truncated };
}
