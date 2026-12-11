"use client";

/**
 * Abordagem da Sasá (quadros 8 a 12 do artifact "Marketing · Prospecção", aprovados em 11/12/2026): gaveta
 * Abordagem, tabelas de Em conversa e Interessadas, faixas, a conversa e a escolha de quem atende.
 */
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { LiteActionButton } from "@/components/lite/controls";
import { toast } from "@/components/ui/sonner";

import {
  confirmMeetingAction, loadConversationAction, otherTimeAction, releaseAction, retrySendAction, saveOutreachAction, sendHumanMessageAction,
  takeOverAction, type ConversationMessage,
} from "../outreach-actions";
import { DAILY_LIMIT_OPTIONS, DEFAULT_GAP, DEFAULT_SIGNER, FIRST_VARIANTS, firstOutreachMessage, GAP_OPTIONS, SEND_WINDOWS, SLOT_PRESETS, WEEKDAYS, type GapId, type OutreachSettings, type SlotPresetId, type Weekday } from "../outreach-core";
import type { OutreachView, TargetView, TeamMember } from "../screen";
import { AudioBubbleBody, AudioPanel, MicButton, VoiceField } from "./audio";
import { ChevronDown } from "./icons";
import { relativeWhen } from "./list-workspace";
import p from "./prospeccao.module.css";
import a from "./abordagem.module.css";

type Result = { ok: true; message?: string } | { ok: false; reason: string };
const hm = (iso: string) => new Intl.DateTimeFormat("pt-BR", { hour: "numeric", minute: "2-digit", timeZone: "America/Sao_Paulo" }).format(new Date(iso)).replace(":", "h");
const dayKey = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(iso));
const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

// ---------- textos de cabeçalho e rodapé ----------

export function outreachHeadNote(view: OutreachView) {
  if (!view.settings.enabled || !view.configured) return null;
  return <p className={`${p.headNote} ${a.num}`}>Abordagem ligada · <strong>{view.sentToday} de {view.settings.dailyLimit}</strong> mensagens hoje</p>;
}

export function conversationFoot(count: number, view: OutreachView) {
  const base = `${count} ${count === 1 ? "empresa" : "empresas"} em conversa.`;
  if (!view.settings.enabled || !view.number) return `${base} A abordagem está desligada; ligue em Configurações.`;
  const rule = SEND_WINDOWS[view.settings.window];
  return `${base} A Sasá escreve ${rule.days.length === 6 ? "de segunda a sábado" : "em dia útil"}, das ${rule.start}h às ${rule.end}h, pelo número ${view.number.label}.`;
}

// ---------- faixas ----------

export function OutreachBanners({ view, targets, onOpen }: { view: OutreachView; targets: TargetView[]; onOpen: (id: string) => void }) {
  const pending = targets.filter((t) => t.stage === "interested" && t.outreach.meeting && !t.outreach.meetingOwnerId);
  const wants = targets.filter((t) => t.outreach.alert === "wants_person" && !t.outreach.takenOverById);
  const aiDown = targets.some((t) => t.outreach.alert === "ai_down");
  const disconnected = view.settings.enabled && view.number && (!view.number.connected || view.number.paused);
  return (
    <>
      {disconnected ? (
        <div className={a.box} role="alert">
          <div className={a.boxRow}><span className={`${a.dot} ${a.tone_bad}`} /><p className={`${a.boxTitle} ${a.tone_bad}`}>{view.number!.paused ? `O número ${view.number!.label} está pausado por falhas` : `O número ${view.number!.label} desconectou`}</p><Link href="/integrations/whatsapp" className={p.inlineLink}>Reconectar número</Link></div>
          <p className={a.boxText}>As mensagens param até reconectar. As conversas e as empresas na fila continuam aqui.</p>
        </div>
      ) : null}
      {pending.length === 1 ? (
        <div className={a.meetBanner} role="status">
          <span className={a.dot} />
          <p className={`${a.meetText} ${a.num}`}><strong>Reunião marcada</strong> com {pending[0].name}, {pending[0].outreach.meeting!.long.replace(/, (\d+h)$/, " às $1")}, por {pending[0].outreach.meeting!.mode === "video" ? "vídeo" : "ligação"}. Falta escolher quem atende.</p>
          <button type="button" className={a.linkBtn} onClick={() => onOpen(pending[0].id)}>Escolher quem atende</button>
        </div>
      ) : pending.length > 1 ? (
        <div className={a.meetBanner} role="status">
          <span className={a.dot} />
          <p className={`${a.meetText} ${a.num}`}><strong>{pending.length} reuniões marcadas</strong> esperando quem atende.</p>
          <button type="button" className={a.linkBtn} onClick={() => onOpen(pending[0].id)}>Escolher quem atende</button>
        </div>
      ) : null}
      {wants.slice(0, 1).map((t) => (
        <div key={t.id} className={a.box} role="status">
          <div className={a.boxRow}><span className={`${a.dot} ${a.tone_warn}`} /><p className={`${a.boxTitle} ${a.tone_warn}`}>{t.name} quer falar com uma pessoa</p><button type="button" className={a.linkBtn} onClick={() => onOpen(t.id)}>Assumir conversa</button></div>
          <p className={a.boxText}>{t.outreach.lastText ? `${t.outreach.lastText} ` : ""}A Sasá disse que alguém da Âncora responde em seguida.</p>
        </div>
      ))}
      {aiDown ? (
        <div className={a.box} role="status">
          <div className={a.boxRow}><span className={`${a.dot} ${a.tone_warn}`} /><p className={`${a.boxTitle} ${a.tone_warn}`}>A Sasá não está respondendo agora</p></div>
          <p className={a.boxText}>Quem respondeu espera. Você recebe um aviso se alguma empresa escrever e a Sasá não voltar em 15 min.</p>
        </div>
      ) : null}
    </>
  );
}

// ---------- tabelas ----------

function SituationCell({ t }: { t: TargetView }) {
  const sit = t.outreach.situation;
  if (!sit) return null;
  return <span className={`${a.situation} ${a[`tone_${sit.tone}`]}`}><span className={sit.ring ? a.ring : a.dot} />{sit.label}</span>;
}

export function ConversationTable({ rows, openId, onOpen }: { rows: TargetView[]; openId: string | null; onOpen: (id: string) => void }) {
  return (
    <table className={p.table}>
      <thead>
        <tr>
          <th scope="col" style={{ width: "34%" }}>Empresa</th>
          <th scope="col" style={{ width: "16%" }}>Situação</th>
          <th scope="col" style={{ width: "36%" }}>Última mensagem</th>
          <th scope="col" className={p.right} style={{ width: "14%" }}>Quando</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((t) => (
          <tr key={t.id} aria-current={openId === t.id ? "true" : undefined} onClick={() => onOpen(t.id)} className={p.tableTight}>
            <td>
              <button type="button" className={`${p.rowLink} ${a.nameMax}`} onClick={(e) => { e.stopPropagation(); onOpen(t.id); }}>
                <span className={p.cell}><span className={p.strong}>{t.name}</span><span className={p.sub}>{t.sub}</span></span>
              </button>
            </td>
            <td><SituationCell t={t} /></td>
            <td><span className={a.last}>{t.outreach.lastText}</span></td>
            <td className={`${p.right} ${a.num} ${p.muted}`}>
              {t.outreach.status === "failed" ? <RetryButton id={t.id} /> : t.outreach.lastAt ? relativeWhen(t.outreach.lastAt) : ""}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function RetryButton({ id }: { id: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <button type="button" className={p.ghost} disabled={busy} onClick={async (e) => {
      e.stopPropagation();
      setBusy(true);
      const r = await retrySendAction({ id });
      setBusy(false);
      if (r.ok) toast.success(r.message ?? "Voltou para a fila."); else toast.error(r.reason);
    }}>Tentar de novo</button>
  );
}

export function InterestedTable({ rows, openId, onOpen }: { rows: TargetView[]; openId: string | null; onOpen: (id: string) => void }) {
  return (
    <table className={p.table}>
      <thead>
        <tr>
          <th scope="col" style={{ width: "38%" }}>Empresa</th>
          <th scope="col" style={{ width: "22%" }}>Reunião</th>
          <th scope="col" style={{ width: "24%" }}>Quem atende</th>
          <th scope="col" className={p.right} style={{ width: "16%" }}>Vidas estimadas</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((t) => {
          const m = t.outreach.meeting;
          return (
            <tr key={t.id} aria-current={openId === t.id ? "true" : undefined} onClick={() => onOpen(t.id)}>
              <td>
                <button type="button" className={`${p.rowLink} ${a.nameMax}`} onClick={(e) => { e.stopPropagation(); onOpen(t.id); }}>
                  <span className={p.cell}><span className={p.strong}>{t.name}</span><span className={p.sub}>{t.sub}</span></span>
                </button>
              </td>
              <td className={a.num}>
                {m ? <span className={p.cell}><span>{m.short}</span><span className={p.sub}>{m.mode === "video" ? "Vídeo" : "Ligação"}{m.contactName ? ` · com ${m.contactName}${m.contactRole ? ` (${m.contactRole})` : ""}` : ""}</span></span> : <span className={p.muted}>Sem reunião</span>}
              </td>
              <td>
                {t.outreach.meetingOwner ? t.outreach.meetingOwner : m ? <span className={`${a.situation} ${a.tone_warn}`}><span className={a.dot} />Falta escolher</span> : <span className={p.muted}>Virou lead</span>}
              </td>
              <td className={`${p.right} ${a.num}`}>{t.lives}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function mobileSub(t: TargetView) {
  if (t.tab === "interested" && t.outreach.meeting) return `${t.outreach.meeting.short} · ${t.outreach.meetingOwner ?? "falta escolher quem atende"}`;
  const sit = t.outreach.situation;
  return [sit?.label, t.outreach.lastAt ? relativeWhen(t.outreach.lastAt) : null].filter(Boolean).join(" · ");
}

// ---------- gaveta Abordagem ----------

export function AbordagemPanel({ campaignId, view, sampleCompany, onDone }: { campaignId: string; view: OutreachView; sampleCompany: string | null; onDone: () => void }) {
  const [settings, setSettings] = useState<OutreachSettings>(view.settings);
  const [variant, setVariant] = useState(0);
  const on = view.configured && view.settings.enabled;
  const set = <K extends keyof OutreachSettings>(key: K, value: OutreachSettings[K]) => setSettings((s) => ({ ...s, [key]: value }));
  const setSlot = (day: Weekday, value: SlotPresetId | null) => setSettings((s) => ({ ...s, slots: { ...s.slots, [day]: value } }));
  const save = (enabled: boolean) => saveOutreachAction({ campaignId, wahaNumberId: settings.wahaNumberId, window: settings.window, dailyLimit: settings.dailyLimit, gap: settings.gap ?? DEFAULT_GAP, signer: settings.signer?.trim() || DEFAULT_SIGNER, voiceId: settings.voiceId ?? null, voiceName: settings.voiceName ?? null, slots: settings.slots, enabled });
  const lastSlot = useRef<Record<Weekday, SlotPresetId>>({ "1": "10-12,14-17", "2": "10-12,14-17", "3": "10-12,14-17", "4": "10-12,14-17", "5": "10-12,14-17" });

  return (
    <>
      <div className={p.body}>
        {view.numbers.length ? (
          <label className={a.field}>Número que envia
            <span className={a.selectWrap}>
              <select className={`${a.select} ${a.num}`} value={settings.wahaNumberId} onChange={(e) => set("wahaNumberId", e.target.value)}>
                {view.numbers.map((n) => <option key={n.id} value={n.id}>{`${n.label} · ${n.phone}${n.connected ? "" : " (desconectado)"}`}</option>)}
              </select>
              <ChevronDown />
            </span>
          </label>
        ) : (
          <p className={a.notice}>A empresa não tem número de WhatsApp conectado. Conecte em <Link href="/integrations/whatsapp" className={p.inlineLink}>Integrações, WhatsApp</Link>.</p>
        )}
        <label className={a.field}>Nome que assina
          <input className={a.input} value={settings.signer ?? DEFAULT_SIGNER} maxLength={40} onChange={(e) => set("signer", e.target.value)} autoComplete="off" />
        </label>
        <p className={p.small}>A empresa vê este nome, como representante da Corretora Âncora Saúde. Aqui no sistema ela continua sendo a Sasá.</p>
        <div className={a.two}>
          <label className={a.field}>Horário de envio
            <span className={a.selectWrap}>
              <select className={a.select} value={settings.window} onChange={(e) => set("window", e.target.value as OutreachSettings["window"])}>
                {Object.entries(SEND_WINDOWS).map(([id, w]) => <option key={id} value={id}>{w.label}</option>)}
              </select>
              <ChevronDown />
            </span>
          </label>
          <label className={a.field}>Por dia, no máximo
            <span className={a.selectWrap}>
              <select className={`${a.select} ${a.num}`} value={settings.dailyLimit} onChange={(e) => set("dailyLimit", Number(e.target.value))}>
                {DAILY_LIMIT_OPTIONS.map((n) => <option key={n} value={n}>{`${n} mensagens`}</option>)}
              </select>
              <ChevronDown />
            </span>
          </label>
        </div>
        <label className={a.field}>Intervalo entre mensagens
          <span className={a.selectWrap}>
            <select className={`${a.select} ${a.num}`} value={settings.gap ?? DEFAULT_GAP} onChange={(e) => set("gap", e.target.value as GapId)}>
              {Object.entries(GAP_OPTIONS).map(([id, g]) => <option key={id} value={id}>{g.label}</option>)}
            </select>
            <ChevronDown />
          </span>
        </label>
        <p className={p.small}>A Sasá sorteia a espera dentro da faixa, para o envio não ter ritmo de robô e o WhatsApp não bloquear o número.</p>
        <VoiceField voiceId={settings.voiceId ?? null} signer={settings.signer ?? null} onChange={(v) => setSettings((s) => ({ ...s, voiceId: v?.id ?? null, voiceName: v?.name ?? null }))} />
        <section className={p.section}>
          <h3 className={p.h3}>Horários livres para reunião</h3>
          <p className={p.small}>A Sasá só oferece estes horários e nunca dois na mesma hora.</p>
          {WEEKDAYS.map((day) => {
            const value = settings.slots[day.id];
            return (
              <div key={day.id} className={a.slotRow}>
                <button type="button" role="switch" aria-checked={Boolean(value)} aria-label={`Reunião na ${day.label.toLowerCase()}`} className={a.switchBtn}
                  onClick={() => {
                    if (value) { lastSlot.current[day.id] = value; setSlot(day.id, null); } else setSlot(day.id, lastSlot.current[day.id]);
                  }} />
                <span className={a.slotDay}>{day.label}</span>
                {value ? (
                  <span className={a.slotSelectWrap}>
                    <select className={`${a.slotSelect} ${a.num}`} aria-label={`Horário de ${day.label.toLowerCase()}`} value={value} onChange={(e) => setSlot(day.id, e.target.value as SlotPresetId)}>
                      {Object.entries(SLOT_PRESETS).map(([id, preset]) => <option key={id} value={id}>{preset.label}</option>)}
                    </select>
                    <ChevronDown />
                  </span>
                ) : <span className={a.slotOff}>Sem reunião</span>}
              </div>
            );
          })}
        </section>
        <section className={p.section}>
          <h3 className={p.h3}>Primeira mensagem</h3>
          <p className={a.quote}>{sampleCompany ? firstOutreachMessage(sampleCompany, { signer: settings.signer, variant }) : "A primeira mensagem aparece aqui quando houver empresas."}</p>
          {sampleCompany ? (
            <div className={a.variantRow}>
              <span className={`${p.small} ${a.num}`}>Variação {variant + 1} de {FIRST_VARIANTS}. Cada empresa recebe uma delas.</span>
              <button type="button" className={a.linkBtn} onClick={() => setVariant((v) => (v + 1) % FIRST_VARIANTS)}>Ver outra</button>
            </div>
          ) : null}
          <p className={p.small}>Quem pedir para não receber não recebe mais nada. Sem resposta, a Sasá lembra uma vez em 3 dias.</p>
        </section>
      </div>
      <div className={p.footer}>
        {on ? (
          <>
            <LiteActionButton buttonClassName={`${p.ghost} ${p.push}`} busyLabel="Desligando" doneLabel="Desligada" errorFallback="Não consegui desligar agora." keeps="A abordagem continua ligada."
              onAction={async () => { const r = await save(false); if (r.ok) window.setTimeout(onDone, 600); return r; }}>
              Desligar abordagem
            </LiteActionButton>
            <LiteActionButton buttonClassName={p.w168} busyLabel="Salvando" doneLabel="Salva" errorFallback="Não consegui salvar agora." keeps="O que você escolheu continua aqui."
              onAction={async () => { const r = await save(true); if (r.ok) window.setTimeout(onDone, 600); return r; }}>
              Salvar
            </LiteActionButton>
          </>
        ) : (
          <>
            <button type="button" className={`${p.ghost} ${p.push}`} onClick={onDone}>Cancelar</button>
            <LiteActionButton buttonClassName={p.w184} busyLabel="Ligando" doneLabel="Ligada" errorFallback="Não consegui ligar agora." keeps="Nada foi enviado." disabled={!settings.wahaNumberId}
              onAction={async () => { const r = await save(true); if (r.ok) window.setTimeout(onDone, 600); return r; }}>
              Ligar abordagem
            </LiteActionButton>
          </>
        )}
      </div>
    </>
  );
}

// ---------- a conversa ----------

function useConversation(id: string, live: boolean, preview?: ConversationMessage[]) {
  const [messages, setMessages] = useState<ConversationMessage[] | null>(preview ?? null);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    if (preview) return;
    let alive = true;
    const load = async () => {
      const r = await loadConversationAction({ id });
      if (!alive) return;
      if (r.ok) { setMessages(r.messages); setFailed(null); } else setFailed(r.reason);
    };
    void load();
    const timer = live ? window.setInterval(load, 8_000) : null;
    return () => { alive = false; if (timer) window.clearInterval(timer); };
  }, [id, live, preview]);
  return { messages, failed, reload: async () => { const r = await loadConversationAction({ id }); if (r.ok) setMessages(r.messages); } };
}

function dayLabel(iso: string) {
  const today = dayKey(new Date().toISOString());
  const key = dayKey(iso);
  if (key === today) return "Hoje";
  const yesterday = dayKey(new Date(Date.now() - 86_400_000).toISOString());
  if (key === yesterday) return "Ontem";
  return cap(new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "short", timeZone: "America/Sao_Paulo" }).format(new Date(iso)).replace(".", ""));
}

function Thread({ messages, failed }: { messages: ConversationMessage[] | null; failed: string | null }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [messages?.length]);
  if (failed && !messages) return <p className={a.notice}>{failed}</p>;
  if (!messages) return <div className={a.thread}><span className={p.bar} style={{ width: "70%", height: 48, borderRadius: 16 }} /><span className={p.bar} style={{ width: "60%", height: 48, borderRadius: 16, alignSelf: "flex-end" }} /></div>;
  if (!messages.length) return <p className={a.notice}>A primeira mensagem ainda não saiu.</p>;
  return (
    <div className={a.thread}>
      {messages.map((m, index) => {
        const sep = index === 0 || dayKey(messages[index - 1].at) !== dayKey(m.at) ? <p className={a.day}>{dayLabel(m.at)}</p> : null;
        return (
          <div key={m.id} style={{ display: "contents" }}>
            {sep}
            <div className={`${a.bubble} ${m.from === "empresa" ? a.fromEmpresa : m.from === "sasa" ? a.fromSasa : a.fromPessoa}`}>
              {m.author ? <span className={a.bubbleLabel}>{m.audio ? `${m.author} · áudio` : m.author}</span> : null}
              {m.audio ? <AudioBubbleBody messageId={m.id} body={m.body} /> : <p className={a.bubbleText}>{m.body}</p>}
              <span className={`${a.bubbleTime} ${a.num}`}>{hm(m.at)}</span>
            </div>
          </div>
        );
      })}
      <div ref={end} />
    </div>
  );
}

const run = async (action: () => Promise<Result>, after: () => void) => {
  const r = await action();
  if (r.ok) { if (r.message) toast.success(r.message); after(); } else toast.error(r.reason);
  return r;
};

/** Gaveta da empresa abordada: conversa, assumir, reunião e quem atende. */
export function ConversationPanel({ target, team, myId, onFacts, onChanged, preview, signer = null, numberLabel = null, onAudio }: { target: TargetView; team: TeamMember[]; myId: string | null; onFacts: () => void; onChanged: () => void; preview?: ConversationMessage[]; signer?: string | null; numberLabel?: string | null; onAudio?: (open: boolean) => void }) {
  const o = target.outreach;
  const live = target.stage === "in_conversation" || target.stage === "interested";
  const { messages, failed, reload } = useConversation(target.id, live, preview);
  const [text, setText] = useState("");
  const [audioOpen, setAudioOpen] = useState(false);
  const mine = Boolean(o.takenOverById && o.takenOverById === myId);
  const audio = (open: boolean) => { setAudioOpen(open); onAudio?.(open); };
  const onAudioRef = useRef(onAudio);
  useEffect(() => { onAudioRef.current = onAudio; });
  useEffect(() => () => onAudioRef.current?.(false), []);

  // Mandar áudio (quadro 13)
  if (audioOpen) return <AudioPanel target={target} signer={signer} numberLabel={numberLabel} onBack={() => audio(false)} onSent={() => { audio(false); void reload(); onChanged(); }} />;

  // Reunião marcada, falta escolher quem atende
  if (target.stage === "interested" && o.meeting && !o.meetingOwnerId) return <MeetingChoice target={target} team={team} onChanged={onChanged} />;

  // Quem atende já escolhido
  if (target.stage === "interested" && o.meetingOwnerId) {
    return (
      <>
        <div className={p.body}>
          <p className={`${a.notice} ${a.num}`}>{o.meetingConfirmedBy ?? "Alguém"} escolheu {o.meetingOwner ?? "a pessoa"}{o.meetingConfirmedAt ? ` às ${hm(o.meetingConfirmedAt)}` : ""}. A reunião está na agenda {o.meetingOwnerId === myId ? "sua" : "dela"}.</p>
          {o.meeting ? <dl className={`${p.facts} ${a.num}`}><dt>Quando</dt><dd>{cap(o.meeting.long)}</dd><dt>Quem atende</dt><dd>{o.meetingOwner}</dd></dl> : null}
          <section className={p.section}><h3 className={p.h3}>Conversa</h3><Thread messages={messages} failed={failed} /></section>
        </div>
        {target.leadId ? <div className={p.footer}><Link href={`/leads/${target.leadId}`} className={`${p.primary} ${p.w168} ${p.push}`}>Abrir lead</Link></div> : null}
      </>
    );
  }

  // Encerrada (pediu para sair, sem resposta, sem interesse)
  if (target.stage === "closed") {
    const why = target.closedReason === "opt_out"
      ? "Encerrada: pediu para sair. Este número não recebe mais mensagens da Âncora, em nenhuma prospecção."
      : target.closedReason === "not_interested" ? "Encerrada: disse que não tem interesse." : "Encerrada: não respondeu depois do lembrete.";
    return <div className={p.body}><Thread messages={messages} failed={failed} /><p className={`${p.text} ${a.num}`}>{why}</p></div>;
  }

  // Na fila
  if (target.stage === "approved") {
    return (
      <>
        <div className={p.body}>
          <p className={`${a.notice} ${a.num}`}>{o.status === "failed" ? `Não enviou: ${o.error ?? "o WhatsApp não aceitou"}.` : `${target.decidedBy ?? "Alguém"} aprovou${target.decidedAt ? ` às ${hm(target.decidedAt)}` : ""}. ${o.lastText}.`}</p>
          <section className={p.section}><h3 className={p.h3}>Primeira mensagem da Sasá</h3><p className={a.quote}>{target.message}</p></section>
        </div>
        <div className={p.footer}><button type="button" className={`${p.ghost} ${p.push}`} onClick={onFacts}>Ver dados da empresa</button></div>
      </>
    );
  }

  // Alguém assumiu
  if (o.takenOverById) {
    return (
      <>
        <div className={p.body}>
          <p className={`${a.notice} ${a.num}`}>{mine ? "Você assumiu" : `${o.takenOverBy ?? "Alguém"} assumiu`} a conversa{o.takenOverAt ? ` às ${hm(o.takenOverAt)}` : ""}. A Sasá não responde mais esta empresa.</p>
          <Thread messages={messages} failed={failed} />
        </div>
        <div className={p.footer}>
          {mine ? (
            <form style={{ display: "flex", gap: 8, flex: 1, minWidth: 0 }} onSubmit={async (e) => {
              e.preventDefault();
              const body = text.trim();
              if (!body) return;
              const r = await sendHumanMessageAction({ id: target.id, text: body });
              if (r.ok) { setText(""); await reload(); } else toast.error(r.reason);
            }}>
              <input className={a.composer} placeholder="Escreva para a empresa" value={text} onChange={(e) => setText(e.target.value)} aria-label="Mensagem para a empresa" />
              <button type="submit" className={`${p.primary} ${a.w96}`} disabled={!text.trim()}>Enviar</button>
              <MicButton onClick={() => audio(true)} />
            </form>
          ) : null}
          <LiteActionButton buttonClassName={mine ? p.ghost : `${p.ghost} ${p.push}`} busyLabel="Devolvendo" doneLabel="Devolvida" errorFallback="Não consegui devolver agora." keeps="A conversa continua com quem assumiu."
            onAction={() => run(() => releaseAction({ id: target.id }), onChanged)}>
            {mine ? "Devolver" : "Devolver para a Sasá"}
          </LiteActionButton>
        </div>
      </>
    );
  }

  // A Sasá conversando
  return (
    <>
      <div className={p.body}>
        <Thread messages={messages} failed={failed} />
        <p className={a.notice}>{o.alert === "wants_person"
          ? "A empresa quer falar com uma pessoa. A Sasá parou e espera alguém assumir."
          : o.status === "replied" ? "A Sasá está esperando a resposta. Se a empresa pedir uma pessoa ou fizer pergunta que ela não sabe, você recebe um aviso."
            : o.status === "reminded" ? "Lembrete enviado. Sem resposta em mais 4 dias, encerra."
              : "Sem resposta ainda. Sem resposta em 3 dias, a Sasá lembra uma vez."}</p>
      </div>
      <div className={p.footer}>
        <button type="button" className={p.ghost} onClick={onFacts}>Ver dados da empresa</button>
        <MicButton onClick={() => audio(true)} />
        <LiteActionButton buttonClassName={`${p.w184} ${p.push}`} busyLabel="Assumindo" doneLabel="Assumida" errorFallback="Não consegui assumir agora." keeps="A Sasá continua na conversa."
          onAction={() => run(() => takeOverAction({ id: target.id }), onChanged)}>
          Assumir conversa
        </LiteActionButton>
      </div>
    </>
  );
}

function isBusy(member: TeamMember, at: string) {
  const t = new Date(at).getTime();
  return member.busy.some((b) => Math.abs(new Date(b).getTime() - t) < 45 * 60_000);
}

function MeetingChoice({ target, team, onChanged }: { target: TargetView; team: TeamMember[]; onChanged: () => void }) {
  const m = target.outreach.meeting!;
  const ranked = [...team].sort((x, y) => Number(isBusy(x, m.at)) - Number(isBusy(y, m.at)));
  const [choice, setChoice] = useState<string | null>(ranked.find((x) => !isBusy(x, m.at))?.id ?? null);
  const [all, setAll] = useState(false);
  const shown = all ? ranked : ranked.slice(0, 3);
  const when = `${m.long.split(",")[0]} ${m.long.split(", ").pop()}`;
  return (
    <>
      <div className={p.body}>
        <dl className={`${p.facts} ${a.num}`}>
          <dt>Quando</dt><dd>{cap(m.long)}</dd>
          <dt>Como</dt><dd>{m.mode === "video" ? "Videochamada (o link vai por WhatsApp)" : "Ligação"}</dd>
          {m.contactName ? <><dt>Com quem</dt><dd>{m.contactName}{m.contactRole ? `, ${m.contactRole}` : ""}</dd></> : null}
          {target.whatsapp || target.phone ? <><dt>WhatsApp</dt><dd>{target.whatsapp ?? target.phone}</dd></> : null}
          <dt>Vidas estimadas</dt><dd>{target.lives}{m.livesHint ? ` (${m.livesHint})` : ""}</dd>
        </dl>
        {m.summary ? <section className={p.section}><h3 className={p.h3}>O que a Sasá ouviu</h3><p className={p.text}>{m.summary}</p></section> : null}
        <section className={p.section}>
          <h3 className={p.h3}>Quem atende</h3>
          <div role="radiogroup" aria-label="Quem atende" className={a.radios}>
            {shown.map((member) => {
              const busy = isBusy(member, m.at);
              return (
                <button key={member.id} type="button" role="radio" aria-checked={choice === member.id} className={a.who} onClick={() => setChoice(member.id)}>
                  <span className={a.radio}>{choice === member.id ? <span className={a.radioDot} /> : null}</span>
                  <span className={a.whoText}><span className={a.whoName}>{member.name}</span><span className={`${a.whoSub} ${a.num}`}>{member.role} · {busy ? "ocupado" : "livre"} {when}</span></span>
                </button>
              );
            })}
          </div>
          {!all && ranked.length > 3 ? <button type="button" className={a.whoMore} onClick={() => setAll(true)}>Ver mais {ranked.length - 3} pessoas</button> : null}
        </section>
        <p className={p.small}>Ao confirmar, a empresa vira lead da pessoa escolhida, a reunião entra na agenda dela e a Sasá avisa {m.contactName ? `a ${m.contactName.split(" ")[0]}` : "a empresa"} quem vai atender.</p>
      </div>
      <div className={p.footer}>
        <LiteActionButton buttonClassName={`${p.ghost} ${p.push}`} busyLabel="Pedindo" doneLabel="Pedido" errorFallback="Não consegui pedir outro horário." keeps="A reunião continua marcada."
          onAction={() => run(() => otherTimeAction({ id: target.id }), onChanged)}>
          Outro horário
        </LiteActionButton>
        <LiteActionButton buttonClassName={p.w168} busyLabel="Confirmando" doneLabel="Confirmada" errorFallback="Não consegui confirmar agora." keeps="A reunião continua marcada, sem pessoa escolhida." disabled={!choice}
          onAction={() => run(() => confirmMeetingAction({ id: target.id, ownerId: choice }), onChanged)}>
          Confirmar
        </LiteActionButton>
      </div>
    </>
  );
}
