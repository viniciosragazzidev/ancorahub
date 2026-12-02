"use client";

/**
 * Área "Sem resposta" (30/11/2026), cópia 1:1 do artifact "Sem resposta" (https://claude.ai/artifact/4P5dyLufXQy8L1NnwY3TiF):
 * cabeçalho com período e fila, "Esperando agora" por degrau, a faixa do período, a tabela por corretor (abre a gaveta
 * do corretor) e os casos (abrem a gaveta do lead). Dados reais de `features/customer-waiting/attention.ts`; regras puras
 * em `attention-rules.ts`. Ações do lead: as do radar Esfriando (Cobrar corretor, Redistribuir, Assumir), com o mesmo
 * escopo checado no servidor.
 */
import Link from "next/link";
import { LeadOriginSection } from "@/features/broker-workspace/components/light-lead-detail/lead-origin-section";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { brokerProfileHref } from "@/components/broker-profile-link";
import {
  ATTENTION_PERIOD_LABELS,
  ATTENTION_REASON_FILTERS,
  ATTENTION_REASON_LABELS,
  ATTENTION_REASONS,
  attentionRedistributeHint,
  attentionStep,
  attentionStepLabel,
  attentionStepTone,
  clientAskedLabel,
  countByReason,
  formatWhen,
  initialsOf,
  noticeLabel,
  noticeReadLabel,
  whatsappNoticeLabel,
  worstLabel,
  type AttentionBrokerRow,
  type AttentionCase,
  type AttentionPeriodKey,
  type AttentionReason,
  type AttentionStep,
} from "@/features/customer-waiting/attention-rules";
import type { AttentionData } from "@/features/customer-waiting/attention";
import { askClientAboutBrokerAction, askClientsAboutBrokerAction } from "@/features/customer-waiting/attention-actions";
import { LiteActionButton } from "@/components/lite/controls";
import { formatBusinessMinutes } from "@/features/customer-waiting/waiting-list-rules";
import { COOLING_ACTION_LABELS, coolingActionsFor, type CoolingActionId } from "@/features/leads/cooling-lead-actions-rules";
import type { LeadWorkspaceItem } from "@/features/leads/components/lead-workspace-types";

import { CoolingActionBody } from "../leads-lite-cooling-actions";
import css from "./sem-resposta.module.css";

export type AttentionViewProps = {
  data: AttentionData;
  period: { key: AttentionPeriodKey; from: string; to: string; error: string | null };
  queues: { id: string; name: string }[];
  queueId: string | null;
  viewer: { role: string; userId: string };
  /** Prévia do laboratório: sem ações que gravam. */
  preview?: boolean;
};

const BASE = "/leads/sem-resposta";
const CASES_PAGE = 25;
const BROKERS_PAGE = 8;
const nf = new Intl.NumberFormat("pt-BR");
const LEVEL_CLASS = [css.l0, css.l1, css.l2, css.l3, css.l4];

/* Ícones do artifact (traço 2, cantos redondos) */
const svg = (children: ReactNode) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);
const ChevronRight = () => svg(<path d="m9 6 6 6-6 6" />);
const ChevronDown = () => svg(<path d="m6 9 6 6 6-6" />);
const ClockIcon = () => svg(<><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>);
const ReplyIcon = () => svg(<><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></>);
const ChatXIcon = () => svg(<><path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" /><path d="m15 9-6 6" /><path d="m9 9 6 6" /></>);
const ShuffleIcon = () => svg(<><path d="M2 18h1.4c1.3 0 2.5-.6 3.3-1.7l6.1-8.6c.7-1.1 2-1.7 3.3-1.7H22" /><path d="m18 2 4 4-4 4" /><path d="M2 6h1.9c1.5 0 2.9.9 3.6 2.2" /><path d="M22 18h-5.9c-1.3 0-2.6-.7-3.3-1.8l-.5-.8" /><path d="m18 14 4 4-4 4" /></>);
const TimerIcon = () => svg(<><path d="M10 2h4" /><path d="M12 14l3-3" /><circle cx="12" cy="14" r="8" /></>);
const ChatIcon = () => svg(<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />);
const MoreIcon = () => svg(<><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>);
const SwapIcon = () => svg(<><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="m19 8 3 3-3 3" /><path d="M22 11h-6" /></>);
const UserIcon = () => svg(<><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></>);
const CloseIcon = () => svg(<><path d="M18 6 6 18" /><path d="m6 6 12 12" /></>);

const ACTION_ORDER: CoolingActionId[] = ["nudge", "redistribute", "assume"];
/** Quem pergunta ao cliente: os mesmos que abrem a área (o servidor confere o escopo de novo). */
const canOpenAsk = (role: string) => ["director", "manager", "supervisor"].includes(role);

function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => { if (ref.current && !ref.current.contains(event.target as Node)) close(); };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") close(); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open, close]);
  return ref;
}

/** Gaveta lateral do artifact, fora da moldura (portal com .arc-venancor). */
function Drawer({ labelId, onClose, children }: { labelId: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return createPortal(
    <div className={`arc-venancor ${css.layer}`} data-skin="diretor">
      <button type="button" className={css.backdrop} aria-label="Fechar" tabIndex={-1} onClick={onClose} />
      <aside className={css.drawer} role="dialog" aria-modal="true" aria-labelledby={labelId}>{children}</aside>
    </div>,
    document.body,
  );
}

function CloseButton({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLButtonElement | null>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  return <button ref={ref} className={css.close} type="button" aria-label="Fechar" onClick={onClose}><CloseIcon /></button>;
}

function hrefWith(current: { periodo: AttentionPeriodKey; de: string; ate: string; fila: string | null }, patch: Partial<{ periodo: AttentionPeriodKey; de: string; ate: string; fila: string | null }>) {
  const next = { ...current, ...patch };
  const params = new URLSearchParams();
  if (next.periodo !== "7d") params.set("periodo", next.periodo);
  if (next.periodo === "custom") { params.set("de", next.de); params.set("ate", next.ate); }
  if (next.fila) params.set("fila", next.fila);
  const query = params.toString();
  return query ? `${BASE}?${query}` : BASE;
}

/** Coluna "Último aviso": o aviso do vigia; sem ele, o WhatsApp ao corretor (a volta do cliente avisa na hora). */
const noticeMain = (item: AttentionCase, now: Date) => (item.notice || !item.whatsappNoticeAt ? noticeLabel(item.notice, now) : whatsappNoticeLabel(item.whatsappNoticeAt, now));
/** Segunda linha: WhatsApp ao corretor, pergunta ao cliente ou leitura do aviso, nessa ordem. */
const noticeSub = (item: AttentionCase, now: Date) =>
  [item.notice ? whatsappNoticeLabel(item.whatsappNoticeAt, now) : "", clientAskedLabel(item.clientAskedAt, now), noticeReadLabel(item.brokerReadAt, now)].find(Boolean) ?? "";

/** Motivo que a linha mostra: o do filtro, senão o principal. */
const shownReason = (item: AttentionCase, motive: AttentionReason | "all") => (motive !== "all" && item.reasons.includes(motive) ? motive : item.reasons[0]!);

export function AttentionView({ data, period, queues, queueId, viewer, preview = false }: AttentionViewProps) {
  const router = useRouter();
  const now = useMemo(() => new Date(data.now), [data.now]);
  const settings = data.settings;
  const [motive, setMotive] = useState<AttentionReason | "all">("all");
  const [step, setStep] = useState<AttentionStep | null>(null);
  const [shownCases, setShownCases] = useState(CASES_PAGE);
  const [allBrokers, setAllBrokers] = useState(false);
  const [brokerId, setBrokerId] = useState<string | null>(null);
  const [lead, setLead] = useState<{ id: string; action: CoolingActionId | null } | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [queueOpen, setQueueOpen] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const queueRef = useDismiss(queueOpen, () => setQueueOpen(false));
  const customRef = useDismiss(customOpen, () => setCustomOpen(false));
  const menuRef = useDismiss(menuFor !== null, () => setMenuFor(null));
  const casesRef = useRef<HTMLElement | null>(null);

  const current = { periodo: period.key, de: period.from, ate: period.to, fila: queueId };
  const counts = countByReason(data.cases);
  const filtered = data.cases.filter((item) => {
    if (motive !== "all" && !item.reasons.includes(motive)) return false;
    if (step !== null) return item.reasons.includes("waiting") && attentionStep(item.waitingMinutes ?? 0, settings) === step;
    return true;
  });
  const visibleCases = filtered.slice(0, shownCases);
  const brokers = allBrokers ? data.brokers : data.brokers.slice(0, BROKERS_PAGE);
  const hiddenBrokers = data.brokers.length - brokers.length;
  const queueName = queues.find((queue) => queue.id === queueId)?.name ?? "Todas as filas";
  const totalSteps = data.buckets.reduce((sum, bucket) => sum + bucket.count, 0);

  const showCases = (reason: AttentionReason | "all", nextStep: AttentionStep | null = null) => {
    setMotive(reason);
    setStep(nextStep);
    setShownCases(CASES_PAGE);
    casesRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const periodSeg = (
    <div className={css.seg} role="group" aria-label="Período">
      {(["hoje", "7d", "30d"] as const).map((key) => (
        <Link key={key} className={css.segBtn} href={hrefWith(current, { periodo: key })} aria-current={period.key === key ? "true" : undefined} scroll={false}>{ATTENTION_PERIOD_LABELS[key]}</Link>
      ))}
      <button className={css.segBtn} type="button" aria-pressed={period.key === "custom"} aria-expanded={customOpen} onClick={() => setCustomOpen((open) => !open)}>Personalizado</button>
    </div>
  );

  const stripStats = [
    { id: "returned" as const, tone: "blue", icon: <ReplyIcon />, label: "Voltaram a chamar", short: "Voltaram a chamar", value: data.returned.total, note: `Escreveram de novo depois de distribuídos. ${nf.format(data.returned.stillWaiting)} ainda sem resposta`, shortNote: `${nf.format(data.returned.stillWaiting)} sem resposta` },
    { id: "not_attended" as const, tone: "violet", icon: <ChatXIcon />, label: "Disseram que não foram atendidos", short: "Não foram atendidos", value: data.notAttended, note: "Na pergunta automática do pós-venda", shortNote: "No pós-venda" },
    { id: "redistributed" as const, tone: "teal", icon: <ShuffleIcon />, label: "Redistribuídos por falta de resposta", short: "Redistribuídos", value: data.redistributed, note: `O vigia tirou do corretor depois de ${formatBusinessMinutes(settings.redistributeMinutes)}`, shortNote: "Pelo vigia" },
  ];
  const median = data.medianReplyMinutes === null ? "Sem dado" : formatBusinessMinutes(data.medianReplyMinutes);
  const medianNote = data.medianReplyMinutes === null ? "Nenhuma espera respondida no período" : `Mediana de ${nf.format(data.replySample)} ${data.replySample === 1 ? "resposta" : "respostas"}, em horário comercial`;

  const openCase = (item: AttentionCase, action: CoolingActionId | null = null) => { setMenuFor(null); setBrokerId(null); setLead({ id: item.leadId, action }); };
  const selectedBroker = brokerId ? data.brokers.find((row) => row.brokerId === brokerId) ?? null : null;
  const selectedLead = lead ? data.cases.find((item) => item.leadId === lead.id) ?? null : null;

  const caseAgo = (item: AttentionCase, reason: AttentionReason) => (reason === "waiting" && item.waitingMinutes !== null ? formatBusinessMinutes(item.waitingMinutes) : formatWhen(item.at, now));
  const caseStep = (item: AttentionCase, reason: AttentionReason): { label: string | null; tone: string; hint: string } => {
    if (reason === "waiting" && item.waitingMinutes !== null) {
      const current = attentionStep(item.waitingMinutes, settings);
      return { label: current === 0 ? "Aguardando" : attentionStepLabel(current, settings), tone: attentionStepTone(current), hint: attentionRedistributeHint({ waitingMinutes: item.waitingMinutes, status: item.status, lastCustomerMessageAt: item.lastCustomerMessageAt }, settings, now) ?? "" };
    }
    if (reason === "redistributed") return { label: null, tone: "neutral", hint: item.redistributedAfterMinutes ? `Esperou ${formatBusinessMinutes(item.redistributedAfterMinutes)}` : "Pelo vigia" };
    if (reason === "not_attended") return { label: null, tone: "neutral", hint: "Respondeu ao pós-venda" };
    return { label: null, tone: "neutral", hint: item.reasons.includes("waiting") ? "" : "Já foi respondido" };
  };
  const caseTone = (item: AttentionCase, reason: AttentionReason) => (reason === "waiting" && item.waitingMinutes !== null ? attentionStepTone(attentionStep(item.waitingMinutes, settings)) : "neutral");

  return (
    <main className={`arc-venancor ${css.sr} ${css.page}`} data-skin="diretor">
      <header className={css.head}>
        <div>
          <h1 className={css.title}>Sem resposta</h1>
          <p className={css.summary}>Clientes esperando o corretor e quem voltou a chamar depois de distribuído.</p>
        </div>
        <div className={css.actions}>
          <div className={css.menuWrap} ref={customRef}>
            <div className={css.scroller}>{periodSeg}</div>
            {customOpen ? (
              <div className={`${css.menu} ${css.menuLeft}`}>
                <form className={css.customForm} method="get" action={BASE}>
                  <input type="hidden" name="periodo" value="custom" />
                  {queueId ? <input type="hidden" name="fila" value={queueId} /> : null}
                  <label>De<input type="date" name="de" defaultValue={period.key === "custom" ? period.from : ""} max={period.to} required /></label>
                  <label>Até<input type="date" name="ate" defaultValue={period.to} required /></label>
                  <button type="submit">Aplicar</button>
                </form>
              </div>
            ) : null}
          </div>
          <div className={`${css.menuWrap} ${css.selectWrap}`} ref={queueRef}>
            <button className={css.select} type="button" aria-haspopup="menu" aria-expanded={queueOpen} onClick={() => setQueueOpen((open) => !open)}>{queueName}<ChevronDown /></button>
            {queueOpen ? (
              <div className={css.menu} role="menu">
                <Link className={css.menuItem} role="menuitem" href={hrefWith(current, { fila: null })} aria-current={!queueId ? "true" : undefined} onClick={() => setQueueOpen(false)}>Todas as filas</Link>
                {queues.map((queue) => (
                  <Link key={queue.id} className={css.menuItem} role="menuitem" href={hrefWith(current, { fila: queue.id })} aria-current={queue.id === queueId ? "true" : undefined} onClick={() => setQueueOpen(false)}>{queue.name}</Link>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </header>

      {period.error ? (
        <p className={`${css.card} ${css.alert}`} role="alert"><strong>Período não aplicado.</strong>{period.error} Mostrando os últimos 7 dias.<button type="button" className={css.chev} onClick={() => setCustomOpen(true)}>Escolher de novo</button></p>
      ) : null}

      <section className={`${css.card} ${css.now}`} aria-labelledby="sr-now-title">
        <div className={css.nowMain}>
          <div className={css.nowHead}>
            <span className={css.tile} data-tone="amber"><ClockIcon /></span>
            <h2 id="sr-now-title">Esperando agora</h2>
            <span className={css.live}><span className={css.liveDot} />Ao vivo</span>
          </div>
          <p className={css.nowValue}><strong className={css.num}>{nf.format(data.waitingTotal)}</strong><span className={css.nowUnit}><span className={css.wideOnly}>{data.waitingTotal === 1 ? "cliente esperando uma pessoa da equipe" : "clientes esperando uma pessoa da equipe"}</span><span className={css.narrowOnly}>{data.waitingTotal === 1 ? "cliente esperando" : "clientes esperando"}</span></span></p>
          <button type="button" className={`${css.chev} ${css.wideOnly}`} onClick={() => showCases("waiting")}>{data.waitingTotal ? "Ver na lista" : "Ninguém esperando agora"}{data.waitingTotal ? <ChevronRight /> : null}</button>
        </div>
        <div className={css.steps}>
          <div className={css.track} aria-hidden="true">
            {totalSteps ? data.buckets.map((bucket) => (bucket.count ? <span key={bucket.step} className={LEVEL_CLASS[bucket.step]} style={{ flexGrow: bucket.count }} /> : null)) : null}
          </div>
          <div className={`${css.stepGrid} ${css.wideOnly}`}>
            {data.buckets.map((bucket) => (
              <button key={bucket.step} className={css.stepBtn} type="button" aria-pressed={step === bucket.step} onClick={() => (step === bucket.step ? showCases("all") : showCases("waiting", bucket.step))}>
                <span className={css.stepLabel}><i className={`${css.sw} ${LEVEL_CLASS[bucket.step]}`} />{bucket.label}</span>
                <span className={`${css.stepNum} ${css.num}`}>{nf.format(bucket.count)}</span>
                <span className={css.stepHint}>{bucket.hint}</span>
              </button>
            ))}
          </div>
          <div className={css.narrowOnly}>
            <div className={css.mStepList}>
              {data.buckets.map((bucket) => (
                <button key={bucket.step} className={css.mStepRow} type="button" aria-pressed={step === bucket.step} onClick={() => (step === bucket.step ? showCases("all") : showCases("waiting", bucket.step))}>
                  <i className={`${css.sw} ${LEVEL_CLASS[bucket.step]}`} /><span className={css.mLbl}>{bucket.label}</span><span className={css.mHint}>{bucket.hint}</span><b className={css.num}>{nf.format(bucket.count)}</b>
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className={`${css.strip} ${css.wideOnly}`} aria-label="No período">
        {stripStats.map((stat) => (
          <button key={stat.id} className={css.vstat} type="button" onClick={() => showCases(stat.id)}>
            <span className={css.vstatHead}><span className={css.tile} data-tone={stat.tone}>{stat.icon}</span><span className={css.vstatLabel}>{stat.label}</span></span>
            <span className={css.vstatValue}><strong className={css.num}>{nf.format(stat.value)}</strong><span className={css.vstatUnit}>{stat.value === 1 ? "lead" : "leads"}</span></span>
            <span className={css.vstatNote}>{stat.note}</span>
            <span className={css.chev}>Ver casos<ChevronRight /></span>
          </button>
        ))}
        <div className={`${css.vstat} ${css.vstatStatic}`}>
          <span className={css.vstatHead}><span className={css.tile} data-tone="amber"><TimerIcon /></span><span className={css.vstatLabel}>Tempo até a 1ª resposta</span></span>
          <span className={css.vstatValue}><strong className={css.num}>{median}</strong></span>
          <span className={css.vstatNote}>{medianNote}</span>
        </div>
      </section>
      <div className={css.narrowOnly}>
        <section className={css.grid2} aria-label="No período">
          {stripStats.map((stat) => (
            <button key={stat.id} className={css.mStat} type="button" onClick={() => showCases(stat.id)}>
              <span className={css.tile} data-tone={stat.tone}>{stat.icon}</span><span className={css.mStatLabel}>{stat.short}</span><span className={`${css.mStatValue} ${css.num}`}>{nf.format(stat.value)}</span><span className={css.mStatNote}>{stat.shortNote}</span>
            </button>
          ))}
          <div className={css.mStat}>
            <span className={css.tile} data-tone="amber"><TimerIcon /></span><span className={css.mStatLabel}>1ª resposta</span><span className={`${css.mStatValue} ${css.num}`}>{median}</span><span className={css.mStatNote}>Mediana</span>
          </div>
        </section>
      </div>

      <section className={css.card} aria-labelledby="sr-brokers">
        <div className={css.secHead}>
          <div>
            <h2 className={css.secTitle} id="sr-brokers">Por corretor</h2>
            <p className={css.secHint}>Quem deixa mais clientes esperando vem primeiro</p>
          </div>
        </div>
        {data.brokers.length === 0 ? <p className={css.empty}>Nenhum corretor com cliente esperando ou caso no período.</p> : (
          <>
            <div className={`${css.wide} ${css.wideOnly}`}>
              <div className={`${css.bRow} ${css.th}`} role="row">
                <span>Corretor</span><span className={css.right}>Esperando agora</span><span className={css.right}>Esperas de mais de {formatBusinessMinutes(settings.directorMinutes)}</span><span className={css.right}>Redistribuídos</span><span className={css.right}>Não fui atendido</span><span className={css.right}>Avisos não lidos</span><span>Pior espera</span><span />
              </div>
              {brokers.map((row) => (
                <button key={row.brokerId} className={css.bRow} type="button" onClick={() => setBrokerId(row.brokerId)}>
                  <span className={css.who}><span className={css.av}>{initialsOf(row.name)}</span><span className={css.whoText}><span className={css.whoName}>{row.name}</span><span className={css.whoSub}>{row.team ?? "Sem equipe"}</span></span></span>
                  <Count value={row.waitingNow} /><Count value={row.overThreshold} /><Count value={row.redistributed} /><Count value={row.notAttended} /><Count value={row.unreadNotices} />
                  <span>{row.worstMinutes ? <span className={`${css.sdot} ${css.num}`} data-tone={attentionStepTone(attentionStep(row.worstMinutes, settings))}>{worstLabel(row.worstMinutes, settings)}</span> : <span className={css.zero}>Sem espera</span>}</span>
                  <span className={css.rowChev}><ChevronRight /></span>
                </button>
              ))}
            </div>
            <div className={css.narrowOnly}>
              {brokers.map((row) => (
                <button key={row.brokerId} className={css.mRow} type="button" onClick={() => setBrokerId(row.brokerId)}>
                  <span className={css.av}>{initialsOf(row.name)}</span>
                  <span className={css.mRowText}>
                    <span className={css.mRowTop}><span className={css.mRowName}>{row.name}</span>{row.worstMinutes ? <span className={`${css.sdot} ${css.num}`} data-tone={attentionStepTone(attentionStep(row.worstMinutes, settings))}>{formatBusinessMinutes(row.worstMinutes)}</span> : null}</span>
                    <span className={`${css.mRowSub} ${css.num}`}>{brokerLine(row, settings.directorMinutes)}</span>
                  </span>
                  <span className={css.rowChev}><ChevronRight /></span>
                </button>
              ))}
            </div>
            {hiddenBrokers > 0 ? <div className={css.more}><span>Mais {nf.format(hiddenBrokers)} {hiddenBrokers === 1 ? "corretor com casos" : "corretores com casos"}</span><button className={`${css.chev} ${css.chevQuiet}`} type="button" onClick={() => setAllBrokers(true)}>Mostrar</button></div> : null}
          </>
        )}
      </section>

      <section className={css.card} id="casos" ref={casesRef} aria-labelledby="sr-cases">
        <div className={css.secHead}>
          <div>
            <h2 className={css.secTitle} id="sr-cases">Casos</h2>
            <p className={css.secHint}><span className={css.wideOnly}>Clique no lead para ver a ficha e abrir a conversa</span><span className={css.narrowOnly}>Toque no lead para ver a ficha e abrir a conversa</span></p>
          </div>
          <div className={`${css.seg} ${css.wideOnly}`} role="group" aria-label="Motivo">
            <button className={css.segBtn} type="button" aria-pressed={motive === "all" && step === null} onClick={() => { setMotive("all"); setStep(null); setShownCases(CASES_PAGE); }}>Todos <span className={css.segCount}>{nf.format(counts.all)}</span></button>
            {ATTENTION_REASONS.map((reason) => (
              <button key={reason} className={css.segBtn} type="button" aria-pressed={motive === reason} onClick={() => { setMotive(reason); setStep(null); setShownCases(CASES_PAGE); }}>{ATTENTION_REASON_FILTERS[reason]} <span className={css.segCount}>{nf.format(counts[reason])}</span></button>
            ))}
          </div>
        </div>
        <div className={css.narrowOnly}>
          <div className={`${css.scroller} ${css.mSegWrap}`}>
            <div className={css.seg} role="group" aria-label="Motivo">
              <button className={css.segBtn} type="button" aria-pressed={motive === "all" && step === null} onClick={() => { setMotive("all"); setStep(null); setShownCases(CASES_PAGE); }}>Todos <span className={css.segCount}>{nf.format(counts.all)}</span></button>
              {ATTENTION_REASONS.map((reason) => (
                <button key={reason} className={css.segBtn} type="button" aria-pressed={motive === reason} onClick={() => { setMotive(reason); setStep(null); setShownCases(CASES_PAGE); }}>{MOBILE_FILTERS[reason]} <span className={css.segCount}>{nf.format(counts[reason])}</span></button>
              ))}
            </div>
          </div>
        </div>
        {step !== null ? <p className={css.more}><span>Só quem está em “{attentionStepLabel(step, settings)}”</span><button type="button" className={`${css.chev} ${css.chevQuiet}`} onClick={() => setStep(null)}>Ver todos</button></p> : null}
        {motive === "returned" && !preview ? <AskAllBar cases={filtered} onCommitted={() => router.refresh()} /> : null}
        {visibleCases.length === 0 ? <p className={css.empty}>{data.cases.length ? "Nenhum caso com esse filtro." : "Nenhum caso no período. Ninguém ficou sem resposta."}</p> : (
          <>
            <div className={`${css.wide} ${css.wideOnly}`}>
              <div className={`${css.cRow} ${css.th}`} role="row">
                <span>Lead</span><span>Corretor</span><span>Motivo</span><span>Há quanto tempo</span><span>Degrau</span><span>Último aviso</span><span>Última mensagem do cliente</span><span />
              </div>
              {visibleCases.map((item) => {
                const reason = shownReason(item, motive);
                const stepInfo = caseStep(item, reason);
                return (
                  <div key={item.leadId} className={css.cRow} role="row" onClick={(event) => { if (!(event.target as HTMLElement).closest("button, a")) openCase(item); }}>
                    <span className={css.whoText}><button type="button" className={`${css.whoName} ${css.rowBtn}`} onClick={() => openCase(item)}>{item.leadName || "Sem nome"}</button><span className={`${css.whoSub} ${css.num}`}>{item.phone}</span></span>
                    <span className={css.whoText}><span className={`${css.whoName} ${css.whoNameRegular}`}>{item.brokerName ?? "Sem corretor"}</span><span className={css.whoSub}>{item.brokerSub ?? ""}</span></span>
                    <span><span className={css.badge}>{ATTENTION_REASON_LABELS[reason]}</span></span>
                    <span className={css.num}>{caseAgo(item, reason)}</span>
                    <span className={css.stack}>{stepInfo.label ? <span className={css.sdot} data-tone={stepInfo.tone}>{stepInfo.label}</span> : null}<span className={css.hint}>{stepInfo.hint}</span></span>
                    <span className={css.stack}><span className={css.num}>{noticeMain(item, now)}</span><span className={css.hint}>{noticeSub(item, now)}</span></span>
                    <span className={css.quote} title={item.quote ?? undefined}>{item.quote ?? "Sem texto"}</span>
                    <div className={css.menuWrap} ref={menuFor === item.leadId ? menuRef : undefined}>
                      <button className={css.iconbtn} type="button" aria-label={`Ações de ${item.leadName}`} aria-haspopup="menu" aria-expanded={menuFor === item.leadId} onClick={() => setMenuFor((open) => (open === item.leadId ? null : item.leadId))}><MoreIcon /></button>
                      {menuFor === item.leadId ? <CaseMenu item={item} viewer={viewer} preview={preview} onSwap={() => openCase(item, "redistribute")} onClose={() => setMenuFor(null)} /> : null}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className={css.narrowOnly}>
              {visibleCases.map((item) => {
                const reason = shownReason(item, motive);
                return (
                  <button key={item.leadId} className={css.mCase} type="button" onClick={() => openCase(item)}>
                    <span className={css.mRowText}>
                      <span className={css.mRowTop}><span className={css.mRowName}>{item.leadName || "Sem nome"}</span><span className={`${css.sdot} ${css.num}`} data-tone={caseTone(item, reason)}>{caseAgo(item, reason)}</span></span>
                      <span className={css.mMeta}><span className={css.badge}>{ATTENTION_REASON_LABELS[reason]}</span><span className={css.mRowSub}>{item.brokerName ?? "Sem corretor"}</span></span>
                      <span className={css.mQuote}>{item.quote ?? "Sem texto"}</span>
                    </span>
                    <span className={css.rowChev}><ChevronRight /></span>
                  </button>
                );
              })}
            </div>
            {filtered.length > visibleCases.length || data.casesTruncated ? (
              <>
                <div className={`${css.foot} ${css.wideOnly}`}>
                  <span className={css.num}>Mostrando {nf.format(visibleCases.length)} de {nf.format(filtered.length)}{data.casesTruncated ? " (os mais urgentes)" : ""}</span>
                  {filtered.length > visibleCases.length ? <button className={css.chev} type="button" onClick={() => setShownCases((value) => value + CASES_PAGE)}>Mostrar mais</button> : null}
                </div>
                {filtered.length > visibleCases.length ? <div className={css.narrowOnly}><div className={css.mFoot}><button className={css.chev} type="button" onClick={() => setShownCases((value) => value + CASES_PAGE)}>Mostrar mais</button></div></div> : null}
              </>
            ) : null}
          </>
        )}
      </section>

      {selectedBroker ? (
        <BrokerDrawer
          row={selectedBroker}
          unit={data.brokerUnits[selectedBroker.brokerId] ?? null}
          cases={data.cases.filter((item) => item.accountableBrokerId === selectedBroker.brokerId || item.brokerId === selectedBroker.brokerId)}
          settings={settings}
          now={now}
          onClose={() => setBrokerId(null)}
          onOpenCase={(item) => openCase(item)}
        />
      ) : null}
      {selectedLead ? (
        <LeadDrawer
          item={selectedLead}
          initialAction={lead?.action ?? null}
          settings={settings}
          now={now}
          viewer={viewer}
          preview={preview}
          onClose={() => setLead(null)}
          onCommitted={() => router.refresh()}
        />
      ) : null}
    </main>
  );
}

const MOBILE_FILTERS: Record<AttentionReason, string> = {
  waiting: "Esperando",
  returned: "Voltaram",
  not_attended: "Não atendidos",
  redistributed: "Redistribuídos",
};

/**
 * "Perguntar a todos (N)" na aba Voltaram a chamar (30/11): só os casos em que dá para perguntar agora (com corretor,
 * cliente num número da empresa e janela aberta). Confirma antes; o resultado diz quantos saíram e quem ficou de fora.
 */
function AskAllBar({ cases, onCommitted }: { cases: AttentionCase[]; onCommitted: () => void }) {
  const eligible = cases.filter((item) => item.askable);
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  if (!eligible.length && !result) {
    return <p className={css.more}><span>Nenhum cliente desta aba pode ser perguntado agora. A janela do Meta fecha 23 h depois da última mensagem.</span></p>;
  }
  return (
    <div className={css.more}>
      <span>{result ?? (confirming
        ? `A IA vai perguntar a ${nf.format(eligible.length)} ${eligible.length === 1 ? "cliente" : "clientes"} se o corretor falou com ${eligible.length === 1 ? "ele" : "eles"}, pelo número em que escreveram.`
        : `${nf.format(eligible.length)} ${eligible.length === 1 ? "cliente pode" : "clientes podem"} ser perguntados agora se o corretor falou com eles.`)}</span>
      {result ? null : confirming ? (
        <span className={css.actions}>
          <button type="button" className={`${css.chev} ${css.chevQuiet}`} onClick={() => setConfirming(false)}>Cancelar</button>
          <LiteActionButton
            size="sm"
            tone="secondary"
            busyLabel="Perguntando…"
            doneLabel="Perguntado"
            keeps="Nenhuma pergunta saiu."
            errorFallback="Não consegui perguntar agora."
            onAction={async () => {
              const outcome = await askClientsAboutBrokerAction(eligible.map((item) => item.leadId));
              if (!outcome.ok) return outcome;
              setResult(outcome.message);
              onCommitted();
              return { ok: true };
            }}
          >
            Confirmar
          </LiteActionButton>
        </span>
      ) : (
        <button type="button" className={css.chev} onClick={() => setConfirming(true)}>Perguntar a todos ({nf.format(eligible.length)})</button>
      )}
    </div>
  );
}

function Count({ value }: { value: number }) {
  return <span className={`${css.right} ${css.num} ${value ? "" : css.zero}`}>{nf.format(value)}</span>;
}

function brokerLine(row: AttentionBrokerRow, directorMinutes: number) {
  const parts = [`${nf.format(row.waitingNow)} esperando`];
  if (row.overThreshold) parts.push(`${nf.format(row.overThreshold)} ${row.overThreshold === 1 ? "espera" : "esperas"} de mais de ${formatBusinessMinutes(directorMinutes)}`);
  else if (row.redistributed) parts.push(`${nf.format(row.redistributed)} ${row.redistributed === 1 ? "redistribuído" : "redistribuídos"}`);
  else if (row.notAttended) parts.push(`${nf.format(row.notAttended)} não ${row.notAttended === 1 ? "foi atendido" : "foram atendidos"}`);
  return parts.join(" · ");
}

function CaseMenu({ item, viewer, preview, onSwap, onClose }: { item: AttentionCase; viewer: { role: string; userId: string }; preview: boolean; onSwap: () => void; onClose: () => void }) {
  const canSwap = !preview && coolingActionsFor(viewer, { corretorId: item.brokerId }).includes("redistribute");
  const profileId = item.brokerId;
  return (
    <div className={css.menu} role="menu">
      <Link className={css.menuItem} role="menuitem" href={`/conversas?leadId=${encodeURIComponent(item.leadId)}`} onClick={onClose}><ChatIcon />Abrir conversa</Link>
      {canSwap ? <button className={css.menuItem} role="menuitem" type="button" onClick={onSwap}><SwapIcon />Trocar corretor</button> : null}
      {profileId ? <Link className={css.menuItem} role="menuitem" href={brokerProfileHref(profileId)} onClick={onClose}><UserIcon />Ver o perfil do corretor</Link> : null}
    </div>
  );
}

function BrokerDrawer({ row, unit, cases, settings, now, onClose, onOpenCase }: {
  row: AttentionBrokerRow;
  unit: string | null;
  cases: AttentionCase[];
  settings: AttentionData["settings"];
  now: Date;
  onClose: () => void;
  onOpenCase: (item: AttentionCase) => void;
}) {
  const labelId = useId();
  const firstName = row.name.split(/\s+/)[0] ?? row.name;
  const sub = [row.team, unit].filter(Boolean).join(" · ") || "Sem equipe";
  return (
    <Drawer labelId={labelId} onClose={onClose}>
      <div className={css.dHead}>
        <span className={css.avLg}>{initialsOf(row.name)}</span>
        <div>
          <h2 className={css.dTitle} id={labelId}>{row.name}</h2>
          <p className={css.dSub}>{sub}</p>
        </div>
        <CloseButton onClose={onClose} />
      </div>
      <div className={css.dBody}>
        <div className={css.mini}>
          <div className={css.miniCell}><span className={css.miniLabel}>Esperando agora</span><span className={`${css.miniValue} ${css.num}`}>{nf.format(row.waitingNow)}</span></div>
          <div className={css.miniCell}><span className={css.miniLabel}>Esperas de mais de {formatBusinessMinutes(settings.directorMinutes)}</span><span className={`${css.miniValue} ${css.num}`}>{nf.format(row.overThreshold)}</span></div>
          <div className={css.miniCell}><span className={css.miniLabel}>Redistribuídos</span><span className={`${css.miniValue} ${css.num}`}>{nf.format(row.redistributed)}</span></div>
        </div>
        <div className={css.facts}>
          <div className={css.fact}><span>Pior espera</span>{row.worstMinutes ? <span className={`${css.sdot} ${css.num}`} data-tone={attentionStepTone(attentionStep(row.worstMinutes, settings))}>{worstLabel(row.worstMinutes, settings)}</span> : <span>Sem espera</span>}</div>
          <div className={css.fact}><span>Disseram que não foram atendidos</span><span className={css.num}>{nf.format(row.notAttended)}</span></div>
          <div className={css.fact}><span>Voltaram a chamar</span><span className={css.num}>{nf.format(row.returned)}</span></div>
          <div className={css.fact}><span>Avisos do vigia não lidos</span><span className={css.num}>{nf.format(row.unreadNotices)}</span></div>
        </div>
        <h3 className={css.dSecTitle}>Casos de {firstName}</h3>
        <div className={css.list}>
          {cases.length === 0 ? <p className={css.listEmpty}>Nenhum caso na lista.</p> : cases.map((item) => {
            const reason = item.accountableBrokerId === row.brokerId && item.brokerId !== row.brokerId ? "redistributed" : item.reasons[0]!;
            const waiting = reason === "waiting" && item.waitingMinutes !== null;
            const tone = waiting ? attentionStepTone(attentionStep(item.waitingMinutes!, settings)) : "neutral";
            const subText = reason === "redistributed" ? `Redistribuído ${formatWhen(item.at, now).toLowerCase()}` : ATTENTION_REASON_LABELS[reason];
            const when = waiting ? formatBusinessMinutes(item.waitingMinutes!) : reason === "redistributed" && item.redistributedAfterMinutes ? `Esperou ${formatBusinessMinutes(item.redistributedAfterMinutes)}` : formatWhen(item.at, now);
            return (
              <button key={item.leadId} type="button" className={css.item} onClick={() => onOpenCase(item)}>
                <span className={css.itemText}><span className={css.itemName}>{item.leadName || "Sem nome"}</span><span className={css.itemSub}>{subText}</span></span>
                <span className={`${css.sdot} ${css.num}`} data-tone={tone}>{when}</span>
                <span className={css.rowChev}><ChevronRight /></span>
              </button>
            );
          })}
        </div>
      </div>
      <div className={css.dFoot}>
        <Link className={`${css.pill} ${css.pillPrimary}`} href={`/conversas?brokerId=${encodeURIComponent(row.brokerId)}`}><ChatIcon />Ver conversas</Link>
        <Link className={`${css.pill} ${css.pillQuiet}`} href={brokerProfileHref(row.brokerId)}>Abrir perfil</Link>
      </div>
    </Drawer>
  );
}

function LeadDrawer({ item, initialAction, settings, now, viewer, preview, onClose, onCommitted }: {
  item: AttentionCase;
  initialAction: CoolingActionId | null;
  settings: AttentionData["settings"];
  now: Date;
  viewer: { role: string; userId: string };
  preview: boolean;
  onClose: () => void;
  onCommitted: () => void;
}) {
  const labelId = useId();
  const reason = item.reasons[0]!;
  const actions = preview ? [] : ACTION_ORDER.filter((id) => coolingActionsFor(viewer, { corretorId: item.brokerId }).includes(id));
  const [action, setAction] = useState<CoolingActionId | null>(initialAction && actions.includes(initialAction) ? initialAction : actions[0] ?? null);
  const waiting = item.reasons.includes("waiting") && item.waitingMinutes !== null;
  const step = waiting ? attentionStep(item.waitingMinutes!, settings) : null;
  const read = noticeReadLabel(item.brokerReadAt, now);
  // As ações do Esfriando usam id, nome e corretor do lead; o resto da ficha não entra nelas.
  const actionLead = { id: item.leadId, nome: item.leadName, corretorId: item.brokerId, corretorNome: item.brokerName } as unknown as LeadWorkspaceItem;
  return (
    <Drawer labelId={labelId} onClose={onClose}>
      <div className={css.dHead}>
        <span className={css.avLg}>{initialsOf(item.leadName)}</span>
        <div>
          <h2 className={css.dTitle} id={labelId}>{item.leadName || "Sem nome"}</h2>
          <p className={`${css.dSub} ${css.num}`}>{[item.phone, item.brokerName ? `Com ${item.brokerName}` : "Sem corretor"].filter(Boolean).join(" · ")}</p>
        </div>
        <CloseButton onClose={onClose} />
      </div>
      <div className={css.dBody}>
        <div className={css.facts}>
          <div className={css.fact}><span>Motivo</span><span>{item.reasons.map((value) => ATTENTION_REASON_LABELS[value]).join(", ")}</span></div>
          {waiting ? <div className={css.fact}><span>Esperando há</span><span className={css.num}>{formatBusinessMinutes(item.waitingMinutes!)}</span></div> : <div className={css.fact}><span>Quando</span><span className={css.num}>{formatWhen(item.at, now)}</span></div>}
          {step !== null ? <div className={css.fact}><span>Degrau</span><span className={css.sdot} data-tone={attentionStepTone(step)}>{step === 0 ? "Aguardando" : attentionStepLabel(step, settings)}</span></div> : null}
          {item.unansweredCount ? <div className={css.fact}><span>Mensagens sem resposta</span><span className={css.num}>{nf.format(item.unansweredCount)}</span></div> : null}
          {reason === "redistributed" || item.reasons.includes("redistributed") ? <div className={css.fact}><span>Corretor de antes</span><span>{item.brokerSub?.replace(/^Antes: /, "") ?? "Sem registro"}</span></div> : null}
          <div className={css.fact}><span>Último aviso</span><span className={css.num}>{[noticeLabel(item.notice, now), read ? read.charAt(0).toLowerCase() + read.slice(1) : ""].filter(Boolean).join(" · ")}</span></div>
          <div className={css.fact}><span>WhatsApp do corretor</span><span className={css.num}>{item.whatsappNoticeAt ? whatsappNoticeLabel(item.whatsappNoticeAt, now) : "Não avisado"}</span></div>
          <div className={css.fact}><span>Pergunta ao cliente</span><span className={css.num}>{item.clientAskedAt ? clientAskedLabel(item.clientAskedAt, now) : "Ainda não perguntamos"}</span></div>
        </div>
        <div className={css.quoteBox}>
          <span className={css.quoteLabel}>Última mensagem do cliente</span>
          <p className={css.quoteText}>{item.quote ?? "Sem texto"}</p>
        </div>
        {actions.length ? (
          <>
            <h3 className={css.dSecTitle}>Agir</h3>
            <div className={`${css.seg} ${css.segSelf}`} role="group" aria-label="Ações do lead">
              {actions.map((id) => (
                <button key={id} className={css.segBtn} type="button" aria-pressed={action === id} onClick={() => setAction(id)}>{COOLING_ACTION_LABELS[id]}</button>
              ))}
            </div>
            {action ? <CoolingActionBody key={`${item.leadId}:${action}`} action={action} lead={actionLead} idleMs={item.waitingMinutes !== null ? item.waitingMinutes * 60_000 : null} tone="secondary" onCommitted={onCommitted} /> : null}
          </>
        ) : null}
        {!preview && canOpenAsk(viewer.role) ? (
          <>
            <h3 className={css.dSecTitle}>Perguntar ao cliente</h3>
            <p className={css.note}>
              {item.askable
                ? "A IA pergunta ao cliente, pelo número em que ele escreveu, se o corretor já falou com ele. A resposta aparece na conversa e no pós-venda."
                : "Pelo que vemos, a pergunta pode não sair agora (sem corretor, pergunta já aberta ou janela do Meta fechada). Se tentar, o motivo aparece aqui."}
            </p>
            <div>
              <LiteActionButton
                key={item.leadId}
                size="sm"
                tone="secondary"
                busyLabel="Perguntando…"
                doneLabel="Pergunta enviada"
                keeps="Nenhuma mensagem saiu para o cliente."
                errorFallback="Não consegui perguntar agora."
                onAction={async () => {
                  const result = await askClientAboutBrokerAction(item.leadId);
                  if (!result.ok) return result;
                  onCommitted();
                  return { ok: true };
                }}
              >
                Perguntar se o corretor falou
              </LiteActionButton>
            </div>
          </>
        ) : null}
        {/* De onde veio (02/12/2026): fila, campanha e o anúncio com a foto. */}
        <LeadOriginSection leadId={item.leadId} />
      </div>
      <div className={css.dFoot}>
        <Link className={`${css.pill} ${css.pillPrimary}`} href={`/conversas?leadId=${encodeURIComponent(item.leadId)}`}><ChatIcon />Abrir conversa</Link>
        <Link className={`${css.pill} ${css.pillQuiet}`} href={`/leads/${encodeURIComponent(item.leadId)}`}>Ver lead</Link>
      </div>
    </Drawer>
  );
}
