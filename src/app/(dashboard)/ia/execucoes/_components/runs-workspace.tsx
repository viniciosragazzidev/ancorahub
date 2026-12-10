"use client";

/**
 * Últimas execuções da IA (/ia/execucoes), 1:1 com o artifact "Crescimento: IA acompanhar" (29/11/2026): faixa com as
 * últimas 24 h, abas Todas e Só falhas, tabela paginada na URL e a gaveta com "O que aconteceu", "O que fazer", os
 * dados da chamada e a mensagem técnica recolhida. Só leitura: nada aqui muda dado.
 */
import { useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Activity } from "@/components/icons";

import { PlSheet } from "@/app/(dashboard)/leads/distribuicao/plantao/_components/plantoes-1a1-kit";
import { formatLiteDate } from "@/components/lite/format/date";
import { DotMatrixChart, IconTile, vivoLegendClass, type DotMatrixColumn } from "@/components/lite/vivo";
import { ScrollArea } from "@/components/ui/scroll-area";
import { FilterTabs, ListFoot } from "@/features/comercial-lite/comercial-kit";
import cm from "@/features/comercial-lite/comercial-1a1.module.css";
import { aiRunPurposeLabel, aiRunStatusView, explainAiRun, formatAiRunLatency } from "@/features/ai-qualification/ai-runs-copy";
import type { AiRunRow } from "@/features/ai-qualification/ai-runs-service";
import { cn } from "@/lib/utils";

import ia from "../../_components/ia-1a1.module.css";
import { IaBadge, IaCaretDown, IaMobilePager, IaStrip } from "../../_components/ia-kit";

const COLUMNS = "130px minmax(0, 1.6fr) minmax(0, 1fr) 90px 140px";

function when(value: string | null) {
  return formatLiteDate(value, { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }, "Sem data");
}

function percent(part: number, total: number) {
  if (!total) return "0%";
  return `${((part / total) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
}

function StatusBadge({ status }: { status: string }) {
  const view = aiRunStatusView(status);
  return <IaBadge tone={view.tone}>{view.label}</IaBadge>;
}

export function RunsWorkspace({ rows, onlyFailures, page: current, totalPages, totalItems, pageSize, total24h = 0, failed24h, byHour = [] }: {
  rows: AiRunRow[];
  onlyFailures: boolean;
  page: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  summaryText?: string;
  /** Execuções e falhas das últimas 24 h (a faixa do topo). */
  total24h?: number;
  failed24h: number;
  /** Chamadas por hora nas últimas 24 h (matriz de pontos); vazio quando a consulta não respondeu. */
  byHour?: DotMatrixColumn[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [openId, setOpenId] = useState<string | null>(null);
  const open = openId ? rows.find((row) => row.id === openId) ?? null : null;

  const go = (patch: Record<string, string | null>) => {
    const params = new URLSearchParams(searchParams?.toString() ?? "");
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) params.delete(key);
      else params.set(key, value);
    }
    const query = params.toString();
    startTransition(() => router.push(query ? `${pathname}?${query}` : pathname, { scroll: false }));
  };
  const toPage = (next: number) => go({ pagina: next > 1 ? String(next) : null });

  const explanation = open ? explainAiRun(open) : null;
  const ok24h = Math.max(0, total24h - failed24h);
  const empty = (
    <div className={cm.empty}>
      <p className={cm.emptyTitle}>{onlyFailures ? "Nenhuma falha registrada" : "A IA ainda não foi chamada"}</p>
      <p className={cm.emptyText}>{onlyFailures ? "Quando uma chamada da IA falhar, ela aparece aqui com a causa." : "Cada vez que a IA responder um lead, a chamada aparece aqui."}</p>
    </div>
  );
  const failureLink = open && explanation?.href && open.status !== "success" ? explanation.href : null;

  return (
    <>
      <IaStrip label="Últimas 24 horas" items={[
        { label: "Execuções em 24 h", shortLabel: "Em 24 h", value: total24h.toLocaleString("pt-BR"), detail: "cada chamada da IA" },
        { label: "Falhas em 24 h", shortLabel: "Falhas", value: failed24h.toLocaleString("pt-BR"), detail: `${percent(failed24h, total24h)} das execuções` },
        { label: "Deram certo", value: ok24h.toLocaleString("pt-BR"), detail: `${percent(ok24h, total24h)} das execuções` },
      ]} />

      {byHour.length && total24h > 0 ? (
        <section className={cn(cm.card, cm.daysCard)} aria-label="Execuções por hora">
          <header className={cm.daysHead}>
            <IconTile tone="violet"><Activity aria-hidden="true" /></IconTile>
            <h2 className={cm.daysTitle}>Execuções por hora</h2>
            <span className={vivoLegendClass}>
              <span><i style={{ borderRadius: 2, background: "var(--cat-violet-ink)" }} />Deram certo</span>
              <span><i style={{ borderRadius: 2, background: "var(--cat-violet)", opacity: 0.55 }} />Falharam</span>
              <span>Últimas 24 h</span>
            </span>
          </header>
          <DotMatrixChart
            tone="violet"
            columns={byHour}
            nowIndex={byHour.length - 1}
            peakLabel={(total) => `${total} ${total === 1 ? "execução" : "execuções"}`}
            label={`Execuções da IA por hora nas últimas 24 h: ${total24h} no total, ${failed24h} com falha.`}
          />
        </section>
      ) : null}

      <section className={cm.card} aria-label="Últimas execuções" aria-busy={pending || undefined}>
        <div className={ia.tabsTop}>
          <FilterTabs<"all" | "failures"> label="Filtrar execuções" value={onlyFailures ? "failures" : "all"} onChange={(value) => go({ falhas: value === "failures" ? "1" : null, pagina: null })} items={[
            { value: "all", label: "Todas" },
            { value: "failures", label: "Só falhas" },
          ]} />
        </div>
        <div className={cm.desktopOnly}>
          <ScrollArea orientation="horizontal">
            <div role="table" aria-label="Últimas execuções da IA">
              <div className={cn(cm.row, cm.th)} role="row" style={{ gridTemplateColumns: COLUMNS }}>
                <span role="columnheader">Quando</span><span role="columnheader">Lead</span><span role="columnheader">Modelo</span><span role="columnheader" className={cm.right}>Tempo</span><span role="columnheader">Situação</span>
              </div>
              {rows.length ? rows.map((row) => (
                <div
                  key={row.id}
                  className={cm.row}
                  role="row"
                  tabIndex={0}
                  style={{ gridTemplateColumns: COLUMNS }}
                  onClick={() => setOpenId(row.id)}
                  onKeyDown={(event) => { if (event.key === "Enter" && event.target === event.currentTarget) setOpenId(row.id); }}
                >
                  <span role="cell" className={cm.num}>{when(row.createdAt)}</span>
                  <span role="cell" style={{ minWidth: 0 }}><span className={cm.t1}>{row.leadName ?? "Sem lead"}</span><span className={cm.sub}>{aiRunPurposeLabel(row.purpose)}</span></span>
                  <span role="cell" className={cn(cm.cell, cm.muted)}>{row.model}</span>
                  <span role="cell" className={cn(cm.right, cm.num)}>{formatAiRunLatency(row.latencyMs)}</span>
                  <span role="cell"><StatusBadge status={row.status} /></span>
                </div>
              )) : empty}
            </div>
          </ScrollArea>
          <ListFoot page={current} totalPages={totalPages} total={totalItems} pageSize={pageSize} noun="execuções" onPage={toPage} label="Páginas das execuções" />
        </div>
        <div className={cm.mobileOnly}>
          {rows.map((row) => (
            <button key={row.id} type="button" className={cn(cm.mRow, ia.mButton)} onClick={() => setOpenId(row.id)}>
              <span className={cm.mBody}><span className={cm.t1}>{row.leadName ?? "Sem lead"}</span><span className={cn(cm.sub, cm.num)}>{aiRunPurposeLabel(row.purpose)} · {when(row.createdAt)}</span></span>
              <span className={cn(cm.mEnd, ia.mMeta)}><StatusBadge status={row.status} />{formatAiRunLatency(row.latencyMs)}</span>
            </button>
          ))}
          {rows.length ? null : empty}
          <IaMobilePager page={current} totalPages={totalPages} total={totalItems} pageSize={pageSize} onPage={toPage} />
        </div>
      </section>

      <PlSheet
        open={Boolean(open)}
        onOpenChange={(value) => { if (!value) setOpenId(null); }}
        title={open ? open.leadName ?? "Execução sem lead" : "Execução"}
        description={open ? `${when(open.createdAt)} · ${aiRunPurposeLabel(open.purpose)}` : undefined}
        badges={open ? <StatusBadge status={open.status} /> : null}
        footer={open && (failureLink || open.leadId) ? (
          <>
            {failureLink ? <Link href={failureLink} className={cn(cm.pill, cm.primary, ia.footGrow)}>{explanation?.hrefLabel ?? "Abrir"}</Link> : null}
            {open.leadId ? <Link href={`/leads/${open.leadId}`} className={cn(cm.pill, cm.quiet, !failureLink && ia.footGrow)}>Abrir ficha do lead</Link> : null}
          </>
        ) : undefined}
      >
        {open && explanation ? (
          <>
            <section className={ia.block}>
              <h3 className={ia.bt}>O que aconteceu</h3>
              <p className={ia.bx}>{explanation.title}.</p>
            </section>
            <section className={ia.block}>
              <h3 className={ia.bt}>O que fazer</h3>
              <p className={ia.bx}>{explanation.whatToDo}</p>
            </section>
            <dl className={cn(cm.dl, cm.num)} style={{ gridTemplateColumns: "120px 1fr" }}>
              <dt>Uso</dt><dd>{aiRunPurposeLabel(open.purpose)}</dd>
              <dt>Modelo</dt><dd>{open.model}</dd>
              <dt>Tempo</dt><dd>{formatAiRunLatency(open.latencyMs)}</dd>
              <dt>Tokens</dt><dd>{open.totalTokens.toLocaleString("pt-BR")}</dd>
            </dl>
            {open.errorMessage ? (
              <details className={ia.tech}>
                <summary>Mensagem técnica<IaCaretDown /></summary>
                <code className={ia.code}>{open.errorMessage}</code>
              </details>
            ) : null}
          </>
        ) : null}
      </PlSheet>
    </>
  );
}
