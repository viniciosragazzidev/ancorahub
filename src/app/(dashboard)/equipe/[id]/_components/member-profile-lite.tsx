"use client";

/**
 * Perfil do membro no visual Lite (/equipe/[id], visão de quem não usa o Lite de gestor ou supervisor). Mesmos dados
 * da tela atual (getTeamMemberProfile): identidade, seis números, temperatura, ofertas, leads recebidos por período e
 * temperatura, feedbacks, ranking, plantões, resultado comercial e redistribuições. Datas no fuso de São Paulo, com o
 * instante do servidor (`now`) para o período bater no servidor e no navegador.
 */
import Link from "next/link";
import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { ArrowLeft, CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, Hourglass, ListChecks, ShoppingBag, UsersRound } from "@/components/icons";

import { BrokerBondControl } from "@/features/erp/rules/broker-bond-control";
import type { BrokerBond } from "@/features/erp/rules/advance-rules";
import { CoverChip, ProfileCover, ProgressRing, StatusDot, UpcomingList, type CoverFact, type StatusTone, type UpcomingItem } from "@/components/lite/vivo";
import { FilterTabs, StatStrip, cm } from "@/features/comercial-lite/comercial-kit";
import { formatLastAccess, formatLastAccessDetail } from "@/features/team/last-access";
import { cn } from "@/lib/utils";

import { LiteFilterChips } from "@/components/lite/controls";
import { LiteResponsiveData, type LiteColumn } from "@/components/lite/data/data";
import { LitePagination, useLitePages } from "@/components/lite/data/pagination";
import { LITE_TIME_ZONE, liteDateFormatter } from "@/components/lite/format/date";
import page from "@/components/lite/page/lite-page.module.css";
import { acceptRate, formatDuration, RANK_LABEL, type BrokerOfferStats, type RankPosition } from "@/features/engagement/ranking";
import { LeadNameHoverCard } from "@/features/leads/components/lead-hover-card";
import { LEAD_STATUS_LABELS } from "@/features/leads/lead-status-constants";
import { SupervisorNoteHistory } from "@/features/supervisor-workspace/broker-profile/supervisor-broker-profile";
import { DotsIcon, PlMenu } from "@/app/(dashboard)/leads/distribuicao/plantao/_components/plantoes-1a1-kit";
import { useBrokerLeadsExport } from "./broker-leads-export-button";
import type { SupervisorNote } from "@/features/supervisor-workspace/notes-types";
import type { getTeamMemberProfile } from "@/features/team/member-profile";
import { supervisorPeriodLabel, type SupervisorPeriod } from "@/features/team/supervisor-history-core";

import styles from "./member-profile-lite.module.css";

type Profile = NonNullable<Awaited<ReturnType<typeof getTeamMemberProfile>>>;
type Lead = Profile["recentLeads"][number];
type DutyDay = Profile["dutyDays"][number];
type Temperature = "hot" | "warm" | "cold";
type Period = "today" | "7d" | "30d" | "month" | "all";
type ProfileTab = "resumo" | "leads" | "listagens" | "plantoes" | "feedbacks";
/** Leads das listas que o supervisor importa (mesma origem de lead-import/service.ts). */
const LIST_LEAD_SOURCE = "supervisor_import";

const TEMPERATURES: Record<Temperature, { label: string; tone: "danger" | "warning" | "info" }> = {
  hot: { label: "Quentes", tone: "danger" },
  warm: { label: "Mornos", tone: "warning" },
  cold: { label: "Frios", tone: "info" },
};
const TEMPERATURE_ONE: Record<Temperature, string> = { hot: "Quente", warm: "Morno", cold: "Frio" };
const PERIODS: Array<{ id: Period; label: string }> = [
  { id: "today", label: "Hoje" },
  { id: "7d", label: "7 dias" },
  { id: "30d", label: "30 dias" },
  { id: "month", label: "Este mês" },
  { id: "all", label: "Todos" },
];
const AVAILABILITY: Record<string, string> = { available: "Disponível", paused: "Pausado", on_duty: "Em plantão", offline: "Fora do plantão" };
/** Disponibilidade com ponto (capa do perfil, Equipe vivo 29/11/2026): é o dado real de "agora"; não há presença online. */
const AVAILABILITY_TONE: Record<string, StatusTone> = { available: "success", on_duty: "info", paused: "warning", offline: "neutral" };
const ROLE_LABELS: Record<string, string> = { director: "Diretor", manager: "Gestor", supervisor: "Supervisor", broker: "Corretor" };
const PRESENCE: Record<string, { label: string; tone: "success" | "warning" | "danger" }> = {
  confirmed: { label: "Presença confirmada", tone: "success" },
  pending: { label: "Presença pendente", tone: "warning" },
  absent: { label: "Faltou", tone: "danger" },
};

const longDate = liteDateFormatter({ dateStyle: "medium" });
const dateTime = liteDateFormatter({ dateStyle: "short", timeStyle: "short" });
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: LITE_TIME_ZONE });
const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

const asTemperature = (value: string | null | undefined): Temperature | null => (value === "hot" || value === "warm" || value === "cold" ? value : null);
const receivedAt = (lead: Lead) => new Date(lead.assignedAt ?? lead.createdAt);
const sentence = (text: string) => text.charAt(0) + text.slice(1).toLocaleLowerCase("pt-BR");

export function inPeriod(lead: Pick<Lead, "assignedAt" | "createdAt">, period: Period, now: Date) {
  if (period === "all") return true;
  const at = new Date(lead.assignedAt ?? lead.createdAt);
  const today = dayKey.format(now);
  if (period === "today") return dayKey.format(at) === today;
  if (period === "month") return dayKey.format(at).slice(0, 7) === today.slice(0, 7);
  return now.getTime() - at.getTime() <= (period === "7d" ? 7 : 30) * 86_400_000;
}

function monthLabel(key: string) {
  const [year, month] = key.split("-").map(Number);
  const label = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(year!, month! - 1, 15)));
  return label.charAt(0).toLocaleUpperCase("pt-BR") + label.slice(1);
}

function dayLabel(key: string) {
  const label = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "2-digit", month: "long", timeZone: "UTC" }).format(new Date(`${key}T12:00:00Z`));
  return label.charAt(0).toLocaleUpperCase("pt-BR") + label.slice(1);
}

function shiftMonth(key: string, offset: number) {
  const [year, month] = key.split("-").map(Number);
  const date = new Date(Date.UTC(year!, month! - 1 + offset, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function Bar({ parts, label }: { parts: Array<{ key: string; value: number; tone: string }>; label: string }) {
  const total = parts.reduce((sum, part) => sum + part.value, 0);
  return (
    <span className={styles.bar} role="img" aria-label={label}>
      {total ? parts.map((part) => (part.value ? <span key={part.key} className={styles.barPart} data-tone={part.tone} style={{ width: `${(part.value / total) * 100}%` }} /> : null)) : null}
    </span>
  );
}

function LeadsSection({ leads, limit, now }: { leads: Lead[]; limit: number; now: Date }) {
  const [period, setPeriod] = useState<Period>("7d");
  const [temperature, setTemperature] = useState<Temperature | null>(null);
  const counts = useMemo(() => Object.fromEntries(PERIODS.map((item) => [item.id, leads.filter((lead) => inPeriod(lead, item.id, now)).length])) as Record<Period, number>, [leads, now]);
  const inThisPeriod = useMemo(() => leads.filter((lead) => inPeriod(lead, period, now)), [leads, now, period]);
  const byTemperature = useMemo(() => {
    const result: Record<Temperature, number> = { hot: 0, warm: 0, cold: 0 };
    for (const lead of inThisPeriod) {
      const key = asTemperature(lead.temperature);
      if (key) result[key] += 1;
    }
    return result;
  }, [inThisPeriod]);
  const shown = temperature ? inThisPeriod.filter((lead) => asTemperature(lead.temperature) === temperature) : inThisPeriod;
  const { pageRows, pagination } = useLitePages(shown, 10);

  const columns: LiteColumn<Lead>[] = [
    {
      id: "lead",
      label: "Lead",
      primary: true,
      render: (lead) => (
        <span>
          {/* Hover card do lead (20/11): no desktop com mouse, o essencial sem sair do perfil; no toque, só o link. */}
          <LeadNameHoverCard
            lead={{
              id: lead.id,
              name: lead.name,
              status: lead.status,
              phone: lead.phone,
              lastActivityAt: lead.firstContactAt ?? lead.assignedAt ?? lead.createdAt,
              context: lead.queueName,
            }}
            href={`/leads/${lead.id}`}
          >
            <Link href={`/leads/${lead.id}`} className={`${page.cellTitle} ${page.cellLink}`} title={lead.name}>{lead.name}</Link>
          </LeadNameHoverCard>
          {lead.queueName ? <span className={page.cellSub}>{lead.queueName}</span> : null}
        </span>
      ),
    },
    {
      id: "temperature",
      label: "Temperatura",
      render: (lead) => {
        const key = asTemperature(lead.temperature);
        return key ? <span className={page.badge} data-tone={TEMPERATURES[key].tone}>{TEMPERATURE_ONE[key]}</span> : <span className={page.muted}>Sem temperatura</span>;
      },
    },
    { id: "status", label: "Status", render: (lead) => <span className={page.badge}>{sentence(LEAD_STATUS_LABELS[lead.status] ?? lead.status)}</span> },
    { id: "contact", label: "1º contato", render: (lead) => (lead.firstContactAt ? <span className={page.numeric}>{dateTime.format(new Date(lead.firstContactAt))}</span> : <span className={page.badge} data-tone="warning">Pendente</span>) },
    { id: "received", label: "Recebido em", render: (lead) => <span className={page.numeric}>{dateTime.format(receivedAt(lead))}</span> },
  ];

  return (
    <section className={page.group} aria-labelledby="membro-leads">
      <div className={page.cardHead}>
        <h2 id="membro-leads" className={page.sectionTitle}>Leads recebidos</h2>
        <p className={page.muted}>Pela data em que chegaram ao corretor.{leads.length >= limit ? ` Considera os ${limit} mais recentes.` : ""}</p>
      </div>
      <LiteFilterChips label="Período" scroll active={[period]} onToggle={(id) => setPeriod(id as Period)} chips={PERIODS.map((item) => ({ id: item.id, label: item.label, count: counts[item.id] }))} />
      <LiteFilterChips label="Temperatura" scroll active={temperature ? [temperature] : []} onToggle={(id) => setTemperature(temperature === id ? null : (id as Temperature))} chips={(Object.keys(TEMPERATURES) as Temperature[]).map((key) => ({ id: key, label: TEMPERATURES[key].label, count: byTemperature[key] }))} />
      <LiteResponsiveData
        caption="Leads recebidos"
        columns={columns}
        rows={pageRows}
        rowKey={(lead) => lead.id}
        empty={<p>Nenhum lead {temperature ? `${TEMPERATURES[temperature].label.toLocaleLowerCase("pt-BR")} ` : ""}neste período.</p>}
      />
      <LitePagination label="Páginas de leads" {...pagination} />
    </section>
  );
}

/**
 * Supervisores (10/12/2026): por qual equipe o corretor passou, do mais recente ao mais antigo. O banco grava cada
 * troca desde a migração 0260; quem já tinha supervisor antes aparece "Desde antes de" a data do início do registro.
 */
function SupervisorHistoryCard({ current, history }: { current: { name: string; href: string | null } | null; history: SupervisorPeriod[] | null }) {
  const periods = history ?? [];
  return (
    <section className={page.card} aria-labelledby="membro-supervisores">
      <div className={page.cardHead}><h2 id="membro-supervisores" className={page.sectionTitle}>Supervisores</h2></div>
      {periods.length ? (
        <ul className={styles.events}>
          {periods.map((period) => (
            <li key={`${period.supervisorId}-${period.startedAt}`}>
              <span className={styles.eventHead}>
                <span className={styles.ellipsis}>{period.name}</span>
                {period.endedAt ? null : <span className={page.cellSub}>Atual</span>}
              </span>
              <span className={`${page.cellSub} ${page.numeric}`}>{supervisorPeriodLabel(period)}</span>
            </li>
          ))}
        </ul>
      ) : current ? (
        <ul className={styles.events}>
          <li>
            <span className={styles.eventHead}><span className={styles.ellipsis}>{current.name}</span><span className={page.cellSub}>Atual</span></span>
          </li>
        </ul>
      ) : <p className={page.muted}>Ainda sem supervisor.</p>}
      {history === null ? <p className={styles.note}>As trocas de supervisor passam a aparecer aqui depois da próxima atualização do sistema.</p> : null}
    </section>
  );
}

function DutySection({ days, now }: { days: DutyDay[]; now: Date }) {
  const today = dayKey.format(now);
  const [month, setMonth] = useState(today.slice(0, 7));
  const months = [...new Set(days.map((day) => day.date.slice(0, 7)))].sort();
  const first = months[0] && months[0] < today.slice(0, 7) ? months[0] : today.slice(0, 7);
  const last = months.at(-1) && months.at(-1)! > today.slice(0, 7) ? months.at(-1)! : today.slice(0, 7);
  const monthDays = days.filter((day) => day.date.startsWith(month));
  return (
    <section className={page.card} aria-labelledby="membro-plantoes">
      <div className={styles.cardHeadRow}>
        <div className={page.cardHead}>
          <h2 id="membro-plantoes" className={page.sectionTitle}>Plantões</h2>
          <p className={page.muted}>{monthLabel(month)} · {monthDays.length} {monthDays.length === 1 ? "plantão" : "plantões"}</p>
        </div>
        <span className={styles.monthNav}>
          <button type="button" className={page.iconButton} aria-label="Mês anterior" disabled={month <= first} onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft aria-hidden="true" size={18} /></button>
          <button type="button" className={page.iconButton} aria-label="Próximo mês" disabled={month >= last} onClick={() => setMonth(shiftMonth(month, 1))}><ChevronRight aria-hidden="true" size={18} /></button>
        </span>
      </div>
      {monthDays.length === 0 ? <p className={page.muted}>Nenhum plantão neste mês.</p> : (
        <ul className={styles.duties}>
          {monthDays.map((item) => (
            <li key={`${item.date}:${item.scheduleId}`} className={styles.duty} data-past={item.date < today ? "true" : undefined}>
              <span className={styles.dutyHead}>
                <span>
                  <Link href={`/leads/distribuicao/plantao/${item.scheduleId}${item.state === "done" ? `?data=${item.date}` : ""}`} className={`${page.cellTitle} ${page.cellLink}`}>{item.scheduleName}</Link>
                  <span className={page.cellSub}>{dayLabel(item.date)} · {item.startsAt} às {item.endsAt} · {item.typeName ?? "Sem tipo"} · {item.attendanceMode === "presencial" ? "Presencial" : "Online"}</span>
                </span>
                <span className={page.badge} data-tone={item.state === "today" ? "info" : undefined}>{item.state === "done" ? "Encerrado" : item.state === "today" ? "Hoje" : "Agendado"}</span>
              </span>
              {item.state !== "upcoming" || item.presence ? (
                <span className={styles.dutyFacts}>
                  {item.state !== "upcoming" ? <span className={page.cellSub}>{item.leads} leads · {item.offersSent} ofertas · {item.offersAccepted} aceitas</span> : null}
                  {item.presence ? <span className={page.badge} data-tone={PRESENCE[item.presence]?.tone}>{PRESENCE[item.presence]?.label}</span> : null}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** "14:32" hoje; "30/11 às 14:32" em outro dia (horário de São Paulo). */
function staleSince(iso: string, now: Date) {
  const at = new Date(iso);
  const day = (date: Date) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" }).format(date);
  const time = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }).format(at);
  return day(at) === day(now) ? time : `${day(at)} às ${time}`;
}

export function MemberProfileLite({ profile, leadsLimit, notes, showFeedbacks, ranking, scopeNote, canExportLeads = false, postSaleEvaluation, whatsapp = null, supervisor = null, supervisorHistory = null, lastAccessAt = null, bond = null, now, splitListLeads = false, listing = null, liveDuty = null }: {
  /** Vínculo interno/externo (regras de adiantamento, 30/11/2026). null: não mostra (não é corretor). */
  bond?: { value: BrokerBond | null; ready: boolean; canEdit: boolean } | null;
  /** Último acesso (lista da equipe), para a capa. */
  lastAccessAt?: string | null;
  profile: Profile;
  /** Supervisor do corretor (tenant_memberships.supervisor_id); href só quando quem vê pode abrir o perfil dele. */
  supervisor?: { name: string; href: string | null } | null;
  /** Histórico de supervisores (10/12/2026), mais recente primeiro. null: sem a migração 0260 ou não é corretor. */
  supervisorHistory?: SupervisorPeriod[] | null;
  /** MEMBER_PROFILE_LEADS_LIMIT: acima disso a lista avisa que considera só os mais recentes. */
  leadsLimit: number;
  notes: SupervisorNote[];
  showFeedbacks: boolean;
  ranking: { stats: BrokerOfferStats | null; ranks: RankPosition[]; periodDays: number; withoutStep: number } | null;
  /** Aviso do gestor: só dados da própria unidade. */
  scopeNote: boolean;
  canExportLeads?: boolean;
  postSaleEvaluation?: ReactNode;
  /** "Leads Listagem" (01/12/2026): leads das listas da supervisão que caíram para o corretor. */
  listing?: { received: number; messaged: number; replied: number; qualified: number } | null;
  /** Plantão rodando agora pela leitura da tela ao vivo (escala mensal e semanal); vence a escala semanal do perfil. */
  liveDuty?: { scheduleName: string; startsAt: string; endsAt: string } | null;
  /** WhatsApp do corretor (10/11): conectado ou não. null = não é corretor ou não deu para ler. */
  whatsapp?: { connected: boolean; connectedAt: string | null; disconnectedSince?: string | null; everConnected?: boolean } | null;
  now: string;
  /** Supervisor (1/12/2026): Leads Empresa e Leads Listagens em abas separadas. */
  splitListLeads?: boolean;
}) {
  const at = useMemo(() => new Date(now), [now]);
  const [tab, setTab] = useState<ProfileTab>("resumo");
  const { member, metrics, recentLeads, recentRedistributions, dutyDays } = profile;
  // Supervisor (1/12/2026): os leads do corretor separados entre os da empresa e os das listas da equipe.
  const listLeads = recentLeads.filter((lead) => lead.sourceChannel === LIST_LEAD_SOURCE);
  const companyLeads = recentLeads.filter((lead) => lead.sourceChannel !== LIST_LEAD_SOURCE);
  const isBroker = member.role === "broker";
  const roleName = member.customRoleName ?? ROLE_LABELS[member.role] ?? member.role;
  const active = member.membershipStatus === "active" && member.userStatus === "active";
  const statusLabel = member.membershipStatus !== "active" ? "Desativado" : member.userStatus === "pending" ? "Pendente" : member.userStatus === "active" ? "Ativo" : "Desativado";
  const firstContactRate = metrics.leads.total > 0 ? Math.round(((metrics.leads.total - metrics.leads.withoutFirstContact) / metrics.leads.total) * 100) : 0;
  const temperatureTotal = metrics.temperature.hot + metrics.temperature.warm + metrics.temperature.cold;
  const offers = metrics.offers;
  const answered = offers.total - offers.pending;
  const offerRate = answered > 0 ? Math.round((offers.accepted / answered) * 100) : null;
  const rankRate = ranking?.stats && ranking.stats.offered ? Math.round(acceptRate(ranking.stats) * 100) : null;

  const tabItems: Array<{ value: ProfileTab; label: string; count?: number }> = [
    { value: "resumo", label: "Resumo" },
    ...(splitListLeads
      ? [{ value: "leads" as const, label: "Leads Empresa", count: companyLeads.length }, { value: "listagens" as const, label: "Leads Listagens", count: listLeads.length }]
      : [{ value: "leads" as const, label: "Leads", count: recentLeads.length }]),
    ...(isBroker ? [{ value: "plantoes" as const, label: "Plantões", count: dutyDays.length }] : []),
    ...(showFeedbacks ? [{ value: "feedbacks" as const, label: "Feedbacks", count: notes.length }] : []),
  ];
  const supervisorLabel = supervisor ? (supervisor.href ? <Link href={supervisor.href} className={page.cellLink}>{supervisor.name}</Link> : supervisor.name) : "Sem supervisor";
  // Capa (Equipe vivo, 29/11/2026): disponibilidade com ponto quando o acesso está ativo; fora isso, a situação do acesso.
  const availability = AVAILABILITY[member.availabilityStatus] ?? member.availabilityStatus;
  const today = dayKey.format(at);
  const dutyToday = liveDuty ?? dutyDays.find((day) => day.date === today) ?? null;
  const coverFacts: CoverFact[] = [
    { label: "Na equipe desde", value: longDate.format(new Date(member.joinedAt)), detail: member.email },
    ...(isBroker ? [{ label: "Plantão hoje", value: dutyToday ? dutyToday.scheduleName : "Sem plantão hoje", detail: dutyToday ? `${dutyToday.startsAt} às ${dutyToday.endsAt}` : availability }] : []),
    { label: "Último acesso", value: formatLastAccess(lastAccessAt, at), detail: lastAccessAt ? formatLastAccessDetail(lastAccessAt) : undefined },
    ...(whatsapp ? [{
      label: "WhatsApp",
      value: <StatusDot tone={whatsapp.connected ? "success" : "warning"}>{whatsapp.connected ? "Conectado" : "Não conectado"}</StatusDot>,
      detail: whatsapp.connected && whatsapp.connectedAt ? `desde ${longDate.format(new Date(whatsapp.connectedAt))}` : !whatsapp.connected ? (whatsapp.everConnected === false ? "nunca conectou" : whatsapp.disconnectedSince ? `desde ${staleSince(whatsapp.disconnectedSince, at)}` : undefined) : undefined,
    }] : []),
  ];
  // Dados desatualizados (01/12/2026): sem WhatsApp conectado, as conversas pelo celular não chegam ao CRM.
  const staleWhatsApp = isBroker && whatsapp && !whatsapp.connected
    ? `Os dados de ${member.name.split(" ")[0]} podem estar desatualizados: ${whatsapp.everConnected === false ? "o WhatsApp nunca foi conectado ao CRM" : `o WhatsApp está desconectado${whatsapp.disconnectedSince ? ` desde ${staleSince(whatsapp.disconnectedSince, at)}` : ""}`}. Conversas feitas pelo celular${whatsapp.everConnected === false ? "" : " depois disso"} não aparecem aqui, e leads atendidos por lá podem aparecer como sem contato ou sem resposta.`
    : null;
  // Próximos: plantões de hoje e dos próximos dias (até 3) e as tarefas abertas; só o que existe.
  const nextDuties = dutyDays.filter((day) => day.date >= today && day.state !== "done").slice(0, 3);
  const upcoming: UpcomingItem[] = [
    ...nextDuties.map((day) => ({
      key: `${day.date}:${day.scheduleId}`,
      tone: "teal" as const,
      icon: <CalendarDays aria-hidden="true" />,
      title: day.scheduleName,
      detail: `${day.date === today ? "Hoje" : dayLabel(day.date)} · ${day.startsAt} às ${day.endsAt}`,
      href: `/leads/distribuicao/plantao/${day.scheduleId}`,
    })),
    ...(metrics.tasks.open > 0 ? [{
      key: "tarefas",
      tone: "amber" as const,
      icon: <ListChecks aria-hidden="true" />,
      title: `${metrics.tasks.open} ${metrics.tasks.open === 1 ? "tarefa aberta" : "tarefas abertas"}`,
      detail: metrics.tasks.overdue ? `${metrics.tasks.overdue} vencida${metrics.tasks.overdue === 1 ? "" : "s"}` : "nenhuma vencida",
    }] : []),
  ];
  const hasData = Boolean(member.brokerCode || member.brokerLifecycleStatus);
  const exporter = useBrokerLeadsExport(member.userId);

  return (
    <main className={cn("arc-venancor", cm.gx, cm.main)} data-skin="diretor">
      <ProfileCover
        name={member.name ?? "Pessoa"}
        line={(
          <>
            <CoverChip>{roleName}</CoverChip>
            <CoverChip>{member.branchName ?? "Geral da empresa"}</CoverChip>
            {active && isBroker
              ? <StatusDot tone={AVAILABILITY_TONE[member.availabilityStatus] ?? "neutral"}>{availability}</StatusDot>
              : <StatusDot tone={active ? "success" : statusLabel === "Pendente" ? "warning" : "neutral"}>{statusLabel}</StatusDot>}
            {isBroker ? <span>Supervisor: {supervisorLabel}</span> : null}
          </>
        )}
        actions={(
          <>
            {exporter.message ? <span className={cm.muted} role="status" aria-live="polite">{exporter.message}</span> : null}
            {/* No celular a barra do topo já tem o voltar ("‹ Equipe"); este some lá. */}
            <Link href="/equipe" className={cn(cm.pill, cm.quiet, styles.backDesk)}><ArrowLeft aria-hidden="true" size={16} />Equipe</Link>
            {canExportLeads && isBroker ? (
              <PlMenu triggerClassName={styles.moreBtn} triggerLabel={exporter.busy ? "Gerando a exportação" : "Mais ações"} trigger={<DotsIcon />} items={[
                { label: exporter.busy ? "Gerando…" : "Exportar leads", onSelect: () => void exporter.exportLeads(true), disabled: exporter.busy },
                { label: "Exportar só os em andamento", onSelect: () => void exporter.exportLeads(false), disabled: exporter.busy },
              ]} />
            ) : null}
          </>
        )}
        facts={coverFacts}
      />
      {staleWhatsApp ? <p className={styles.staleNote} role="status">{staleWhatsApp}</p> : null}
      <StatStrip vivo label="Resumo operacional" items={[
        { label: "Carteira", value: metrics.leads.total, detail: `${metrics.leads.active} em andamento`, icon: <UsersRound aria-hidden="true" /> },
        { label: "Qualificados", value: metrics.leads.qualified, detail: `${metrics.leads.converted} convertidos`, icon: <CheckCircle2 aria-hidden="true" /> },
        { label: "Sem contato", value: metrics.leads.withoutFirstContact, detail: `${firstContactRate}% com 1º contato`, icon: <Hourglass aria-hidden="true" /> },
        { label: "Vendas ativas", value: metrics.sales.active, detail: currency.format(Number(metrics.sales.volume)), icon: <ShoppingBag aria-hidden="true" /> },
        { label: "Tarefas abertas", value: metrics.tasks.open, detail: `${metrics.tasks.overdue} vencida${metrics.tasks.overdue === 1 ? "" : "s"}`, icon: <ListChecks aria-hidden="true" />, tone: "blue" },
      ]} />

      {postSaleEvaluation}

      <FilterTabs<ProfileTab> label="Seções do perfil" value={tab} onChange={setTab} items={tabItems} />

      {tab === "resumo" ? (
        <div className={styles.columns}>
          <div className={page.stack}>
            <div className={styles.pair}>
              <section className={page.card} aria-labelledby="membro-temperatura">
                <div className={styles.cardHeadRow}>
                  <h2 id="membro-temperatura" className={page.sectionTitle}>Temperatura dos leads</h2>
                  <span className={page.cellSub}>{temperatureTotal} qualificados{metrics.temperature.unknown ? ` · ${metrics.temperature.unknown} sem temperatura` : ""}</span>
                </div>
                <Bar label={(Object.keys(TEMPERATURES) as Temperature[]).map((key) => `${metrics.temperature[key]} ${TEMPERATURES[key].label.toLocaleLowerCase("pt-BR")}`).join(", ")} parts={(Object.keys(TEMPERATURES) as Temperature[]).map((key) => ({ key, value: metrics.temperature[key], tone: TEMPERATURES[key].tone }))} />
                <dl className={styles.trio}>
                  {(Object.keys(TEMPERATURES) as Temperature[]).map((key) => (
                    <div key={key}><dt><span className={styles.dot} data-tone={TEMPERATURES[key].tone} aria-hidden="true" />{TEMPERATURES[key].label}</dt><dd>{metrics.temperature[key]}</dd><dd className={page.cellSub}>{temperatureTotal ? Math.round((metrics.temperature[key] / temperatureTotal) * 100) : 0}%</dd></div>
                  ))}
                </dl>
              </section>
              <section className={page.card} aria-labelledby="membro-ofertas">
                <div className={styles.cardHeadRow}>
                  <h2 id="membro-ofertas" className={page.sectionTitle}>Ofertas enviadas x aceitas</h2>
                  <span className={page.cellSub}>{offerRate === null ? "Sem respostas ainda" : `${offerRate}% de aceite`}</span>
                </div>
                <div className={styles.ringRow}>
                  <ProgressRing size="lg" done={offers.accepted} total={offers.total} label={`${offers.accepted} de ${offers.total} ofertas aceitas`} />
                  <p className={styles.ringText}>{offers.accepted} {offers.accepted === 1 ? "aceita" : "aceitas"} <span className={page.cellSub}>de {offers.total} {offers.total === 1 ? "enviada" : "enviadas"}</span></p>
                </div>
                <dl className={styles.trio}>
                  <div><dt>Recusadas</dt><dd>{offers.declined}</dd></div>
                  <div><dt>Expiradas</dt><dd>{offers.expired}</dd></div>
                  <div><dt>Pendentes</dt><dd>{offers.pending}</dd></div>
                </dl>
              </section>
            </div>
            <section className={page.card} aria-labelledby="membro-resultado">
              <div className={page.cardHead}>
                <h2 id="membro-resultado" className={page.sectionTitle}>Resultado comercial</h2>
              </div>
              <dl className={styles.quad}>
                <div><dt>Cotações criadas</dt><dd>{metrics.quotes.total}</dd><dd className={page.cellSub}>{metrics.quotes.sent} enviadas</dd></div>
                <div><dt>Vendas</dt><dd>{metrics.sales.total}</dd><dd className={page.cellSub}>{metrics.sales.cancelled} cancelada{metrics.sales.cancelled === 1 ? "" : "s"}</dd></div>
                <div><dt>Atividades</dt><dd>{metrics.interactions}</dd><dd className={page.cellSub}>interações registradas</dd></div>
                <div><dt>Tarefas concluídas</dt><dd>{metrics.tasks.completed}</dd><dd className={page.cellSub}>de {metrics.tasks.total} atribuídas</dd></div>
              </dl>
            </section>
            {listing ? (
              <section className={page.card} aria-labelledby="membro-listagem">
                <div className={styles.cardHeadRow}>
                  <h2 id="membro-listagem" className={page.sectionTitle}>Leads Listagem</h2>
                  <span className={page.cellSub}>Listas da supervisão</span>
                </div>
                <dl className={styles.quad}>
                  <div><dt>Recebeu</dt><dd>{listing.received}</dd><dd className={page.cellSub}>leads das listas</dd></div>
                  <div><dt>Mandou mensagem</dt><dd>{listing.messaged}</dd><dd className={page.cellSub}>{listing.received ? `${Math.round((listing.messaged / listing.received) * 100)}% dos recebidos` : "nenhum ainda"}</dd></div>
                  <div><dt>Responderam</dt><dd>{listing.replied}</dd><dd className={page.cellSub}>{listing.messaged ? `${Math.round((listing.replied / listing.messaged) * 100)}% dos chamados` : "nenhum ainda"}</dd></div>
                  <div><dt>Qualificados</dt><dd>{listing.qualified}</dd><dd className={page.cellSub}>{listing.replied ? `${Math.round((listing.qualified / listing.replied) * 100)}% dos que responderam` : "nenhum ainda"}</dd></div>
                </dl>
              </section>
            ) : null}
          </div>

          <aside className={page.stack}>
            {upcoming.length ? (
              <section className={page.card} aria-labelledby="membro-proximos">
                <div className={page.cardHead}><h2 id="membro-proximos" className={page.sectionTitle}>Próximos</h2></div>
                <UpcomingList items={upcoming} />
                {isBroker && dutyDays.length ? <button type="button" className={styles.more} onClick={() => setTab("plantoes")}>Ver plantões</button> : null}
              </section>
            ) : null}
            {hasData ? (
              <section className={page.card} aria-labelledby="membro-dados">
                <div className={page.cardHead}><h2 id="membro-dados" className={page.sectionTitle}>Dados</h2></div>
                <dl className={styles.facts1a1}>
                  {member.brokerCode ? <div><dt>Código</dt><dd className={page.numeric}>{member.brokerCode}</dd></div> : null}
                  {member.brokerLifecycleStatus ? <div><dt>Cadastro</dt><dd>{sentence(member.brokerLifecycleStatus.replace(/_/g, " "))}</dd></div> : null}
                </dl>
              </section>
            ) : null}
            {isBroker && bond ? (
              <section className={page.card} aria-labelledby="membro-vinculo">
                <div className={page.cardHead}><h2 id="membro-vinculo" className={page.sectionTitle}>Vínculo</h2></div>
                <BrokerBondControl userId={member.userId} initial={bond.value} ready={bond.ready} canEdit={bond.canEdit} />
              </section>
            ) : null}
            {isBroker && ranking ? (
              <section className={page.card} aria-labelledby="membro-ranking">
                <div className={styles.cardHeadRow}>
                  <h2 id="membro-ranking" className={page.sectionTitle}>Velocidade e ranking</h2>
                  <span className={page.cellSub}>Últimos {ranking.periodDays} dias</span>
                </div>
                <dl className={styles.trio}>
                  <div><dt>Tempo para aceitar</dt><dd>{formatDuration(ranking.stats?.medianAcceptSeconds ?? null)}</dd></div>
                  <div><dt>Ofertas x aceitas</dt><dd>{ranking.stats ? `${ranking.stats.accepted}/${ranking.stats.offered}` : "0/0"}</dd></div>
                  <div><dt>Taxa de aceite</dt><dd>{rankRate === null ? "Sem dado" : `${rankRate}%`}</dd></div>
                </dl>
                {ranking.ranks.length ? (
                  <ul className={styles.ranks}>
                    {ranking.ranks.map((rank) => (
                      <li key={rank.key}>
                        <span className={page.muted}>{RANK_LABEL[rank.key].replace(/^n[oa]s? /, "").replace(/^\w/, (letter) => letter.toUpperCase())}</span>
                        <span className={page.numeric} data-top={rank.position <= 3 ? "true" : undefined}>{rank.position}º de {rank.total}</span>
                      </li>
                    ))}
                  </ul>
                ) : <p className={page.muted}>Ainda sem ofertas suficientes para o ranking.</p>}
                <p className={ranking.withoutStep ? styles.warn : page.muted}>{ranking.withoutStep ? `${ranking.withoutStep} ${ranking.withoutStep === 1 ? "lead aceito está" : "leads aceitos estão"} sem etapa registrada.` : "Todos os leads aceitos têm etapa registrada."}</p>
              </section>
            ) : null}
            {isBroker ? <SupervisorHistoryCard current={supervisor ?? null} history={supervisorHistory ?? null} /> : null}
            <section className={page.card} aria-labelledby="membro-redistribuicoes">
              <div className={page.cardHead}>
                <h2 id="membro-redistribuicoes" className={page.sectionTitle}>Redistribuições</h2>
              </div>
              {recentRedistributions.length ? (
                <ul className={styles.events}>
                  {recentRedistributions.map((event) => (
                    <li key={event.id}>
                      <span className={styles.eventHead}><span className={styles.ellipsis}>{event.leadName}</span><span className={`${page.cellSub} ${page.numeric}`}>{longDate.format(new Date(event.createdAt))}</span></span>
                      <span className={page.cellSub}>{event.reason || event.action}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className={page.muted}>Não há redistribuições registradas dentro do escopo atual.</p>}
              <p className={styles.note}>{metrics.redistributions} no histórico, sendo <strong>{metrics.redistributionsWithoutFirstContact}</strong> antes do primeiro atendimento.</p>
            </section>
          </aside>
        </div>
      ) : null}

      {tab === "leads" ? <LeadsSection leads={splitListLeads ? companyLeads : recentLeads} limit={leadsLimit} now={at} /> : null}
      {tab === "listagens" ? <LeadsSection leads={listLeads} limit={leadsLimit} now={at} /> : null}
      {tab === "plantoes" && isBroker ? <DutySection days={dutyDays} now={at} /> : null}
      {tab === "feedbacks" && showFeedbacks ? (
        <section className={page.card} aria-labelledby="membro-feedbacks">
          <div className={page.cardHead}>
            <h2 id="membro-feedbacks" className={page.sectionTitle}>Feedbacks</h2>
          </div>
          <SupervisorNoteHistory notes={notes} />
        </section>
      ) : null}
      {scopeNote ? <p className={page.muted}>Você está vendo apenas dados e leads da sua unidade.</p> : null}
    </main>
  );
}
