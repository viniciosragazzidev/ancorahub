"use client";

/**
 * Produção x plantões (02/12/2026): quanto produziu quem pegou plantão no mês, e quantos plantões cada um fez.
 * Resumo em uma frase com a fatia da produção do mês, números do grupo, ordem (produção, plantões, média por
 * plantão), filtro "Sem produção" e tabela paginada. A linha abre o painel com a comparação com a média do grupo.
 */
import { useMemo, useState } from "react";
import { Download } from "@/components/icons";

import { LiteFilterChips } from "@/components/lite/controls";
import { LitePagination, useLitePages } from "@/components/lite/data/pagination";
import page from "@/components/lite/page/lite-page.module.css";
import { formatCents } from "../contracts";
import { DUTY_SORT_LABELS, DUTY_SORTS, sortAndFilterDutyRows, summarizeDutyProduction, type DutyProductionRow, type DutySort } from "../production-import";
import { ErpCell, ErpList, ErpNote, ErpPanel, ErpStatus, type ErpColumn } from "../ui/erp-kit";
import { formatCompetence, plural } from "../ui/format";

import styles from "./production-duty.module.css";

const SORTS = DUTY_SORTS.map((id) => ({ id, label: DUTY_SORT_LABELS[id] }));

const PAGE_SIZE = 15;
const fmt = (value: number) => value.toLocaleString("pt-BR");

/** Link do PDF com a mesma ordem, filtro e busca da tela. */
function pdfHref(competence: string, sort: DutySort, onlyZero: boolean, query: string) {
  const params = new URLSearchParams({ competence, sort });
  if (onlyZero) params.set("zero", "1");
  if (query.trim()) params.set("q", query.trim());
  return `/api/erp/production/duty-pdf?${params.toString()}`;
}

export function ProductionDuty({ rows, totalMonthlyCents, competence, query, error = null }: { rows: DutyProductionRow[]; totalMonthlyCents: number; competence: string; query: string; error?: string | null }) {
  const [sort, setSort] = useState<DutySort>("production");
  const [onlyZero, setOnlyZero] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const summary = useMemo(() => summarizeDutyProduction(rows, totalMonthlyCents), [rows, totalMonthlyCents]);
  const month = formatCompetence(competence, "long");

  const visible = useMemo(() => sortAndFilterDutyRows(rows, { sort, onlyZero, query }), [rows, onlyZero, query, sort]);
  const { pageRows, pagination, reset } = useLitePages(visible, PAGE_SIZE);
  const max = Math.max(1, ...rows.map((row) => row.monthlyCents));
  const open = rows.find((row) => row.brokerId === openId) ?? null;

  const columns: ErpColumn<DutyProductionRow>[] = [
    {
      id: "broker", label: "Corretor", primary: true,
      render: (row) => <ErpCell title={row.brokerName} sub={row.worked === 0 ? <ErpStatus tone="neutral">Na escala, sem plantão feito</ErpStatus> : row.monthlyCents === 0 ? <ErpStatus tone="warning">Sem produção</ErpStatus> : `${plural(row.contracts, "contrato", "contratos")} · ${plural(row.lives, "vida", "vidas")}`} />,
    },
    {
      id: "shifts", label: "Plantões", numeric: true,
      render: (row) => <span className={styles.shifts}>
        <span>{fmt(row.worked)} {row.worked === 1 ? "feito" : "feitos"}</span>
        {row.absent ? <span className={styles.sub}>{plural(row.absent, "falta", "faltas")}</span> : null}
      </span>,
    },
    { id: "leads", label: "Leads recebidos", numeric: true, render: (row) => row.leadsReceived ? fmt(row.leadsReceived) : <span className={page.muted}>Nenhum</span> },
    {
      id: "monthly", label: "Mensalidades", numeric: true,
      render: (row) => <span className={styles.amount}>
        <span>{formatCents(row.monthlyCents)}</span>
        <span className={styles.bar} aria-hidden="true"><span className={styles.barFill} style={{ width: `${(row.monthlyCents / max) * 100}%` }} /></span>
      </span>,
    },
    { id: "perShift", label: "Por plantão", numeric: true, render: (row) => row.perShiftCents === null ? <span className={page.muted}>Sem plantão feito</span> : formatCents(row.perShiftCents) },
  ];

  if (error) {
    return <section className={styles.hero} aria-label="Produção x plantões" role="alert">
      <p className={styles.headline}>Não consegui ler os plantões de {month} agora.</p>
      <ErpNote>A produção continua certa nas outras visões. Atualize a página para tentar de novo; se repetir, mande este código ao suporte: {error}</ErpNote>
    </section>;
  }

  if (!rows.length) {
    return <section className={styles.hero} aria-label="Produção x plantões">
      <p className={styles.headline}>Ninguém pegou plantão em {month}.</p>
      <ErpNote>Os plantões contam pela escala do mês e pelas presenças confirmadas.</ErpNote>
    </section>;
  }

  const share = summary.sharePercent ?? 0;
  return <>
    <section className={styles.hero} aria-label="Resumo de quem pegou plantão">
      <p className={styles.headline}>
        Em {month}, <strong>{plural(summary.brokers, "corretor", "corretores")}</strong> {summary.brokers === 1 ? "pegou" : "pegaram"} plantão e {summary.brokers === 1 ? "produziu" : "produziram"} <strong>{formatCents(summary.monthlyCents)}</strong>
        {summary.sharePercent !== null ? <>, <strong>{summary.sharePercent}%</strong> da produção do mês</> : null}.
      </p>
      {summary.onlyScheduled ? <ErpNote>{summary.onlyScheduled === 1 ? "1 corretor estava na escala e não fez plantão: aparece na tabela, fora deste resumo." : `${summary.onlyScheduled} corretores estavam na escala e não fizeram plantão: aparecem na tabela, fora deste resumo.`}</ErpNote> : null}
      {summary.sharePercent !== null ? <div className={styles.share}>
        <div className={styles.shareTrack} role="img" aria-label={`${share}% da produção do mês veio de quem pegou plantão`}>
          <span className={styles.shareFill} style={{ width: `${share}%` }} />
        </div>
        <div className={styles.shareLegend}>
          <span><span className={styles.dot} aria-hidden="true" />Quem pegou plantão · {formatCents(summary.monthlyCents)}</span>
          <span><span className={styles.dotMuted} aria-hidden="true" />Demais · {formatCents(Math.max(0, totalMonthlyCents - summary.monthlyCents))}</span>
        </div>
      </div> : null}
      <dl className={styles.figures}>
        <div className={styles.figure}><dt>Plantões feitos</dt><dd>{fmt(summary.worked)}</dd></div>
        <div className={styles.figure}><dt>Média por plantão</dt><dd>{summary.perShiftCents === null ? "Sem dado" : formatCents(summary.perShiftCents)}</dd></div>
        <div className={styles.figure}><dt>Leads recebidos no plantão</dt><dd>{fmt(summary.leadsReceived)}</dd></div>
        <div className={styles.figure}><dt>Plantão sem produção</dt><dd>{fmt(summary.withoutProduction)}</dd></div>
      </dl>
    </section>

    <div className={styles.controls}>
      <div role="group" aria-label="Ordenar" className={page.countTabs}>
        {SORTS.map((item) => <button key={item.id} type="button" className={page.countTab} data-active={sort === item.id ? "true" : undefined} aria-pressed={sort === item.id} onClick={() => { setSort(item.id); reset(); }}>{item.label}</button>)}
      </div>
      <div className={styles.controlsEnd}>
        {summary.withoutProduction ? <LiteFilterChips label="Produção" active={[onlyZero ? "zero" : "todos"]} onToggle={(id) => { setOnlyZero(id === "zero"); reset(); }} chips={[{ id: "todos", label: "Todos", count: rows.length }, { id: "zero", label: "Plantão sem produção", count: summary.withoutProduction }]} /> : null}
        <a className={page.button} href={pdfHref(competence, sort, onlyZero, query)} download aria-label={`Exportar PDF de Produção x plantões de ${month}, na ordem e filtro desta tela`}>
          <Download aria-hidden="true" size={16} />Exportar PDF
        </a>
      </div>
    </div>

    <ErpList
      title="Produção x plantões"
      description="Plantões feitos = presença confirmada no mês. Leads recebidos = leads que o corretor aceitou pelo plantão no mês. Por plantão = mensalidades divididas pelos plantões feitos."
      columns={columns}
      rows={pageRows}
      rowKey={(row) => row.brokerId}
      onRowOpen={(row) => setOpenId(row.brokerId)}
      count={visible.length}
      countLabel={["corretor", "corretores"]}
      emptyTitle="Ninguém com esse filtro"
      emptyText="Limpe a busca ou o filtro de produção."
      footer={<LitePagination label="Páginas de produção x plantões" itemNoun="corretores" {...pagination} />}
    />

    <ErpPanel open={open !== null} onOpenChange={(next) => { if (!next) setOpenId(null); }} title={open?.brokerName ?? "Corretor"} description={`Plantões e produção em ${month}`}>
      {open ? <DutyDetails row={open} groupPerShift={summary.perShiftCents} groupMax={max} /> : null}
    </ErpPanel>
  </>;
}

function DutyDetails({ row, groupPerShift, groupMax }: { row: DutyProductionRow; groupPerShift: number | null; groupMax: number }) {
  const compareMax = Math.max(row.perShiftCents ?? 0, groupPerShift ?? 0, 1);
  const verdict = row.perShiftCents === null || groupPerShift === null
    ? null
    : row.perShiftCents >= groupPerShift
      ? `Acima da média do grupo em ${formatCents(row.perShiftCents - groupPerShift)} por plantão.`
      : `Abaixo da média do grupo em ${formatCents(groupPerShift - row.perShiftCents)} por plantão.`;
  return <>
    <div className={page.stats} style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
      <div className={page.stat}><span className={page.statLabel}>Plantões feitos</span><span className={page.statValue}>{fmt(row.worked)}</span><span className={page.statHint}>{plural(row.leadsReceived, "lead recebido", "leads recebidos")}{row.absent ? ` · ${plural(row.absent, "falta", "faltas")}` : ""}</span></div>
      <div className={page.stat}><span className={page.statLabel}>Mensalidades</span><span className={page.statValue}>{formatCents(row.monthlyCents)}</span><span className={page.statHint}>{plural(row.contracts, "contrato", "contratos")} · {plural(row.lives, "vida", "vidas")}</span></div>
    </div>
    {row.perShiftCents !== null && groupPerShift !== null ? <section className={styles.compare} aria-label="Por plantão comparado com o grupo">
      <h3 className={page.sectionTitle}>Por plantão</h3>
      <div className={styles.compareRow}>
        <span>{row.brokerName.split(" ")[0]}</span>
        <span className={styles.bar} aria-hidden="true"><span className={styles.barFill} style={{ width: `${(row.perShiftCents / compareMax) * 100}%` }} /></span>
        <span className={page.numeric}>{formatCents(row.perShiftCents)}</span>
      </div>
      <div className={styles.compareRow}>
        <span className={page.muted}>Média do grupo</span>
        <span className={styles.bar} aria-hidden="true"><span className={styles.compareMuted} style={{ width: `${(groupPerShift / compareMax) * 100}%` }} /></span>
        <span className={page.numeric}>{formatCents(groupPerShift)}</span>
      </div>
      {verdict ? <ErpNote>{verdict}</ErpNote> : null}
    </section> : <ErpNote>{row.worked ? "Sem produção importada para este corretor no mês." : "Estava na escala, mas não tem plantão com presença confirmada no mês."}</ErpNote>}
    {row.monthlyCents > 0 ? <ErpNote>Representa {Math.round((row.monthlyCents / groupMax) * 100)}% da maior produção do grupo.</ErpNote> : null}
  </>;
}
