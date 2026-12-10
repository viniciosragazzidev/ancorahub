"use client";

/**
 * Aba "Visão geral" do Painel (Lite), cópia 1:1 do artifact "Painel vivo" (29/11/2026,
 * https://claude.ai/artifact/Y1Dsbtb1KcMWUML7NjTWNm), que leva o artifact "Painel da gestão no estilo do corretor"
 * (27/11/2026) para a gramática dos cartões de energia: quatro cartões de número em 2x2, cada um com a sua cor, o
 * número com a unidade, o selo de variação e o gráfico com o ponto de agora; Plantões agora com o anel de confirmados
 * e WhatsApp dos corretores com a pílula ao vivo, lado a lado; Leads por fila com o "na IA" hachurado; Entradas por
 * hora em matriz de pontos. Dados reais do painel essencial (`EssentialDashboard`).
 */
import { useState } from "react";
import Link from "next/link";
import { ArrowDownToLine, CalendarCheck, Clock, DollarSign, Layers, Maximize2, MessageCircle, Star } from "@/components/icons";

import { LitePagination, useLitePages } from "@/components/lite/data/pagination";
import { LiteSidePanel } from "@/components/lite/data/side-panel";
import {
  AvatarStack, ChevronButton, ChevronLink, DotMatrixChart, HatchSwatch, IconTile, initialsOf, LiveChartSvg, LivePill, LiveStatCard,
  ProgressRing, vivoLegendClass, type ChartTick,
} from "@/components/lite/vivo";
import type { EssentialDashboard } from "@/features/dashboard/essential/essential-data";
import { compareNote, emptyPulse, PULSE_FIRST_HOUR } from "@/features/dashboard/essential/pulse-core";
import { DutyWhatsAppCard } from "@/features/whatsapp-equipe/components/duty-whatsapp-card";
import type { WhatsAppDoPlantao } from "@/features/whatsapp-equipe/plantao-hoje";

import { formatPerBroker, perBrokerAverage } from "@/features/lead-distribution/per-broker-average";
import styles from "./painel.module.css";
import { n, plural } from "./format";

const share = (part: number, total: number) => (total > 0 ? Math.round((part / total) * 100) : 0);

/** Uma frase por regra fixa: a fila com mais frios (40%+) ou a que concentra a entrada. */
export function operationInsight(data: EssentialDashboard): string | null {
  const rows = data.queues.rows.filter((row) => row.arrived >= 5);
  if (rows.length === 0) return null;
  const leader = [...rows].sort((a, b) => b.arrived - a.arrived)[0];
  const coldest = [...rows].sort((a, b) => b.cold / b.arrived - a.cold / a.arrived)[0];
  const coldRate = share(coldest.cold, coldest.arrived);
  if (coldRate >= 40) {
    return `${coldest.name} tem ${coldRate}% de leads frios. ${leader.name === coldest.name ? "É também a fila com mais entrada." : `${leader.name} segue com a maior entrada.`}`;
  }
  if (rows.length < 2) return null;
  return `${leader.name} concentra ${share(leader.arrived, data.queues.totals.arrived)}% dos leads que entraram.`;
}

const money = (value: number) => `R$ ${Math.round(value).toLocaleString("pt-BR")}`;
const pad = (hour: number) => String(hour).padStart(2, "0");

function hourNowInSaoPaulo(now: Date) {
  return Number(new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", hourCycle: "h23" }).format(now));
}

/** Rótulo do começo da janela no eixo: "19h" no dia, "24/10" nos períodos de dias. */
function windowStartTick(sinceIso: string, period: "today" | "7d" | "30d") {
  const since = new Date(sinceIso);
  if (Number.isNaN(since.getTime())) return "";
  if (period === "today") return `${pad(hourNowInSaoPaulo(since))}h`;
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" }).format(since);
}

/** Selo de variação na cor do cartão: "↑ 24%" ou "↓ 8%"; sem base de comparação, nada. */
function deltaBadge(current: number, previous: number | null) {
  if (previous === null || previous === 0) return null;
  const change = Math.round(((current - previous) / previous) * 100);
  if (change === 0) return "= 0%";
  return `${change > 0 ? "↑" : "↓"} ${Math.abs(change)}%`;
}

const perHour = (value: number) => `${value >= 10 ? Math.round(value) : value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}/h`;

type Duty = EssentialDashboard["duties"]["running"][number];

/** Plantão com o anel de confirmados (desenho do artifact, igual no computador e no celular). */
function DutyRow({ duty, href }: { duty: Duty; href?: string }) {
  return (
    <Link href={href ?? `/leads/distribuicao/plantao/${duty.scheduleId}`} className={styles.dutyVivo}>
      <ProgressRing done={duty.activeBrokers} total={duty.brokerCount} danger={duty.belowMinimum} label={`${duty.activeBrokers} de ${duty.brokerCount} corretores confirmados`} />
      <span className={styles.dutyVivoName}>
        <strong>{duty.name}</strong>
        <span className={styles.num} data-tone={duty.belowMinimum ? "danger" : undefined}>
          <span>{duty.startsAt} às {duty.endsAt}</span>
          <span> · </span>
          <span>{`${n(duty.activeBrokers)} de ${n(duty.brokerCount)} confirmados`}</span>
          {duty.belowMinimum ? <><span> · </span><span>abaixo do mínimo</span></> : null}
        </span>
      </span>
      <span className={styles.dutyFigures}>
        <span><strong className={styles.num}>{n(duty.available)}</strong><span>esperando</span></span>
        <span><strong className={styles.num}>{n(duty.distributed)}</strong><span>distribuídos</span></span>
        {/* Média de indicações por corretor confirmado hoje (30/11/2026). */}
        <span title="Leads distribuídos hoje divididos pelos corretores confirmados"><strong className={styles.num}>{formatPerBroker(perBrokerAverage(duty.distributed, duty.activeBrokers))}</strong><span>por corretor</span></span>
      </span>
    </Link>
  );
}

export function OperationView({ data, canOpenConversations = true, period = "today", current = true, now = new Date(), dutyWhatsApp = null, showQueues = true, teamDuty = null }: {
  data: EssentialDashboard;
  canOpenConversations?: boolean;
  /** Período do topo: muda a comparação ("sobre ontem", "a semana anterior"). */
  period?: "today" | "7d" | "30d";
  /** Falso no intervalo personalizado: sem a hora de agora nem comparação. */
  current?: boolean;
  now?: Date;
  /** Card "WhatsApp do plantão de hoje" (30/11/2026), logo abaixo dos números. */
  dutyWhatsApp?: WhatsAppDoPlantao | null;
  /** Supervisor (1/12/2026): sem "Leads por fila". */
  showQueues?: boolean;
  /**
   * Supervisor (1/12/2026): só os plantões com alguém da equipe, e os links vão para o Plantão da equipe (a página de
   * plantão e a escala são da gestão).
   */
  teamDuty?: { scheduleNames: readonly string[] } | null;
}) {
  const { totals, rows } = data.queues;
  const { whatsapp } = data;
  const duties = teamDuty ? { ...data.duties, running: data.duties.running.filter((duty) => teamDuty.scheduleNames.includes(duty.name)), next: null } : data.duties;
  const dutyHref = teamDuty ? "/equipe/plantao" : undefined;
  const pulse = data.pulse ?? emptyPulse();
  const { pageRows: whatsappPage, pagination: whatsappPagination } = useLitePages(whatsapp.brokers, 8);
  const topBrokers = [...whatsapp.brokers].sort((a, b) => b.active - a.active).slice(0, 4);
  const [brokersOpen, setBrokersOpen] = useState(false);
  const periodWord = period === "today" ? "ontem" : period === "7d" ? "a semana anterior" : "o mês anterior";
  const periodShort = !current ? "Intervalo" : period === "today" ? "Hoje" : period === "7d" ? "7 dias" : "30 dias";

  // Hora de agora: só hoje, sem intervalo personalizado.
  const nowHour = current && period === "today" ? hourNowInSaoPaulo(now) : -1;
  const nowHourIndex = nowHour >= 0 ? Math.max(0, Math.min(pulse.hours.length - 1, nowHour - PULSE_FIRST_HOUR)) : -1;
  const hourTotals = pulse.hours.map((hour) => hour.whatsapp + hour.form);
  const peak = [...pulse.hours].sort((a, b) => b.whatsapp + b.form - (a.whatsapp + a.form))[0];
  const hasPeak = Boolean(peak && peak.whatsapp + peak.form > 0);
  const hoursLabel = `Entradas por hora, das 06h às 19h${hasPeak ? `; o pico foi às ${pad(peak!.hour)}h` : ""}`;

  // Eixo das séries da janela (12 faixas): do começo da janela até agora (ou até o fim do intervalo).
  const bucketTicks: ChartTick[] = [
    { index: 0, label: windowStartTick(data.queues.since, period) },
    { index: 11, label: current ? "agora" : "fim" },
  ];
  const hourTicks: ChartTick[] = [0, 3, 6, 9, 13].map((index) => ({ index, label: pad(PULSE_FIRST_HOUR + index) }));
  // Entraram hoje: por hora, com o ponto de agora e a projeção no ritmo do dia. Nos outros períodos, a janela.
  const arrivedByHour = nowHourIndex >= 0;
  const arrivedSeries = arrivedByHour ? hourTotals : pulse.arrived;
  const arrivedSeen = arrivedByHour ? hourTotals.slice(0, nowHourIndex + 1) : pulse.arrived;
  const arrivedAvg = arrivedSeen.length ? arrivedSeen.reduce((sum, value) => sum + value, 0) / arrivedSeen.length : 0;

  const kpis = [
    {
      key: "arrived", tone: "blue" as const, icon: <ArrowDownToLine />, label: "Entraram", unit: totals.arrived === 1 ? "lead" : "leads",
      meta: `${periodShort} · ${arrivedByHour ? "por hora" : "leads"}`, href: "/leads",
      value: n(totals.arrived),
      delta: current ? deltaBadge(totals.arrived, pulse.previousArrived) : null,
      note: (current ? compareNote(totals.arrived, pulse.previousArrived, periodWord) : null) ?? data.queues.label,
      chart: <LiveChartSvg values={arrivedSeries} nowIndex={arrivedByHour ? nowHourIndex : null} project={arrivedByHour} avgLabel={arrivedByHour ? `média ${perHour(arrivedAvg)}` : "média"} ticks={arrivedByHour ? hourTicks : bucketTicks} label={arrivedByHour ? `Entraram por hora; ${hasPeak ? `pico às ${pad(peak!.hour)}h` : "sem pico"}; linha pontilhada no ritmo de hoje até 19h` : "Entraram ao longo do período"} />,
    },
    {
      key: "qualified", tone: "violet" as const, icon: <Star />, label: "Qualificados", unit: totals.qualified === 1 ? "lead" : "leads",
      meta: `${periodShort} · leads`, href: "/leads",
      value: n(totals.qualified),
      delta: totals.arrived ? `${share(totals.qualified, totals.arrived)}%` : null,
      note: `${share(totals.qualified, totals.arrived)}% dos que entraram`,
      chart: <LiveChartSvg values={pulse.qualified} avgLabel="média" ticks={bucketTicks} label="Qualificados ao longo do período" />,
    },
    {
      key: "distributed", tone: "teal" as const, icon: <Maximize2 />, label: "Distribuídos", unit: pulse.distributedTotal === 1 ? "lead" : "leads",
      meta: `${periodShort} · leads`, href: teamDuty ? "/leads" : "/leads/distribuicao",
      value: n(pulse.distributedTotal),
      delta: null,
      note: pulse.avgAssignMinutes === null ? "Nenhum distribuído no período" : `Tempo médio até o corretor: ${n(pulse.avgAssignMinutes)} min`,
      chart: <LiveChartSvg values={pulse.distributed} avgLabel="média" ticks={bucketTicks} label="Distribuídos ao longo do período" />,
    },
    {
      key: "sales", tone: "amber" as const, icon: <DollarSign />, label: "Vendas", unit: pulse.salesTotal === 1 ? "venda" : "vendas",
      meta: `${periodShort} · vendas`, href: "/vendas",
      value: n(pulse.salesTotal),
      delta: null,
      note: pulse.salesTotal ? `${money(pulse.salesValue)} vendidos` : "Nenhuma venda no período",
      chart: <LiveChartSvg values={pulse.sales} avgLabel="média" ticks={bucketTicks} label="Vendas ao longo do período" />,
    },
  ];

  // WhatsApp desconectado (01/12/2026): quem caiu e desde quando, e o que isso faz com os números.
  const disconnected = whatsapp.disconnected ?? [];
  const sinceLabel = (iso: string | null) => {
    if (!iso) return "nunca conectou";
    const at = new Date(iso);
    const day = (date: Date) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" }).format(date);
    const time = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }).format(at);
    return day(at) === day(now) ? `desde ${time}` : `desde ${day(at)}`;
  };
  const disconnectedNames = disconnected.slice(0, 3).map((broker) => `${broker.name} (${sinceLabel(broker.since)})`);
  const disconnectedText = disconnected.length
    ? `${disconnectedNames.join(", ")}${disconnected.length > 3 ? ` e mais ${n(disconnected.length - 3)}` : ""}. Enquanto estiverem assim, as conversas deles pelo celular não chegam ao CRM e os números deles podem estar desatualizados.`
    : "";
  const disconnectedRow = (broker: (typeof disconnected)[number]) => (
    <Link href={`/equipe/${encodeURIComponent(broker.id)}`} className={styles.rowlink} title={`Ver o perfil de ${broker.name}`}>
      <span className={styles.initials} aria-hidden="true">{initialsOf(broker.name)}</span>
      <span className={styles.brokerName}>{broker.name}</span>
      <span className={styles.brokerCount}>{sinceLabel(broker.since)}</span>
    </Link>
  );

  const brokerRow = (broker: (typeof whatsapp.brokers)[number]) => {
    const body = (
      <>
        <span className={styles.initials} aria-hidden="true">{initialsOf(broker.name)}</span>
        <span className={styles.brokerName}>{broker.name}</span>
        <span className={`${styles.brokerCount} ${styles.num}`}>{n(broker.active)}</span>
      </>
    );
    return canOpenConversations
      ? <Link href={`/conversas?tab=leads&brokerId=${encodeURIComponent(broker.id)}`} className={styles.rowlink} title={`Ver conversas de ${broker.name}`}>{body}</Link>
      : <span className={styles.rowlink}>{body}</span>;
  };

  const emptyDuties = (
    <p className={styles.empty}>
      {teamDuty ? "Ninguém da equipe está de plantão agora." : "Nenhum plantão ativo."}{duties.next ? ` Próximo: ${duties.next.name}, ${duties.next.dutyDate.slice(8, 10)}/${duties.next.dutyDate.slice(5, 7)} às ${duties.next.startsAt}.` : ""}
    </p>
  );

  const dutiesSection = (id: string, delay: string) => (
    <section className={`${styles.card} ${styles.section} ${styles.in}`} aria-labelledby={id} style={{ animationDelay: delay }}>
      <div className={styles.vivoHead}>
        <IconTile tone="blue"><CalendarCheck /></IconTile>
        <h2 id={id}>Plantões agora</h2>
        <ChevronLink href={dutyHref ?? "/leads/distribuicao?view=plantao"}>{teamDuty ? "Plantão da equipe" : "Ver escala"}</ChevronLink>
      </div>
      {duties.running.length ? (
        <div className={styles.duties}>
          {duties.running.map((duty) => <DutyRow key={duty.scheduleId} duty={duty} href={dutyHref} />)}
        </div>
      ) : emptyDuties}
    </section>
  );

  const whatsappSection = (id: string, delay: string, phone: boolean) => (
    <section className={`${styles.card} ${styles.section} ${styles.in}`} aria-labelledby={id} style={{ animationDelay: delay }}>
      <div className={styles.vivoHead}>
        <IconTile tone="blue"><MessageCircle /></IconTile>
        <h2 id={id}>WhatsApp dos corretores</h2>
        {whatsapp.connected > 0 ? <LivePill /> : null}
      </div>
      {whatsapp.total ? (
        <div className={styles.waConnected}>
          {topBrokers.length ? <AvatarStack names={topBrokers.map((broker) => broker.name)} /> : null}
          <span className={styles.num}>{phone ? `${n(whatsapp.connected)} de ${n(whatsapp.total)} corretores com WhatsApp conectado` : `${n(whatsapp.connected)} de ${n(whatsapp.total)} conectados`}</span>
        </div>
      ) : null}
      {disconnected.length ? (
        <div className={styles.waAlert} role="status">
          <span className={styles.tag} data-tone="warning">{disconnected.length === 1 ? "1 corretor desconectado" : `${n(disconnected.length)} corretores desconectados`}</span>
          <p>{disconnectedText}</p>
        </div>
      ) : null}
      <div className={styles.waFigures}>
        <div><strong className={styles.num}>{n(whatsapp.received)}</strong><span>recebidas</span></div>
        <div><strong className={styles.num}>{whatsapp.responseRate}%</strong><span>respondidas</span></div>
        <div><strong className={styles.num}>{n(whatsapp.active)}</strong><span>em atendimento</span></div>
      </div>
      {topBrokers.length ? (
        <ul className={styles.brokers} aria-label={phone ? "Corretores com mais atendimentos, no celular" : "Corretores com mais atendimentos"}>
          {topBrokers.map((broker) => <li key={broker.id}>{brokerRow(broker)}</li>)}
        </ul>
      ) : (
        <p className={styles.empty}>{whatsapp.total ? "Nenhum corretor conectado agora. Sem WhatsApp conectado, as conversas não chegam ao CRM e estes números ficam parados." : "Nenhum corretor com WhatsApp pessoal."}</p>
      )}
      {whatsapp.brokers.length > topBrokers.length || disconnected.length ? (
        <ChevronButton className={styles.moreLink} onClick={() => setBrokersOpen(true)} aria-haspopup="dialog">
          Ver todos os corretores ({n(whatsapp.total)})
        </ChevronButton>
      ) : null}
    </section>
  );

  /** Barra de temperatura sobre os que entraram: o resto (ainda com a IA) fica hachurado. */
  const tempBar = (row: { arrived: number; hot: number; warm: number; cold: number; inQualification: number }, index: number, label: string) => {
    const seg = (part: number, color: string, delay: number) => ({ width: `${share(part, row.arrived)}%`, background: color, animationDelay: `${delay}ms` });
    return (
      <span role="img" className={styles.tempBar} aria-label={label}>
        <span className={styles.segFill} style={seg(row.hot, "var(--p-hot)", 300 + index * 40)} />
        <span className={styles.segFill} style={seg(row.warm, "var(--p-warm)", 340 + index * 40)} />
        <span className={styles.segFill} style={seg(row.cold, "var(--p-cold)", 380 + index * 40)} />
      </span>
    );
  };
  const tempText = (row: { hot: number; warm: number; cold: number }) => `${plural(row.hot, "quente", "quentes")}, ${plural(row.warm, "morno", "mornos")}, ${plural(row.cold, "frio", "frios")}`;
  const legend = (
    <span className={vivoLegendClass}>
      <span><i style={{ background: "var(--p-hot)" }} aria-hidden="true" />Quentes</span>
      <span><i style={{ background: "var(--p-warm)" }} aria-hidden="true" />Mornos</span>
      <span><i style={{ background: "var(--p-cold)" }} aria-hidden="true" />Frios</span>
      <span><HatchSwatch />Na IA</span>
    </span>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      <section aria-label="Números do período" className={styles.lscGrid}>
        {kpis.map((kpi, index) => (
          <LiveStatCard
            key={kpi.key}
            tone={kpi.tone}
            icon={kpi.icon}
            label={kpi.label}
            meta={kpi.meta}
            metaHref={kpi.href}
            value={kpi.value}
            unit={kpi.unit}
            delta={kpi.delta}
            note={kpi.note}
            chart={kpi.chart}
            className={styles.in}
            style={{ animationDelay: `${160 + index * 40}ms` }}
          />
        ))}
      </section>

      {dutyWhatsApp ? <DutyWhatsAppCard data={dutyWhatsApp} className={styles.in} style={{ animationDelay: "240ms" }} /> : null}

      <div className={styles.mobileOnly}>
        {dutiesSection("m-plantoes", "260ms")}

        {showQueues ? <section className={`${styles.card} ${styles.section} ${styles.in}`} aria-labelledby="m-filas" style={{ animationDelay: "300ms" }}>
          <div className={styles.vivoHead} style={{ marginBottom: 4 }}>
            <IconTile tone="orange"><Layers /></IconTile>
            <h2 id="m-filas">Leads por fila</h2>
          </div>
          <p className={styles.note} style={{ marginBottom: 8 }}>Quentes, mornos e frios de quem entrou {data.queues.label}</p>
          <ul className={styles.queueList}>
            {rows.map((row, index) => (
              <li key={row.id ?? row.name}>
                <span className={styles.queueHead}>
                  <span className={styles.cellName} style={{ flex: 1, minWidth: 0 }}>{row.name}</span>
                  <span className={`${styles.cell} ${styles.num}`}>{n(row.arrived)}</span>
                  <span className={styles.note}>entraram</span>
                </span>
                {tempBar(row, index, `${tempText(row)}${row.inQualification ? `, ${n(row.inQualification)} na IA` : ""}`)}
                <span className={`${styles.note} ${styles.num}`}>{tempText(row)}{row.inQualification ? `, ${n(row.inQualification)} na IA` : ""}</span>
              </li>
            ))}
            {rows.length === 0 ? <li><span className={styles.note}>Nenhum lead entrou no período.</span></li> : null}
          </ul>
        </section> : null}

        {whatsappSection("m-whats", "340ms", true)}
      </div>

      <div className={`${styles.twocol} ${styles.desktopOnly}`}>
        {dutiesSection("plantoes", "220ms")}
        {whatsappSection("whats", "260ms", false)}
      </div>

      {showQueues ? <section className={`${styles.card} ${styles.tableCard} ${styles.in} ${styles.desktopOnly}`} aria-labelledby="filas" style={{ animationDelay: "300ms" }}>
        <div className={styles.vivoHead}>
          <IconTile tone="orange"><Layers /></IconTile>
          <h2 id="filas">Leads por fila</h2>
          {legend}
        </div>
        <div className={styles.scrollX}>
          <div role="table" aria-label="Leads por fila">
            <div className={`${styles.trow} ${styles.th}`} role="row">
              <span role="columnheader">Fila</span>
              <span role="columnheader" className={styles.r}>Entraram</span>
              <span role="columnheader" className={styles.r}>Qualificados</span>
              <span role="columnheader" className={styles.r}>Frios</span>
              <span role="columnheader" className={styles.r}>Na IA</span>
              <span role="columnheader">Temperatura</span>
            </div>
            {rows.map((row, index) => (
              <div key={row.id ?? row.name} className={styles.trow} role="row">
                <span role="cell" className={styles.cellName}>
                  {row.id ? <Link href={`/leads?fila=${encodeURIComponent(row.id)}`} style={{ color: "inherit", textDecoration: "none" }}>{row.name}</Link> : row.name}
                </span>
                <span role="cell" className={`${styles.cell} ${styles.num} ${styles.r}`}>{n(row.arrived)}</span>
                <span role="cell" className={`${styles.cell} ${styles.num} ${styles.r}`}>{n(row.qualified)}</span>
                <span role="cell" className={`${styles.cell} ${styles.num} ${styles.r}`}>{n(row.cold)}</span>
                <span role="cell" className={`${styles.cellMuted} ${styles.num} ${styles.r}`}>{n(row.inQualification)}</span>
                <span role="cell">{tempBar(row, index, tempText(row))}</span>
              </div>
            ))}
            {rows.length === 0 ? (
              <div className={styles.trow} role="row"><span role="cell" className={styles.cellMuted}>Nenhum lead entrou no período.</span></div>
            ) : null}
            <div className={`${styles.trow} ${styles.totalRow}`} role="row">
              <span role="cell" className={styles.cellName}>Total</span>
              <span role="cell" className={`${styles.cell} ${styles.num} ${styles.r}`}>{n(totals.arrived)}</span>
              <span role="cell" className={`${styles.cell} ${styles.num} ${styles.r}`}>{n(totals.qualified)}</span>
              <span role="cell" className={`${styles.cell} ${styles.num} ${styles.r}`}>{n(totals.cold)}</span>
              <span role="cell" className={`${styles.cell} ${styles.num} ${styles.r}`}>{n(totals.inQualification)}</span>
              <span role="cell" />
            </div>
          </div>
        </div>
      </section> : null}

      <section className={`${styles.card} ${styles.section} ${styles.in} ${styles.desktopOnly}`} aria-labelledby="horas" style={{ animationDelay: "340ms" }}>
        <div className={styles.vivoHead}>
          <IconTile tone="blue"><Clock /></IconTile>
          <h2 id="horas">Entradas por hora</h2>
          <span className={vivoLegendClass}>
            <span><i style={{ background: "var(--cat-blue)", opacity: 0.55, borderRadius: 2 }} aria-hidden="true" />WhatsApp</span>
            <span><i style={{ background: "var(--cat-blue-ink)", borderRadius: 2 }} aria-hidden="true" />Formulário</span>
            {nowHourIndex >= 0 && nowHourIndex < pulse.hours.length - 1 ? <span><HatchSwatch />Ainda não chegou</span> : null}
          </span>
        </div>
        <DotMatrixChart
          tone="blue"
          columns={pulse.hours.map((hour) => ({ label: `${pad(hour.hour)}h`, primary: hour.form, secondary: hour.whatsapp }))}
          nowIndex={nowHourIndex}
          peakLabel={(total) => `Pico · ${n(total)}`}
          label={hoursLabel}
        />
      </section>

      <LiteSidePanel open={brokersOpen} onOpenChange={setBrokersOpen} title="WhatsApp dos corretores" description={`${n(whatsapp.connected)} de ${n(whatsapp.total)} conectados. Conectados por atendimentos ativos; depois, quem está desconectado.`}>
        <div className={styles.gx} style={{ background: "transparent", minHeight: 0 }}>
          {whatsappPage.length ? (
            <ul className={styles.brokers}>
              {whatsappPage.map((broker) => <li key={broker.id}>{brokerRow(broker)}</li>)}
            </ul>
          ) : null}
          <LitePagination {...whatsappPagination} label="Páginas dos corretores no WhatsApp" />
          {disconnected.length ? (
            <>
              <p className={styles.waGroup}>Desconectados ({n(disconnected.length)}): números podem estar desatualizados</p>
              <ul className={styles.brokers}>
                {disconnected.map((broker) => <li key={broker.id}>{disconnectedRow(broker)}</li>)}
              </ul>
            </>
          ) : null}
        </div>
      </LiteSidePanel>
    </div>
  );
}
