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

import { Activity, AlertTriangle, ArrowDownLeft, ArrowUpRight, BarChart3, Blocks, Building2, CalendarDays, CheckCircle2, ClipboardCheck, Filter, History, Hourglass, ListOrdered, Phone, PhoneCall, Receipt, Route, Scale, ShieldCheck, ShoppingBag, Shuffle, Target, Timer, UserPlus, Users, Wallet, XCircle } from "@/components/icons";

import { CHART_H, CHART_W, liveChart } from "./live-chart";
import s from "./vivo.module.css";

export type VivoTone = "blue" | "violet" | "teal" | "amber" | "pink" | "orange" | "live" | "neutral";

const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");

/** Ícone em quadradinho colorido (fundo da cor a 12%, ícone na tinta da cor). */
export function IconTile({ tone, children, className, size }: { tone: VivoTone; children: ReactNode; className?: string; /** "sm": 24px, para cabeçalho de coluna (Leads vivo). */ size?: "sm" }) {
  return <span className={cx(s.tone, s.tile, size === "sm" && s.tileSm, className)} data-tone={tone} aria-hidden="true">{children}</span>;
}

/** Chevron do fim da linha: vira seta quando a linha (tr, li, [role=row], botão ou link) está sob o ponteiro. */
export function RowChevron({ className }: { className?: string }) {
  return (
    <span className={cx(s.rowChev, className)} aria-hidden="true">
      <svg viewBox="0 0 24 24"><path className={s.chevC} d="M10 7L15 12L10 17" /><path className={s.chevL} d="M8 12H16" /></svg>
    </span>
  );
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
export function AvatarStack({ names, max = 3, size }: { names: readonly string[]; max?: number; /** "sm": 24px, para linha de 12px (pulso do /conversas). */ size?: "sm" }) {
  const shown = names.slice(0, max);
  const rest = names.length - shown.length;
  return (
    <span className={cx(s.stack, size === "sm" && s.stackSm)} aria-hidden="true">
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
export function ProgressRing({ done, total, danger, label, size }: { done: number; total: number; danger?: boolean; label: string; /** "lg": 56px, ao lado de um número (perfil do membro, Equipe vivo). */ size?: "lg" }) {
  const r = 18;
  const length = 2 * Math.PI * r;
  const fraction = total > 0 ? Math.min(1, Math.max(0, done / total)) : 0;
  return (
    <span className={cx(s.ring, size === "lg" && s.ringLg)} data-tone={danger ? "danger" : undefined} role="img" aria-label={label}>
      <svg viewBox="0 0 44 44" aria-hidden="true">
        <circle className={s.ringTrack} cx="22" cy="22" r={r} fill="none" strokeWidth="4" />
        <circle className={s.ringArc} cx="22" cy="22" r={r} fill="none" strokeWidth="4" strokeDasharray={length.toFixed(1)} strokeDashoffset={(length * (1 - fraction)).toFixed(1)} />
      </svg>
      {/* "12/18" já vaza do anel de 44px (08/12/2026): a partir de 5 caracteres o centro mostra a porcentagem (o rótulo fica com a fração). */}
      <b aria-hidden="true">{`${done}/${total}`.length > 4 ? `${Math.round(fraction * 100)}%` : `${done}/${total}`}</b>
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
      <path className={s.chartLine} d={chart.line} pathLength={600} />
      {chart.projection ? <path className={s.chartProj} d={chart.projection} /> : null}
      {/* Rótulo da média por cima da linha e com contorno da cor do cartão: com projeção vai no canto direito (onde só passa o
          pontilhado); sem projeção o ponto de agora fica no canto direito, então o rótulo vai para o esquerdo. */}
      <text className={s.chartAvgLabel} x={chart.projection ? bounds.x1 - 2 : bounds.x0 + 2} y={chart.avgY - 5} textAnchor={chart.projection ? "end" : "start"}>{avgLabel}</text>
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

export type DotMatrixColumn = { label: string; primary: number; secondary: number; /** Chave única quando o rótulo se repete (dias de meses diferentes). */ key?: string; /** Rótulo fica só para leitor de tela (30 dias não cabem embaixo). */ hideLabel?: boolean };

/**
 * Matriz de pontos por coluna (Fulcrum e Fintrack): cada ponto vale `unit` (o maior total cabe em `rows` pontos).
 * `primary` usa a tinta da cor e `secondary` a cor a 55%; colunas depois de `nowIndex` ficam hachuradas.
 */
export function DotMatrixChart({ tone, columns, nowIndex, rows = 8, peakLabel, label, band }: {
  tone: VivoTone;
  columns: readonly DotMatrixColumn[];
  nowIndex: number;
  rows?: number;
  peakLabel?: (total: number) => string;
  label: string;
  /** Faixa sombreada atrás das colunas `from` a `to` (inclusive), ex.: o horário quente. A legenda fica com quem usa. */
  band?: { from: number; to: number } | null;
}) {
  const totals = columns.map((column) => column.primary + column.secondary);
  const max = Math.max(0, ...totals);
  const unit = Math.max(1, Math.ceil(max / rows));
  const peakIndex = max > 0 ? totals.indexOf(max) : -1;
  return (
    <div className={s.tone} data-tone={tone} style={{ ["--dm-cols" as string]: columns.length }}>
      <div className={s.dm} role="img" aria-label={label}>
        {band && band.to >= band.from ? (
          <span
            className={s.dmBand}
            aria-hidden="true"
            style={{ ["--band-from" as string]: band.from, ["--band-span" as string]: band.to - band.from + 1 }}
          />
        ) : null}
        {columns.map((column, index) => {
          const primary = Math.round(column.primary / unit);
          const secondary = Math.round(column.secondary / unit);
          return (
            <div key={column.key ?? column.label} className={s.dmCol} data-now={index === nowIndex ? "true" : undefined} data-future={nowIndex >= 0 && index > nowIndex ? "true" : undefined}>
              {Array.from({ length: rows }, (_, row) => (
                <i
                  key={row}
                  data-k={row < primary ? "primary" : row < primary + secondary ? "secondary" : undefined}
                  style={{ animationDelay: `${200 + index * 24 + row * 12}ms` }}
                />
              ))}
              {index === peakIndex && peakLabel ? <span className={cx(s.dmPeak, s.num)} data-edge={index === 0 ? "start" : index === columns.length - 1 ? "end" : undefined}>{peakLabel(max)}</span> : null}
            </div>
          );
        })}
      </div>
      <div className={s.dmLabels} aria-hidden="true">
        {columns.map((column, index) => <span key={column.key ?? column.label} className={s.num} data-now={index === nowIndex ? "true" : undefined} data-hide={column.hideLabel ? "true" : undefined}>{column.label}</span>)}
      </div>
    </div>
  );
}

/** Legenda com amostra hachurada (o que ainda não chegou ou ainda está com a IA). */
export function HatchSwatch() {
  return <i className={s.swatchHatch} aria-hidden="true" />;
}

export const vivoLegendClass = s.legend;

export type SegmentedOption = { value: string; label: ReactNode; href?: string };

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

// ─── Faixa viva, situação com ponto e segurar para confirmar (Comercial vivo, 29/11/2026) ─────────────────────────
// Cópia 1:1 do artifact "Comercial vivo" (https://claude.ai/artifact/5kvxQEur4m6GG68v5fbfwk).

/** Ícone de um número pelo nome dele (uma tabela só, para as telas não escolherem ícone uma a uma). */
export function statIcon(label: string): ReactNode {
  const text = label.toLocaleLowerCase("pt-BR");
  const pick = (): typeof Wallet => {
    if (/entrada/.test(text)) return ArrowDownLeft;
    if (/saída|saida/.test(text)) return ArrowUpRight;
    if (/variaç|variac|participaç/.test(text)) return Scale;
    if (/cancel|encerrad|recusad|rejeit|estorn|divergên|vencid/.test(text)) return XCircle;
    if (/aguard|pendent|sem progresso|sem conferên|sem evid|mais antigo/.test(text)) return Hourglass;
    if (/a conferir|confer|revis/.test(text)) return ClipboardCheck;
    if (/atingid|implantad|aplicad|convertid|fechad|emitid|aprovad/.test(text)) return CheckCircle2;
    if (/receita|valor|recebid|liquidad|pago|total|ticket|previsto|concedido|compensad|volume|a pagar|saldo/.test(text)) return Wallet;
    if (/venda/.test(text)) return ShoppingBag;
    if (/meta/.test(text)) return Target;
    if (/ativa|vigente|andamento|abert|novas/.test(text)) return Activity;
    if (/cliente|participant|perfis|corretor|pessoa/.test(text)) return Users;
    if (/operadora/.test(text)) return Building2;
    if (/parcela|movimento|repasse|recibo|lote|linha/.test(text)) return Receipt;
    if (/mês|mes |período|periodo|competên|dia|último|ultimo|situação|estado/.test(text)) return CalendarDays;
    if (/módulo|modulo/.test(text)) return Blocks;
    if (/lead/.test(text)) return UserPlus;
    // Leads vivo (29/11/2026): números da distribuição, do plantão e das ligações.
    if (/cobertura/.test(text)) return ShieldCheck;
    if (/fila/.test(text)) return ListOrdered;
    if (/prazo|aceite|tempo/.test(text)) return Timer;
    if (/regra|roteamento|ddd/.test(text)) return Route;
    if (/desqualific/.test(text)) return Filter;
    if (/distribui|ranking/.test(text)) return Shuffle;
    if (/falh|erro/.test(text)) return AlertTriangle;
    if (/evento|histór|histor/.test(text)) return History;
    if (/atendid/.test(text)) return PhoneCall;
    if (/ligaç|ligac/.test(text)) return Phone;
    return BarChart3;
  };
  const Icon = pick();
  return <Icon aria-hidden="true" />;
}

/** "R$ 61,4 mil" vira prefixo "R$", número "61,4" e unidade "mil"; o resto passa como está. */
export function splitMoney(value: ReactNode): { prefix?: string; main: ReactNode; suffix?: string } {
  if (typeof value !== "string") return { main: value };
  const match = /^(-?)R\$\s?(.+?)(?:\s(mil|mi))?$/.exec(value.trim());
  if (!match) return { main: value };
  return { prefix: "R$", main: `${match[1]}${match[2]}`, suffix: match[3] };
}

export type VivoStatItem = {
  label: string;
  value: ReactNode;
  unit?: string;
  detail?: ReactNode;
  tone?: VivoTone;
  icon?: ReactNode;
  /** Cor de status no valor (sempre com texto): "Ranking ligado" em verde, dias sem cobertura em âmbar. */
  valueTone?: "success" | "warning" | "danger";
  /** Valor em palavra ("Ligada"), num corpo menor que o de número. */
  text?: boolean;
  /** O número abre a gaveta com a configuração dele ("Ajustar" com o chevron). */
  action?: { label: string; onClick: () => void };
  /** A célula toda é um link para a tela do número (hub do Atendimento IA, Crescimento vivo 29/11/2026). */
  href?: string;
};

/** Um número da faixa viva: tile colorido e nome, número com prefixo e unidade menores, nota curta. */
export function VivoStat({ label, value, unit, detail, tone, icon, valueTone, text, action, href }: VivoStatItem) {
  const { prefix, main, suffix } = splitMoney(value);
  const after = unit ?? suffix;
  const body = (
    <>
      <div className={s.vstatHead}>
        <span className={s.tile} aria-hidden="true">{icon ?? statIcon(label)}</span>
        <p className={s.vstatLabel}>{label}</p>
      </div>
      <p className={s.vstatValue}>
        {prefix ? <span className={s.vstatUnit}>{prefix}</span> : null}
        <strong className={cx(s.num, text && s.vstatText)} data-tone={valueTone}>{main}</strong>
        {after ? <span className={s.vstatUnit}>{after}</span> : null}
      </p>
      {detail ? <p className={cx(s.vstatNote, s.num)}>{detail}</p> : null}
      {action ? <span className={cx(s.chev, s.vstatAction)}>{action.label}<ChevronMorph /></span> : null}
    </>
  );
  if (href && !action) {
    return <Link href={href} className={cx(s.tone, s.vstat, s.vstatBtn, s.vstatLink)} data-tone={tone} data-auto={tone ? undefined : ""}>{body}</Link>;
  }
  return action ? (
    <button type="button" className={cx(s.tone, s.vstat, s.vstatBtn)} data-tone={tone} data-auto={tone ? undefined : ""} onClick={action.onClick} aria-haspopup="dialog">{body}</button>
  ) : (
    <div className={cx(s.tone, s.vstat)} data-tone={tone} data-auto={tone ? undefined : ""}>{body}</div>
  );
}

export type SegmentBarPart = { key: string; label: string; value: number };

/**
 * Barra segmentada com legenda (Tessera "Logged, Planned, Free"): uma cor de categoria, do mais forte ao mais claro;
 * `rest` fica neutra no fim. Sem total, nada.
 */
export function SegmentBar({ tone, parts, rest, label }: { tone: VivoTone; parts: readonly SegmentBarPart[]; rest?: SegmentBarPart | null; label: string }) {
  const all = rest ? [...parts, rest] : [...parts];
  const total = all.reduce((sum, part) => sum + Math.max(0, part.value), 0);
  if (total <= 0) return null;
  const level = (index: number) => (rest && index === all.length - 1 ? "rest" : String(Math.min(index, 2)));
  return (
    <div className={cx(s.tone, s.sbar)} data-tone={tone} role="group" aria-label={label}>
      <div className={s.sbarTrack} aria-hidden="true">
        {all.map((part, index) => part.value > 0 ? (
          <span key={part.key} data-level={level(index)} style={{ flexGrow: part.value }} />
        ) : null)}
      </div>
      <span className={s.legend}>
        {all.map((part, index) => (
          <span key={part.key} className={s.num}>
            <i className={s.sbarSwatch} data-level={level(index)} aria-hidden="true" />
            {part.label} {part.value.toLocaleString("pt-BR")}
          </span>
        ))}
      </span>
    </div>
  );
}

/** Faixa de números num cartão só, com divisórias finas; sem tom definido, os números alternam azul, violeta, verde-água e âmbar. */
export function VivoStrip({ items, label = "Resumo", children, className, size }: { items?: VivoStatItem[]; label?: string; children?: ReactNode; className?: string; /** "sm": faixa estreita (ficha do lead em /conversas, Conversas vivo 29/11/2026). */ size?: "sm" }) {
  return (
    <section className={cx(s.strip, size === "sm" && s.stripSm, className)} aria-label={label}>
      {items ? items.map((item) => <VivoStat key={item.label} {...item} />) : children}
    </section>
  );
}

export type StatusTone = "neutral" | "success" | "warning" | "danger" | "info";

/** Situação em pílula com ponto (sempre com texto; cor só de status). */
export function StatusDot({ tone = "neutral", children, className }: { tone?: StatusTone; children: ReactNode; className?: string }) {
  return <span className={cx(s.sdot, className)} data-tone={tone === "neutral" ? undefined : tone}>{children}</span>;
}

/**
 * Botão de segurar para confirmar (estudo "Hold to confirm" de microinteractions.dev, Juan Di Nella, MIT): a ação só
 * acontece depois de `duration` ms pressionado, com o mouse, o dedo, Enter ou Espaço. Soltar antes cancela.
 */
export function HoldConfirmButton({ onConfirm, children, holdingLabel = "Segure…", duration = 1000, className, disabled, tone, hintId }: {
  onConfirm: () => void;
  children: ReactNode;
  holdingLabel?: ReactNode;
  duration?: number;
  className?: string;
  disabled?: boolean;
  tone?: string;
  /** Id do texto "Segure para confirmar" ao lado, ligado por aria-describedby. */
  hintId?: string;
}) {
  const [holding, setHolding] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setHolding(false);
  };
  const start = () => {
    if (disabled || timer.current) return;
    setHolding(true);
    timer.current = setTimeout(() => {
      timer.current = null;
      setHolding(false);
      onConfirm();
    }, duration);
  };
  return (
    <button
      type="button"
      className={cx(s.hold, className)}
      data-tone={tone}
      data-holding={holding ? "true" : undefined}
      disabled={disabled}
      aria-describedby={hintId}
      style={{ ["--hold-ms" as string]: `${duration}ms` }}
      onPointerDown={(event) => { if (event.button === 0) start(); }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onKeyDown={(event) => { if ((event.key === "Enter" || event.key === " ") && !event.repeat) { event.preventDefault(); start(); } }}
      onKeyUp={(event) => { if (event.key === "Enter" || event.key === " ") stop(); }}
    >
      <span className={s.holdFill} aria-hidden="true" />
      <span className={s.holdLabel}>{holding ? holdingLabel : children}</span>
    </button>
  );
}

/**
 * Sublinhado que desliza entre abas (estudo "Tab indicator"). Devolve a ref da lista e a do traço; a aba ativa é a que
 * tiver `aria-pressed="true"` ou `aria-current`.
 */
export function useSlidingUnderline(active: string) {
  const listRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLSpanElement>(null);
  const placed = useRef(false);
  useLayoutEffect(() => {
    const list = listRef.current;
    const bar = barRef.current;
    if (!list || !bar) return;
    const place = (instant: boolean) => {
      const target = list.querySelector<HTMLElement>('[aria-pressed="true"], [aria-current="true"], [aria-current="page"]');
      if (!target) { bar.style.opacity = "0"; return; }
      if (instant) bar.style.transition = "none";
      bar.style.opacity = "1";
      bar.style.width = `${Math.max(0, target.offsetWidth - 16)}px`;
      bar.style.transform = `translateX(${target.offsetLeft + 8}px)`;
      if (instant) { void bar.offsetWidth; bar.style.transition = ""; }
      list.dataset.ready = "true";
    };
    place(!placed.current);
    placed.current = true;
    let first = true;
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => {
      if (first) { first = false; return; }
      place(true);
    });
    observer?.observe(list);
    return () => observer?.disconnect();
  }, [active]);
  return { listRef, barRef, barClassName: s.underline };
}

// ─── Borda que arrasta (Conversas vivo, 29/11/2026) ─────────────────────────────────────────────────────────────
// Cópia 1:1 do artifact "Conversas vivo" (https://claude.ai/artifact/CQLuuYmKZkDPPMJ5Vo1scP).

/**
 * Alça para mudar a largura de uma coluna (estudo "Resize handle" de microinteractions.dev, Juan Di Nella, MIT; ver
 * LICENSE-microinteractions.md): arraste com o mouse ou o dedo, ou use as setas (16px; 48px com Shift) e Home/End.
 * Funciona com o zoom da gestão: o deslocamento é medido na escala da coluna. Quem usa guarda a largura (onCommit).
 */
export function ResizeHandle({ value, min, max, onChange, onCommit, label, className }: {
  value: number;
  min: number;
  max: number;
  onChange: (width: number) => void;
  /** Ao soltar ou ao mudar pelo teclado: hora de guardar a largura. */
  onCommit?: (width: number) => void;
  label: string;
  className?: string;
}) {
  const drag = useRef<{ startX: number; start: number; scale: number; last: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const clamp = (width: number) => Math.round(Math.min(max, Math.max(min, width)));
  return (
    <span
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      tabIndex={0}
      className={cx(s.resize, className)}
      data-dragging={dragging ? "true" : undefined}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        const column = event.currentTarget.parentElement;
        const rect = column?.getBoundingClientRect();
        const scale = column && rect && column.offsetWidth > 0 ? rect.width / column.offsetWidth : 1;
        drag.current = { startX: event.clientX, start: value, scale: scale || 1, last: value };
        event.currentTarget.setPointerCapture(event.pointerId);
        setDragging(true);
      }}
      onPointerMove={(event) => {
        const current = drag.current;
        if (!current) return;
        const next = clamp(current.start + (event.clientX - current.startX) / current.scale);
        if (next !== current.last) {
          current.last = next;
          onChange(next);
        }
      }}
      onPointerUp={(event) => {
        const current = drag.current;
        drag.current = null;
        setDragging(false);
        if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
        if (current) onCommit?.(current.last);
      }}
      onPointerCancel={() => { drag.current = null; setDragging(false); }}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 48 : 16;
        const next = event.key === "ArrowLeft" ? clamp(value - step)
          : event.key === "ArrowRight" ? clamp(value + step)
            : event.key === "Home" ? min
              : event.key === "End" ? max
                : null;
        if (next === null) return;
        event.preventDefault();
        onChange(next);
        onCommit?.(next);
      }}
    >
      <i aria-hidden="true" />
    </span>
  );
}

// ─── Capa do perfil e "Próximos" (Equipe vivo, 29/11/2026) ─────────────────────────────────────────────────────────
// Cópia 1:1 do artifact "Equipe vivo" (https://claude.ai/artifact/FJB7SAJ5mMCQVsoa37K19P). O degradê da capa é um dos
// dois lugares liberados (regra de 29/11/2026): só os tons suaves da paleta (--cat-*-soft), nunca arco-íris forte.

export type CoverFact = { label: string; value: ReactNode; detail?: ReactNode; /** Some no celular (o dado já aparece na linha da capa). */ hideOnPhone?: boolean };

/** Selo neutro da linha da capa (função, unidade). */
export function CoverChip({ children }: { children: ReactNode }) {
  return <span className={s.coverChip}>{children}</span>;
}

/**
 * Capa do perfil do membro: faixa em degradê suave, avatar sobreposto (iniciais), nome, linha de selos, ações à
 * direita e os fatos em tiles (até 4 por linha; 2 no celular). Sem dado, o fato nem entra: quem chama decide.
 */
export function ProfileCover({ name, line, actions, facts, avatar }: { name: string; line?: ReactNode; actions?: ReactNode; facts?: readonly CoverFact[]; /** No lugar das iniciais (o logo da equipe, 30/11/2026). */ avatar?: ReactNode }) {
  const shown = facts ?? [];
  return (
    <section className={s.cover} aria-label={name}>
      <div className={s.coverBand} aria-hidden="true" />
      <div className={s.coverBody}>
        <span className={s.coverAvatar} aria-hidden="true">{avatar ?? initialsOf(name)}</span>
        <div className={s.coverId}>
          <h1>{name}</h1>
          {line ? <div className={s.coverLine}>{line}</div> : null}
        </div>
        {actions ? <div className={s.coverActions}>{actions}</div> : null}
      </div>
      {shown.length ? (
        <div className={s.coverFacts} style={{ ["--cover-cols" as string]: Math.min(4, shown.length) }}>
          {shown.map((fact) => (
            <div key={fact.label} className={cx(s.coverFact, fact.hideOnPhone && s.coverFactDesk)}>
              <span className={s.coverFactLabel}>{fact.label}</span>
              <span className={s.coverFactValue}>{fact.value}</span>
              {fact.detail ? <span className={s.coverFactDetail}>{fact.detail}</span> : null}
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}

export type UpcomingItem = { key: string; tone: VivoTone; icon: ReactNode; title: ReactNode; detail?: ReactNode; href?: string };

/** "Próximos" (Tessera "Upcoming"): tile colorido por tipo (plantão, retorno, tarefas), título e quando. */
export function UpcomingList({ items }: { items: readonly UpcomingItem[] }) {
  return (
    <ul className={s.upList}>
      {items.map((item) => {
        const body = (
          <>
            <IconTile tone={item.tone}>{item.icon}</IconTile>
            <span className={s.upBody}>
              <span className={s.upTitle}>{item.title}</span>
              {item.detail ? <span className={s.upDetail}>{item.detail}</span> : null}
            </span>
            {item.href ? <RowChevron /> : null}
          </>
        );
        return <li key={item.key} className={s.upItem}>{item.href ? <Link href={item.href} className={s.upLink}>{body}</Link> : body}</li>;
      })}
    </ul>
  );
}
