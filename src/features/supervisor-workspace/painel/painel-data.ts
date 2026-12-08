import "server-only";

import { and, avg, count, eq, gte, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";

import type { TenantContext } from "@/shared/auth/types";
import { getDatabase, schema } from "@/shared/db";
import { getSupervisorWorkspaceData, type SupervisorWorkspaceData } from "@/features/supervisor-workspace/queries";
import { getSupervisorControlData } from "@/features/supervisor-workspace/control-queries";
import { listWaitingLeads } from "@/features/customer-waiting/waiting-list";
import { getEssentialDashboard } from "@/features/dashboard/essential/essential-data";
import { getTeamMetrics } from "@/features/team-management/metrics";
import { teamHealthInputFor } from "@/features/team-management/health-input";
import { teamHealthScore } from "@/features/team-management/health";
import { MOTIVO_PERDA_LABELS, type MotivoPerda } from "@/features/leads/lead-status-constants";
import {
  buildFunnel, formatMinutes, greeting, headerSentence, hiddenAlertChips, projectMonth, sortAlerts,
  PAINEL_VISIBLE_ALERTS, STALLED_DAYS, type FunnelView, type PainelAlert,
} from "./painel-core";

const TIME_ZONE = "America/Sao_Paulo";
const STALLED_STATUSES = ["quote_sent", "negotiation", "documentation_pending", "under_analysis", "awaiting_reply"] as const;

export type PainelBroker = {
  id: string;
  name: string;
  availability: "available" | "paused" | "offline" | string;
  onDuty: boolean;
  whatsapp: "connected" | "disconnected" | "unknown";
  inService: number;
  firstResponseMinutes: number | null;
  waitingCount: number;
  waitingMaxMinutes: number | null;
  salesMonth: number;
  goalTarget: number | null;
};

export type SupervisorPainelData = {
  greeting: string;
  firstName: string;
  sentence: { strong: string; rest: string };
  health: { score: number; band: string; reason: string | null } | null;
  yesterday: { received: number; sales: number; firstResponseMinutes: number | null } | null;
  alerts: { total: number; visible: PainelAlert[]; hiddenChips: string[] };
  response: { hours: { hour: number; minutes: number }[]; nowMinutes: number | null; slaMinutes: number };
  strip: {
    arrived: { total: number; bars: number[]; previous: number | null };
    qualified: { total: number; bars: number[] };
    distributed: { total: number; bars: number[]; avgMinutes: number | null };
    sales: { total: number; bars: number[]; month: number };
  } | null;
  entries: { hour: number; whatsapp: number; form: number }[];
  duty: { name: string; startsAt: string; endsAt: string; brokers: { id: string; name: string; presence: string; paused: boolean }[] }[];
  team: PainelBroker[];
  goal: { current: number; target: number; projected: number; remainingDays: number; daily: number[] } | null;
  funnel: FunnelView;
  losses: { label: string; total: number }[];
  praise: { brokerId: string; name: string; text: string } | null;
  generatedAt: string;
};

function dayStart(now: Date, daysBack = 0) {
  const key = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }).format(new Date(now.getTime() - daysBack * 86_400_000));
  return new Date(`${key}T00:00:00-03:00`);
}

function monthStart(now: Date) {
  const key = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }).format(now);
  return new Date(`${key.slice(0, 8)}01T00:00:00-03:00`);
}

function firstNameOf(name: string) {
  return name.trim().split(/\s+/)[0] || name;
}

function minutesOf(seconds: unknown): number | null {
  const value = Number(seconds);
  return Number.isFinite(value) && seconds != null ? Math.round(value / 60) : null;
}

async function teamAggregates(context: TenantContext, brokerIds: string[], now: Date) {
  if (!brokerIds.length) return null;
  const db = getDatabase();
  const leads = schema.leads;
  const today = dayStart(now);
  const yesterday = dayStart(now, 1);
  const month = monthStart(now);
  const stalledBefore = new Date(now.getTime() - STALLED_DAYS * 86_400_000);
  const base = and(eq(leads.tenantId, context.tenantId), isNull(leads.deletedAt), isNull(leads.archivedAt), inArray(leads.corretorId, brokerIds));
  const hourExpr = sql<number>`extract(hour from ${leads.firstContactAt} at time zone ${TIME_ZONE})::int`;
  const [byBroker, byHour, yesterdayRows, yesterdaySales, funnelRows, lossRows, salesRows, stalledRows, goalRows] = await Promise.all([
    db.select({ brokerId: leads.corretorId, seconds: avg(leads.firstContactLatencySeconds) })
      .from(leads).where(and(base, gte(leads.firstContactAt, today), isNotNull(leads.firstContactLatencySeconds))).groupBy(leads.corretorId),
    db.select({ hour: hourExpr, seconds: avg(leads.firstContactLatencySeconds) })
      .from(leads).where(and(base, gte(leads.firstContactAt, today), isNotNull(leads.firstContactLatencySeconds))).groupBy(hourExpr),
    db.select({ received: count(), seconds: avg(leads.firstContactLatencySeconds) })
      .from(leads).where(and(base, gte(leads.assignedAt, yesterday), lt(leads.assignedAt, today))),
    db.select({ total: count() }).from(leads).where(and(base, eq(leads.status, "converted"), gte(leads.stageEnteredAt, yesterday), lt(leads.stageEnteredAt, today))),
    db.select({ status: leads.status, total: count() }).from(leads).where(and(base, gte(leads.assignedAt, month))).groupBy(leads.status),
    db.select({ reason: leads.motivoPerda, total: count() }).from(leads).where(and(base, eq(leads.status, "lost"), gte(leads.stageEnteredAt, month))).groupBy(leads.motivoPerda),
    db.select({ brokerId: leads.corretorId, day: sql<string>`to_char(${leads.stageEnteredAt} at time zone ${TIME_ZONE}, 'YYYY-MM-DD')`, total: count() })
      .from(leads).where(and(base, eq(leads.status, "converted"), gte(leads.stageEnteredAt, month)))
      .groupBy(leads.corretorId, sql`to_char(${leads.stageEnteredAt} at time zone ${TIME_ZONE}, 'YYYY-MM-DD')`),
    db.select({ id: leads.id, name: leads.nome, brokerId: leads.corretorId, brokerName: schema.user.name, status: leads.status, since: leads.stageEnteredAt })
      .from(leads).leftJoin(schema.user, eq(schema.user.id, leads.corretorId))
      .where(and(base, inArray(leads.status, [...STALLED_STATUSES]), lt(leads.stageEnteredAt, stalledBefore)))
      .orderBy(leads.stageEnteredAt).limit(20),
    db.select({ scopeId: schema.goals.scopeId, target: schema.goals.targetValue })
      .from(schema.goals)
      .where(and(eq(schema.goals.tenantId, context.tenantId), eq(schema.goals.scope, "broker"), inArray(schema.goals.scopeId, brokerIds), eq(schema.goals.active, true), lt(schema.goals.startDate, now), gte(schema.goals.endDate, now), eq(schema.goals.targetType, "sales_count"))),
  ]);
  return { byBroker, byHour, yesterdayRows, yesterdaySales, funnelRows, lossRows, salesRows, stalledRows, goalRows };
}

function healthReason(input: { waiting: number; dutyGaps: number; late: number }) {
  const parts: string[] = [];
  if (input.waiting) parts.push(input.waiting === 1 ? "1 cliente esperando" : `${input.waiting} clientes esperando`);
  if (input.late) parts.push(input.late === 1 ? "1 sem primeiro contato" : `${input.late} sem primeiro contato`);
  if (input.dutyGaps) parts.push("plantão sem presença");
  return parts.length ? parts.slice(0, 2).join(", ") : null;
}

/** Tudo o que o Início do supervisor mostra, numa ida só; cada parte falha sozinha. */
export async function getSupervisorPainel(context: TenantContext, now = new Date()): Promise<SupervisorPainelData> {
  const workspace: SupervisorWorkspaceData = await getSupervisorWorkspaceData(context, now);
  const brokerIds = workspace.team.map((broker) => broker.userId);
  const [essential, control, waiting, metrics, aggregates] = await Promise.all([
    getEssentialDashboard(context, { period: "today", branchId: null, queueId: null, window: null, source: null }, now).catch(() => null),
    getSupervisorControlData(context, now).catch(() => null),
    listWaitingLeads(context, { now }).catch(() => null),
    getTeamMetrics(context, { window: 7, now }).catch(() => null),
    teamAggregates(context, brokerIds, now).catch(() => null),
  ]);

  const teamIds = new Set(brokerIds);
  const alerts: PainelAlert[] = [];

  // 1. Cliente esperando resposta.
  const waitingByBroker = new Map<string, { count: number; max: number }>();
  for (const row of waiting?.rows ?? []) {
    if (row.corretorId && !teamIds.has(row.corretorId)) continue;
    const minutes = row.waiting.waitingMinutes;
    if (row.corretorId) {
      const current = waitingByBroker.get(row.corretorId) ?? { count: 0, max: 0 };
      waitingByBroker.set(row.corretorId, { count: current.count + 1, max: Math.max(current.max, minutes) });
    }
    alerts.push({
      id: `waiting:${row.id}`,
      kind: "waiting",
      severity: row.waiting.urgent ? "urgent" : "attention",
      title: `${row.nome} espera resposta há`,
      since: row.waiting.clockStartedAt,
      meta: row.corretorNome ? `Com ${row.corretorNome}${row.waiting.unansweredCount > 1 ? ` · ${row.waiting.unansweredCount} mensagens sem resposta` : ""}` : "Sem corretor",
      quote: row.waiting.customerQuote,
      actions: [
        { label: "Abrir conversa", href: `/conversas?lead=${encodeURIComponent(row.id)}` },
        { label: "Repassar", href: `/equipe/repassar?lead=${encodeURIComponent(row.id)}` },
      ],
      ageMinutes: minutes,
    });
  }

  // 2. Corretor offline com leads em atendimento.
  for (const broker of workspace.team) {
    if (broker.availability !== "offline" || broker.inService <= 0) continue;
    const waitingCount = waitingByBroker.get(broker.userId)?.count ?? 0;
    alerts.push({
      id: `offline:${broker.userId}`,
      kind: "offline",
      severity: waitingCount > 0 ? "urgent" : "attention",
      title: `${firstNameOf(broker.name)} está offline com ${broker.inService} ${broker.inService === 1 ? "lead ativo" : "leads ativos"}`,
      since: null,
      meta: waitingCount ? `${waitingCount === 1 ? "1 desses clientes espera" : `${waitingCount} desses clientes esperam`} resposta` : "Nenhum cliente esperando por enquanto",
      quote: null,
      actions: [{ label: "Ver corretor", href: `/equipe/${encodeURIComponent(broker.userId)}` }],
      ageMinutes: 0,
    });
  }

  // 3. Pendências do Controle: primeiro contato atrasado e oferta sem aceite (retorno vencido vira contagem).
  let overdueReturns = 0;
  for (const group of control?.pendencies ?? []) {
    if (group.reason === "return_overdue") { overdueReturns += group.count; continue; }
    for (const item of group.items) {
      const dueMinutes = item.dueAt ? Math.max(0, (now.getTime() - new Date(item.dueAt).getTime()) / 60_000) : 0;
      alerts.push({
        id: `${group.reason}:${item.id}`,
        kind: group.reason === "offer_waiting" ? "offer" : "first_contact",
        severity: "attention",
        title: group.reason === "offer_waiting" ? `${item.leadName} espera o aceite de ${firstNameOf(item.brokerName)}` : `${item.leadName} está sem primeiro contato`,
        since: null,
        meta: `${item.detail} · com ${item.brokerName}`,
        quote: null,
        actions: [{ label: "Repassar", href: `/equipe/repassar?lead=${encodeURIComponent(item.leadId)}` }],
        ageMinutes: dueMinutes,
      });
    }
  }

  // 4. Proposta parada há mais de 5 dias (regra nova, 08/12/2026).
  for (const row of aggregates?.stalledRows ?? []) {
    const days = Math.floor((now.getTime() - row.since.getTime()) / 86_400_000);
    alerts.push({
      id: `stalled:${row.id}`,
      kind: "stalled",
      severity: "attention",
      title: `${row.name} está parado há ${days} dias`,
      since: null,
      meta: `Em ${STAGE_WORD[row.status] ?? "andamento"} · com ${row.brokerName ?? "sem corretor"}`,
      quote: null,
      actions: [{ label: "Ver lead", href: `/leads/${encodeURIComponent(row.id)}` }],
      ageMinutes: days * 1440,
    });
  }

  // 5. Plantão rodando com corretor sem presença confirmada.
  const dutyGaps = workspace.duty.filter((item) => item.presence === "pending" || item.presence === "absent");
  for (const item of dutyGaps) {
    alerts.push({
      id: `duty:${item.assignmentId ?? item.brokerId}:${item.scheduleName}`,
      kind: "duty",
      severity: "attention",
      title: `${firstNameOf(item.brokerName)} não confirmou presença no plantão`,
      since: null,
      meta: `${item.scheduleName}, ${item.startsAt.slice(0, 5)} às ${item.endsAt.slice(0, 5)}`,
      quote: null,
      actions: [{ label: "Ver plantão", href: "/equipe/plantao" }],
      ageMinutes: 0,
    });
  }

  const sorted = sortAlerts(alerts);
  const visible = sorted.slice(0, PAINEL_VISIBLE_ALERTS);

  // Equipe agora.
  const whatsappOf = new Map((essential?.whatsapp.brokers ?? []).map((row) => [row.id, row.connected]));
  const responseOf = new Map((aggregates?.byBroker ?? []).map((row) => [row.brokerId ?? "", minutesOf(row.seconds)]));
  const salesOf = new Map<string, number>();
  const salesByDay = new Map<string, number>();
  for (const row of aggregates?.salesRows ?? []) {
    if (row.brokerId) salesOf.set(row.brokerId, (salesOf.get(row.brokerId) ?? 0) + Number(row.total));
    salesByDay.set(row.day, (salesByDay.get(row.day) ?? 0) + Number(row.total));
  }
  const goalOf = new Map((aggregates?.goalRows ?? []).map((row) => [row.scopeId ?? "", Math.round(Number(row.target))]));
  const control2 = new Map((control?.brokers ?? []).map((broker) => [broker.id, broker]));
  const team: PainelBroker[] = workspace.team.map((broker) => {
    const wa = whatsappOf.get(broker.userId);
    const wait = waitingByBroker.get(broker.userId);
    return {
      id: broker.userId,
      name: broker.name,
      availability: broker.availability,
      onDuty: control2.get(broker.userId)?.onDuty ?? false,
      whatsapp: (wa == null ? "unknown" : wa ? "connected" : "disconnected") as PainelBroker["whatsapp"],
      inService: broker.inService,
      firstResponseMinutes: responseOf.get(broker.userId) ?? null,
      waitingCount: wait?.count ?? 0,
      waitingMaxMinutes: wait ? Math.round(wait.max) : null,
      salesMonth: salesOf.get(broker.userId) ?? 0,
      goalTarget: goalOf.get(broker.userId) ?? null,
    };
  }).sort((a, b) => b.waitingCount - a.waitingCount || (b.firstResponseMinutes ?? 0) - (a.firstResponseMinutes ?? 0));

  // Meta da equipe com ritmo e vendas acumuladas por dia útil.
  const monthSales = [...salesOf.values()].reduce((sum, value) => sum + value, 0);
  const goalTarget = workspace.goal ? Math.round(Number(workspace.goal.targetValue)) : null;
  const goalCurrent = workspace.goal ? Math.round(Number(workspace.goal.currentValue)) : monthSales;
  let goal: SupervisorPainelData["goal"] = null;
  if (goalTarget) {
    const projection = projectMonth(goalCurrent, now);
    const daily: number[] = [];
    let running = 0;
    const start = monthStart(now);
    for (let day = new Date(start); day <= now; day = new Date(day.getTime() + 86_400_000)) {
      const key = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }).format(day);
      const weekday = new Date(`${key}T12:00:00-03:00`).getUTCDay();
      running += salesByDay.get(key) ?? 0;
      if (weekday !== 0 && weekday !== 6) daily.push(running);
    }
    goal = { current: goalCurrent, target: goalTarget, projected: projection.projected, remainingDays: projection.remainingDays, daily };
  }

  // Saúde da equipe (a mesma nota de /gestao).
  let health: SupervisorPainelData["health"] = null;
  const metricsTeam = metrics?.teams[0];
  if (metricsTeam) {
    const result = teamHealthScore(teamHealthInputFor(metricsTeam, metrics?.unitConversionRate ?? null, now));
    health = { score: Math.round(result.score), band: result.band, reason: healthReason({ waiting: waiting?.rows.length ?? 0, dutyGaps: dutyGaps.length, late: workspace.today.late }) ?? result.attentionPoints[0] ?? null };
  }

  const pulse = essential?.pulse;
  const strip: SupervisorPainelData["strip"] = pulse ? {
    arrived: { total: pulse.arrived.reduce((a, b) => a + b, 0), bars: pulse.arrived, previous: pulse.previousArrived },
    qualified: { total: pulse.qualified.reduce((a, b) => a + b, 0), bars: pulse.qualified },
    distributed: { total: pulse.distributedTotal, bars: pulse.distributed, avgMinutes: pulse.avgAssignMinutes },
    sales: { total: pulse.salesTotal, bars: pulse.sales, month: monthSales },
  } : null;

  const hours = (aggregates?.byHour ?? [])
    .map((row) => ({ hour: Number(row.hour), minutes: minutesOf(row.seconds) ?? 0 }))
    .sort((a, b) => a.hour - b.hour);

  const losses = (aggregates?.lossRows ?? [])
    .map((row) => ({ label: row.reason ? MOTIVO_PERDA_LABELS[row.reason as MotivoPerda] ?? row.reason : "Sem motivo marcado", total: Number(row.total) }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 5);

  const fastest = team.filter((broker) => broker.firstResponseMinutes != null).sort((a, b) => a.firstResponseMinutes! - b.firstResponseMinutes!)[0];
  const topSeller = [...team].sort((a, b) => b.salesMonth - a.salesMonth)[0];
  const praise = topSeller && topSeller.salesMonth > 0
    ? { brokerId: topSeller.id, name: topSeller.name, text: `${firstNameOf(topSeller.name)} lidera as vendas do mês, com ${topSeller.salesMonth}${topSeller.goalTarget ? ` de ${topSeller.goalTarget}` : ""}${fastest && fastest.id === topSeller.id ? `, e responde em ${formatMinutes(fastest.firstResponseMinutes!)}` : ""}.` }
    : fastest && fastest.firstResponseMinutes! <= workspace.slaMinutes
      ? { brokerId: fastest.id, name: fastest.name, text: `${firstNameOf(fastest.name)} respondeu em ${formatMinutes(fastest.firstResponseMinutes!)} em média hoje, o mais rápido da equipe.` }
      : null;

  const yesterdayRow = aggregates?.yesterdayRows[0];
  return {
    greeting: greeting(now),
    firstName: firstNameOf(workspace.viewer.name),
    sentence: headerSentence(sorted.length),
    health,
    yesterday: yesterdayRow ? { received: Number(yesterdayRow.received), sales: Number(aggregates?.yesterdaySales[0]?.total ?? 0), firstResponseMinutes: minutesOf(yesterdayRow.seconds) } : null,
    alerts: { total: sorted.length, visible, hiddenChips: hiddenAlertChips(sorted, [{ label: overdueReturns === 1 ? "retorno vencido" : "retornos vencidos", count: overdueReturns }]) },
    response: { hours, nowMinutes: hours.at(-1)?.minutes ?? null, slaMinutes: workspace.slaMinutes },
    strip,
    entries: (pulse?.hours ?? []).map((row) => ({ hour: row.hour, whatsapp: row.whatsapp, form: row.form })),
    duty: groupDuty(workspace),
    team,
    goal,
    funnel: buildFunnel((aggregates?.funnelRows ?? []).map((row) => ({ status: row.status, total: Number(row.total) }))),
    losses,
    praise,
    generatedAt: now.toISOString(),
  };
}

const STAGE_WORD: Record<string, string> = {
  quote_sent: "cotação enviada",
  negotiation: "negociação",
  documentation_pending: "documentação pendente",
  under_analysis: "análise",
  awaiting_reply: "aguardando retorno",
};

function groupDuty(workspace: SupervisorWorkspaceData): SupervisorPainelData["duty"] {
  const groups = new Map<string, SupervisorPainelData["duty"][number]>();
  for (const item of workspace.duty) {
    const key = `${item.scheduleName}|${item.startsAt}|${item.endsAt}`;
    const group = groups.get(key) ?? { name: item.scheduleName, startsAt: item.startsAt.slice(0, 5), endsAt: item.endsAt.slice(0, 5), brokers: [] };
    group.brokers.push({ id: item.brokerId, name: item.brokerName, presence: item.presence, paused: item.paused });
    groups.set(key, group);
  }
  return [...groups.values()];
}
