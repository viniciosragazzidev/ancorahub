"use client";

/**
 * Áudio para a empresa (quadros 13 e 14 do artifact "Marketing · Prospecção", aprovados em 11/12/2026): botão de
 * microfone na conversa, painel para escrever, ouvir e enviar, balão do áudio e a voz dos áudios na Abordagem.
 */
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { LiteActionButton } from "@/components/lite/controls";
import { toast } from "@/components/ui/sonner";

import { audioSetupAction, generateAudioAction, listProspectVoicesAction, loadAudioAction, previewVoiceAction, sendAudioAction, sendScriptAsTextAction, type ProspectVoice } from "../audio-actions";
import { AUDIO_MAX_CHARS, audioScript, audioSeconds, clockOf, DEFAULT_SIGNER } from "../outreach-core";
import type { TargetView } from "../screen";
import { ChevronDown } from "./icons";
import p from "./prospeccao.module.css";
import a from "./abordagem.module.css";
import s from "./audio.module.css";

const HEIGHTS = [8, 14, 22, 12, 28, 18, 10, 24, 30, 16, 20, 12, 26, 14, 8, 22, 28, 18, 12, 24, 16, 10, 20, 26, 14, 18, 8, 22, 12, 16, 24, 10];
const VOICE_SETTINGS_URL = "/settings?tab=voz-sasa";

export function PlayIcon() {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" /></svg>;
}
function PauseIcon() {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /></svg>;
}
function MicIcon() {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>;
}

function Wave({ progress }: { progress: number }) {
  const played = Math.round(HEIGHTS.length * Math.min(1, Math.max(0, progress)));
  return <span className={s.wave} aria-hidden="true">{HEIGHTS.map((h, i) => <span key={i} className={`${s.bar} ${i < played ? s.barOn : ""}`} style={{ height: h }} />)}</span>;
}

/** Toca um OGG em base64. Um player por vez: o novo pausa o anterior. */
function usePlayer() {
  const audio = useRef<HTMLAudioElement | null>(null);
  const url = useRef<string | null>(null);
  const [state, setState] = useState({ playing: false, current: 0, duration: 0 });
  const drop = useCallback(() => {
    audio.current?.pause();
    audio.current = null;
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = null;
  }, []);
  useEffect(() => drop, [drop]);
  const load = useCallback((base64: string) => {
    drop();
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    url.current = URL.createObjectURL(new Blob([bytes], { type: "audio/ogg" }));
    const el = new Audio(url.current);
    const sync = () => setState({ playing: !el.paused && !el.ended, current: el.currentTime, duration: Number.isFinite(el.duration) ? el.duration : 0 });
    for (const ev of ["play", "pause", "ended", "timeupdate", "loadedmetadata"]) el.addEventListener(ev, sync);
    audio.current = el;
    setState({ playing: false, current: 0, duration: 0 });
  }, [drop]);
  const toggle = useCallback(async () => {
    const el = audio.current;
    if (!el) return false;
    if (el.paused || el.ended) {
      document.querySelectorAll("audio").forEach((other) => other !== el && other.pause());
      try { await el.play(); } catch (error) {
        // Depois de gerar, o navegador pode barrar o play automático: aí basta tocar no botão.
        if (!(error instanceof DOMException && error.name === "NotAllowedError")) toast.error("Não consegui tocar o áudio neste navegador.");
        return false;
      }
      return true;
    }
    el.pause();
    return true;
  }, []);
  return { state, load, toggle, drop, loaded: () => Boolean(audio.current) };
}

// ---------- botão na conversa ----------

export function MicButton({ onClick }: { onClick: () => void }) {
  return <button type="button" className={s.mic} aria-label="Mandar áudio" title="Mandar áudio" onClick={onClick}><MicIcon /></button>;
}

// ---------- painel (quadro 13) ----------

type Gen = { text: string; audio: string } | null;
type Problem = { kind: "limit" | "error"; reason: string } | null;

export function AudioPanel({ target, signer, numberLabel, onBack, onSent }: { target: TargetView; signer: string | null; numberLabel: string | null; onBack: () => void; onSent: () => void }) {
  const who = signer?.trim() || DEFAULT_SIGNER;
  const [text, setText] = useState(() => audioScript(target.name, who));
  const [setup, setSetup] = useState<{ connected: boolean; voiceName: string | null } | null>(null);
  const [voiceName, setVoiceName] = useState<string | null>(null);
  const [gen, setGen] = useState<Gen>(null);
  const [busy, setBusy] = useState(false);
  const [heard, setHeard] = useState(false);
  const [problem, setProblem] = useState<Problem>(null);
  const player = usePlayer();

  useEffect(() => {
    let alive = true;
    void audioSetupAction({ id: target.id }).then((r) => {
      if (!alive) return;
      if (r.ok) { setSetup({ connected: r.connected, voiceName: r.voiceName }); setVoiceName(r.voiceName); } else setSetup({ connected: true, voiceName: null });
    });
    return () => { alive = false; };
  }, [target.id]);

  const trimmed = text.trim();
  const changed = Boolean(gen && gen.text !== trimmed);
  const generate = async () => {
    if (busy || trimmed.length < 10) return;
    setBusy(true);
    setProblem(null);
    const r = await generateAudioAction({ id: target.id, text: trimmed });
    setBusy(false);
    if (!r.ok) {
      if (r.code === "no_voice") { setSetup({ connected: false, voiceName: null }); return; }
      setProblem({ kind: r.code === "limit" ? "limit" : "error", reason: r.reason });
      return;
    }
    setGen({ text: trimmed, audio: r.audio });
    setVoiceName(r.voiceName);
    setHeard(false);
    player.load(r.audio);
    if (await player.toggle()) setHeard(true);
  };
  const play = async () => {
    if (!gen || changed) { await generate(); return; }
    if (await player.toggle()) setHeard(true);
  };

  const seconds = audioSeconds(trimmed.length);
  const dur = player.state.duration || audioSeconds(gen?.text.length ?? trimmed.length);
  const canSend = Boolean(gen && !changed && heard && !busy);

  if (setup && !setup.connected) {
    return (
      <>
        <div className={p.body}>
          <div className={s.box}>
            <p className={s.boxText}>A voz não está conectada. O diretor conecta a conta ElevenLabs em Configurações, Voz do Sasá.</p>
            <Link href={VOICE_SETTINGS_URL} className={p.inlineLink}>Abrir Voz do Sasá</Link>
          </div>
        </div>
        <div className={p.footer}><button type="button" className={p.ghost} onClick={onBack}>Voltar para a conversa</button></div>
      </>
    );
  }

  return (
    <>
      <div className={p.body}>
        <section className={p.section}>
          <h3 className={p.h3}>O que a {who} vai falar</h3>
          <textarea className={s.textarea} value={text} maxLength={AUDIO_MAX_CHARS} rows={7} aria-label={`O que a ${who} vai falar`} onChange={(e) => setText(e.target.value)} />
          <p className={`${s.counter} ${s.num}`}>{trimmed.length} de {AUDIO_MAX_CHARS} caracteres · cerca de {seconds} s. O nome da empresa já entra no texto; edite o que quiser.</p>
          {changed && !busy ? <p className={s.changed}>O texto mudou. Ouça de novo antes de enviar.</p> : null}
        </section>
        <section className={p.section}>
          <h3 className={p.h3}>Ouça antes de enviar</h3>
          {problem ? (
            <div className={s.box} role="alert">
              <div className={s.boxRow}><span className={s.dot} /><p className={s.boxTitle}>Não consegui gerar o áudio</p></div>
              <p className={s.boxText}>{problem.kind === "limit"
                ? "O limite de voz de hoje acabou. O texto que você escreveu continua aqui. Amanhã volta, ou mande por texto agora."
                : `${problem.reason.replace(/\.$/, "")}. O texto que você escreveu continua aqui.`}</p>
              <div className={s.boxActions}>
                <button type="button" className={p.ghost} onClick={() => void generate()}>Tentar de novo</button>
                <LiteActionButton buttonClassName={p.ghost} tone="secondary" busyLabel="Mandando" doneLabel="Mandado" errorFallback="Não consegui mandar agora." keeps="O texto continua aqui."
                  onAction={async () => { const r = await sendScriptAsTextAction({ id: target.id, text: trimmed }); if (r.ok) window.setTimeout(onSent, 600); return r; }}>
                  Mandar como texto
                </LiteActionButton>
              </div>
            </div>
          ) : busy ? (
            <div className={s.player} aria-live="polite">
              <span className={s.play} aria-hidden="true"><span className={s.spinner} /></span>
              <span className={s.hint}>Gerando o áudio, leva uns segundos</span>
            </div>
          ) : gen && !changed ? (
            <div className={s.player}>
              <button type="button" className={s.play} aria-label={player.state.playing ? "Pausar" : "Ouvir"} onClick={() => void play()}>{player.state.playing ? <PauseIcon /> : <PlayIcon />}</button>
              <Wave progress={dur ? player.state.current / dur : 0} />
              <span className={`${s.time} ${s.num}`}>{clockOf(player.state.current)} de {clockOf(dur)}</span>
            </div>
          ) : (
            <div className={s.player}>
              <button type="button" className={s.play} aria-label="Ouvir" disabled={trimmed.length < 10} onClick={() => void play()}><PlayIcon /></button>
              <span className={s.hint}>Ouvir gera o áudio com o texto acima</span>
            </div>
          )}
          <div className={s.voiceRow}>
            <p className={s.counter}>Voz: {voiceName ?? "a primeira voz feminina da conta"}. Troque em Configurações, Abordagem.</p>
            {gen && !changed && !busy ? <button type="button" className={s.link} onClick={() => void generate()}>Gerar de novo</button> : null}
          </div>
        </section>
        <p className={a.notice}>O áudio sai do número {numberLabel ?? "da empresa"} como mensagem de voz. Na conversa fica o áudio e o texto falado.</p>
      </div>
      <div className={p.footer}>
        <button type="button" className={p.ghost} onClick={() => { player.drop(); onBack(); }}>Voltar para a conversa</button>
        <LiteActionButton buttonClassName={`${p.w168} ${p.push}`} busyLabel="Enviando" doneLabel="Enviado" errorFallback="Não consegui mandar o áudio." keeps="O áudio e o texto continuam aqui." disabled={!canSend}
          onAction={async () => {
            if (!gen) return { ok: false, reason: "Ouça o áudio antes de enviar." };
            const r = await sendAudioAction({ id: target.id, text: gen.text, audio: gen.audio });
            if (r.ok) { player.drop(); window.setTimeout(onSent, 600); }
            return r;
          }}>
          Enviar áudio
        </LiteActionButton>
      </div>
    </>
  );
}

// ---------- balão na conversa (quadro 14) ----------

export function AudioBubbleBody({ messageId, body }: { messageId: string; body: string }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const player = usePlayer();
  const dur = player.state.duration || audioSeconds(body.length);
  const play = async () => {
    if (!player.loaded()) {
      setLoading(true);
      const r = await loadAudioAction({ messageId });
      setLoading(false);
      if (!r.ok) { toast.error(r.reason); return; }
      player.load(r.audio);
    }
    await player.toggle();
  };
  return (
    <>
      <span className={s.audioRow}>
        <button type="button" className={s.play} aria-label={player.state.playing ? "Pausar" : "Ouvir o áudio"} disabled={loading} onClick={() => void play()}>
          {loading ? <span className={s.spinner} /> : player.state.playing ? <PauseIcon /> : <PlayIcon />}
        </button>
        <Wave progress={dur ? player.state.current / dur : 0} />
        <span className={`${s.time} ${s.num}`}>{clockOf(player.state.playing || player.state.current ? player.state.current : dur)}</span>
      </span>
      {open ? <p className={s.said}>{body}</p> : <button type="button" className={s.saidLink} onClick={() => setOpen(true)}>Ver o que foi falado</button>}
    </>
  );
}

// ---------- voz dos áudios, na gaveta Abordagem (quadro 14) ----------

export function VoiceField({ voiceId, signer, onChange }: { voiceId: string | null; signer: string | null; onChange: (voice: { id: string; name: string } | null) => void }) {
  const [voices, setVoices] = useState<ProspectVoice[] | null>(null);
  const [connected, setConnected] = useState(true);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const player = usePlayer();
  useEffect(() => {
    let alive = true;
    void listProspectVoicesAction().then((r) => {
      if (!alive) return;
      if (!r.ok) { setFailed(r.reason); return; }
      setConnected(r.connected);
      setVoices(r.voices);
    });
    return () => { alive = false; };
  }, []);
  const current = voiceId ?? voices?.[0]?.id ?? "";
  const test = async () => {
    if (!current || busy) return;
    if (player.loaded()) { await player.toggle(); return; }
    setBusy(true);
    const r = await previewVoiceAction({ voiceId: current, signer: signer ?? undefined });
    setBusy(false);
    if (!r.ok) { toast.error(r.reason); return; }
    player.load(r.audio);
    await player.toggle();
  };

  if (!connected) {
    return (
      <div className={s.box}>
        <p className={s.boxText}>A voz não está conectada. O diretor conecta a conta ElevenLabs em Configurações, Voz do Sasá.</p>
        <Link href={VOICE_SETTINGS_URL} className={p.inlineLink}>Abrir Voz do Sasá</Link>
      </div>
    );
  }
  return (
    <div className={s.voiceField}>
      <label className={s.voiceField}>Voz dos áudios
        <span className={s.voicePick}>
          <span className={a.selectWrap}>
            <select className={`${a.select} ${s.num}`} value={current} disabled={!voices?.length}
              onChange={(e) => { player.drop(); const v = voices?.find((x) => x.id === e.target.value); onChange(v ? { id: v.id, name: v.name } : null); }}>
              {!voices ? <option value="">{failed ?? "Carregando as vozes"}</option> : null}
              {voices && !voices.length ? <option value="">A conta não tem voz feminina</option> : null}
              {voices?.map((v) => <option key={v.id} value={v.id}>{v.sub ? `${v.name} · ${v.sub}` : v.name}</option>)}
            </select>
            <ChevronDown />
          </span>
          <button type="button" className={s.play} aria-label={player.state.playing ? "Pausar" : "Ouvir a voz"} disabled={!current || busy} onClick={() => void test()}>
            {busy ? <span className={s.spinner} /> : player.state.playing ? <PauseIcon /> : <PlayIcon />}
          </button>
        </span>
      </label>
      <p className={s.counter}>Só vozes femininas em português da conta ElevenLabs. Toque para ouvir uma frase de teste.</p>
    </div>
  );
}
