"use client";

/**
 * Marketing › Desempenho no Lite (02/12/2026): cópia 1:1 do artifact "Crescimento: Marketing", pranchetas Desempenho
 * (por campanha e por fila), gavetas da campanha e da fila, celular e estados
 * (https://claude.ai/artifact/EKhY447Af9EH6QLchWy7mv).
 *
 * Período, conta e fila vivem na URL (o servidor recalcula); busca, ordem e aba ficam no cliente. O investimento vem da
 * Meta pela sincronização de hora em hora; leads e vendas são do CRM em tempo real.
 */
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState, useSyncExternalStore, useTransition, type ReactNode } from "react";

import { PlSheet } from "@/app/(dashboard)/leads/distribuicao/plantao/_components/plantoes-1a1-kit";
import { triggerManualMetaSync } from "@/features/meta-ads/actions";
import type { PerfBroker, PerfCampaign, PerfQueue, PerfTotals } from "@/features/meta-ads/performance/aggregate";
import { shortDay, type PeriodKey } from "@/features/meta-ads/performance/period";
import type { PerformancePage } from "@/features/meta-ads/performance/performance-service";
import { cn } from "@/lib/utils";

import s from "./desempenho-1a1.module.css";

export type DesempenhoPeriod = { key: PeriodKey; from: string; to: string; days: number };
type View = "c" | "f";
type SortKey = "leads" | "spend" | "cpl" | "sales" | "conversion" | "revenue";

const CC = "minmax(200px,2fr) 96px 60px 84px 84px 92px 56px 76px 92px 92px";
// Onze colunas: nome mais estreito e espaço de 8px para caber no cartão de 1072px sem rolar.
const FC = "minmax(140px,2fr) 80px 96px 60px 84px 96px 92px 56px 76px 68px 92px";
const STALE_MS = 6 * 3_600_000;
const MOBILE_ROWS = 4;

const count = new Intl.NumberFormat("pt-BR");
const brl0 = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const brl2 = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = (value: number) => brl0.format(Math.round(value)).replace(/ /g, " ");
const money2 = (value: number) => brl2.format(value).replace(/ /g, " ");
const pct = (ratio: number, digits = 1) => `${(ratio * 100).toFixed(digits).replace(".", ",")}%`;
const minutes = (value: number | null) => (value === null ? null : value >= 120 ? `${Math.round(value / 60)} h` : `${value} min`);

/** Celular (prancheta Desempenho: celular): textos mais curtos, como no artifact. */
const MOBILE_QUERY = "(max-width: 767px)";
function useIsMobile() {
  return useSyncExternalStore(
    (onChange) => { const media = window.matchMedia(MOBILE_QUERY); media.addEventListener("change", onChange); return () => media.removeEventListener("change", onChange); },
    () => window.matchMedia(MOBILE_QUERY).matches,
    () => false,
  );
}

function Icon({ d }: { d: ReactNode }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>;
}
const CAL = <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></>;
const DOWN = <path d="m6 9 6 6 6-6" />;
const DL = <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />;
const SEARCH = <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>;

const NoData = () => <span className={s.mute}>Sem dado</span>;
const cash = (value: number | null) => (value === null ? <NoData /> : money(value));
const cash2 = (value: number | null) => (value === null ? <NoData /> : money2(value));
const reply = (value: number | null, fallback = "Sem dado") => minutes(value) ?? <span className={s.mute}>{fallback}</span>;

function ago(iso: string, now: number) {
  const diff = Math.max(0, now - new Date(iso).getTime());
  const min = Math.round(diff / 60_000);
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  const hours = Math.round(min / 60);
  if (hours < 24) return `há ${hours} h`;
  const days = Math.round(hours / 24);
  return days === 1 ? "há 1 dia" : `há ${days} dias`;
}

function whenLabel(iso: string) {
  const date = new Date(iso);
  const time = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }).format(date);
  const day = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "numeric", month: "short" }).format(date).replace(".", "");
  return `${day} às ${time}`;
}

/** Barras do gráfico: 20 unidades por dia, como no artifact (viewBox 600 de largura para 30 dias). */
function Bars({ values, height, className, label }: { values: number[]; height: number; className: string; label: string }) {
  const max = Math.max(1, ...values);
  const step = 600 / Math.max(1, values.length);
  const width = Math.max(2, step * 0.7);
  return (
    <svg className={className} viewBox={`0 0 600 ${height}`} preserveAspectRatio="none" role="img" aria-label={label}>
      {values.map((value, index) => {
        const h = value > 0 ? Math.max(2, (value / max) * height) : 0;
        return <rect key={index} x={index * step + (step - width) / 2} y={height - h} width={width} height={h} rx={3} />;
      })}
    </svg>
  );
}

function axisLabels(days: string[], slots: number) {
  if (days.length <= 1) return days.map(shortDay);
  const n = Math.min(slots, days.length);
  return Array.from({ length: n }, (_, i) => shortDay(days[Math.round((i * (days.length - 1)) / (n - 1))]!));
}

function Select({ label, value, options, onChange, allLabel }: { label: string; value: string; options: Array<{ id: string; name: string }>; onChange: (value: string) => void; allLabel: string }) {
  return (
    <span className={s.selectWrap}>
      <select className={s.select} aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{allLabel}</option>
        {options.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
      </select>
      <Icon d={DOWN} />
    </span>
  );
}

function List<T>({ cols, header, rows, cells }: { cols: string; header: string[]; rows: T[]; cells: (row: T) => [ReactNode, ...ReactNode[]] }) {
  return (
    <>
      <div className={cn(s.li, s.lh)} style={{ gridTemplateColumns: cols }}>
        {header.map((h, i) => <span key={h} className={i ? s.r : undefined}>{h}</span>)}
      </div>
      {rows.map((row, index) => {
        const [first, ...rest] = cells(row);
        return (
          <div key={index} className={s.li} style={{ gridTemplateColumns: cols }}>
            <span style={{ minWidth: 0 }}>{first}</span>
            {rest.map((cell, i) => <span key={i} className={s.r}>{cell}</span>)}
          </div>
        );
      })}
    </>
  );
}

const nameSub = (name: string, sub: string | null) => <><span className={s.t1}>{name}</span>{sub ? <span className={s.sub}>{sub}</span> : null}</>;

export function Desempenho1a1({ data, period, accountId, queueId, now }: {
  data: PerformancePage;
  period: DesempenhoPeriod;
  accountId: string;
  queueId: string;
  now: number;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [view, setView] = useState<View>("c");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<SortKey>("leads");
  const [showAll, setShowAll] = useState(false);
  const [datesOpen, setDatesOpen] = useState(false);
  const [from, setFrom] = useState(period.from);
  const [to, setTo] = useState(period.to);
  const [openCampaign, setOpenCampaign] = useState<PerfCampaign | null>(null);
  const [openQueue, setOpenQueue] = useState<PerfQueue | null>(null);
  const [syncState, setSyncState] = useState<"idle" | "sending" | "failed">("idle");
  const mobile = useIsMobile();

  const go = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params?.toString() ?? "");
    for (const [key, value] of Object.entries(patch)) {
      if (value) next.set(key, value); else next.delete(key);
    }
    const query = next.toString();
    startTransition(() => router.push(query ? `${pathname}?${query}` : pathname, { scroll: false }));
  };
  const setPeriod = (key: Exclude<PeriodKey, "datas">) => go({ periodo: key === "30d" ? null : key, de: null, ate: null });

  const { totals, previous, funnel } = data;
  const n = period.days;
  const before = n === 1 ? "o dia anterior" : `os ${n} dias antes`;
  const beforeShort = n === 1 ? "ontem" : `os ${n} dias antes`;
  const periodName = period.key === "hoje" ? "Hoje" : period.key === "7d" ? "Últimos 7 dias" : period.key === "30d" ? "Últimos 30 dias" : period.key === "mes" ? "Este mês" : "Datas escolhidas";
  const range = period.from === period.to ? shortDay(period.from) : `${shortDay(period.from)} a ${shortDay(period.to)}`;
  const queueCount = data.queues.length;
  const summary = `${periodName}${mobile ? "" : ` · ${range}`} · ${count.format(data.campaigns.length)} ${data.campaigns.length === 1 ? "campanha" : "campanhas"} · ${count.format(queueCount)} ${queueCount === 1 ? "fila" : "filas"}`;
  const stale = data.spendUpdatedAt ? now - new Date(data.spendUpdatedAt).getTime() > STALE_MS : false;

  const leadsDiff = previous.leads > 0 ? (totals.leads - previous.leads) / previous.leads : null;
  const leadsDetail = leadsDiff === null
    ? `nenhum lead em ${before}`
    : Math.round(leadsDiff * 100) === 0 ? (mobile ? "igual" : `igual a ${before}`) : `${Math.abs(Math.round(leadsDiff * 100))}% a ${leadsDiff > 0 ? "mais" : "menos"}${mobile ? "" : ` que ${before}`}`;
  const avgDay = funnel.leads / Math.max(1, n);
  const peak = data.daily.reduce((best, value, index) => (value > best.value ? { value, index } : best), { value: 0, index: 0 });

  // Tabela: busca e ordem no cliente.
  const term = search.trim().toLocaleLowerCase("pt-BR");
  const sortValue = (row: PerfTotals) => {
    const value = sort === "cpl" ? row.cpl : sort === "spend" ? row.spend : sort === "sales" ? row.sales : sort === "conversion" ? row.conversion : sort === "revenue" ? row.revenue : row.leads;
    return value ?? -1;
  };
  const campaigns = useMemo(() => data.campaigns
    .filter((row) => !term || `${row.name} ${row.queueNames.join(" ")} ${row.accountName ?? ""}`.toLocaleLowerCase("pt-BR").includes(term))
    .sort((a, b) => sortValue(b) - sortValue(a) || b.leads - a.leads),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [data.campaigns, term, sort]);
  const queues = useMemo(() => data.queues
    .filter((row) => !term || `${row.name} ${row.campaigns.map((c) => c.name).join(" ")}`.toLocaleLowerCase("pt-BR").includes(term))
    .sort((a, b) => sortValue(b) - sortValue(a) || b.leads - a.leads),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [data.queues, term, sort]);
  // Por campanha (02/12/2026, pedido do diretor): o nome da fila de entrada e, embaixo, as campanhas que a alimentam.
  const groups = useMemo(() => data.queues
    .map((queue) => {
      const queueHit = !term || queue.name.toLocaleLowerCase("pt-BR").includes(term);
      const list = queue.campaigns
        .filter((row) => queueHit || `${row.name} ${row.accountName ?? ""}`.toLocaleLowerCase("pt-BR").includes(term))
        .sort((a, b) => sortValue(b) - sortValue(a) || b.leads - a.leads);
      return { queue, campaigns: list };
    })
    .filter((group) => group.campaigns.length > 0)
    .sort((a, b) => (a.queue.id === null ? 1 : 0) - (b.queue.id === null ? 1 : 0) || sortValue(b.queue) - sortValue(a.queue) || b.queue.leads - a.queue.leads),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [data.queues, term, sort]);
  const campaignById = useMemo(() => new Map(data.campaigns.map((row) => [row.id, row])), [data.campaigns]);
  const openCampaignId = (id: string) => { const row = campaignById.get(id); if (row) setOpenCampaign(row); };
  const brokerTotal = data.queues.reduce((sum, row) => sum + row.brokerCount, 0);
  const waitingTotal = data.queues.reduce((sum, row) => sum + row.waitingNow, 0);

  const head = (label: string, key: SortKey | null) => key
    ? <span className={s.r}><button type="button" className={cn(s.sortBtn, sort === key && s.sortOn)} onClick={() => setSort(key)} aria-pressed={sort === key}>{label}{sort === key ? " ↓" : ""}</button></span>
    : <span className={s.r}>{label}</span>;

  const exportCsv = () => {
    const esc = (value: string | number | null) => {
      const text = value === null ? "" : String(value);
      return /[;"\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const num = (value: number | null, digits = 2) => (value === null ? null : value.toFixed(digits).replace(".", ","));
    const lines = view === "c"
      ? [["Campanha", "Fila de entrada", "Conta", "Investimento", "Leads", "Custo por lead", "1ª resposta (min)", "Qualificados", "Vendas", "Conversão (%)", "Custo por venda", "Receita"],
        ...groups.flatMap(({ queue, campaigns: list }) => list.map((row) => [row.name, queue.name, row.accountName, num(row.spend), row.leads, num(row.cpl), row.firstResponseMin, row.qualified, row.sales, num(row.conversion * 100, 1), num(row.costPerSale), num(row.revenue)]))]
      : [["Fila", "Campanhas", "Corretores", "Investimento", "Leads", "1ª resposta (min)", "Sem resposta agora", "Qualificados", "Vendas", "Conversão (%)", "Perdidos", "Receita"],
        ...queues.map((row) => [row.name, row.campaigns.map((c) => c.name).join(", "), row.brokerCount, num(row.spend), row.leads, row.firstResponseMin, row.waitingNow, row.qualified, row.sales, num(row.conversion * 100, 1), row.lost, num(row.revenue)])];
    const blob = new Blob([`﻿${lines.map((line) => line.map(esc).join(";")).join("\n")}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `desempenho-${view === "c" ? "campanhas" : "filas"}-${period.from}-a-${period.to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const retrySync = async () => {
    setSyncState("sending");
    const result = await triggerManualMetaSync().catch(() => ({ success: false }));
    if (!result.success) { setSyncState("failed"); return; }
    setSyncState("idle");
    router.refresh();
  };

  const periodSeg = (
    <div className={s.seg} role="group" aria-label="Período">
      {([["hoje", "Hoje"], ["7d", "7 dias"], ["30d", "30 dias"], ["mes", "Mês"]] as const).map(([key, label]) => (
        <button key={key} type="button" className={s.sg} aria-pressed={period.key === key} onClick={() => setPeriod(key)}>{label}</button>
      ))}
      <span className={s.datePop}>
        <button type="button" className={s.sg} aria-label="Escolher datas" aria-expanded={datesOpen || period.key === "datas"} onClick={() => setDatesOpen((open) => !open)}><Icon d={CAL} /></button>
        {datesOpen ? (
          <div className={cn("arc-venancor", s.dateBox)} role="dialog" aria-label="Escolher datas">
            <label className={s.dateField}>De<input className={s.dateInput} type="date" value={from} max={to} onChange={(event) => setFrom(event.target.value)} /></label>
            <label className={s.dateField}>Até<input className={s.dateInput} type="date" value={to} min={from} onChange={(event) => setTo(event.target.value)} /></label>
            <button type="button" className={cn(s.pill, s.primary)} disabled={!from || !to} onClick={() => { setDatesOpen(false); go({ periodo: "datas", de: from, ate: to }); }}>Ver o período</button>
          </div>
        ) : null}
      </span>
    </div>
  );

  const header = (
    <div className={s.head}>
      <div>
        <h1 className={s.h1}>Desempenho</h1>
        <p className={s.sum}>{summary}</p>
        {data.connected ? (
          <p className={s.sync} aria-live="polite">
            <span className={cn(s.dot, data.spendUpdatedAt && !stale ? s.good : s.warn)} />
            <span>{data.spendUpdatedAt
              ? (mobile ? `Investimento atualizado ${ago(data.spendUpdatedAt, now)}` : `Investimento da Meta atualizado ${ago(data.spendUpdatedAt, now)} · leads e vendas em tempo real`)
              : (mobile ? "Investimento ainda não chegou" : "O investimento da Meta ainda não chegou · leads e vendas em tempo real")}</span>
          </p>
        ) : null}
      </div>
      <div className={s.acts}>
        {periodSeg}
        <Select label="Conta de anúncios" allLabel={mobile ? "Contas" : "Todas as contas"} value={accountId} options={data.accounts} onChange={(value) => go({ conta: value || null })} />
        <Select label="Fila" allLabel={mobile ? "Filas" : "Todas as filas"} value={queueId} options={data.queueOptions} onChange={(value) => go({ fila: value || null })} />
      </div>
    </div>
  );

  if (!data.connected) {
    return (
      <main className={cn("arc-venancor", s.gx, s.main)} data-skin="diretor">
        {header}
        <section className={cn(s.card, s.empty)} aria-label="Meta sem conexão">
          <h2>Conecte a Meta para ver as campanhas</h2>
          <p>Sem a conexão não chegam as campanhas nem o investimento. Os leads de formulário e de link continuam em Leads.</p>
          <Link className={cn(s.pill, s.primary)} href="/integrations/meta">Conectar a Meta</Link>
        </section>
      </main>
    );
  }

  const periodWord = period.key === "hoje" ? "hoje" : period.key === "mes" ? "este mês" : period.key === "datas" ? "nessas datas" : `${n} dias`;
  const empty = totals.leads === 0;
  const spendNote = data.connected && (!data.spendAvailable || stale) ? (
    <div className={s.note}>
      <span className={cn(s.dot, s.warn)} />
      <span>
        <b>{data.spendUpdatedAt ? `O investimento não atualizou desde ${whenLabel(data.spendUpdatedAt)}.` : "O investimento ainda não chegou da Meta."}</b>{" "}
        Leads e vendas seguem em tempo real. {data.spendUpdatedAt ? "Custo por lead e por venda usam o último valor recebido." : "Custo por lead e por venda aparecem quando o investimento chegar."}
        {syncState === "failed" ? " A Meta não respondeu agora." : null}
        <br />
        <button type="button" className={s.linkBtn} onClick={retrySync} disabled={syncState === "sending"}>{syncState === "sending" ? "Atualizando…" : "Tentar de novo"}</button>
      </span>
    </div>
  ) : null;

  const cells = (row: PerfTotals, noQueue = false) => (
    <>
      <span className={s.r}>{cash(row.spend)}</span>
      <span className={s.r}>{count.format(row.leads)}</span>
      <span className={s.r}>{cash2(row.cpl)}</span>
      <span className={s.r}>{reply(row.firstResponseMin, noQueue ? "Sem fila" : "Sem dado")}</span>
      <span className={s.r}>{pct(row.qualifiedPct, 0)}</span>
      <span className={s.r}>{count.format(row.sales)}</span>
      <span className={s.r}>{pct(row.conversion)}</span>
      <span className={s.r}>{cash(row.costPerSale)}</span>
      <span className={s.r}>{money(row.revenue)}</span>
    </>
  );
  const queueGroup = ({ queue, campaigns: list }: { queue: PerfQueue; campaigns: PerfQueue["campaigns"] }) => (
    <div key={queue.id ?? "none"} role="rowgroup" aria-label={queue.name}>
      <button type="button" className={cn(s.row, s.rowBtn, s.qhead)} style={{ gridTemplateColumns: CC }} onClick={() => setOpenQueue(queue)} aria-haspopup="dialog">
        <span style={{ minWidth: 0 }}>{nameSub(queue.name, `${count.format(queue.campaigns.length)} ${queue.campaigns.length === 1 ? "campanha" : "campanhas"}`)}</span>
        {cells(queue, queue.id === null)}
      </button>
      {list.map((row) => (
        <button key={row.id} type="button" className={cn(s.row, s.rowBtn, s.crow)} style={{ gridTemplateColumns: CC }} onClick={() => openCampaignId(row.id)} aria-haspopup="dialog">
          <span className={s.cn}>{nameSub(row.name, row.accountName)}</span>
          {cells(row, queue.id === null)}
        </button>
      ))}
    </div>
  );
  const queueRow = (row: PerfQueue) => (
    <button key={row.id ?? "none"} type="button" className={cn(s.row, s.rowBtn)} style={{ gridTemplateColumns: FC, columnGap: 8 }} onClick={() => setOpenQueue(row)} aria-haspopup="dialog">
      <span style={{ minWidth: 0 }}>{nameSub(row.name, row.campaigns.map((c) => c.name).join(", ") || null)}</span>
      <span className={s.r}>{row.brokerCount ? count.format(row.brokerCount) : <span className={s.mute}>0</span>}</span>
      <span className={s.r}>{cash(row.spend)}</span>
      <span className={s.r}>{count.format(row.leads)}</span>
      <span className={s.r}>{reply(row.firstResponseMin, row.id ? "Sem dado" : "Sem fila")}</span>
      <span className={s.r}>{row.waitingNow ? <span className={cn(s.badge, row.waitingNow >= 5 && s.bWarn)}>{count.format(row.waitingNow)} agora</span> : <span className={s.mute}>0</span>}</span>
      <span className={s.r}>{pct(row.qualifiedPct, 0)}</span>
      <span className={s.r}>{count.format(row.sales)}</span>
      <span className={s.r}>{pct(row.conversion)}</span>
      <span className={s.r}>{count.format(row.lost)}</span>
      <span className={s.r}>{money(row.revenue)}</span>
    </button>
  );

  const mobileQueues = showAll ? queues : queues.slice(0, MOBILE_ROWS);
  const mobileGroups = showAll ? groups : groups.slice(0, 2);

  return (
    <main className={cn("arc-venancor", s.gx, s.main)} data-skin="diretor" aria-busy={pending}>
      {header}

      {empty ? (
        <section className={cn(s.card, s.empty)} aria-label="Período sem leads">
          <h2>Nenhum lead de campanha em {periodWord}</h2>
          <p>{period.key === "hoje" ? "As campanhas ativas ainda não trouxeram leads hoje. Veja os últimos 7 dias para comparar." : "As campanhas não trouxeram leads nesse período. Veja os últimos 30 dias para comparar."}</p>
          <button type="button" className={cn(s.pill, s.quiet)} onClick={() => setPeriod(period.key === "hoje" ? "7d" : "30d")}>{period.key === "hoje" ? "Ver 7 dias" : "Ver 30 dias"}</button>
        </section>
      ) : (
        <>
          <section className={cn(s.card, s.strip)} aria-label="Resumo do período">
            <div className={s.stat}><p className={s.sl}>Investimento</p><p className={cn(s.sv, totals.spend === null && s.svMuted)}>{totals.spend === null ? "Sem dado" : money(totals.spend)}</p><p className={s.sd}>{totals.spend === null ? "a Meta ainda não mandou" : `${money(totals.spend / Math.max(1, n))} por dia`}</p></div>
            <div className={s.stat}><p className={s.sl}>Leads</p><p className={s.sv}>{count.format(totals.leads)}</p><p className={s.sd}>{leadsDetail}</p></div>
            <div className={s.stat}><p className={s.sl}>Custo por lead</p><p className={cn(s.sv, totals.cpl === null && s.svMuted)}>{totals.cpl === null ? "Sem dado" : money2(totals.cpl)}</p><p className={s.sd}>{previous.cpl === null ? "sem comparação" : mobile ? `era ${money2(previous.cpl)}` : `${money2(previous.cpl)} n${beforeShort === "ontem" ? "o dia anterior" : beforeShort}`}</p></div>
            <div className={s.stat}><p className={s.sl}>Qualificados</p><p className={s.sv}>{count.format(totals.qualified)}</p><p className={s.sd}>{pct(totals.qualifiedPct)} dos leads</p></div>
            {/* 02/12/2026: lead marcado como venda sem a venda registrada conta, com a ressalva "pendente de registro". */}
            <div className={s.stat} title={totals.pendingSales ? `${count.format(totals.pendingSales)} ${totals.pendingSales === 1 ? "lead está" : "leads estão"} como venda, mas a venda ainda não foi registrada no CRM.` : undefined}><p className={s.sl}>Vendas</p><p className={s.sv}>{count.format(totals.sales)}</p><p className={s.sd}>{totals.pendingSales ? `${mobile ? "" : `${pct(totals.conversion)} dos leads · `}${count.format(totals.pendingSales)} ${totals.pendingSales === 1 ? "pendente" : "pendentes"} de registro` : `${pct(totals.conversion)} dos leads`}</p></div>
            <div className={s.stat}><p className={s.sl}>Custo por venda</p><p className={cn(s.sv, totals.costPerSale === null && s.svMuted)}>{totals.costPerSale === null ? "Sem dado" : money(totals.costPerSale)}</p><p className={s.sd}>{money(totals.revenue)} de receita{mobile ? "" : " mensal"}</p></div>
          </section>

          <div className={s.two}>
            <section className={cn(s.card, s.cardIn)} aria-label="Leads por dia">
              <div><h2 className={s.ct}>Leads por dia</h2><p className={s.cs}>Média de {count.format(Math.round(avgDay))}{mobile ? "" : " por dia"}{peak.value > 0 && n > 1 ? ` · pico de ${count.format(peak.value)} em ${shortDay(data.days[peak.index]!)}` : ""}</p></div>
              <Bars className={s.chart} values={data.daily} height={120} label={`Leads por dia, entre ${Math.min(...data.daily)} e ${Math.max(...data.daily)} por dia`} />
              <div className={s.axis}>{axisLabels(data.days, mobile ? 3 : 5).map((label, i) => <span key={`${label}-${i}`}>{label}</span>)}</div>
            </section>
            <section className={cn(s.card, s.cardIn)} aria-label="Do lead à venda">
              <div><h2 className={s.ct}>Do lead à venda</h2>{mobile ? null : <p className={s.cs}>Leads de campanha que entraram no período</p>}</div>
              <ol className={s.fun}>
                {([["Leads", funnel.leads], [mobile ? "Atendimento" : "Em atendimento", funnel.inService], ["Qualificados", funnel.qualified], [mobile ? "Proposta" : "Proposta enviada", funnel.proposal], ["Venda", funnel.sales]] as const).map(([label, value]) => {
                  const ratio = funnel.leads ? value / funnel.leads : 0;
                  return (
                    <li key={label} className={s.fr}>
                      <span className={s.fl}>{label}</span>
                      <span className={s.track}><span className={s.fill} style={{ width: `${Math.min(100, ratio * 100)}%` }} /></span>
                      <span className={s.fn}>{count.format(value)}</span>
                      <span className={s.fp}>{pct(ratio, ratio >= 0.1 || ratio === 0 ? 0 : 1)}</span>
                    </li>
                  );
                })}
              </ol>
              {mobile ? null : <p className={s.cs}>{count.format(funnel.lost)} {funnel.lost === 1 ? "perdido" : "perdidos"} no período{data.topLossLabel ? ` · o motivo mais comum é ${data.topLossLabel.toLocaleLowerCase("pt-BR")}` : ""}</p>}
            </section>
          </div>

          <section className={s.card} aria-label="Desempenho detalhado">
            {spendNote}
            <div className={s.tabs}>
              <div className={s.seg} role="group" aria-label="Ver por">
                <button type="button" className={s.sg} aria-pressed={view === "c"} onClick={() => { setView("c"); setShowAll(false); }}>Por campanha</button>
                <button type="button" className={s.sg} aria-pressed={view === "f"} onClick={() => { setView("f"); setShowAll(false); }}>Por fila</button>
              </div>
              <div className={s.acts}>
                <label className={s.search}><Icon d={SEARCH} /><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={view === "c" ? "Buscar campanha" : "Buscar fila"} aria-label={view === "c" ? "Buscar campanha" : "Buscar fila"} /></label>
                <button type="button" className={cn(s.pill, s.quiet)} onClick={exportCsv}><Icon d={DL} />Exportar</button>
              </div>
            </div>

            <div className={s.tw}>
              {view === "c" ? (
                <>
                  <div className={cn(s.row, s.th)} style={{ gridTemplateColumns: CC }}>
                    <span>Fila e campanhas</span>{head("Investimento", "spend")}{head("Leads", "leads")}{head("Custo/lead", "cpl")}{head("1ª resposta", null)}{head("Qualificados", null)}{head("Vendas", "sales")}{head("Conversão", "conversion")}{head("Custo/venda", null)}{head("Receita", "revenue")}
                  </div>
                  {groups.map(queueGroup)}
                  <div className={cn(s.row, s.tot)} style={{ gridTemplateColumns: CC }}>
                    <span>{nameSub("Total", `${count.format(data.campaigns.length)} ${data.campaigns.length === 1 ? "campanha" : "campanhas"}`)}</span>
                    <span className={s.r}>{cash(totals.spend)}</span><span className={s.r}>{count.format(totals.leads)}</span><span className={s.r}>{cash2(totals.cpl)}</span>
                    <span className={s.r}>{reply(totals.firstResponseMin)}</span><span className={s.r}>{pct(totals.qualifiedPct, 0)}</span><span className={s.r}>{count.format(totals.sales)}</span>
                    <span className={s.r}>{pct(totals.conversion)}</span><span className={s.r}>{cash(totals.costPerSale)}</span><span className={s.r}>{money(totals.revenue)}</span>
                  </div>
                </>
              ) : (
                <>
                  <div className={cn(s.row, s.th)} style={{ gridTemplateColumns: FC, columnGap: 8 }}>
                    <span>Fila</span>{head("Corretores", null)}{head("Investimento", "spend")}{head("Leads", "leads")}{head("1ª resposta", null)}{head("Sem resposta", null)}{head("Qualificados", null)}{head("Vendas", "sales")}{head("Conversão", "conversion")}{head("Perdidos", null)}{head("Receita", "revenue")}
                  </div>
                  {queues.map(queueRow)}
                  <div className={cn(s.row, s.tot)} style={{ gridTemplateColumns: FC, columnGap: 8 }}>
                    <span>{nameSub("Total", `${count.format(queueCount)} ${queueCount === 1 ? "fila" : "filas"}`)}</span>
                    <span className={s.r}>{count.format(brokerTotal)}</span><span className={s.r}>{cash(totals.spend)}</span><span className={s.r}>{count.format(totals.leads)}</span>
                    <span className={s.r}>{reply(totals.firstResponseMin)}</span><span className={s.r}>{count.format(waitingTotal)} agora</span><span className={s.r}>{pct(totals.qualifiedPct, 0)}</span>
                    <span className={s.r}>{count.format(totals.sales)}</span><span className={s.r}>{pct(totals.conversion)}</span><span className={s.r}>{count.format(funnel.lost)}</span><span className={s.r}>{money(totals.revenue)}</span>
                  </div>
                </>
              )}
              <div className={s.foot}>
                <span>{view === "c" ? "Clique na fila ou na campanha para ver por dia, por anúncio e por corretor" : "Clique na fila para ver as campanhas que a alimentam e cada corretor"}</span>
                <span>{view === "c" ? `${count.format(campaigns.length)} de ${count.format(data.campaigns.length)} campanhas` : `${count.format(queues.length)} de ${count.format(queueCount)} filas`}</span>
              </div>
            </div>

            <div className={s.mList}>
              {view === "c" ? mobileGroups.map(({ queue, campaigns: list }) => (
                <div key={queue.id ?? "none"} role="rowgroup" aria-label={queue.name}>
                  <button type="button" className={cn(s.mr, s.qhead)} onClick={() => setOpenQueue(queue)} aria-haspopup="dialog">
                    <span className={s.t1}>{queue.name}</span>
                    <span className={s.meta}><span><b>{count.format(queue.leads)}</b> leads</span>{queue.cpl !== null ? <span><b>{money2(queue.cpl)}</b> por lead</span> : null}<span><b>{count.format(queue.sales)}</b> vendas</span><span><b>{pct(queue.conversion)}</b></span></span>
                  </button>
                  {list.map((row) => (
                    <button key={row.id} type="button" className={cn(s.mr, s.crow)} onClick={() => openCampaignId(row.id)} aria-haspopup="dialog">
                      <span className={s.t1}>{row.name}</span>
                      <span className={s.meta}><span><b>{count.format(row.leads)}</b> leads</span>{row.spend !== null ? <span><b>{money(row.spend)}</b> investidos</span> : null}<span><b>{count.format(row.sales)}</b> vendas</span></span>
                    </button>
                  ))}
                </div>
              )) : mobileQueues.map((row) => (
                <button key={row.id ?? "none"} type="button" className={s.mr} onClick={() => setOpenQueue(row)} aria-haspopup="dialog">
                  <span className={s.t1}>{row.name}</span>
                  <span className={s.sub}>{count.format(row.brokerCount)} corretores{row.spend !== null ? ` · ${money(row.spend)} investidos` : ""}</span>
                  <span className={s.meta}><span><b>{count.format(row.leads)}</b> leads</span><span><b>{count.format(row.sales)}</b> vendas</span><span><b>{pct(row.conversion)}</b></span>{row.waitingNow ? <span><b>{count.format(row.waitingNow)}</b> sem resposta</span> : null}</span>
                </button>
              ))}
              <div className={s.foot}>
                <span>{view === "c" ? `${count.format(mobileGroups.length)} de ${count.format(groups.length)} filas` : `${count.format(mobileQueues.length)} de ${count.format(queues.length)} filas`}</span>
                {(view === "c" ? groups.length > 2 : queues.length > MOBILE_ROWS) ? <button type="button" className={cn(s.pill, s.quiet)} onClick={() => setShowAll((all) => !all)}>{showAll ? "Ver menos" : "Ver todas"}</button> : null}
              </div>
            </div>
          </section>
        </>
      )}

      <CampaignSheet campaign={openCampaign} onClose={() => setOpenCampaign(null)} periodName={periodName.toLocaleLowerCase("pt-BR")} days={data.days} />
      <QueueSheet queue={openQueue} onClose={() => setOpenQueue(null)} periodName={periodName.toLocaleLowerCase("pt-BR")} />
    </main>
  );
}

const brokerName = (broker: PerfBroker) => nameSub(broker.name, broker.branch);

function CampaignSheet({ campaign, onClose, periodName, days }: { campaign: PerfCampaign | null; onClose: () => void; periodName: string; days: string[] }) {
  const queues = campaign?.queueNames.length ? campaign.queueNames.join(", ") : "Sem fila";
  const avg = campaign ? Math.round(campaign.leads / Math.max(1, days.length)) : 0;
  return (
    <PlSheet
      open={campaign !== null}
      onOpenChange={(open) => { if (!open) onClose(); }}
      width={520}
      title={campaign?.name ?? ""}
      description={campaign ? [campaign.accountName, queues, periodName].filter(Boolean).join(" · ") : undefined}
      footer={campaign ? (
        <div className={s.sheetFoot}>
          <Link className={cn(s.pill, s.primary)} href={`/marketing/campanhas/${encodeURIComponent(campaign.id)}`}>Abrir a campanha</Link>
        </div>
      ) : null}
    >
      {campaign ? (
        <div className={cn(s.gx, s.sheetStack)}>
          <div className={cn(s.blk, s.mini)}>
            <div><span className={s.ml}>Investimento</span><span className={s.mv}>{campaign.spend === null ? "Sem dado" : money(campaign.spend)}</span><span className={s.md}>{campaign.cpl === null ? "sem custo por lead" : `${money2(campaign.cpl)} por lead`}</span></div>
            <div><span className={s.ml}>Leads</span><span className={s.mv}>{count.format(campaign.leads)}</span><span className={s.md}>{pct(campaign.qualifiedPct, 0)} qualificados</span></div>
            <div><span className={s.ml}>Vendas</span><span className={s.mv}>{count.format(campaign.sales)}</span><span className={s.md}>{pct(campaign.conversion)} dos leads</span></div>
            <div><span className={s.ml}>Receita</span><span className={s.mv}>{money(campaign.revenue)}</span><span className={s.md}>{campaign.costPerSale === null ? "sem custo por venda" : `${money(campaign.costPerSale)} por venda`}</span></div>
          </div>
          <section className={s.blk} aria-label="Leads por dia">
            <p className={s.bt}>Leads por dia<span>média de {count.format(avg)}</span></p>
            <Bars className={s.sm} values={campaign.daily} height={40} label={`Leads por dia desta campanha, entre ${Math.min(...campaign.daily)} e ${Math.max(...campaign.daily)}`} />
          </section>
          {campaign.queues.length > 1 ? (
            <section className={s.blk} aria-label="Por fila">
              <p className={s.bt}>Por fila<span>{count.format(campaign.queues.length)} filas</span></p>
              <List cols="minmax(0,1fr) 84px 56px 56px" header={["Fila", "Investimento", "Leads", "Vendas"]} rows={campaign.queues}
                cells={(q) => [nameSub(q.name, minutes(q.firstResponseMin) ? `1ª resposta em ${minutes(q.firstResponseMin)}` : null), q.spend === null ? <NoData /> : money(q.spend), count.format(q.leads), count.format(q.sales)]} />
            </section>
          ) : null}
          <section className={s.blk} aria-label="Anúncios">
            <p className={s.bt}>Anúncios<span>{count.format(campaign.ads.length)} {campaign.ads.length === 1 ? "anúncio" : "anúncios"}</span></p>
            {campaign.ads.length ? (
              <List cols="minmax(0,1fr) 72px 56px 56px" header={["Anúncio", "Custo/lead", "Leads", "Vendas"]} rows={campaign.ads}
                cells={(ad) => [nameSub(ad.name, ad.status === "ACTIVE" ? "Ativo" : ad.status === "PAUSED" ? "Pausado" : ad.status ? "Parado" : null), ad.cpl === null ? <NoData /> : money2(ad.cpl), count.format(ad.leads), count.format(ad.sales)]} />
            ) : <p className={s.cs}>Os leads desta campanha chegaram sem o anúncio de origem.</p>}
          </section>
          <section className={s.blk} aria-label="Corretores">
            <p className={s.bt}>{campaign.queueNames.length === 1 ? `Corretores da ${campaign.queueNames[0]}` : "Corretores"}<span>{count.format(campaign.brokers.length)} {campaign.brokers.length === 1 ? "corretor" : "corretores"}</span></p>
            {campaign.brokers.length ? (
              <List cols="minmax(0,1fr) 80px 56px 56px" header={["Corretor", "1ª resposta", "Leads", "Vendas"]} rows={campaign.brokers}
                cells={(broker) => [brokerName(broker), reply(broker.firstResponseMin), count.format(broker.leads), count.format(broker.sales)]} />
            ) : <p className={s.cs}>Nenhum lead desta campanha foi para um corretor ainda.</p>}
          </section>
        </div>
      ) : null}
    </PlSheet>
  );
}

function QueueSheet({ queue, onClose, periodName }: { queue: PerfQueue | null; onClose: () => void; periodName: string }) {
  return (
    <PlSheet
      open={queue !== null}
      onOpenChange={(open) => { if (!open) onClose(); }}
      width={520}
      title={queue?.name ?? ""}
      description={queue ? `${count.format(queue.brokerCount)} ${queue.brokerCount === 1 ? "corretor" : "corretores"} · ${count.format(queue.campaigns.length)} ${queue.campaigns.length === 1 ? "campanha" : "campanhas"} · ${periodName}` : undefined}
      footer={queue?.id ? (
        <div className={s.sheetFoot}>
          <Link className={cn(s.pill, s.primary)} href="/distribuicao?view=filas">Abrir a fila</Link>
          <Link className={cn(s.pill, s.quiet)} href={`/leads?fila=${encodeURIComponent(queue.id)}`}>Ver os leads</Link>
        </div>
      ) : null}
    >
      {queue ? (
        <div className={cn(s.gx, s.sheetStack)}>
          <div className={cn(s.blk, s.mini)}>
            <div><span className={s.ml}>Leads</span><span className={s.mv}>{count.format(queue.leads)}</span><span className={s.md}>{queue.cpl === null ? "sem custo por lead" : `${money2(queue.cpl)} por lead`}</span></div>
            <div><span className={s.ml}>1ª resposta</span><span className={s.mv}>{minutes(queue.firstResponseMin) ?? "Sem dado"}</span><span className={s.md}>mediana</span></div>
            <div><span className={s.ml}>Vendas</span><span className={s.mv}>{count.format(queue.sales)}</span><span className={s.md}>{pct(queue.conversion)} dos leads</span></div>
            <div><span className={s.ml}>Receita</span><span className={s.mv}>{money(queue.revenue)}</span><span className={s.md}>{count.format(queue.lost)} {queue.lost === 1 ? "perdido" : "perdidos"}</span></div>
          </div>
          <section className={s.blk} aria-label="Campanhas que alimentam a fila">
            <p className={s.bt}>Campanhas que alimentam<span>{queue.spend === null ? "investimento sem dado" : `${money(queue.spend)} investidos`}</span></p>
            <List cols="minmax(0,1fr) 84px 56px 56px" header={["Campanha", "Investimento", "Leads", "Vendas"]} rows={queue.campaigns}
              cells={(c) => [nameSub(c.name, c.accountName), c.spend === null ? <NoData /> : money(c.spend), count.format(c.leads), count.format(c.sales)]} />
          </section>
          <section className={s.blk} aria-label="Corretores da fila">
            <p className={s.bt}>Corretores<span>ordem por vendas</span></p>
            {queue.brokers.length ? (
              <List cols="minmax(0,1fr) 76px 76px 52px 52px" header={["Corretor", "1ª resposta", "Sem resposta", "Leads", "Vendas"]} rows={queue.brokers}
                cells={(broker) => [brokerName(broker), reply(broker.firstResponseMin), broker.waitingNow >= 3 ? <span className={cn(s.badge, s.bWarn)}>{broker.waitingNow}</span> : count.format(broker.waitingNow), count.format(broker.leads), count.format(broker.sales)]} />
            ) : <p className={s.cs}>Nenhum lead desta fila foi para um corretor ainda.</p>}
          </section>
        </div>
      ) : null}
    </PlSheet>
  );
}
