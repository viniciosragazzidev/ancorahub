import "server-only";
import { isContextUnit } from "@/shared/auth/unit-scope";

/**
 * Leitura da área "Sem resposta" (30/11/2026). Tudo no escopo de /leads (`buildLeadScopeWhere`: diretor a empresa,
 * gestor a unidade, supervisor a equipe) e no filtro de fila. De onde vem cada número:
 * - Esperando agora: `listWaitingLeads`, a mesma regra do vigia "Ninguém fica sem resposta".
 * - Voltaram a chamar, 1ª resposta e esperas acima do tempo da direção: mensagens do WhatsApp do período (3 dias antes
 *   para pegar a espera que já vinha correndo), regra pura em `attention-rules.ts`.
 * - Disseram que não foram atendidos: pós-venda (`post_sale_surveys`, outcome r0_not_attended ou no_contact).
 * - Redistribuídos: auditoria `lead.customer_waiting.redistributed` do vigia, com o corretor de antes.
 * - Avisos não lidos: notificações `lead_waiting_reply` do período ainda sem leitura.
 */
import { and, eq, isNull, sql, type SQL } from "drizzle-orm";

import { buildLeadScopeWhere } from "@/features/leads/lead-authorization";
import type { TenantContext } from "@/shared/auth/types";
import { getDatabase, schema } from "@/shared/db";

import {
  aggregateByBroker,
  analyzeLeadPeriod,
  bucketWaiting,
  canAskClientNow,
  firstReentryAt,
  returnedAtOf,
  medianMinutes,
  mergeCases,
  type AttentionBrokerRow,
  type AttentionCase,
  type AttentionPeriod,
  type StepBucket,
} from "./attention-rules";
import { R0_RULE_KEY } from "@/features/post-sale-audit/r0-rules";

import { BROKER_WHATSAPP_ACTION } from "./broker-whatsapp-rules";
import { onBrokerWhatsappSql } from "./broker-side-sql";
import type { CustomerWaitingMessage } from "./domain";
import { RESPONSE_GUARD_REDISTRIBUTED_ACTION, RESPONSE_GUARD_STAGE_ACTION } from "./guard-rules";
import type { ResponseGuardSettings } from "./response-guard-settings";
import { listWaitingLeads } from "./waiting-list";

/** Uma espera aberta no começo do período pode ter começado até 3 dias antes (fim de semana). */
const LOOKBACK_MS = 3 * 86_400_000;
/** Avisos e leituras: as duas semanas do vigia. */
const NOTICE_LOOKBACK_MS = 14 * 86_400_000;
/** Teto da lista de casos. */
export const ATTENTION_CASES_LIMIT = 300;

export type AttentionData = {
  settings: ResponseGuardSettings;
  now: string;
  waitingTotal: number;
  buckets: StepBucket[];
  returned: { total: number; stillWaiting: number };
  notAttended: number;
  redistributed: number;
  medianReplyMinutes: number | null;
  /** Quantas esperas respondidas entraram na mediana. */
  replySample: number;
  brokers: AttentionBrokerRow[];
  /** Unidade de cada corretor da tabela, para a gaveta. */
  brokerUnits: Record<string, string | null>;
  cases: AttentionCase[];
  casesTruncated: boolean;
};

type Row = Record<string, unknown>;

function rowsOf(result: unknown) {
  return (Array.isArray(result) ? result : (result as { rows?: unknown[] }).rows ?? []) as Row[];
}

const str = (value: unknown) => (value === null || value === undefined ? null : String(value));
const iso = (value: unknown) => (value === null || value === undefined ? null : new Date(value as string).toISOString());

function inList(ids: readonly string[]) {
  return sql.join(ids.map((id) => sql`${id}`), sql`, `);
}

export async function loadAttention(
  context: TenantContext,
  options: { period: AttentionPeriod; queueId?: string | null; settings: ResponseGuardSettings; now?: Date },
): Promise<AttentionData> {
  const now = options.now ?? new Date();
  const { settings, period } = options;
  const tenantId = context.tenantId;
  const queueWhere: SQL | null = options.queueId ? eq(schema.leads.queueId, options.queueId) : null;
  const scope = and(buildLeadScopeWhere(context), isNull(schema.leads.deletedAt), ...(queueWhere ? [queueWhere] : []))!;
  const db = getDatabase();
  const since = period.since.toISOString();
  const until = period.until.toISOString();
  const from = new Date(period.since.getTime() - LOOKBACK_MS).toISOString();

  /* 1ª distribuição e o corretor de antes (30/11): "Voltou a chamar" conta da 1ª distribuição, com ou sem corretor hoje. */
  // Evento com dono novo (atribuição) ou com dono de antes (devolução à fila): o mais antigo marca que já foi distribuído.
  const firstAssignedSql = sql`(select min(e.created_at) from lead_distribution_events e where e.tenant_id = ${tenantId} and e.lead_id = leads.id and (e.new_owner_id is not null or e.previous_owner_id is not null))`;
  const previousOwnerSql = sql`(select e.previous_owner_id from lead_distribution_events e where e.tenant_id = ${tenantId} and e.lead_id = leads.id and e.previous_owner_id is not null order by e.created_at desc limit 1)`;

  const [waiting, messageRows, redistRows, r0Rows, reentryRows] = await Promise.all([
    listWaitingLeads(context, { extra: queueWhere, now }),
    db.execute(sql`
      with base as materialized (
        select leads.id
        from leads
        where ${scope}
          and exists (
            select 1 from whatsapp_messages i
            where i.tenant_id = ${tenantId} and i.lead_id = leads.id and i.direction in ('incoming', 'inbound')
              and i.sent_at >= ${since}::timestamptz and i.sent_at < ${until}::timestamptz
              and not ${onBrokerWhatsappSql("i")}
          )
      ),
      candidates as materialized (
        select leads.id, leads.assigned_at, leads.corretor_id, leads.nome, leads.telefone, leads.status, u.name as broker_name,
          ${firstAssignedSql} as first_assigned_at, ${previousOwnerSql} as previous_owner_id
        from base
        inner join leads on leads.id = base.id
        left join "user" u on u.id = leads.corretor_id
      )
      select c.id as lead_id, c.assigned_at, c.first_assigned_at, c.corretor_id, c.nome, c.telefone, c.status, c.broker_name,
        c.previous_owner_id, pu.name as previous_name,
        m.direction, m.sender_role, left(m.body, 400) as body, m.media_kind, m.sent_at,
        -- Número de qualificação (02/12/2026): o número da empresa, nunca o WhatsApp do corretor. Só aí a mensagem
        -- conta como "Voltou a chamar".
        not ${onBrokerWhatsappSql("m")} as via_company
      from candidates c
      left join "user" pu on pu.id = c.previous_owner_id
      inner join whatsapp_messages m on m.lead_id = c.id and m.tenant_id = ${tenantId}
      where (c.assigned_at is not null or c.first_assigned_at is not null)
        and m.sent_at >= ${from}::timestamptz and m.sent_at < ${until}::timestamptz
        -- 02/12/2026: o cliente no WhatsApp do corretor fica fora da vigia (espera e "Voltou a chamar").
        and not (m.direction in ('incoming', 'inbound') and ${onBrokerWhatsappSql("m")})
      order by c.id, m.sent_at
    `),
    db.execute(sql`
      select a.entidade_id as lead_id, a.created_at,
        a.metadata->>'previousBrokerId' as previous_id,
        case when (a.metadata->>'waitingBusinessMinutes') ~ '^[0-9]+(\\.[0-9]+)?$' then floor((a.metadata->>'waitingBusinessMinutes')::numeric)::int end as minutes,
        pu.name as previous_name, leads.nome, leads.telefone, leads.status, leads.corretor_id, cu.name as broker_name
      from audit_logs a
      inner join leads on leads.id = a.entidade_id
      left join "user" pu on pu.id = a.metadata->>'previousBrokerId'
      left join "user" cu on cu.id = leads.corretor_id
      where a.entidade = 'lead' and a.acao = ${RESPONSE_GUARD_REDISTRIBUTED_ACTION}
        and a.created_at >= ${since}::timestamptz and a.created_at < ${until}::timestamptz
        and ${scope}
      order by a.created_at desc
    `),
    db.execute(sql`
      select s.lead_id, s.broker_id, bu.name as survey_broker_name,
        coalesce(s.completed_at, s.last_reply_at, s.sent_at) as answered_at,
        leads.nome, leads.telefone, leads.status, leads.corretor_id, cu.name as broker_name
      from post_sale_surveys s
      inner join leads on leads.id = s.lead_id
      left join "user" bu on bu.id = s.broker_id
      left join "user" cu on cu.id = leads.corretor_id
      where s.tenant_id = ${tenantId}
        and s.outcome in ('r0_not_attended', 'no_contact')
        and coalesce(s.completed_at, s.last_reply_at, s.sent_at) >= ${since}::timestamptz
        and coalesce(s.completed_at, s.last_reply_at, s.sent_at) < ${until}::timestamptz
        and ${scope}
      order by answered_at desc
    `),
    /* Reentrada pelo anúncio ou formulário de um lead que já existia (a entrega que criou o lead fica de fora). */
    db.execute(sql`
      select d.lead_id, d.received_at, leads.assigned_at, ${firstAssignedSql} as first_assigned_at,
        leads.nome, leads.telefone, leads.status, leads.corretor_id, cu.name as broker_name,
        pu.id as previous_owner_id, pu.name as previous_name
      from webhook_deliveries d
      inner join leads on leads.id = d.lead_id
      left join "user" cu on cu.id = leads.corretor_id
      left join "user" pu on pu.id = ${previousOwnerSql}
      where d.tenant_id = ${tenantId} and d.status = 'processed'
        and d.received_at >= ${since}::timestamptz and d.received_at < ${until}::timestamptz
        and d.received_at > leads.created_at + interval '10 minutes'
        and ${scope}
      order by d.received_at
    `),
  ]);

  /* Mensagens do período, por lead. */
  type LeadMessages = {
    leadId: string; assignedAt: string | null; firstAssignedAt: string | null; brokerId: string | null; brokerName: string | null;
    previousId: string | null; previousName: string | null; name: string; phone: string; status: string; messages: CustomerWaitingMessage[];
  };
  const byLead = new Map<string, LeadMessages>();
  for (const row of rowsOf(messageRows)) {
    const leadId = String(row.lead_id);
    const entry = byLead.get(leadId) ?? {
      leadId, assignedAt: iso(row.assigned_at), firstAssignedAt: iso(row.first_assigned_at), brokerId: str(row.corretor_id), brokerName: str(row.broker_name),
      previousId: str(row.previous_owner_id), previousName: str(row.previous_name),
      name: String(row.nome ?? ""), phone: String(row.telefone ?? ""), status: String(row.status ?? ""), messages: [],
    };
    entry.messages.push({ direction: String(row.direction) === "inbound" ? "incoming" : String(row.direction), senderRole: str(row.sender_role), body: str(row.body), mediaKind: str(row.media_kind), sentAt: row.sent_at as string, viaCompanyNumber: row.via_company === true || row.via_company === "t" });
    byLead.set(leadId, entry);
  }

  /* Reentradas do período, por lead. Lead sem mensagem no período entra só por elas. */
  const reentries = new Map<string, { at: string[]; row: Row }>();
  for (const row of rowsOf(reentryRows)) {
    const leadId = String(row.lead_id);
    const entry = reentries.get(leadId) ?? { at: [], row };
    entry.at.push(iso(row.received_at)!);
    reentries.set(leadId, entry);
  }
  for (const [leadId, { row }] of reentries) {
    if (byLead.has(leadId)) continue;
    byLead.set(leadId, {
      leadId, assignedAt: iso(row.assigned_at), firstAssignedAt: iso(row.first_assigned_at), brokerId: str(row.corretor_id), brokerName: str(row.broker_name),
      previousId: str(row.previous_owner_id), previousName: str(row.previous_name),
      name: String(row.nome ?? ""), phone: String(row.telefone ?? ""), status: String(row.status ?? ""), messages: [],
    });
  }

  const analyses = [...byLead.values()].map((lead) => {
    const result = analyzeLeadPeriod({ messages: lead.messages, assignedAt: lead.assignedAt, firstAssignedAt: lead.firstAssignedAt, since: period.since, until: period.until, thresholdMinutes: settings.directorMinutes });
    const byReentry = firstReentryAt({ reentries: reentries.get(lead.leadId)?.at ?? [], firstAssignedAt: lead.firstAssignedAt ?? lead.assignedAt, since: period.since, until: period.until });
    // Quem responde pela volta: o corretor de agora; sem corretor, o de antes (redistribuído pelo vigia ou pela reentrada).
    const accountableId = lead.brokerId ?? lead.previousId;
    const accountableName = lead.brokerId ? lead.brokerName : lead.previousName;
    return { lead, accountableId, accountableName, result: { ...result, returnedAt: returnedAtOf(result.returnedAt, byReentry) } };
  });

  const waitingIds = new Set(waiting.rows.map((row) => row.id));
  const returnedLeads = analyses.filter((item) => item.result.returnedAt);
  const replyMinutes = analyses.flatMap((item) => item.result.replyMinutes);

  const redist = rowsOf(redistRows).map((row) => ({
    leadId: String(row.lead_id), at: iso(row.created_at)!, previousId: str(row.previous_id), previousName: str(row.previous_name), minutes: row.minutes === null || row.minutes === undefined ? null : Number(row.minutes),
    name: String(row.nome ?? ""), phone: String(row.telefone ?? ""), status: String(row.status ?? ""), brokerId: str(row.corretor_id), brokerName: str(row.broker_name),
  }));
  const r0 = rowsOf(r0Rows).map((row) => ({
    leadId: String(row.lead_id), at: iso(row.answered_at)!, brokerId: str(row.broker_id) ?? str(row.corretor_id), brokerName: str(row.survey_broker_name) ?? str(row.broker_name),
    name: String(row.nome ?? ""), phone: String(row.telefone ?? ""), status: String(row.status ?? ""), currentBrokerId: str(row.corretor_id), currentBrokerName: str(row.broker_name),
  }));

  /* Corretores envolvidos: avisos não lidos e equipe. */
  const brokerIds = [...new Set([
    ...waiting.rows.map((row) => row.corretorId),
    ...analyses.filter((item) => item.result.waitedOver || item.result.returnedAt).map((item) => item.accountableId),
    ...redist.map((row) => row.previousId),
    ...r0.map((row) => row.brokerId),
  ].filter((id): id is string => Boolean(id)))];
  const [unreadRows, teamRows] = brokerIds.length ? await Promise.all([
    db.execute(sql`
      select n.recipient_user_id as broker_id, count(*)::int as total
      from notifications n
      where n.tenant_id = ${tenantId} and n.type = 'lead_waiting_reply' and n.read_at is null
        and n.created_at >= ${since}::timestamptz and n.created_at < ${until}::timestamptz
        and n.recipient_user_id in (${inList(brokerIds)})
      group by n.recipient_user_id
    `),
    db.execute(sql`
      select tm.user_id, sup.name as supervisor_name, b.name as branch_name
      from tenant_memberships tm
      left join "user" sup on sup.id = tm.supervisor_id
      left join branches b on b.id = tm.branch_id
      where tm.tenant_id = ${tenantId} and tm.user_id in (${inList(brokerIds)})
    `),
  ]) : [[], []];
  const teams = new Map<string, { team: string | null; unit: string | null }>();
  for (const row of rowsOf(teamRows)) {
    const supervisor = str(row.supervisor_name)?.trim();
    teams.set(String(row.user_id), { team: supervisor ? `Equipe de ${supervisor}` : null, unit: str(row.branch_name) });
  }
  const teamOf = (brokerId: string | null) => (brokerId ? teams.get(brokerId)?.team ?? teams.get(brokerId)?.unit ?? null : null);

  const brokers = aggregateByBroker({
    waiting: waiting.rows.map((row) => ({ brokerId: row.corretorId, brokerName: row.corretorNome, team: teamOf(row.corretorId), waitingMinutes: row.waiting.waitingMinutes })),
    period: analyses.map((item) => ({ brokerId: item.accountableId, brokerName: item.accountableName, team: teamOf(item.accountableId), waitedOver: item.result.waitedOver, returned: Boolean(item.result.returnedAt), worstMinutes: item.result.worstMinutes })),
    redistributed: redist.map((row) => ({ brokerId: row.previousId, brokerName: row.previousName, team: teamOf(row.previousId) })),
    notAttended: r0.map((row) => ({ brokerId: row.brokerId, brokerName: row.brokerName, team: teamOf(row.brokerId) })),
    unread: rowsOf(unreadRows).map((row) => ({ brokerId: String(row.broker_id), count: Number(row.total ?? 0) })),
  });

  /* Casos: uma linha por lead. */
  const empty = { notice: null, brokerReadAt: undefined, quote: null, waitingMinutes: null, unansweredCount: null, redistributedAfterMinutes: null } as const;
  const merged = mergeCases([
    ...waiting.rows.map((row) => ({
      ...empty, leadId: row.id, leadName: row.nome, phone: row.telefone, status: row.status, brokerId: row.corretorId, brokerName: row.corretorNome,
      brokerSub: teamOf(row.corretorId), accountableBrokerId: row.corretorId, reason: "waiting" as const, at: row.waiting.clockStartedAt,
      waitingMinutes: row.waiting.waitingMinutes, unansweredCount: row.waiting.unansweredCount, quote: row.waiting.customerQuote,
      lastCustomerMessageAt: row.waiting.lastCustomerMessageAt ?? null,
    })),
    ...returnedLeads.map(({ lead, result, accountableId }) => ({
      ...empty, leadId: lead.leadId, leadName: lead.name, phone: lead.phone, status: lead.status, brokerId: lead.brokerId, brokerName: lead.brokerName,
      brokerSub: lead.brokerId ? teamOf(lead.brokerId) : lead.previousName ? `Antes: ${lead.previousName}` : null,
      accountableBrokerId: accountableId, reason: "returned" as const, at: result.returnedAt!,
    })),
    ...r0.map((row) => ({
      ...empty, leadId: row.leadId, leadName: row.name, phone: row.phone, status: row.status, brokerId: row.currentBrokerId, brokerName: row.currentBrokerName,
      brokerSub: teamOf(row.currentBrokerId), accountableBrokerId: row.brokerId, reason: "not_attended" as const, at: row.at,
    })),
    ...redist.map((row) => ({
      ...empty, leadId: row.leadId, leadName: row.name, phone: row.phone, status: row.status, brokerId: row.brokerId, brokerName: row.brokerName,
      brokerSub: row.previousName ? `Antes: ${row.previousName}` : null, accountableBrokerId: row.previousId, reason: "redistributed" as const, at: row.at,
      redistributedAfterMinutes: row.minutes,
    })),
  ]);
  const cases = merged.slice(0, ATTENTION_CASES_LIMIT);

  /* Último aviso, leitura do corretor e a última fala do cliente de quem não está esperando. */
  if (cases.length) {
    const ids = cases.map((item) => item.leadId);
    const noticeSince = new Date(now.getTime() - NOTICE_LOOKBACK_MS).toISOString();
    const needQuote = cases.filter((item) => !item.quote).map((item) => item.leadId);
    const [noticeRows, readRows, quoteRows, whatsappRows, askedRows, lastInboundRows] = await Promise.all([
      db.execute(sql`
        select distinct on (a.entidade_id) a.entidade_id as lead_id, a.metadata->>'stage' as stage, a.created_at
        from audit_logs a
        where a.entidade = 'lead' and a.acao = ${RESPONSE_GUARD_STAGE_ACTION}
          and a.entidade_id in (${inList(ids)}) and a.created_at >= ${noticeSince}::timestamptz
        order by a.entidade_id, a.created_at desc
      `),
      db.execute(sql`
        select distinct on (n.lead_id, n.recipient_user_id) n.lead_id, n.recipient_user_id, n.read_at
        from notifications n
        where n.tenant_id = ${tenantId} and n.type = 'lead_waiting_reply'
          and n.lead_id in (${inList(ids)}) and n.created_at >= ${noticeSince}::timestamptz
        order by n.lead_id, n.recipient_user_id, n.created_at desc
      `),
      needQuote.length ? db.execute(sql`
        select distinct on (m.lead_id) m.lead_id, left(m.body, 200) as body
        from whatsapp_messages m
        where m.tenant_id = ${tenantId} and m.lead_id in (${inList(needQuote)}) and m.direction = 'incoming'
          and coalesce(btrim(m.body), '') <> '' and lower(btrim(m.body)) <> '[text]'
        order by m.lead_id, m.sent_at desc
      `) : Promise.resolve([]),
      /* WhatsApp do corretor pelo vigia (30/11). */
      db.execute(sql`
        select distinct on (a.entidade_id) a.entidade_id as lead_id, a.created_at
        from audit_logs a
        where a.entidade = 'lead' and a.acao = ${BROKER_WHATSAPP_ACTION}
          and a.entidade_id in (${inList(ids)}) and a.created_at >= ${noticeSince}::timestamptz
        order by a.entidade_id, a.created_at desc
      `),
      /* A IA perguntou ao cliente se o corretor falou com ele (vigia, equipe ou automática). */
      db.execute(sql`
        select distinct on (s.lead_id) s.lead_id, s.created_at, s.status
        from post_sale_surveys s
        where s.tenant_id = ${tenantId} and s.rule_key = ${R0_RULE_KEY} and s.lead_id in (${inList(ids)})
          and s.created_at >= ${noticeSince}::timestamptz and s.status not in ('failed', 'skipped')
        order by s.lead_id, s.created_at desc
      `),
      /* Última mensagem do cliente: por onde e quando, para saber se dá para perguntar agora. */
      db.execute(sql`
        select distinct on (m.lead_id) m.lead_id, m.sent_at, m.communication_channel_id, m.waha_number_id, m.whatsapp_connection_id
        from whatsapp_messages m
        where m.tenant_id = ${tenantId} and m.lead_id in (${inList(ids)}) and m.direction in ('incoming', 'inbound')
        order by m.lead_id, m.sent_at desc
      `),
    ]);
    const whatsappAt = new Map(rowsOf(whatsappRows).map((row) => [String(row.lead_id), iso(row.created_at)]));
    const asked = new Map(rowsOf(askedRows).map((row) => [String(row.lead_id), { at: iso(row.created_at), open: ["queued", "sent", "answering"].includes(String(row.status ?? "")) }]));
    const lastInbound = new Map(rowsOf(lastInboundRows).map((row) => [String(row.lead_id), {
      at: iso(row.sent_at), meta: Boolean(row.communication_channel_id), waha: Boolean(row.waha_number_id), own: Boolean(row.whatsapp_connection_id),
    }]));
    const notices = new Map(rowsOf(noticeRows).map((row) => [String(row.lead_id), { stage: String(row.stage ?? ""), at: iso(row.created_at)! }]));
    const reads = new Map(rowsOf(readRows).map((row) => [`${row.lead_id}:${row.recipient_user_id}`, iso(row.read_at)]));
    const quotes = new Map(rowsOf(quoteRows).map((row) => [String(row.lead_id), str(row.body)]));
    for (const item of cases) {
      item.notice = notices.get(item.leadId) ?? null;
      const readKey = `${item.leadId}:${item.accountableBrokerId}`;
      item.brokerReadAt = reads.has(readKey) ? reads.get(readKey)! : undefined;
      if (!item.quote) {
        const text = quotes.get(item.leadId)?.replace(/\s+/g, " ").trim();
        item.quote = text ? (text.length > 70 ? `${text.slice(0, 69).trimEnd()}…` : text) : null;
      }
      item.whatsappNoticeAt = whatsappAt.get(item.leadId) ?? null;
      const ask = asked.get(item.leadId);
      item.clientAskedAt = ask?.at ?? null;
      item.askable = canAskClientNow({ brokerId: item.brokerId, status: item.status, openAsk: Boolean(ask?.open), lastInbound: lastInbound.get(item.leadId) ?? null, now });
      if (!item.lastCustomerMessageAt) item.lastCustomerMessageAt = lastInbound.get(item.leadId)?.at ?? null;
    }
  }

  const brokerUnits: Record<string, string | null> = {};
  for (const row of brokers) brokerUnits[row.brokerId] = teams.get(row.brokerId)?.unit ?? null;

  return {
    settings,
    now: now.toISOString(),
    waitingTotal: waiting.rows.length,
    buckets: bucketWaiting(waiting.rows.map((row) => row.waiting.waitingMinutes), settings),
    returned: { total: returnedLeads.length, stillWaiting: returnedLeads.filter((item) => waitingIds.has(item.lead.leadId)).length },
    notAttended: r0.length,
    redistributed: redist.length,
    medianReplyMinutes: medianMinutes(replyMinutes),
    replySample: replyMinutes.length,
    brokers,
    brokerUnits,
    cases,
    casesTruncated: merged.length > cases.length,
  };
}

/** Filas ativas da empresa para o filtro (gestor: as da unidade dele e as sem unidade). */
export async function listAttentionQueues(context: TenantContext) {
  const rows = await getDatabase()
    .select({ id: schema.leadQueues.id, name: schema.leadQueues.name, branchId: schema.leadQueues.branchId })
    .from(schema.leadQueues)
    .where(and(eq(schema.leadQueues.tenantId, context.tenantId), eq(schema.leadQueues.status, "active")))
    .orderBy(schema.leadQueues.name);
  const manager = context.role === "manager" && Boolean(context.branchId);
  return rows.filter((row) => !manager || !row.branchId || isContextUnit(context, row.branchId)).map(({ id, name }) => ({ id, name }));
}
