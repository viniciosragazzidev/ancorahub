"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { LiteSelect } from "@/components/lite/controls";
import { formatLiteDate } from "@/components/lite/format/date";
import { getNegotiationTimelineAction } from "./actions";
import {
  CLOSING_PERIODS,
  CLOSING_PERIOD_LABELS,
  CLOSING_STAGE_LABELS,
  PROOF_SENDER_LABELS,
  closingProofLine,
  stageChangeLabel,
  exitRateLabel,
  formatBrl,
  type ClosingPeriod,
  type ClosingReportRow,
} from "./closing-report-model";
import { filterClosingReportRows } from "./closing-report-filter";
import type { ClosingReportData } from "./closing-report-queries";
import type { NegotiationConversationMode } from "./negotiations-dashboard";
import type { NegotiationTimelineEvent } from "./queries";
import s from "./closing-report.module.css";

export type ClosingSituationFilter = "all" | "f" | "c";
export type ClosingViewFilters = { situation: ClosingSituationFilter; brokerId: string; query: string };

function dayMonth(value: Date | string | null) {
  if (!value) return "-";
  return formatLiteDate(value, { day: "2-digit", month: "2-digit" });
}

function daysSince(value: Date | null, now: Date) {
  if (!value) return null;
  return Math.max(0, Math.floor((now.getTime() - new Date(value).getTime()) / 86_400_000));
}

function sinceLabel(row: ClosingReportRow, now: Date) {
  if (row.situation === "converted") return `convertido em ${dayMonth(row.since)}`;
  const days = daysSince(row.since, now);
  return days === null ? "sem data de entrada" : `desde ${dayMonth(row.since)} · ${days} ${days === 1 ? "dia" : "dias"}`;
}

/** Período na URL: o servidor busca de novo; situação, corretor e busca ficam na tela e vão para o PDF. */
export function closingPeriodHref(period: ClosingPeriod, branchId: string | null, dates?: { de: string; ate: string }) {
  const params = new URLSearchParams();
  if (branchId) params.set("unidade", branchId);
  if (period !== "mes") params.set("periodo", period);
  if (period === "datas" && dates) { params.set("de", dates.de); params.set("ate", dates.ate); }
  return params.size ? `/negociacoes?${params.toString()}` : "/negociacoes";
}

export function closingPdfHref(input: { period: ClosingPeriod; fromDay: string; toDay: string; branchId: string | null; filters: ClosingViewFilters }) {
  const params = new URLSearchParams({ periodo: input.period });
  if (input.period === "datas") { params.set("de", input.fromDay); params.set("ate", input.toDay); }
  if (input.branchId) params.set("unidade", input.branchId);
  if (input.filters.situation !== "all") params.set("situacao", input.filters.situation);
  if (input.filters.brokerId !== "all") params.set("corretor", input.filters.brokerId);
  if (input.filters.query.trim()) params.set("q", input.filters.query.trim());
  return `/api/negociacoes/fechamento-pdf?${params.toString()}`;
}

export function ClosingReportView({
  data,
  period,
  filters,
  onFiltersChange,
  conversationMode,
}: {
  data: ClosingReportData;
  period: { period: ClosingPeriod; fromDay: string; toDay: string; label: string };
  filters: ClosingViewFilters;
  onFiltersChange: (filters: ClosingViewFilters) => void;
  conversationMode: NegotiationConversationMode;
}) {
  const router = useRouter();
  const now = useMemo(() => new Date(data.generatedAt), [data.generatedAt]);
  const [dates, setDates] = useState({ de: period.fromDay, ate: period.toDay });
  const [showDates, setShowDates] = useState(period.period === "datas");
  const rows = useMemo(() => filterClosingReportRows(data.rows, filters), [data.rows, filters]);
  const [selectedId, setSelectedId] = useState<string | null>(rows[0]?.id ?? null);
  const selected = rows.find((row) => row.id === selectedId) ?? rows[0] ?? null;
  const drawerRef = useRef<HTMLElement>(null);

  const closingTotal = data.rows.filter((row) => row.situation === "closing").length;
  const convertedTotal = data.rows.length - closingTotal;
  const situationTotal = filters.situation === "f" ? closingTotal : filters.situation === "c" ? convertedTotal : data.rows.length;
  const brokerOptions = useMemo(() => [{ value: "all", label: "Todos os corretores" }, ...data.brokers.map((broker) => ({ value: broker.id, label: broker.name }))], [data.brokers]);
  const s1 = data.summary;
  const monthName = period.period === "mes" || period.period === "mes-passado" ? period.label.split(" de ")[0] : null;

  function select(row: ClosingReportRow) {
    setSelectedId(row.id);
    if (window.matchMedia("(max-width: 980px)").matches) drawerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <section aria-label="Fechamento e convertidos">
      <div className={`${s.bar} ${s.barTop}`}>
        <div className={s.seg} role="group" aria-label="Período">
          {CLOSING_PERIODS.map((item) => item === "datas" ? (
            <button key={item} type="button" aria-pressed={period.period === "datas" || showDates} onClick={() => setShowDates(true)}>{CLOSING_PERIOD_LABELS[item]}</button>
          ) : (
            <Link key={item} href={closingPeriodHref(item, data.scope.branchId)} scroll={false} aria-current={period.period === item && !showDates ? "true" : undefined} onClick={() => setShowDates(false)}>{CLOSING_PERIOD_LABELS[item]}</Link>
          ))}
        </div>
        {showDates ? (
          <form className={s.dates} onSubmit={(event) => { event.preventDefault(); router.push(closingPeriodHref("datas", data.scope.branchId, dates), { scroll: false }); }}>
            <input className={s.dateInput} type="date" aria-label="De" value={dates.de} max={dates.ate} onChange={(event) => setDates({ ...dates, de: event.target.value })} />
            <input className={s.dateInput} type="date" aria-label="Até" value={dates.ate} min={dates.de} onChange={(event) => setDates({ ...dates, ate: event.target.value })} />
            <button className={s.dateButton} type="submit">Aplicar</button>
          </form>
        ) : null}
      </div>

      <div className={s.kpis}>
        <div className={s.kpi}><p>Em fechamento agora</p><b>{s1.closingCount.toLocaleString("pt-BR")}</b><span>{formatBrl(s1.closingValue)} por mês</span></div>
        <div className={s.kpi}><p>{monthName ? `Convertidos em ${monthName}` : "Convertidos no período"}</p><b>{s1.convertedCount.toLocaleString("pt-BR")}</b><span>{formatBrl(s1.convertedValue)} por mês</span></div>
        <div className={s.kpi}><p>Vidas convertidas</p><b>{s1.convertedLives.toLocaleString("pt-BR")}</b><span>em {s1.convertedCount} {s1.convertedCount === 1 ? "contrato" : "contratos"}</span></div>
        <div className={s.kpi}><p>Saída do fechamento</p><b>{s1.leftClosing ? exitRateLabel(s1) : "-"}</b><span>{s1.leftClosing ? `fecharam ${s1.closedFromClosing} de ${s1.leftClosing}` : "ninguém saiu no período"}</span></div>
      </div>

      <div className={s.split}>
        <div className={s.card}>
          <div className={s.cardhead}>
            <div className={s.chips} role="group" aria-label="Situação">
              {([["all", "Todos", data.rows.length], ["f", "Em fechamento", closingTotal], ["c", "Convertidos", convertedTotal]] as const).map(([value, label, count]) => (
                <button key={value} type="button" className={s.chip} aria-pressed={filters.situation === value} onClick={() => onFiltersChange({ ...filters, situation: value })}>{label} {count}</button>
              ))}
            </div>
            <div className={s.tools}>
              <input className={s.search} type="search" value={filters.query} onChange={(event) => onFiltersChange({ ...filters, query: event.target.value })} placeholder="Buscar cliente ou corretor" aria-label="Buscar cliente ou corretor" />
              <div className={s.toolSelect}><LiteSelect label="Corretor" hideLabel value={filters.brokerId} options={brokerOptions} onChange={(value) => onFiltersChange({ ...filters, brokerId: value })} /></div>
            </div>
          </div>
          {rows.length ? (
            <div className={s.scroll}>
              <table className={`${s.table} ${s.resp}`}>
                <thead><tr><th>Cliente</th><th>Situação</th><th>Corretor</th><th>Plano</th><th className={s.num}>Vidas</th><th className={s.num}>Valor mensal</th><th>Data</th></tr></thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id} tabIndex={0} aria-selected={selected?.id === row.id} onClick={() => select(row)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); select(row); } }}>
                      <td className={s.who}><b>{row.name}</b><small>{row.phone ?? "Sem telefone"}</small></td>
                      <td className={s.stc}>
                        <span className={`${s.st} ${row.situation === "closing" ? s.stClosing : s.stConverted}`}>{row.situation === "closing" ? CLOSING_STAGE_LABELS[row.stage] : "Convertido"}</span>
                        <small className={s.stSub}>{row.situation === "closing" ? "Em fechamento" : row.registrationPending ? "Venda a registrar" : "Venda registrada"}</small>
                      </td>
                      <td className={s.hm}>{row.brokerName ?? "Sem corretor"}</td>
                      <td className={s.hm}>{row.planName ?? "Plano não informado"}</td>
                      <td className={`${s.num} ${s.hm}`}>{row.lives ?? "-"}</td>
                      <td className={s.num}>{row.monthlyValue ? formatBrl(row.monthlyValue) : "-"}</td>
                      <td className={`${s.hm} ${s.nowrap}`}>{sinceLabel(row, now)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className={s.empty}>
              <h3>{data.rows.length ? "Ninguém neste filtro" : "Nada em fechamento nem convertido"}</h3>
              <p>{data.rows.length ? "Tente outra situação, corretor ou busca." : "Quem entrar em Documentação pendente ou Em análise, ou virar Convertido no período, aparece aqui."}</p>
            </div>
          )}
          <div className={s.foot}>
            <span>Mostrando {rows.length} de {situationTotal}</span>
            <span>Total na tela: <b>{formatBrl(rows.reduce((sum, row) => sum + (row.monthlyValue ?? 0), 0))}</b> por mês</span>
          </div>
        </div>

        {selected ? <ClosingDrawer ref={drawerRef} row={selected} now={now} conversationMode={conversationMode} /> : null}
      </div>
    </section>
  );
}

function ClosingDrawer({ row, now, conversationMode, ref }: { row: ClosingReportRow; now: Date; conversationMode: NegotiationConversationMode; ref: React.Ref<HTMLElement> }) {
  const [timeline, setTimeline] = useState<{ leadId: string; events: NegotiationTimelineEvent[]; error: string | null } | null>(null);

  useEffect(() => {
    let alive = true;
    getNegotiationTimelineAction(row.id)
      .then((result) => { if (alive) setTimeline({ leadId: row.id, events: result.success ? result.events : [], error: result.success ? null : result.error }); })
      .catch(() => { if (alive) setTimeline({ leadId: row.id, events: [], error: "Não foi possível carregar a linha do tempo." }); });
    return () => { alive = false; };
  }, [row.id]);

  const loading = timeline?.leadId !== row.id;
  const stageEvents = loading ? [] : [...timeline!.events].filter((event) => event.kind === "status_change").sort((a, b) => b.at.localeCompare(a.at)).slice(0, 4);
  const conversationHref = conversationMode === "team" ? `/mensagens/${row.id}` : `/conversas?leadId=${encodeURIComponent(row.id)}`;
  const details: Array<[string, string]> = [
    ["Telefone", row.phone ?? "Sem telefone"],
    ["Corretor", row.brokerName ?? "Sem corretor"],
    ["Plano", row.planName ?? "Não informado"],
    ["Vidas", row.lives ? String(row.lives) : "Não informado"],
    ["Valor mensal", row.monthlyValue ? formatBrl(row.monthlyValue) : "Não informado"],
    ["Nº da proposta", row.proposalNumber ?? "Ainda não informado"],
  ];

  return (
    <aside ref={ref} className={s.drawer} aria-label={`Detalhes de ${row.name}`}>
      <h2>{row.name}</h2>
      <p className={s.drawerSub}>{row.situation === "closing" ? `${CLOSING_STAGE_LABELS[row.stage]} · em fechamento` : row.registrationPending ? "Convertido · venda a registrar" : "Convertido"} · {sinceLabel(row, now)}</p>
      <dl className={s.dl}>
        {details.map(([label, value]) => <div key={label} style={{ display: "contents" }}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
      <div className={s.proof}>
        <p className={s.proofHead}>O que comprova</p>
        {row.proof ? (
          <>
            <p className={s.proofQuote}>“{row.proof.quote}”</p>
            <p className={s.proofMeta}>{PROOF_SENDER_LABELS[row.proof.sender]} no WhatsApp{row.proof.source === "marking" ? ", citado pela IA ao marcar" : ""}, {formatLiteDate(row.proof.at, { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</p>
          </>
        ) : <p className={s.proofMeta}>{closingProofLine(row).text}</p>}
      </div>
      {row.summary ? <p className={s.ai}>{row.summary}</p> : null}
      {loading ? <p className={s.tlState}>Carregando etapas</p> : timeline?.error ? <p className={s.tlState} role="alert">{timeline.error}</p> : stageEvents.length ? (
        <ol className={s.tl} aria-label="Etapas">
          {stageEvents.map((event) => <li key={event.id}><time dateTime={event.at}>{dayMonth(event.at)}</time><span>{stageChangeLabel(event.detail) ?? event.label}</span></li>)}
        </ol>
      ) : null}
      <div className={s.drow}>
        <Link className={s.drowLink} href={`/leads/${row.id}`}>Abrir lead</Link>
        <Link className={s.drowLink} href={conversationHref}>Abrir conversa</Link>
      </div>
    </aside>
  );
}
