"use client";

/**
 * Peças das "Rotas mais vivas" (29/11/2026; plano docs/implementations/active/2026-11-29-rotas-mais-vivas.md),
 * cópia 1:1 do artifact "Painel vivo" (https://claude.ai/artifact/Y1Dsbtb1KcMWUML7NjTWNm):
 * IconTile, LiveStatCard (com o mini gráfico), ProgressRing, LivePill, AvatarStack, DotMatrixChart, ChevronLink e
 * SegmentedIndicator. As duas últimas adaptam estudos de microinteractions.dev (Juan Di Nella, MIT; ver
 * LICENSE-microinteractions.md). Navegar e trocar o período são ações de nível 0 (FEEDBACK.md): sem som nem vibração.
 */
import Link from "next/link";
import { useLayoutEffect, useRef, useState, type ComponentProps, type CSSProperties, type ReactNode } from "react";

import { CHART_H, CHART_W, liveChart } from "./live-chart";
import s from "./vivo.module.css";

export type VivoTone = "blue" | "violet" | "teal" | "amber" | "pink" | "orange" | "live";

const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");

/** Ícone em quadradinho colorido (fundo da cor a 12%, ícone na tinta da cor). */
export function IconTile({ tone, children, className }: { tone: VivoTone; children: ReactNode; className?: string }) {
  return <span className={cx(s.tone, s.tile, className)} data-tone={tone} aria-hidden="true">{children}</span>;
}

function ChevronMorph() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path className={s.chevC} d="M10 7L15 12L10 17" />
      <path className={s.chevL} d="M8 12H16" />
    </svg>
  );
}

/** Link com o chevron que vira seta no hover e no foco (estudo "Chevron morph"). */
export function ChevronLink({ quiet, className, children, ...props }: ComponentProps<typeof Link> & { quiet?: boolean }) {
  return (
    <Link {...props} className={cx(s.chev, quiet && s.chevQuiet, className)}>
      {children}
      <ChevronMorph />
    </Link>
  );
}

/** Botão com o mesmo chevron (abre gaveta, sem navegar). */
export function ChevronButton({ className, children, ...props }: ComponentProps<"button">) {
  return (
    <button type="button" {...props} className={cx(s.chev, className)}>
      {children}
      <ChevronMorph />
    </button>
  );
}

/** Pílula "Ao vivo" com o ponto pulsando (some com reduced-motion e com o kill-switch). */
export function LivePill({ label = "Ao vivo" }: { label?: string }) {
  return (
    <span className={s.live}>
      <span className={s.liveDot} aria-hidden="true" />
      {label}
    </span>
  );
}

/** Pilha de avatares por iniciais (até `max`, depois "+N"). */
export function AvatarStack({ names, max = 3 }: { names: readonly string[]; max?: number }) {
  const shown = names.slice(0, max);
  const rest = names.length - shown.length;
  return (
    <span className={s.stack} aria-hidden="true">
      {shown.map((name, index) => <span key={`${name}-${index}`}>{initialsOf(name)}</span>)}
      {rest > 0 ? <span className={s.num}>+{rest}</span> : null}
    </span>
  );
}

export function initialsOf(name: string) {
  const parts = name.trim().split(/\s+/).filter((part) => /^[A-Za-zÀ-ÿ]/.test(part));
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1]![0] : "")).toUpperCase() || "?";
}

/** Anel de progresso com a fração no centro ("2/3"). Vermelho só quando `danger` (status, com texto ao lado). */
export function ProgressRing({ done, total, danger, label }: { done: number; total: number; danger?: boolean; label: string }) {
  const r = 18;
  const length = 2 * Math.PI * r;
  const fraction = total > 0 ? Math.min(1, Math.max(0, done / total)) : 0;
  return (
    <span className={s.ring} data-tone={danger ? "danger" : undefined} role="img" aria-label={label}>
      <svg viewBox="0 0 44 44" aria-hidden="true">
        <circle className={s.ringTrack} cx="22" cy="22" r={r} fill="none" strokeWidth="4" />
        <circle className={s.ringArc} cx="22" cy="22" r={r} fill="none" strokeWidth="4" strokeDasharray={length.toFixed(1)} strokeDashoffset={(length * (1 - fraction)).toFixed(1)} />
      </svg>
      <b aria-hidden="true">{done}/{total}</b>
    </span>
  );
}

export type ChartTick = { index: number; label: string };

/** Mini gráfico do cartão de número: área, linha, média, pico, ponto de agora e projeção pontilhada. */
export function LiveChartSvg({ values, nowIndex, project, avgLabel, ticks, label }: {
  values: readonly number[];
  nowIndex?: number | null;
  project?: boolean;
  avgLabel: string;
  ticks: readonly ChartTick[];
  label: string;
}) {
  const chart = liveChart(values, { nowIndex, project });
  if (!chart) return null;
  const { bounds, marker, peak } = chart;
  return (
    <svg className={s.chart} viewBox={`0 0 ${CHART_W} ${CHART_H}`} role="img" aria-label={label}>
      <line className={s.chartGrid} x1={bounds.x0} x2={bounds.x1} y1={bounds.y0} y2={bounds.y0} />
      <line className={s.chartBase} x1={bounds.x0} x2={bounds.x1} y1={bounds.y1} y2={bounds.y1} />
      <text className={s.chartAxis} x="236" y={bounds.y0 + 4} textAnchor="end">{chart.top.toLocaleString("pt-BR")}</text>
      <text className={s.chartAxis} x="236" y={bounds.y1 + 4} textAnchor="end">0</text>
      <path className={s.chartArea} d={chart.area} />
      <line className={s.chartAvg} x1={bounds.x0} x2={bounds.x1} y1={chart.avgY} y2={chart.avgY} />
      <text className={s.chartAvgLabel} x={bounds.x0 + 2} y={chart.avgY - 5}>{avgLabel}</text>
      <path className={s.chartLine} d={chart.line} pathLength={600} />
      {chart.projection ? <path className={s.chartProj} d={chart.projection} /> : null}
      {peak.index !== chart.upto && peak.value > 0 ? (
        <>
          <circle className={s.chartPeakDot} cx={peak.x} cy={peak.y} r="3" />
          <text className={s.chartPeakLabel} x={peak.x} y={peak.y - 8} textAnchor="middle">{peak.value.toLocaleString("pt-BR")}</text>
        </>
      ) : null}
      <line className={s.chartNowLine} x1={marker.x} x2={marker.x} y1={marker.y} y2={bounds.y1} />
      <circle className={s.chartNowRing} cx={marker.x} cy={marker.y} r="8" />
      <circle className={s.chartNowDot} cx={marker.x} cy={marker.y} r="3.5" />
      {ticks.map((tick) => (
        <text key={`${tick.index}-${tick.label}`} className={s.chartAxis} x={chart.x(tick.index)} y="100" textAnchor="middle">{tick.label}</text>
      ))}
    </svg>
  );
}

/** Cartão de número no estilo dos cartões de energia: ícone, nome, contexto à direita; número, unidade, selo; gráfico. */
export function LiveStatCard({ tone, icon, label, meta, metaHref, value, unit, delta, note, chart, className, style }: {
  tone: VivoTone;
  icon: ReactNode;
  label: string;
  /** "Hoje · por hora": período e unidade do gráfico, com o chevron que leva ao detalhe. */
  meta: string;
  metaHref?: string;
  value: string;
  unit: string;
  /** Selo de variação na cor do cartão ("↑ 24%"); sem base de comparação, nada. */
  delta?: string | null;
  note: string;
  chart: ReactNode;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <article className={cx(s.tone, s.lsc, className)} data-tone={tone} style={style}>
      <header className={s.lscHead}>
        <IconTile tone={tone}>{icon}</IconTile>
        <h3>{label}</h3>
        {metaHref ? <ChevronLink href={metaHref} quiet>{meta}</ChevronLink> : <span className={cx(s.chev, s.chevQuiet)}>{meta}</span>}
      </header>
      <div className={s.lscBody}>
        <div>
          <p className={s.lscValue}>
            <strong className={s.num}>{value}</strong>
            <span className={s.lscUnit}>{unit}</span>
            {delta ? <span className={cx(s.delta, s.num)}>{delta}</span> : null}
          </p>
          <p className={cx(s.lscNote, s.num)}>{note}</p>
        </div>
        {chart}
      </div>
    </article>
  );
}

export type DotMatrixColumn = { label: string; primary: number; secondary: number };

/**
 * Matriz de pontos por coluna (Fulcrum e Fintrack): cada ponto vale `unit` (o maior total cabe em `rows` pontos).
 * `primary` usa a tinta da cor e `secondary` a cor a 55%; colunas depois de `nowIndex` ficam hachuradas.
 */
export function DotMatrixChart({ tone, columns, nowIndex, rows = 8, peakLabel, label }: {
  tone: VivoTone;
  columns: readonly DotMatrixColumn[];
  nowIndex: number;
  rows?: number;
  peakLabel?: (total: number) => string;
  label: string;
}) {
  const totals = columns.map((column) => column.primary + column.secondary);
  const max = Math.max(0, ...totals);
  const unit = Math.max(1, Math.ceil(max / rows));
  const peakIndex = max > 0 ? totals.indexOf(max) : -1;
  return (
    <div className={s.tone} data-tone={tone} style={{ ["--dm-cols" as string]: columns.length }}>
      <div className={s.dm} role="img" aria-label={label}>
        {columns.map((column, index) => {
          const primary = Math.round(column.primary / unit);
          const secondary = Math.round(column.secondary / unit);
          return (
            <div key={column.label} className={s.dmCol} data-now={index === nowIndex ? "true" : undefined} data-future={nowIndex >= 0 && index > nowIndex ? "true" : undefined}>
              {Array.from({ length: rows }, (_, row) => (
                <i
                  key={row}
                  data-k={row < primary ? "primary" : row < primary + secondary ? "secondary" : undefined}
                  style={{ animationDelay: `${200 + index * 24 + row * 12}ms` }}
                />
              ))}
              {index === peakIndex && peakLabel ? <span className={cx(s.dmPeak, s.num)}>{peakLabel(max)}</span> : null}
            </div>
          );
        })}
      </div>
      <div className={s.dmLabels} aria-hidden="true">
        {columns.map((column, index) => <span key={column.label} className={s.num} data-now={index === nowIndex ? "true" : undefined}>{column.label}</span>)}
      </div>
    </div>
  );
}

/** Legenda com amostra hachurada (o que ainda não chegou ou ainda está com a IA). */
export function HatchSwatch() {
  return <i className={s.swatchHatch} aria-hidden="true" />;
}

export const vivoLegendClass = s.legend;

export type SegmentedOption = { value: string; label: string; href?: string };

/**
 * Segmentado com o fundo que desliza até a opção escolhida (estudo "Tab indicator", adaptado a links e botões).
 * A escolha muda na hora do clique (o fundo já sai andando enquanto a página carrega) e volta a seguir `active`.
 */
export function SegmentedIndicator({ label, options, active, onSelect, className }: {
  label: string;
  options: readonly SegmentedOption[];
  active: string;
  onSelect?: (value: string) => void;
  className?: string;
}) {
  const [picked, setPicked] = useState<{ value: string; from: string } | null>(null);
  const current = picked && picked.from === active ? picked.value : active;
  const rootRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLSpanElement>(null);
  const placedRef = useRef(false);

  useLayoutEffect(() => {
    const root = rootRef.current;
    const thumb = thumbRef.current;
    if (!root || !thumb) return;
    const place = () => {
      const target = root.querySelector<HTMLElement>(`[data-seg-value="${CSS.escape(current)}"]`);
      if (!target) return;
      const instant = !placedRef.current;
      if (instant) thumb.style.transition = "none";
      thumb.style.width = `${target.offsetWidth}px`;
      thumb.style.transform = `translateX(${target.offsetLeft}px)`;
      if (instant) {
        void thumb.offsetWidth;
        thumb.style.transition = "";
      }
      placedRef.current = true;
      root.dataset.ready = "true";
    };
    place();
    // O observador avisa uma vez ao começar; só os avisos seguintes (fonte carregada, largura mudou) reposicionam sem animar.
    let first = true;
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => {
      if (first) { first = false; return; }
      placedRef.current = false;
      place();
    });
    observer?.observe(root);
    return () => observer?.disconnect();
  }, [current, options]);

  return (
    <div ref={rootRef} role="group" aria-label={label} className={cx(s.seg, className)}>
      <span ref={thumbRef} className={s.segThumb} aria-hidden="true" />
      {options.map((option) => {
        const on = option.value === current;
        const choose = () => setPicked({ value: option.value, from: active });
        return option.href && !onSelect ? (
          <Link key={option.value} href={option.href} className={s.segBtn} data-seg-value={option.value} aria-current={on ? "true" : undefined} onClick={choose}>{option.label}</Link>
        ) : (
          <button key={option.value} type="button" className={s.segBtn} data-seg-value={option.value} aria-pressed={on} onClick={() => { choose(); onSelect?.(option.value); }}>{option.label}</button>
        );
      })}
    </div>
  );
}
