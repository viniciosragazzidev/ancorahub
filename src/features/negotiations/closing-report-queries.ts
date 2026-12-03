import "server-only";

import { and, asc, eq, inArray, isNotNull, isNull, sql, type SQL } from "drizzle-orm";

import { conversationMessageBody } from "@/features/conversations/message-media-text";
import type { TenantContext } from "@/shared/auth/types";
import { getDatabase, schema } from "@/shared/db";
import { brokerBranchNames } from "@/features/branches/broker-branch-names";
import {
  CLOSING_REPORT_STAGES,
  pickClosingProof,
  sortClosingReportRows,
  summarizeClosingReport,
  type ClosingReportRow,
  type ClosingReportStage,
  type ClosingReportSummary,
  type ProofMessage,
  type ResolvedClosingPeriod,
} from "./closing-report-model";
import { canAccessNegotiations, resolveNegotiationScope, type NegotiationsScope } from "./queries";

export type ClosingReportData = {
  generatedAt: string;
  scope: NegotiationsScope;
  rows: ClosingReportRow[];
  summary: ClosingReportSummary;
  brokers: Array<{ id: string; name: string }>;
};

const DAY_MS = 24 * 60 * 60 * 1000;
/** Janela da conversa onde se procura a frase que comprova. */
const PROOF_WINDOW_DAYS = 60;
/** Só mensagens com palavras que podem comprovar; o resto nem sai do banco. */
const PROOF_PREFILTER = String.raw`(pag|pix|comprovante|transmit|implant|entrevista|video|chamada|document|rg|cnh|cpf|carteirinha|certid|contrato|assin|ades|recebi|segue|seguem|anex|proposta)`;

function emptyReport(scope: NegotiationsScope, now: Date): ClosingReportData {
  return { generatedAt: now.toISOString(), scope, rows: [], summary: summarizeClosingReport([], { left: 0, closed: 0 }), brokers: [] };
}

function readText(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function toNumber(value: unknown) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Fechamento e convertidos do escopo: quem está em Documentação pendente ou Em análise agora e quem virou Convertido
 * no período (e continua Convertido), cada um com a frase da conversa que comprova.
 */
export async function getClosingReport(
  context: TenantContext,
  input: { branchId?: string | null; period: ResolvedClosingPeriod },
  now = new Date(),
): Promise<ClosingReportData> {
  if (!canAccessNegotiations(context)) throw new Error("A área de negociações não está disponível para este papel.");
  const db = getDatabase();
  const { scope, supervisorBrokerIds } = await resolveNegotiationScope(context, input.branchId);
  if (scope.scopeMessage) return emptyReport(scope, now);
  if (context.role === "manager" && !scope.branchId) return emptyReport(scope, now);
  if (context.role === "supervisor" && !supervisorBrokerIds?.length) return emptyReport(scope, now);

  const scopeConditions: SQL[] = [
    eq(schema.leads.tenantId, context.tenantId),
    isNotNull(schema.leads.corretorId),
    isNull(schema.leads.deletedAt),
    // Lead no nome de diretor é cadastro da direção, não negociação de corretor (mesma regra da aba Em andamento).
    sql`not exists (select 1 from ${schema.tenantMemberships} owner_role where owner_role.tenant_id = ${schema.leads.tenantId} and owner_role.user_id = ${schema.leads.corretorId} and owner_role.role = 'director')`,
  ];
  if (scope.branchId) scopeConditions.push(eq(schema.leads.branchId, scope.branchId));
  if (context.role === "supervisor") scopeConditions.push(inArray(schema.leads.corretorId, supervisorBrokerIds!));

  const fromIso = input.period.from.toISOString();
  const toIso = input.period.to.toISOString();
  const convertedAt = sql<string | null>`(
    select max(h.changed_at) from ${schema.leadStageHistory} h
    where h.tenant_id = ${schema.leads.tenantId} and h.lead_id = ${schema.leads.id} and h.to_status = 'converted'
      and h.changed_at >= ${fromIso}::timestamptz and h.changed_at < ${toIso}::timestamptz
  )`;
  const activeSale = sql`(
    select s.id from ${schema.sales} s
    where s.tenant_id = ${schema.leads.tenantId} and s.lead_id = ${schema.leads.id} and s.status = 'active'
    order by s.sale_date desc limit 1
  )`;

  // Venda cancelada e nenhuma ativa: a direção desfez a venda, então o lead não conta como convertido.
  const saleRemoved = sql`(
    exists (select 1 from ${schema.sales} s where s.tenant_id = ${schema.leads.tenantId} and s.lead_id = ${schema.leads.id} and s.status = 'cancelled')
    and ${activeSale} is null
  )`;

  const leadRows = await db.select({
    id: schema.leads.id,
    name: schema.leads.nome,
    phone: schema.leads.telefone,
    type: schema.leads.tipo,
    status: schema.leads.status,
    archivedAt: schema.leads.archivedAt,
    stageEnteredAt: schema.leads.stageEnteredAt,
    brokerId: schema.leads.corretorId,
    brokerName: schema.user.name,
    branchName: schema.branches.name,
    lives: schema.leads.livesCount,
    monthlyValue: schema.leads.monthlyValue,
    planName: sql<string | null>`coalesce(${schema.carrierPlans.name}, ${schema.globalPlans.name}, ${schema.tenantPrivatePlans.name})`,
    aiSummary: sql<string | null>`${schema.leads.qualificationDetails}->'aiIntelligence'->>'summary'`,
    aiOperator: sql<string | null>`${schema.leads.qualificationDetails}->'aiIntelligence'->'saleDetails'->>'operator'`,
    aiPlan: sql<string | null>`${schema.leads.qualificationDetails}->'aiIntelligence'->'saleDetails'->>'plan'`,
    aiProposal: sql<string | null>`${schema.leads.qualificationDetails}->'aiIntelligence'->'saleDetails'->>'proposalNumber'`,
    convertedAt,
    saleValue: sql<string | null>`(select s.sale_value from ${schema.sales} s where s.id = ${activeSale})`,
    salePolicy: sql<string | null>`(select s.policy_number from ${schema.sales} s where s.id = ${activeSale})`,
    hasSale: sql<boolean>`${activeSale} is not null`,
  })
    .from(schema.leads)
    .leftJoin(schema.user, eq(schema.user.id, schema.leads.corretorId))
    .leftJoin(schema.branches, eq(schema.branches.id, schema.leads.branchId))
    .leftJoin(schema.carrierPlans, and(eq(schema.leads.planId, schema.carrierPlans.id), eq(schema.carrierPlans.tenantId, context.tenantId)))
    .leftJoin(schema.globalPlans, eq(schema.leads.planId, schema.globalPlans.id))
    .leftJoin(schema.tenantPrivatePlans, and(eq(schema.leads.planId, schema.tenantPrivatePlans.id), eq(schema.tenantPrivatePlans.tenantId, context.tenantId)))
    .where(and(
      ...scopeConditions,
      sql`(
        (${schema.leads.status} in ('documentation_pending', 'under_analysis') and ${schema.leads.archivedAt} is null)
        or (${schema.leads.status} = 'converted' and ${convertedAt} is not null and not ${saleRemoved})
      )`,
    ))
    .orderBy(asc(schema.leads.nome));

  // Saídas do fechamento no período, no mesmo escopo: quantas viraram venda.
  const exitRows = await db.execute(sql`
    select count(distinct h.lead_id)::int as left_count,
           count(distinct h.lead_id) filter (where h.to_status = 'converted')::int as closed_count
    from ${schema.leadStageHistory} h
    inner join ${schema.leads} on ${schema.leads.id} = h.lead_id
    where h.tenant_id = ${context.tenantId}
      and h.changed_at >= ${fromIso}::timestamptz and h.changed_at < ${toIso}::timestamptz
      and h.from_status in ('documentation_pending', 'under_analysis')
      and h.to_status not in ('documentation_pending', 'under_analysis')
      and h.actor_type not in ('rule', 'system')
      and ${and(...scopeConditions)}
  `);
  const exitRow = ((exitRows as unknown as { rows?: unknown[] }).rows ?? (exitRows as unknown as unknown[]))[0] as { left_count?: number; closed_count?: number } | undefined;

  const [proofs, brokerBranches] = await Promise.all([
    loadProofMessages(context.tenantId, leadRows.map((lead) => lead.id), now),
    // Unidade do cadastro do corretor; sem ela, a unidade do lead.
    brokerBranchNames(context.tenantId, leadRows.map((lead) => lead.brokerId ?? "")),
  ]);
  const rows: ClosingReportRow[] = leadRows.map((lead) => {
    const situation = lead.status === "converted" ? "converted" : "closing";
    const since = situation === "converted"
      ? (lead.convertedAt ? new Date(lead.convertedAt) : null)
      : lead.stageEnteredAt ?? null;
    const aiPlanLabel = [readText(lead.aiOperator), readText(lead.aiPlan)].filter(Boolean).join(" · ") || null;
    return {
      id: lead.id,
      name: lead.name,
      phone: lead.phone ?? null,
      type: lead.type ?? null,
      situation,
      stage: (situation === "converted" ? "converted" : (CLOSING_REPORT_STAGES as readonly string[]).includes(lead.status) ? lead.status : "under_analysis") as ClosingReportStage,
      brokerId: lead.brokerId,
      brokerName: lead.brokerName ?? null,
      branchName: (lead.brokerId ? brokerBranches.get(lead.brokerId) : null) ?? lead.branchName ?? null,
      planName: readText(lead.planName) ?? aiPlanLabel,
      lives: lead.lives ?? null,
      monthlyValue: (situation === "converted" ? toNumber(lead.saleValue) : null) ?? toNumber(lead.monthlyValue),
      since,
      proposalNumber: readText(lead.salePolicy) ?? readText(lead.aiProposal),
      registrationPending: situation === "converted" && !lead.hasSale,
      summary: readText(lead.aiSummary),
      proof: pickClosingProof(proofs.get(lead.id) ?? [], situation, situation === "converted" ? since : null),
    };
  });

  const brokers = [...new Map(rows.filter((row) => row.brokerId).map((row) => [row.brokerId!, row.brokerName ?? "Sem nome"])).entries()]
    .map(([id, name]) => ({ id, name }))
    .sort((left, right) => left.name.localeCompare(right.name, "pt-BR"));

  return {
    generatedAt: now.toISOString(),
    scope,
    rows: sortClosingReportRows(rows),
    summary: summarizeClosingReport(rows, { left: exitRow?.left_count ?? 0, closed: exitRow?.closed_count ?? 0 }),
    brokers,
  };
}

/** Mensagens que podem comprovar, dos últimos 60 dias, em ordem cronológica por lead. */
async function loadProofMessages(tenantId: string, leadIds: string[], now: Date) {
  const byLead = new Map<string, ProofMessage[]>();
  if (!leadIds.length) return byLead;
  const since = new Date(now.getTime() - PROOF_WINDOW_DAYS * DAY_MS);
  const rows = await getDatabase()
    .select({
      leadId: schema.whatsappMessages.leadId,
      direction: schema.whatsappMessages.direction,
      senderRole: schema.whatsappMessages.senderRole,
      body: schema.whatsappMessages.body,
      mediaKind: schema.whatsappMessages.mediaKind,
      mediaFilename: schema.whatsappMessages.mediaFilename,
      sentAt: schema.whatsappMessages.sentAt,
    })
    .from(schema.whatsappMessages)
    .where(and(
      eq(schema.whatsappMessages.tenantId, tenantId),
      inArray(schema.whatsappMessages.leadId, leadIds),
      sql`${schema.whatsappMessages.sentAt} >= ${since.toISOString()}::timestamptz`,
      sql`coalesce(${schema.whatsappMessages.senderRole}, '') not in ('assistant', 'system')`,
      sql`(coalesce(${schema.whatsappMessages.body}, '') || ' ' || coalesce(${schema.whatsappMessages.mediaFilename}, '')) ~* ${PROOF_PREFILTER}`,
    ))
    .orderBy(asc(schema.whatsappMessages.sentAt))
    .limit(20_000);
  for (const row of rows) {
    if (!row.leadId || !row.sentAt) continue;
    const list = byLead.get(row.leadId) ?? [];
    list.push({
      sender: row.direction === "incoming" ? "customer" : "broker",
      text: conversationMessageBody(row),
      at: row.sentAt,
    });
    byLead.set(row.leadId, list);
  }
  return byLead;
}
