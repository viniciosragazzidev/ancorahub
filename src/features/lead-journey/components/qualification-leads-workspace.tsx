"use client";

/**
 * Leads na qualificação (/qualificacao/leads, plano de recuperação §8.2), 1:1 com o artifact "Crescimento: IA
 * acompanhar" (29/11/2026): faixa com leads, quentes, pararam no meio e nunca responderam; entradas por turno
 * (WhatsApp x formulário, com o dia a dia numa gaveta); tabela com busca, abas de etapa e páginas de 20; e a gaveta do
 * lead com a etapa, "Onde está agora" e a linha do tempo da qualificação.
 * Dia a dia: "J" e "K" passam para o próximo / anterior lead da mesma aba com a gaveta aberta; telefone copia num
 * clique. Nada aqui manda mensagem: os verbos que mudam dado (fila de ligação, momento ruim, não contatar) ficam no ⋯.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { PlSheet } from "@/app/(dashboard)/leads/distribuicao/plantao/_components/plantoes-1a1-kit";
import ia from "@/app/(dashboard)/ia/_components/ia-1a1.module.css";
import { IaBadge, IaMobilePager, IaSteps, IaStrip } from "@/app/(dashboard)/ia/_components/ia-kit";
import { LiteConfirmDialog, LiteMenu } from "@/components/lite/controls";
import { ActionNoticeLine, useActionNotice } from "@/components/lite/feedback/action-notice";
import { ScrollArea } from "@/components/ui/scroll-area";
import { EntriesView } from "@/features/dashboard/components/director-lite/entries-view";
import { SHIFT_LABELS, share, type EntriesByTurn, type EntryShift } from "@/features/dashboard/entries/entries-by-turn-core";
import { FilterTabs, ListFoot, SearchField } from "@/features/comercial-lite/comercial-kit";
import cm from "@/features/comercial-lite/comercial-1a1.module.css";
import { formatLeadPhone } from "@/features/leads/format-lead-phone";
import { formatNextTouch, type RecoveryPosition } from "@/features/lead-recovery/position-core";
import { useDevLab } from "@/lib/dev-lab";
import { cn } from "@/lib/utils";

import { changeRecoveryAction, getLeadTimelineAction, getRecoveryPositionAction, markBadMomentAction, markDoNotContactAction, sendToCallQueueAction } from "../actions";
import { formatElapsed, journeyPhaseLabel, journeyTitle } from "../journey";
import { JOURNEY_TABS, rowsForTab, type QualificationLeadRow } from "../rows";
import type { TimelineItem } from "../timeline";
import { QualificationTimeline } from "./qualification-timeline";

export type QualificationLeadsServices = {
  timeline: (leadId: string) => Promise<{ ok: true; data: { items: TimelineItem[] } } | { ok: false; error: string }>;
  doNotContact: (leadId: string) => Promise<{ ok: true; data: unknown } | { ok: false; error: string }>;
  toCallQueue: (leadId: string) => Promise<{ ok: true; data: { score: string } } | { ok: false; error: string }>;
  badMoment: (leadId: string) => Promise<{ ok: true; data: { until: string } } | { ok: false; error: string }>;
  /** "Onde está agora": passo atual e próximo toque da recuperação. */
  recoveryPosition: (leadId: string) => Promise<{ ok: true; data: { position: RecoveryPosition | null } } | { ok: false; error: string }>;
  /** Pausar, retomar, pular passo e encerrar a recuperação (devolve a posição nova). */
  changeRecovery: (leadId: string, action: RecoveryChange) => Promise<{ ok: true; data: { position: RecoveryPosition | null; skipped?: string } } | { ok: false; error: string }>;
};

export type RecoveryChange = "pause" | "resume" | "skip" | "finish";

const PAGE_SIZE = 20;
const COLUMNS = "minmax(0, 1.5fr) minmax(0, 1.3fr) 110px minmax(0, 1fr) 96px 120px 36px";
const SHIFTS: EntryShift[] = [1, 2];

function normalize(text: string) {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

function timeAgo(iso: string | null, now: Date) {
  return iso ? `há ${formatElapsed(new Date(iso), now)}` : "—";
}

function pct(part: number, total: number) {
  return `${share(part, total)}% dos leads`;
}

export function QualificationLeadsWorkspace({ rows, entries = null, periodText = "No período", queueName = null, truncated = false, nowIso }: {
  rows: QualificationLeadRow[];
  /** Entradas por turno (WhatsApp x formulário) do mesmo intervalo e fila; sem elas o cartão some. */
  entries?: EntriesByTurn | null;
  /** "Últimos 7 dias", "Hoje"...: a linha de baixo do número de leads e o título da gaveta do dia a dia. */
  periodText?: string;
  /** Nome da fila filtrada (para a gaveta do dia a dia). */
  queueName?: string | null;
  truncated?: boolean;
  nowIso: string;
}) {
  const router = useRouter();
  const lab = useDevLab();
  const services: QualificationLeadsServices = lab?.qualificationLeads ?? { timeline: (leadId) => getLeadTimelineAction({ leadId }), doNotContact: (leadId) => markDoNotContactAction({ leadId }), toCallQueue: (leadId) => sendToCallQueueAction({ leadId }), badMoment: (leadId) => markBadMomentAction({ leadId }), recoveryPosition: (leadId) => getRecoveryPositionAction({ leadId }), changeRecovery: (leadId, action) => changeRecoveryAction({ leadId, action }) };
  const now = useMemo(() => new Date(nowIso), [nowIso]);
  const [tab, setTab] = useState("all");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);
  const [daysOpen, setDaysOpen] = useState(false);
  const [marked, setMarked] = useState<Set<string>>(() => new Set());
  const [queued, setQueued] = useState<Map<string, string>>(() => new Map());
  const notice = useActionNotice();

  const counts = useMemo(() => Object.fromEntries(JOURNEY_TABS.map((item) => [item.id, rowsForTab(rows, item.id).length])), [rows]);
  const needle = normalize(query.trim());
  const tabRows = rowsForTab(rows, tab);
  const visible = needle ? tabRows.filter((row) => normalize(row.name).includes(needle) || (row.phone ?? "").replace(/\D/g, "").includes(needle.replace(/\D/g, "") || "§")) : tabRows;
  const totalPages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const current = Math.min(page, totalPages);
  const pageRows = visible.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const open = openId ? rows.find((row) => row.id === openId) ?? null : null;

  // J / K: próximo e anterior da mesma lista, com a gaveta aberta (atalho do dia a dia).
  const step = useCallback((delta: number) => {
    if (!openId) return;
    const index = visible.findIndex((row) => row.id === openId);
    const next = visible[index + delta];
    if (next) setOpenId(next.id);
  }, [openId, visible]);
  useEffect(() => {
    if (!openId) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === "j" || event.key === "J") { event.preventDefault(); step(1); }
      if (event.key === "k" || event.key === "K") { event.preventDefault(); step(-1); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openId, step]);

  const copyPhone = (phone: string | null) => {
    if (!phone) return;
    void navigator.clipboard?.writeText(phone.replace(/\D/g, "")).then(() => notice.succeed("Telefone copiado.")).catch(() => undefined);
  };
  const doNotContact = async (row: QualificationLeadRow) => {
    notice.tap();
    const result = await services.doNotContact(row.id).catch(() => ({ ok: false as const, error: "Sem conexão agora." }));
    if (!result.ok) { notice.fail(result.error, { keeps: "O lead continua como estava.", retry: () => void doNotContact(row) }); return; }
    setMarked((current) => new Set(current).add(row.id));
    notice.succeed(`${row.name} não recebe mais mensagem automática.`);
    if (!lab) router.refresh();
  };

  const toCallQueue = async (row: QualificationLeadRow) => {
    notice.tap();
    const result = await services.toCallQueue(row.id).catch(() => ({ ok: false as const, error: "Sem conexão agora." }));
    if (!result.ok) { notice.fail(result.error, { keeps: "O lead continua como estava.", retry: () => void toCallQueue(row) }); return; }
    setQueued((current) => new Map(current).set(row.id, result.data.score));
    notice.succeed(`${row.name} entrou na fila de ligação (${result.data.score}).`);
    if (!lab) router.refresh();
  };

  const badMoment = async (row: QualificationLeadRow) => {
    notice.tap();
    const result = await services.badMoment(row.id).catch(() => ({ ok: false as const, error: "Sem conexão agora." }));
    if (!result.ok) { notice.fail(result.error, { keeps: "O lead continua como estava.", retry: () => void badMoment(row) }); return; }
    setQueued((current) => new Map(current).set(row.id, "Momento ruim"));
    notice.succeed(`${row.name} volta em ${new Date(result.data.until).toLocaleDateString("pt-BR")}. Até lá, nenhuma mensagem automática.`);
    if (!lab) router.refresh();
  };

  const menu = (row: QualificationLeadRow) => (
    <LiteMenu
      label={`Ações de ${row.name}`}
      items={[
        { id: "open", label: "Ver linha do tempo", onSelect: () => setOpenId(row.id) },
        ...(row.phone ? [{ id: "copy", label: "Copiar telefone", onSelect: () => copyPhone(row.phone) }] : []),
        { id: "ficha", label: "Abrir ficha do lead", href: `/leads/${row.id}` },
        ...(!["X1", "X2", "R4", "N1", "N2", "N3", "N4", "N5", "N6", "N7"].includes(row.journey.code) && !queued.has(row.id) && !marked.has(row.id) ? [{ id: "queue", label: "Mandar para a fila de ligação", onSelect: () => void toCallQueue(row) }] : []),
        ...(!["X1", "X2", "R5", "N6", "N7"].includes(row.journey.code) && !queued.has(row.id) && !marked.has(row.id) ? [{ id: "bad", label: "Momento ruim (volta em 30 dias)", onSelect: () => void badMoment(row) }] : []),
        ...(row.journey.code !== "X1" && !marked.has(row.id) ? [{ id: "dnc", label: "Não contatar", tone: "danger" as const, onSelect: () => void doNotContact(row) }] : []),
      ]}
    />
  );

  /** Etapa da linha: a marcação feita agora vence a etapa calculada (até a lista recarregar). */
  const stageOf = (row: QualificationLeadRow) => (marked.has(row.id) ? "Não contatar" : queued.has(row.id) ? (queued.get(row.id) === "Momento ruim" ? "Momento ruim" : "Fila de ligação") : journeyTitle(row.journey));
  const scoreBadge = (row: QualificationLeadRow) => {
    const queuedScore = queued.get(row.id);
    if (marked.has(row.id)) return <IaBadge tone="danger">Não contatar</IaBadge>;
    if (queuedScore === "Momento ruim") return <IaBadge tone="warning">Momento ruim</IaBadge>;
    if (queuedScore) return <IaBadge tone="warning">{queuedScore}</IaBadge>;
    return <span title={`Perfil ${row.score.profile} (${row.score.profilePoints} pts) · interesse ${row.score.interest} (${row.score.interestPoints} pts)`}><IaBadge tone={row.score.profile === "A" ? "success" : undefined}>{row.score.label}</IaBadge></span>;
  };

  const hot = counts.hot ?? 0;
  const stopped = counts.stopped ?? 0;
  const never = counts.never ?? 0;
  const topShift = entries ? Math.max(entries.shifts[1].total, entries.shifts[2].total, 1) : 1;
  const empty = (
    <div className={cm.empty}>
      <p className={cm.emptyTitle}>{needle ? "Nenhum lead encontrado" : "Nenhum lead nesta etapa"}</p>
      <p className={cm.emptyText}>{needle ? "Ajuste a busca ou a etapa." : "Mude a etapa, o intervalo ou a fila para ver outros leads."}</p>
    </div>
  );

  return (
    <>
      <IaStrip items={[
        { label: "Leads", value: `${rows.length.toLocaleString("pt-BR")}${truncated ? "+" : ""}`, detail: truncated ? "mostrando os mais recentes" : periodText.toLowerCase() },
        { label: "Quentes", value: hot.toLocaleString("pt-BR"), detail: pct(hot, rows.length) },
        { label: "Pararam no meio", value: stopped.toLocaleString("pt-BR"), detail: pct(stopped, rows.length) },
        { label: "Nunca responderam", value: never.toLocaleString("pt-BR"), detail: pct(never, rows.length) },
      ]} />

      {entries ? (
        <section className={cm.card} aria-labelledby="qualificacao-turnos">
          <div className={cn(ia.ch, ia.chSplit)}>
            <h2 id="qualificacao-turnos" className={ia.ct}>Entradas por turno</h2>
            <button type="button" className={ia.link} onClick={() => setDaysOpen(true)}>
              <span className={cm.desktopOnly}>Ver dia a dia</span><span className={cm.mobileOnly}>Dia a dia</span>
            </button>
          </div>
          <div className={cm.desktopOnly}>
            <div className={cn(ia.turns, ia.turnsHead)}><span>Turno</span><span className={ia.r}>WhatsApp</span><span className={ia.r}>Formulário</span><span className={ia.r}>Total</span><span>WhatsApp em preto, formulário em cinza</span></div>
            {SHIFTS.map((shift) => {
              const counts = entries.shifts[shift];
              const width = Math.max(Math.round((counts.total / topShift) * 100), counts.total > 0 ? 3 : 0);
              return (
                <div key={shift} className={ia.turns}>
                  <span>{SHIFT_LABELS[shift].label} <span className={ia.muted}>{SHIFT_LABELS[shift].hours}</span></span>
                  <span className={ia.r}>{counts.whatsapp.toLocaleString("pt-BR")} <span className={ia.muted}>{share(counts.whatsapp, counts.total)}%</span></span>
                  <span className={ia.r}>{counts.form.toLocaleString("pt-BR")} <span className={ia.muted}>{share(counts.form, counts.total)}%</span></span>
                  <span className={ia.r}>{counts.total.toLocaleString("pt-BR")}</span>
                  <span className={ia.track} style={{ width: `${width}%` }} aria-hidden="true">
                    <span className={ia.fillW} style={{ width: `${share(counts.whatsapp, counts.total)}%` }} />
                    <span className={ia.fillF} style={{ width: `${share(counts.form + counts.other, counts.total)}%` }} />
                  </span>
                </div>
              );
            })}
          </div>
          <div className={cm.mobileOnly}>
            {SHIFTS.map((shift) => {
              const counts = entries.shifts[shift];
              const width = Math.max(Math.round((counts.total / topShift) * 100), counts.total > 0 ? 3 : 0);
              return (
                <div key={shift} className={ia.turn}>
                  <span className={ia.turnLine}><span>{SHIFT_LABELS[shift].label} <span className={ia.muted}>{SHIFT_LABELS[shift].hours}</span></span><span>{counts.total.toLocaleString("pt-BR")}</span></span>
                  <span className={ia.track} style={{ width: `${width}%` }} aria-hidden="true">
                    <span className={ia.fillW} style={{ width: `${share(counts.whatsapp, counts.total)}%` }} />
                    <span className={ia.fillF} style={{ width: `${share(counts.form + counts.other, counts.total)}%` }} />
                  </span>
                  <span className={ia.muted}>{counts.whatsapp.toLocaleString("pt-BR")} WhatsApp · {counts.form.toLocaleString("pt-BR")} formulário</span>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      <section className={cm.card} aria-label="Leads na qualificação">
        <div className={cm.bar}>
          <SearchField value={query} onChange={(value) => { setQuery(value); setPage(1); }} placeholder="Buscar por nome ou telefone" label="Buscar lead" />
          <span className={ia.hint}><kbd className={ia.kbd}>J</kbd> e <kbd className={ia.kbd}>K</kbd> passam de lead com a gaveta aberta</span>
        </div>
        <FilterTabs<string> label="Filtrar por etapa" value={tab} onChange={(value) => { setTab(value); setPage(1); }} items={JOURNEY_TABS.map((item) => ({ value: item.id, label: item.label, count: counts[item.id] ?? 0 }))} />
        {needle ? (
          <p className={cm.resultLine}>
            {visible.length} de {tabRows.length} leads contêm “{query.trim()}” · <button type="button" onClick={() => setQuery("")}>Limpar busca</button>
          </p>
        ) : null}
        <div className={ia.noteRow}><ActionNoticeLine notice={notice.notice} /></div>
        <div className={cm.desktopOnly}>
          <ScrollArea orientation="horizontal">
            <div role="table" aria-label="Leads na qualificação" className={cm.tableMin}>
              <div className={cn(cm.row, cm.th)} role="row" style={{ gridTemplateColumns: COLUMNS }}>
                <span role="columnheader">Lead</span><span role="columnheader">Etapa</span><span role="columnheader">Perfil</span><span role="columnheader">Campo atual</span><span role="columnheader" className={cm.right}>Lembretes</span><span role="columnheader" className={cm.right}>Última resposta</span><span role="columnheader"><span className="sr-only">Ações</span></span>
              </div>
              {pageRows.length ? pageRows.map((row) => (
                <div
                  key={row.id}
                  className={cn(cm.row, (row.journey.code === "X1" || marked.has(row.id)) && ia.dim)}
                  role="row"
                  tabIndex={0}
                  style={{ gridTemplateColumns: COLUMNS }}
                  onClick={() => setOpenId(row.id)}
                  onKeyDown={(event) => { if (event.key === "Enter" && event.target === event.currentTarget) setOpenId(row.id); }}
                >
                  <span role="cell" style={{ minWidth: 0 }}><span className={cm.t1}>{row.name}</span><span className={cm.sub}>{row.queueName ?? "Sem fila"} · entrou {timeAgo(row.createdAt, now)}</span></span>
                  <span role="cell" className={ia.stage}>
                    <span className={cm.t1}>{stageOf(row)}</span>
                    <IaSteps step={row.journey.step} total={row.journey.total} label={`${journeyTitle(row.journey)}: passo ${row.journey.step} de ${row.journey.total}`} />
                  </span>
                  <span role="cell">{scoreBadge(row)}</span>
                  <span role="cell" className={cn(cm.cell, !row.field && cm.muted)}>{row.field ?? "—"}</span>
                  <span role="cell" className={cn(cm.right, cm.num, !row.touches.sent && cm.muted)}>{row.touches.sent ? `${row.touches.sent} de ${row.touches.total}` : "Nenhum"}</span>
                  <span role="cell" className={cn(cm.right, cm.num, !row.lastInboundAt && cm.muted)}>{row.lastInboundAt ? timeAgo(row.lastInboundAt, now) : "Nunca"}</span>
                  <span role="cell" onClick={(event) => event.stopPropagation()}>{menu(row)}</span>
                </div>
              )) : empty}
            </div>
          </ScrollArea>
          <ListFoot page={current} totalPages={totalPages} total={visible.length} pageSize={PAGE_SIZE} noun="leads" onPage={setPage} label="Páginas dos leads" />
        </div>
        <div className={cm.mobileOnly}>
          {pageRows.map((row) => (
            <button key={row.id} type="button" className={cn(cm.mRow, ia.mButton)} onClick={() => setOpenId(row.id)}>
              <span className={cm.mBody}><span className={cm.t1}>{row.name}</span><span className={cm.sub}>{stageOf(row)}</span></span>
              <span className={cn(cm.mEnd, ia.mMeta)}>{scoreBadge(row)}{row.lastInboundAt ? timeAgo(row.lastInboundAt, now) : "Nunca"}</span>
            </button>
          ))}
          {pageRows.length ? null : empty}
          <IaMobilePager page={current} totalPages={totalPages} total={visible.length} pageSize={PAGE_SIZE} onPage={setPage} />
        </div>
      </section>

      <PlSheet
        open={Boolean(open)}
        onOpenChange={(value) => { if (!value) setOpenId(null); }}
        title={open?.name ?? "Lead"}
        description={open ? [open.phone ? formatLeadPhone(open.phone) : null, open.queueName ?? "Sem fila", `Corretor: ${open.brokerName ?? "sem corretor"}`].filter(Boolean).join(" · ") : undefined}
        footer={open ? (
          <>
            <Link href={`/leads/${open.id}`} className={cn(cm.pill, cm.primary, ia.footGrow)}>Abrir ficha</Link>
            {open.phone ? <button type="button" className={cn(cm.pill, cm.quiet)} onClick={() => copyPhone(open.phone)}>Copiar telefone</button> : null}
            {visible.length > 1 ? <span className={ia.keys}><kbd className={ia.kbd}>J</kbd> próximo · <kbd className={ia.kbd}>K</kbd> anterior</span> : null}
          </>
        ) : undefined}
      >
        {open ? <LeadDrawerBody key={open.id} row={open} services={services} onRecoveryChanged={() => { if (!lab) router.refresh(); }} /> : null}
      </PlSheet>

      {entries ? (
        <PlSheet open={daysOpen} onOpenChange={setDaysOpen} title="Entradas dia a dia" description={periodText} wide>
          <div>
            <EntriesView data={entries} queueName={queueName} periodText={periodText} />
          </div>
        </PlSheet>
      ) : null}
    </>
  );
}

/** Corpo da gaveta do lead: a etapa, "Onde está agora" e a linha do tempo, cada um num cartão branco. */
function LeadDrawerBody({ row, services, onRecoveryChanged }: { row: QualificationLeadRow; services: QualificationLeadsServices; onRecoveryChanged: () => void }) {
  const [state, setState] = useState<{ status: "loading" } | { status: "ready"; items: TimelineItem[] } | { status: "error"; error: string }>({ status: "loading" });
  const load = useCallback(() => {
    setState({ status: "loading" });
    services.timeline(row.id)
      .then((result) => setState(result.ok ? { status: "ready", items: result.data.items } : { status: "error", error: result.error }))
      .catch(() => setState({ status: "error", error: "Sem conexão agora." }));
  }, [row.id, services]);
  useEffect(() => { load(); }, [load]);
  const journey = row.journey;

  return (
    <>
      <section className={ia.block} data-slot="lead-journey" data-code={journey.code}>
        <div className={ia.blockHead}><p className={ia.bt}>{journeyTitle(journey)}</p><IaBadge tone={journey.tone === "success" ? "success" : journey.tone === "destructive" ? "danger" : journey.tone === "pending" ? "warning" : undefined}>{journeyPhaseLabel(journey)}</IaBadge></div>
        <span className={ia.stepsLine}>
          <IaSteps step={journey.step} total={journey.total} label={`${journeyTitle(journey)}: passo ${journey.step} de ${journey.total}`} />
          <span className={ia.mMeta} aria-hidden="true">{journey.step} de {journey.total}</span>
        </span>
        {journey.reason ? <p className={ia.bm}>{journey.reason}</p> : null}
        {journey.nextStep ? <p className={ia.bx}>Próximo passo: {journey.nextStep}</p> : null}
      </section>
      <RecoveryNow leadId={row.id} services={services} onChanged={onRecoveryChanged} />
      <section className={ia.block}>
        <h3 className={ia.bt}>Linha do tempo da qualificação</h3>
        {state.status === "loading" ? <p className={ia.state} aria-live="polite">Carregando…</p> : null}
        {state.status === "error" ? (
          <p className={ia.stateError} role="alert">
            {state.error} A etapa acima continua valendo. <button type="button" onClick={load}>Tentar de novo</button>
          </p>
        ) : null}
        {state.status === "ready" ? <QualificationTimeline items={state.items} /> : null}
      </section>
    </>
  );
}

const CHANGE_DONE: Record<RecoveryChange, string> = {
  pause: "Recuperação pausada. Nenhum toque sai até retomar.",
  resume: "Recuperação retomada. O próximo toque segue a cadência.",
  skip: "Passo pulado. O seguinte assume.",
  finish: "Recuperação encerrada. A IA continua respondendo se o lead escrever.",
};

const CHANGE_BUSY: Record<RecoveryChange, string> = { pause: "Pausando…", resume: "Retomando…", skip: "Pulando…", finish: "Encerrando…" };

/**
 * "Onde está agora" (engenharia reversa §7.3): passo atual da recuperação, próximo toque com data e o ⋯ com Pausar,
 * Pular passo e Encerrar. O texto de sucesso só aparece depois do servidor; a falha diz o que continua valendo.
 */
function RecoveryNow({ leadId, services, onChanged }: { leadId: string; services: QualificationLeadsServices; onChanged: () => void }) {
  const [state, setState] = useState<{ status: "loading" } | { status: "ready"; position: RecoveryPosition | null } | { status: "error"; error: string }>({ status: "loading" });
  const [busy, setBusy] = useState<RecoveryChange | null>(null);
  const [confirmFinish, setConfirmFinish] = useState(false);
  const notice = useActionNotice();
  const load = useCallback(() => {
    setState({ status: "loading" });
    services.recoveryPosition(leadId)
      .then((result) => setState(result.ok ? { status: "ready", position: result.data.position } : { status: "error", error: result.error }))
      .catch(() => setState({ status: "error", error: "Sem conexão agora." }));
  }, [leadId, services]);
  useEffect(() => { load(); }, [load]);

  const change = async (action: RecoveryChange) => {
    notice.tap();
    setBusy(action);
    const result = await services.changeRecovery(leadId, action).catch(() => ({ ok: false as const, error: "Sem conexão agora." }));
    setBusy(null);
    if (!result.ok) { notice.fail(result.error, { keeps: "A recuperação continua como estava.", retry: () => void change(action) }); return; }
    setState({ status: "ready", position: result.data.position });
    notice.succeed(CHANGE_DONE[action]);
    onChanged();
  };

  const position = state.status === "ready" ? state.position : null;
  const now = new Date();
  const items = position ? [
    ...(position.canPause ? [{ id: "pause", label: "Pausar recuperação", disabled: Boolean(busy), onSelect: () => void change("pause") }] : []),
    ...(position.canResume ? [{ id: "resume", label: "Retomar recuperação", disabled: Boolean(busy), onSelect: () => void change("resume") }] : []),
    ...(position.canSkip ? [{ id: "skip", label: "Pular passo", disabled: Boolean(busy), onSelect: () => void change("skip") }] : []),
    ...(position.canFinish ? [{ id: "finish", label: "Encerrar recuperação", tone: "danger" as const, disabled: Boolean(busy), onSelect: () => setConfirmFinish(true) }] : []),
  ] : [];
  const titleId = `recovery-now-${leadId}`;

  return (
    <section className={ia.block} aria-labelledby={titleId}>
      <div className={ia.blockHead}>
        <h3 id={titleId} className={ia.bt}>Onde está agora</h3>
        {items.length ? <LiteMenu label="Ações da recuperação" items={items} /> : null}
      </div>
      {state.status === "loading" ? <p className={ia.state} aria-live="polite">Carregando…</p> : null}
      {state.status === "error" ? (
        <p className={ia.stateError} role="alert">
          {state.error} A etapa acima continua valendo. <button type="button" onClick={load}>Tentar de novo</button>
        </p>
      ) : null}
      {position ? (
        <>
          <span className={ia.badgeLine}>
            <IaBadge tone={position.state === "paused" || position.state === "off" ? "warning" : undefined}>{position.label}</IaBadge>
            {busy ? <span className={ia.bm} role="status">{CHANGE_BUSY[busy]}</span> : null}
          </span>
          {position.current ? <p className={ia.bm}>Último passo: {position.current.label}{position.current.status === "skipped" ? " (pulado)" : position.current.status === "failed" ? " (não saiu)" : ""}</p> : null}
          {position.next ? <p className={ia.bx}>Próximo toque: {position.next.label}, {formatNextTouch(position.next.at, now)}</p> : null}
          {position.state === "off" ? <p className={ia.bm}>Nada sai enquanto a recuperação estiver desligada. <Link href="/qualificacao/recuperacao">Abrir Recuperação</Link></p> : null}
          {position.state === "none" ? <p className={ia.bm}>Este lead não está em nenhuma cadência agora.</p> : null}
        </>
      ) : null}
      {state.status === "ready" && !position ? <p className={ia.bm}>Este lead não está em nenhuma cadência agora.</p> : null}
      <ActionNoticeLine notice={notice.notice} />
      <LiteConfirmDialog
        open={confirmFinish}
        title="Encerrar a recuperação?"
        description="A cadência não volta mais para este lead. A IA continua respondendo se ele escrever."
        confirmLabel="Encerrar recuperação"
        tone="danger"
        onCancel={() => setConfirmFinish(false)}
        onConfirm={() => { setConfirmFinish(false); void change("finish"); }}
      />
    </section>
  );
}
