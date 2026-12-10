"use client";

/**
 * Mensagens da Central de relacionamento no estilo vivo (30/11/2026), 1:1 com o artifact
 * https://claude.ai/artifact/WgyMj3LJuJLJuD4bpCzkHU. Mesmas regras e Server Actions de antes: o público vem do servidor
 * (previewAudienceAction), o envio passa por uma confirmação com a contagem e chama sendBroadcastAction, e a gaveta de
 * quem leu usa broadcastRecipientsAction. "Reenviar para quem não leu" e "Usar de novo" continuam preenchendo a nova
 * mensagem (nenhum envio sai sem a confirmação).
 */
import { useEffect, useId, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Check, CheckCheck, Megaphone, Search, Send, Star } from "@/components/icons";

import { LiteActionButton, LiteSelect } from "@/components/lite/controls";
import { LiteSidePanel } from "@/components/lite/data/side-panel";
import { formatLiteDate } from "@/components/lite/format/date";
import { RowChevron, StatusDot } from "@/components/lite/vivo";
import { ScrollArea } from "@/components/ui/scroll-area";

import { broadcastRecipientsAction, previewAudienceAction, sendBroadcastAction } from "../../actions";
import type { Audience, AudienceOptions } from "../../audience";
import type { BroadcastKind, BroadcastSummary } from "../../service";
import s from "./relacionamento-vivo.module.css";

export type HistoryItem = Omit<BroadcastSummary, "createdAt"> & { createdAt: string };
type AudienceKind = Audience["kind"];
type Recipient = { brokerId: string; name: string; readAt: string | null; ackAt: string | null };
type Tone = "blue" | "amber" | "violet";

const KINDS: { id: BroadcastKind; label: string; hint: string; tone: Tone; icon: React.ReactNode }[] = [
  { id: "notice", label: "Aviso", hint: "Informação para a equipe.", tone: "blue", icon: <Megaphone /> },
  { id: "recognition", label: "Reconhecimento", hint: "Parabéns por um resultado ou atitude.", tone: "amber", icon: <Star /> },
  { id: "confirmation", label: "Pedido de confirmação", hint: "O corretor toca em \"Ciente\" e você vê quem confirmou.", tone: "violet", icon: <CheckCheck /> },
];
const KIND_OF = Object.fromEntries(KINDS.map((kind) => [kind.id, kind])) as Record<BroadcastKind, (typeof KINDS)[number]>;
const KIND_SHORT: Record<BroadcastKind, string> = { notice: "Aviso", recognition: "Reconhecimento", confirmation: "Confirmação" };
const DATE_TIME: Intl.DateTimeFormatOptions = { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" };
const TIME: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit" };
const n = (value: number) => value.toLocaleString("pt-BR");
const corretores = (value: number) => `${n(value)} ${value === 1 ? "corretor" : "corretores"}`;

function iniciais(nome: string) {
  return nome.split(/\s+/).filter(Boolean).map((parte) => parte[0]).join("").slice(0, 2).toLocaleUpperCase("pt-BR");
}

function toggle(set: Set<string>, id: string) {
  const next = new Set(set);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

function Tile({ tone, children }: { tone: Tone | "teal"; children: React.ReactNode }) {
  return <span className={s.tile} data-tone={tone} aria-hidden="true">{children}</span>;
}

/** Faixa do topo: números das mensagens listadas (as últimas até 50), sem estimativa. */
export function RelationshipStrip({ history }: { history: HistoryItem[] }) {
  const recipients = history.reduce((sum, item) => sum + item.recipientsCount, 0);
  const read = history.reduce((sum, item) => sum + item.read, 0);
  const asks = history.filter((item) => item.requireAck);
  const waiting = asks.reduce((sum, item) => sum + Math.max(0, item.recipientsCount - item.acked), 0);
  const waitingAsks = asks.filter((item) => item.recipientsCount > item.acked).length;
  return (
    <section className={s.strip} aria-label="Resumo das mensagens">
      <div className={s.stat}>
        <Tile tone="blue"><Send /></Tile>
        <div className={s.statText}>
          <span className={s.statLabel}>Enviadas</span>
          <span className={s.statValue}>{n(history.length)}<small>{history.length === 1 ? "mensagem" : "mensagens"}</small></span>
          <span className={s.statDetail}>{history.length >= 50 ? "as 50 mais recentes" : history.length ? "todas da lista" : "nenhuma ainda"}</span>
        </div>
      </div>
      <div className={s.stat}>
        <Tile tone="teal"><Check /></Tile>
        <div className={s.statText}>
          <span className={s.statLabel}>Leitura</span>
          <span className={s.statValue}>{recipients ? Math.round((read / recipients) * 100) : 0}<small className={s.keepUnit}>%</small></span>
          <span className={s.statDetail}>{n(read)} de {n(recipients)} leram</span>
        </div>
      </div>
      <div className={s.stat}>
        <Tile tone="violet"><CheckCheck /></Tile>
        <div className={s.statText}>
          <span className={s.statLabel}><span className={s.statLong}>Esperando confirmação</span><span className={s.statShort}>Confirmar</span></span>
          <span className={s.statValue}>{n(waiting)}<small>{waiting === 1 ? "corretor" : "corretores"}</small></span>
          <span className={s.statDetail}>{waitingAsks ? `em ${n(waitingAsks)} ${waitingAsks === 1 ? "pedido" : "pedidos"} de confirmação` : "nenhum pedido em aberto"}</span>
        </div>
      </div>
    </section>
  );
}

export function RelationshipMessagesVivo({ options, history }: { options: AudienceOptions; history: HistoryItem[] }) {
  const router = useRouter();
  const titleId = useId();
  const bodyId = useId();
  const [audienceKind, setAudienceKind] = useState<AudienceKind>("people");
  const [people, setPeople] = useState<Set<string>>(new Set());
  const [branches, setBranches] = useState<Set<string>>(new Set());
  const [dutyTypes, setDutyTypes] = useState<Set<string>>(new Set());
  const [supervisorId, setSupervisorId] = useState("");
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<BroadcastKind>("notice");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [previewState, setPreview] = useState<{ key: string; count: number; names: string[]; error?: string } | null>(null);
  const [dutyTodayCount, setDutyTodayCount] = useState<number | null>(null);
  const [showNames, setShowNames] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  // Mesmas opções de público de antes, pelas mesmas regras de papel.
  const audienceOptions = useMemo(() => {
    const list: { id: AudienceKind; label: string }[] = [{ id: "people", label: "Pessoas" }];
    if (options.branches.length > 1 || options.role !== "supervisor") list.push({ id: "branches", label: "Unidade" });
    list.push({ id: "duty_today", label: "Plantão de hoje" });
    if (options.role === "supervisor" || options.supervisors.length) list.push({ id: "team", label: "Equipe" });
    if (options.role === "director") list.push({ id: "all", label: "Todos" });
    return list;
  }, [options]);

  const audience: Audience | null = useMemo(() => {
    switch (audienceKind) {
      case "people": return people.size ? { kind: "people", userIds: [...people] } : null;
      case "branches": return branches.size ? { kind: "branches", branchIds: [...branches] } : null;
      case "duty_today": return { kind: "duty_today", typeIds: [...dutyTypes] };
      case "team": return options.role === "supervisor" ? { kind: "team" } : supervisorId ? { kind: "team", supervisorId } : null;
      case "all": return { kind: "all" };
    }
  }, [audienceKind, people, branches, dutyTypes, supervisorId, options.role]);

  // A contagem sempre vem do servidor (a mesma resolução do envio).
  const audienceKey = JSON.stringify(audience);
  const preview = audience && previewState?.key === audienceKey ? previewState : null;
  useEffect(() => {
    if (!audience) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const result = await previewAudienceAction(audience);
      if (cancelled) return;
      setPreview(result.ok ? { key: audienceKey, count: result.data.count, names: result.data.names } : { key: audienceKey, count: 0, names: [], error: result.error });
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audienceKey]);

  // "Plantão de hoje" mostra quantos estão escalados antes mesmo de ser escolhido (mesma resolução do envio).
  useEffect(() => {
    let cancelled = false;
    previewAudienceAction({ kind: "duty_today", typeIds: [] }).then((result) => {
      if (!cancelled && result.ok) setDutyTodayCount(result.data.count);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, []);

  const chipCount = (id: AudienceKind): number | null => {
    if (id === "people") return people.size || null;
    if (id === "branches") return branches.size || null;
    if (id === "duty_today") return dutyTodayCount;
    if (id === "all") return options.brokers.length;
    return null;
  };

  const filteredBrokers = useMemo(() => {
    const term = search.trim().toLocaleLowerCase("pt-BR");
    return options.brokers.filter((broker) => !term || broker.name.toLocaleLowerCase("pt-BR").includes(term));
  }, [options.brokers, search]);

  const ready = Boolean(audience && preview && !preview.error && preview.count > 0 && title.trim().length >= 3 && body.trim().length >= 3);
  const audienceLabel = audienceOptions.find((option) => option.id === audienceKind)?.label ?? "";

  // Usar de novo / reenviar para quem não leu: preenche a nova mensagem; o envio passa pela mesma confirmação.
  function reuse(item: HistoryItem, onlyIds?: string[]) {
    setKind(item.kind);
    setTitle(item.title);
    setBody(item.body);
    if (onlyIds?.length) {
      setAudienceKind("people");
      setPeople(new Set(onlyIds));
    }
    setOpenId(null);
    setFeedback(null);
    window.setTimeout(() => document.getElementById("composer-title")?.scrollIntoView({ behavior: "smooth", block: "start" }), 250);
  }

  const openItem = history.find((item) => item.id === openId) ?? null;

  return (
    <div className={s.cols}>
      <section className={s.card} aria-labelledby="composer-title">
        <div className={s.cardHead}>
          <h2 id="composer-title">Nova mensagem</h2>
          <p>Chega no app do corretor, no celular (push) e na conversa da Âncora.</p>
        </div>

        <div>
          <p className={s.label} id="para-quem">Para quem</p>
          <div className={s.chips} role="radiogroup" aria-labelledby="para-quem">
            {audienceOptions.map((option) => {
              const count = chipCount(option.id);
              return (
                <button key={option.id} type="button" role="radio" aria-checked={audienceKind === option.id} className={s.chip} onClick={() => { setAudienceKind(option.id); setShowNames(false); }}>
                  {option.label}
                  {count !== null ? <span className={s.chipCount}>{n(count)}</span> : null}
                </button>
              );
            })}
          </div>
        </div>

        {audienceKind === "people" ? (
          <div>
            <label className={s.search}>
              <Search aria-hidden="true" />
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar corretor" aria-label="Buscar corretor" />
            </label>
            <ScrollArea className={s.people}>
              {filteredBrokers.length ? (
                <ul className={s.peopleList} aria-label="Corretores">
                  {filteredBrokers.map((broker) => (
                    <li key={broker.id}>
                      <label className={s.prow}>
                        <input type="checkbox" checked={people.has(broker.id)} onChange={() => setPeople((current) => toggle(current, broker.id))} />
                        <span className={s.box} aria-hidden="true">{people.has(broker.id) ? <Check strokeWidth={3} /> : null}</span>
                        <span className={s.av} aria-hidden="true">{iniciais(broker.name)}</span>
                        <span className={s.pname}>{broker.name}</span>
                        {broker.branchName ? <span className={s.punit}>{broker.branchName}</span> : <span />}
                      </label>
                    </li>
                  ))}
                </ul>
              ) : <p className={s.empty}>Nenhum corretor encontrado.</p>}
            </ScrollArea>
            <div className={s.selLine}>
              <span>{people.size ? `${n(people.size)} ${people.size === 1 ? "selecionado" : "selecionados"}` : "Marque quem recebe"}</span>
              {people.size ? <button type="button" className={s.textButton} onClick={() => setPeople(new Set())}>Limpar</button> : null}
            </div>
          </div>
        ) : null}
        {audienceKind === "branches" ? (
          <div className={s.chips} role="group" aria-label="Unidades">
            {options.branches.length ? options.branches.map((branch) => (
              <button key={branch.id} type="button" role="checkbox" aria-checked={branches.has(branch.id)} className={s.chip} onClick={() => setBranches((current) => toggle(current, branch.id))}>{branch.name}</button>
            )) : <p className={s.hint}>Nenhuma unidade no seu escopo.</p>}
          </div>
        ) : null}
        {audienceKind === "duty_today" ? (
          <div>
            <p className={s.hint}>Quem tem plantão hoje. Marque tipos para filtrar, ou deixe vazio para todos os plantões.</p>
            {options.dutyTypes.length ? (
              <div className={s.chips} role="group" aria-label="Tipos de plantão" style={{ marginTop: 10 }}>
                {options.dutyTypes.map((type) => (
                  <button key={type.id} type="button" role="checkbox" aria-checked={dutyTypes.has(type.id)} className={s.chip} onClick={() => setDutyTypes((current) => toggle(current, type.id))}>{type.name}</button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
        {audienceKind === "team" && options.role !== "supervisor" ? (
          <LiteSelect label="Supervisor da equipe" value={supervisorId} placeholder="Escolha o supervisor" searchPlaceholder="Buscar supervisor" options={options.supervisors.map((supervisor) => ({ value: supervisor.id, label: supervisor.name }))} onChange={setSupervisorId} />
        ) : null}
        {audienceKind === "team" && options.role === "supervisor" ? <p className={s.hint}>Os corretores da sua equipe.</p> : null}
        {audienceKind === "all" ? <p className={s.hint}>Todos os corretores ativos da empresa.</p> : null}

        <div aria-live="polite">
          {preview?.error ? <p className={s.error}>{preview.error}</p> : null}
          {preview && !preview.error ? (
            <div className={s.goes}>
              <span>Vai para <b>{corretores(preview.count)}</b></span>
              {preview.count > 0 ? <button type="button" className={s.textButton} aria-expanded={showNames} onClick={() => setShowNames((value) => !value)}>{showNames ? "Esconder nomes" : "Ver nomes"}</button> : null}
            </div>
          ) : null}
          {showNames && preview?.names.length ? <p className={s.names} style={{ marginTop: 8 }}>{preview.names.join(", ")}{preview.count > preview.names.length ? ` e mais ${n(preview.count - preview.names.length)}` : ""}</p> : null}
        </div>

        <div>
          <p className={s.label} id="tipo">Tipo</p>
          <div className={s.kinds} role="radiogroup" aria-labelledby="tipo">
            {KINDS.map((item) => (
              <button key={item.id} type="button" role="radio" aria-checked={kind === item.id} className={s.kind} onClick={() => setKind(item.id)}>
                <Tile tone={item.tone}>{item.icon}</Tile>
                <b>{item.label}</b>
                <span>{item.hint}</span>
              </button>
            ))}
          </div>
        </div>

        <div className={s.field}>
          <label htmlFor={titleId} className={s.fieldLabel}>Título</label>
          <input id={titleId} className={s.input} value={title} maxLength={80} onChange={(event) => setTitle(event.target.value)} placeholder={kind === "recognition" ? "Parabéns pelo plantão de ontem" : "Escala de dezembro publicada"} />
        </div>
        <div className={s.field}>
          <span className={s.fieldLabel}><label htmlFor={bodyId}>Mensagem</label><span className={s.counter}>{n(body.length)}/1000</span></span>
          <textarea id={bodyId} className={s.area} value={body} maxLength={1000} rows={5} onChange={(event) => setBody(event.target.value)} placeholder="Escreva como você falaria com a equipe." />
        </div>

        <div>
          <p className={s.label}>Canal</p>
          <ul className={s.channel} aria-label="Canal">
            <li><span className={s.channelOn} aria-checked="true">Só no sistema</span></li>
            <li><span className={s.channelOff} aria-disabled="true" title="Chega na próxima etapa">Sistema + WhatsApp (em breve)</span></li>
          </ul>
        </div>

        <div className={s.foot}>
          <p>Antes de enviar você confirma para quem vai.</p>
          <button type="button" className={`${s.btn} ${s.cta}`} disabled={!ready} onClick={() => { setFeedback(null); setConfirming(true); }}>
            <Send aria-hidden="true" />Enviar
          </button>
          {feedback ? <p role="status" className={s.feedback} data-tone={feedback.tone} style={{ flexBasis: "100%" }}>{feedback.text}</p> : null}
        </div>
      </section>

      <section className={s.card} aria-labelledby="history-title">
        <div className={s.cardHead}>
          <h2 id="history-title">Enviadas</h2>
          <p>Toque numa mensagem para ver quem leu e quem confirmou.</p>
        </div>
        {!history.length ? (
          <p className={s.hint}>Nenhuma mensagem enviada ainda. A primeira aparece aqui com quem leu.</p>
        ) : (
          <ul className={s.list}>
            {history.map((item) => {
              const meta = KIND_OF[item.kind];
              const pct = (value: number) => `${item.recipientsCount ? Math.round((value / item.recipientsCount) * 100) : 0}%`;
              return (
                <li key={item.id}>
                  <button type="button" className={s.srow} onClick={() => setOpenId(item.id)} aria-haspopup="dialog">
                    <Tile tone={meta.tone}>{meta.icon}</Tile>
                    <span className={s.srowBody}>
                      <span className={s.srowTop}><b>{item.title}</b><span className={s.kpill} data-tone={meta.tone}><i aria-hidden="true" />{KIND_SHORT[item.kind]}</span></span>
                      <span className={s.meta}>{item.audienceLabel} · {item.senderName} · {formatLiteDate(item.createdAt, DATE_TIME)}</span>
                      <span className={s.meter}><span>Leram</span><span className={s.track} aria-hidden="true"><i className={s.fillRead} style={{ width: pct(item.read) }} /></span><span className={s.num}>{n(item.read)} de {n(item.recipientsCount)}</span></span>
                      {item.requireAck ? <span className={s.meter}><span>Confirmaram</span><span className={s.track} aria-hidden="true"><i className={s.fillAck} style={{ width: pct(item.acked) }} /></span><span className={s.num}>{n(item.acked)} de {n(item.recipientsCount)}</span></span> : null}
                    </span>
                    <span className={s.chevSlot}><RowChevron /></span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {confirming && audience && preview && typeof document !== "undefined" ? createPortal(
        <div className={`arc-venancor ${s.scrim}`} data-skin="diretor" onClick={(event) => { if (event.target === event.currentTarget) setConfirming(false); }}>
          <div role="alertdialog" aria-modal="true" aria-labelledby="enviar-titulo" className={s.dialog}>
            <h3 id="enviar-titulo">Enviar para {corretores(preview.count)}?</h3>
            <dl className={s.dl}>
              <dt>Tipo</dt><dd>{KIND_OF[kind].label}</dd>
              <dt>Para</dt><dd>{audienceLabel}</dd>
              <dt>Título</dt><dd>{title.trim()}</dd>
            </dl>
            <p>Chega no app, no celular e na conversa da Âncora. Não dá para desfazer depois de enviado.</p>
            <div className={s.end}>
              <button type="button" className={`${s.btn} ${s.quiet}`} onClick={() => setConfirming(false)}>Voltar</button>
              <LiteActionButton
                busyLabel="Enviando…"
                doneLabel="Enviado"
                icon={<Send aria-hidden="true" />}
                feedback="milestone"
                errorFallback="Não deu para enviar agora."
                keeps="A mensagem continua no rascunho."
                onAction={async () => {
                  const result = await sendBroadcastAction({ kind, title, body, audience, channel: "app" });
                  if (!result.ok) return { ok: false, message: result.error };
                  setFeedback({ tone: "success", text: `Enviado para ${corretores(result.data.recipients)} (${result.data.label}).` });
                  return { ok: true };
                }}
                onDone={() => window.setTimeout(() => {
                  setConfirming(false);
                  setTitle("");
                  setBody("");
                  setPeople(new Set());
                  router.refresh();
                }, 900)}
              >
                Enviar para {n(preview.count)}
              </LiteActionButton>
            </div>
          </div>
        </div>,
        document.body,
      ) : null}

      <RecipientsPanel key={openId ?? "closed"} item={openItem} onClose={() => setOpenId(null)} onReuse={reuse} />
    </div>
  );
}

function Ring({ done, total, tone, label }: { done: number; total: number; tone: "read" | "ack"; label: string }) {
  const r = 21;
  const length = 2 * Math.PI * r;
  const fraction = total ? Math.min(1, done / total) : 0;
  return (
    <div className={s.ring}>
      <svg viewBox="0 0 52 52" role="img" aria-label={`${n(done)} de ${n(total)} ${label}`}>
        <circle className={s.ringTrack} cx="26" cy="26" r={r} fill="none" strokeWidth="6" />
        <circle className={tone === "read" ? s.ringRead : s.ringAck} cx="26" cy="26" r={r} fill="none" strokeWidth="6" strokeLinecap="round" strokeDasharray={`${(length * fraction).toFixed(1)} ${length.toFixed(1)}`} transform="rotate(-90 26 26)" />
      </svg>
      <div><b>{n(done)} de {n(total)}</b><span>{label}</span></div>
    </div>
  );
}

function RecipientsPanel({ item, onClose, onReuse }: { item: HistoryItem | null; onClose: () => void; onReuse: (item: HistoryItem, onlyIds?: string[]) => void }) {
  const [rows, setRows] = useState<Recipient[] | null>(null);
  const [onlyPending, setOnlyPending] = useState(false);
  const itemId = item?.id ?? null;

  // Chaveado pelo item no pai: um item novo começa do zero.
  useEffect(() => {
    if (!itemId) return;
    let cancelled = false;
    broadcastRecipientsAction(itemId).then((result) => {
      if (!cancelled) setRows(result.ok ? result.data : []);
    });
    return () => { cancelled = true; };
  }, [itemId]);

  const pendingOf = (row: Recipient) => (item?.requireAck ? !row.ackAt : !row.readAt);
  const pending = (rows ?? []).filter(pendingOf);
  const visible = (rows ?? []).filter((row) => !onlyPending || pendingOf(row));

  return (
    <LiteSidePanel
      open={Boolean(item)}
      onOpenChange={(open) => { if (!open) onClose(); }}
      title={item?.title ?? ""}
      description={item ? `${item.audienceLabel} · ${formatLiteDate(item.createdAt, DATE_TIME)}` : undefined}
    >
      {item ? (
        <section className={s.sheet}>
          <p className={s.body}>{item.body}</p>
          <div className={s.acts}>
            {pending.length ? (
              <button type="button" className={`${s.btn} ${s.quiet}`} onClick={() => onReuse(item, pending.map((row) => row.brokerId))}>
                {item.requireAck ? "Reenviar para quem não confirmou" : "Reenviar para quem não leu"} ({n(pending.length)})
              </button>
            ) : null}
            <button type="button" className={`${s.btn} ${s.quiet}`} onClick={() => onReuse(item)}>Usar de novo</button>
          </div>
        </section>
      ) : null}
      {item ? (
        <section className={s.sheet}>
          <div className={s.rings}>
            <Ring done={item.read} total={item.recipientsCount} tone="read" label="leram" />
            {item.requireAck ? <Ring done={item.acked} total={item.recipientsCount} tone="ack" label="confirmaram" /> : null}
          </div>
          <div className={s.filter} role="group" aria-label="Filtrar quem recebeu">
            <button type="button" aria-pressed={!onlyPending} onClick={() => setOnlyPending(false)}>Todos {rows ? n(rows.length) : ""}</button>
            <button type="button" aria-pressed={onlyPending} onClick={() => setOnlyPending(true)}>Faltam {rows ? n(pending.length) : ""}</button>
          </div>
          {rows === null ? <p className={s.status}>Carregando…</p> : null}
          {rows !== null && !visible.length ? <p className={s.status}>{onlyPending ? (item.requireAck ? "Todo mundo já confirmou." : "Todo mundo já leu.") : "Ninguém nesse envio."}</p> : null}
          <ul className={s.rrows}>
            {visible.map((row) => (
              <li key={row.brokerId}>
                <span className={s.rrow}>
                  <span className={s.av} aria-hidden="true">{iniciais(row.name)}</span>
                  <span className={s.pname}>{row.name}</span>
                  {row.ackAt ? <StatusDot tone="success">Ciente {formatLiteDate(row.ackAt, TIME)}</StatusDot>
                    : row.readAt ? <StatusDot tone="success">Leu {formatLiteDate(row.readAt, TIME)}</StatusDot>
                      : <StatusDot>Ainda não leu</StatusDot>}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </LiteSidePanel>
  );
}
