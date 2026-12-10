"use client";

import * as React from "react";

import { Check, ChevronLeft, CircleDashed, Copy, MessageCircle, Phone, Search, Settings, Users, X } from "@/components/icons";
import { openWhatsAppApp } from "@/components/whatsapp/open-whatsapp-app";
import { fireFeedback } from "@/lib/feedback/use-feedback";
import { cn } from "@/utils/core/cn";

import { codeSecondsLeft, formatCodeClock, platformFromUserAgent, type GuideDevice, type GuidePlatform } from "@/components/chat/presence-guide/presence-guide-steps";
import { CONNECT_COPY as COPY, CONNECT_STEP_COUNT, connectProgress, connectView, phoneScene, type ConnectStage, type ConnectView } from "./connect-flow-steps";
import styles from "./connect-flow.module.css";

const SASA_SRC = "/mascote/2026-11-18/sasa-logo-azul.webp";
/** Sem código depois disto, a tela troca "gerando" por "Tentar de novo". */
const CODE_TIMEOUT_MS = 45_000;

export type ConnectFlowConnection = {
  ready: boolean;
  phase: "idle" | "starting" | "qr" | "pairing" | "ready" | "error";
  qrCode: string | null;
  /** Segundos que o QR ainda vale (computador). */
  qrSecondsLeft: number;
  code: string | null;
  codeIssuedAt: number | null;
  generating: boolean;
  expired: boolean;
  cooldownSeconds: number;
  stalled: boolean;
  connectivity: "unreachable" | "unauthorized" | null;
  issue: string | null;
  phone: string;
  phoneValid: boolean;
  phoneChecked: boolean;
  onPhoneChange: (phone: string) => void;
  phoneSuffix: string | null;
  /** Sobe a sessão e pede o código (celular) ou o QR (computador). Só depois da pergunta da Sasá. */
  onGenerate: () => void;
};

/** Só para o laboratório e testes: abre direto numa tela. */
export type ConnectFlowPreview = { stage?: ConnectStage; passo?: number; platform?: GuidePlatform; copied?: boolean; copyBlocked?: boolean; timedOut?: boolean };

/**
 * Fluxo guiado para conectar o WhatsApp (10/12/2026). Porte 1:1 do artifact aprovado: explica o caminho com a tela
 * real do WhatsApp, a Sasá pergunta se entendeu e só então o código (celular) ou o QR (computador) é gerado, porque
 * ele vence rápido. A conexão de verdade continua no WhatsAppConnectDialog, que passa `connection`.
 */
export function ConnectFlow({ device, connection, inProgress = false, onClose, onFinish, preview }: {
  device: GuideDevice;
  connection: ConnectFlowConnection;
  /** Já existe um código ou QR vivo (reabriu no meio): começa direto nele. */
  inProgress?: boolean;
  onClose: () => void;
  onFinish: () => void;
  preview?: ConnectFlowPreview;
}) {
  const desktop = device === "desktop";
  const [stage, setStage] = React.useState<ConnectStage>(preview?.stage ?? (inProgress ? "live" : "intro"));
  const [passo, setPasso] = React.useState(preview?.passo ?? 1);
  const [platform, setPlatform] = React.useState<GuidePlatform>(preview?.platform ?? "android");
  const [copied, setCopied] = React.useState(preview?.copied ?? false);
  const [copyBlocked, setCopyBlocked] = React.useState(preview?.copyBlocked ?? false);
  const [timedOut, setTimedOut] = React.useState(preview?.timedOut ?? false);

  React.useEffect(() => {
    if (preview?.platform) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lê o aparelho uma vez, ao abrir
    setPlatform(platformFromUserAgent(window.navigator.userAgent));
  }, [preview?.platform]);

  // Código novo: precisa copiar de novo.
  React.useEffect(() => {
    if (preview?.copied) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- acompanha o código vindo do WhatsApp
    setCopied(false);
    setCopyBlocked(false);
  }, [connection.code, preview?.copied]);

  // Contagem do código: de segundo em segundo enquanto há código.
  const [clockNow, setClockNow] = React.useState(() => Date.now());
  const issuedAt = connection.code ? connection.codeIssuedAt : null;
  React.useEffect(() => {
    if (!issuedAt) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- relógio da contagem (o tempo é externo)
    setClockNow(Date.now());
    const timer = window.setInterval(() => setClockNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [issuedAt]);
  const secondsLeft = codeSecondsLeft(issuedAt, clockNow);

  const { view, error } = connectView(stage, device, {
    ready: connection.ready,
    phase: connection.phase,
    qrCode: connection.qrCode,
    code: connection.code,
    codeSecondsLeft: secondsLeft,
    expired: connection.expired,
    cooldownSeconds: connection.cooldownSeconds,
    stalled: connection.stalled,
    connectivity: connection.connectivity,
    issue: connection.issue,
    timedOut,
  });

  // Gerando há mais de 45 s sem código: vira erro com "Tentar de novo".
  React.useEffect(() => {
    if (view !== "gerando" || preview) return;
    const timer = window.setTimeout(() => setTimedOut(true), CODE_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [view, preview]);

  function generate() {
    // Celular sem o número do WhatsApp no cadastro: pede o número antes (o código depende dele).
    if (!desktop && connection.phoneChecked && !connection.phoneValid) {
      setStage("numero");
      return;
    }
    setTimedOut(false);
    setCopied(false);
    setCopyBlocked(false);
    setStage("live");
    connection.onGenerate();
  }

  function seeAgain() {
    setPasso(1);
    setStage("passo");
  }

  async function copy() {
    if (!connection.code) return;
    try {
      if (!navigator.clipboard) throw new Error("clipboard");
      await navigator.clipboard.writeText(connection.code.replace(/[^A-Z0-9]/gi, ""));
      fireFeedback("tap");
      setCopied(true);
    } catch {
      setCopyBlocked(true);
    }
  }

  // ── Textos e ações de cada tela ──────────────────────────────────────
  let title = "";
  let sub: string | undefined;
  let bigTitle = false;
  let primary: { label: string; onClick?: () => void; tone?: "whatsapp"; busy?: boolean; disabled?: boolean; icon?: "copy" | "whatsapp" } | null = null;
  let secondary: { label: string; onClick: () => void } | null = null;

  switch (view) {
    case "intro":
      [title, sub] = [COPY.intro.title, COPY.intro.sub];
      bigTitle = true;
      primary = { label: COPY.intro.cta, onClick: () => setStage("como") };
      secondary = { label: COPY.intro.later, onClick: onClose };
      break;
    case "como":
      [title, sub] = [COPY.como.title, COPY.como.sub];
      primary = { label: COPY.como.cta, onClick: () => { setPasso(1); setStage("passo"); } };
      secondary = { label: COPY.back, onClick: () => setStage("intro") };
      break;
    case "passo":
      [title, sub] = COPY.steps(passo, device, platform);
      primary = passo < CONNECT_STEP_COUNT
        ? { label: COPY.next, onClick: () => setPasso(passo + 1) }
        : { label: COPY.understood, onClick: () => setStage("pergunta") };
      secondary = { label: COPY.back, onClick: () => (passo > 1 ? setPasso(passo - 1) : setStage("como")) };
      break;
    case "pergunta": {
      const question = COPY.question(device);
      [title, sub] = [question.title, question.sub];
      bigTitle = true;
      // No celular, o número do cadastro precisa ter sido consultado antes de pedir o código.
      primary = { label: question.cta, onClick: generate, disabled: !desktop && !connection.phoneChecked };
      secondary = { label: COPY.again, onClick: seeAgain };
      break;
    }
    case "numero":
      [title, sub] = [COPY.phone.title, COPY.phone.sub];
      primary = { label: COPY.question(device).cta, onClick: generate, disabled: !connection.phoneValid };
      secondary = { label: COPY.back, onClick: () => setStage("pergunta") };
      break;
    case "gerando": {
      const text = COPY.generating(device);
      [title, sub] = [text.title, text.sub];
      primary = { label: text.cta, busy: true, disabled: true };
      break;
    }
    case "codigo":
      if (connection.phase === "pairing") [title, sub] = [COPY.code.pairing.title, COPY.code.pairing.sub];
      else if (desktop) [title, sub] = [COPY.code.desktop.title, COPY.code.desktop.sub];
      else if (copyBlocked) [title, sub] = [COPY.code.copyBlocked.title, COPY.code.copyBlocked.sub];
      else if (copied) [title, sub] = [COPY.code.copied.title, COPY.code.copied.sub];
      else [title, sub] = [COPY.code.mobile.title, COPY.code.mobile.sub];
      if (!desktop && connection.phase !== "pairing") {
        primary = copied || copyBlocked
          ? { label: COPY.code.open, onClick: () => openWhatsAppApp(), tone: "whatsapp", icon: "whatsapp" }
          : { label: COPY.code.copy, onClick: () => void copy(), icon: "copy" };
      }
      secondary = { label: COPY.pathAgain, onClick: seeAgain };
      break;
    case "expirado": {
      const text = COPY.expired(device);
      [title, sub] = [text.title, text.sub];
      primary = { label: text.cta, onClick: generate };
      secondary = { label: COPY.again, onClick: seeAgain };
      break;
    }
    case "erro": {
      const e = COPY.errors;
      title = e.title(device);
      sub = connection.issue ?? e.defaultSub;
      if (error === "unstable") [title, sub] = [e.unstable.title, e.unstable.sub];
      if (error === "cooldown") [title, sub] = [e.cooldown.title, e.cooldown.sub];
      if (error === "timeout") sub = e.timeout.sub;
      if (error === "failed") [title, sub] = [e.failed.title, e.failed.sub];
      if (error === "stalled") [title, sub] = [e.stalled.title, e.stalled.sub];
      const waiting = error === "cooldown" && connection.cooldownSeconds > 0;
      primary = { label: waiting ? e.cooldown.wait(connection.cooldownSeconds) : e.retry, onClick: generate, disabled: waiting };
      secondary = { label: COPY.again, onClick: seeAgain };
      break;
    }
    case "conectado":
      [title, sub] = [COPY.connected.title, COPY.connected.sub];
      bigTitle = true;
      primary = { label: COPY.connected.cta, onClick: onFinish };
      break;
  }

  const fill = Math.round(connectProgress(view, passo) * 100);
  const scene = phoneScene(view, passo);
  const android = platform === "android";
  const stageKind: "hero" | "phone" | "loading" | "code" | "expired" | "done" | "error" | null =
    view === "intro" || (desktop && view === "como") ? "hero"
      : view === "passo" || (desktop && view === "pergunta") ? "phone"
        : view === "gerando" ? "loading"
          : view === "codigo" ? "code"
            : view === "expirado" ? "expired"
              : view === "conectado" ? "done"
                : view === "erro" ? "error"
                  : null;
  const showRecap = view === "pergunta" || (desktop && view === "codigo");
  const code = connection.code ?? "";
  const timerLeft = desktop ? (connection.qrCode ? Math.max(0, connection.qrSecondsLeft) : null) : secondsLeft;

  return (
    <div className={cn("arc-venancor", styles.root)} data-device={device} data-view={view}>
      <div className={styles.shell}>
        <div className={styles.col}>
          <div className={styles.top}>
            <button type="button" className={styles.close} aria-label={COPY.close} onClick={view === "conectado" ? onFinish : onClose}><X size={22} aria-hidden="true" /></button>
            <div className={styles.track} role="progressbar" aria-label={COPY.progressLabel} aria-valuemin={0} aria-valuemax={100} aria-valuenow={fill}>
              <div className={styles.fill} style={{ width: `${fill}%` }} />
            </div>
            <span className={styles.count}>{view === "passo" ? COPY.count(passo) : ""}</span>
          </div>

          <div className={styles.say}>
            {/* eslint-disable-next-line @next/next/no-img-element -- mascote pequena, sempre a mesma */}
            <img className={styles.avatar} src={SASA_SRC} alt="" width={48} height={48} draggable={false} />
            <div className={styles.sayText}>
              <span className={styles.sayTitle} data-size={bigTitle ? "lg" : undefined} role="status" aria-live="polite">{title}</span>
              {sub ? <span className={styles.saySub}>{sub}</span> : null}
            </div>
          </div>

          <div className={styles.extras}>
            {view === "intro" ? (
              <div className={styles.list}>
                {COPY.intro.benefits.map((text, index) => (
                  <div key={text} className={cn(styles.benefit, styles.st, delay(index))}>
                    <span className={styles.benefitIcon}><Check size={14} strokeWidth={2.6} aria-hidden="true" /></span><span>{text}</span>
                  </div>
                ))}
              </div>
            ) : null}

            {view === "como" ? (
              <div className={styles.list}>
                {COPY.como.parts(device, platform).map((part, index) => (
                  <div key={part.title} className={cn(styles.part, styles.st, delay(index))}>
                    <span className={styles.partNum}>{index + 1}</span>
                    <span className={styles.partText}><span className={styles.partTitle}>{part.title}</span><span className={styles.partSub}>{part.sub}</span></span>
                  </div>
                ))}
              </div>
            ) : null}

            {view === "passo" ? (
              <div className={styles.platformBlock}>
                <div className={styles.dots} aria-hidden="true">{[1, 2, 3, 4].map((index) => <span key={index} className={styles.dot} data-on={index === passo} />)}</div>
                <div className={styles.seg} role="group" aria-label="Tipo de celular">
                  <button type="button" className={styles.segBtn} aria-pressed={android} onClick={() => setPlatform("android")}>Android</button>
                  <button type="button" className={styles.segBtn} aria-pressed={!android} onClick={() => setPlatform("iphone")}>iPhone</button>
                </div>
              </div>
            ) : null}

            {view === "numero" ? (
              <label className={styles.field}>
                <span className={styles.fieldPrefix}>+55</span>
                <input className={styles.fieldInput} inputMode="numeric" autoComplete="tel-national" placeholder="21987654321" value={connection.phone} onChange={(event) => connection.onPhoneChange(event.target.value.replace(/\D/g, "").slice(0, 11))} aria-label={COPY.phone.label} />
              </label>
            ) : null}

            {showRecap ? (
              <div className={styles.card}>
                {COPY.recap(device, platform).map((text, index) => (
                  <div key={text} className={cn(styles.recapRow, styles.st, delay(index))} data-on={desktop && view === "codigo" && index === 3}>
                    <span className={styles.recapNum}>{index + 1}</span><span>{text}</span>
                  </div>
                ))}
              </div>
            ) : null}

            {view === "codigo" ? (
              <div className={styles.waiting}>
                <span className={styles.waitDots} aria-hidden="true"><span className={styles.waitDot} /><span className={styles.waitDot} /><span className={styles.waitDot} /></span>
                <span className={styles.waitText}>{connection.phase === "pairing" ? COPY.code.finishing : COPY.code.waiting}</span>
              </div>
            ) : null}

            {view === "conectado" ? (
              <div className={styles.card}>
                {COPY.connected.done(connection.phoneSuffix).map((item, index) => (
                  <div key={item.title} className={cn(styles.doneRow, styles.st, delay(index))}>
                    <span className={styles.doneIcon} data-done={item.done}>{item.done ? <Check size={14} strokeWidth={2.6} aria-hidden="true" /> : null}</span>
                    <span className={styles.doneText}><span className={styles.doneTitle}>{item.title}</span><span className={styles.doneSub}>{item.sub}</span></span>
                    {item.done ? null : <span className={styles.nextPill}>{COPY.connected.next}</span>}
                  </div>
                ))}
              </div>
            ) : null}

            {view === "erro" ? (
              <div className={styles.keep}>
                <Check size={20} strokeWidth={2.4} aria-hidden="true" />
                <span><span className={styles.keepTitle}>{COPY.errors.keepTitle}</span>{COPY.errors.keep}</span>
              </div>
            ) : null}
          </div>

          <div className={styles.foot}>
            {primary ? (
              <button type="button" className={styles.primary} data-tone={primary.tone} data-busy={primary.busy || undefined} disabled={primary.disabled} onClick={primary.onClick}>
                {primary.busy ? <span className={styles.btnSpin} aria-hidden="true" /> : null}
                {primary.icon === "whatsapp" ? <WaIcon /> : null}
                {primary.icon === "copy" ? <Copy size={18} aria-hidden="true" /> : null}
                <span>{primary.label}</span>
              </button>
            ) : null}
            {secondary ? <button type="button" className={styles.secondary} onClick={secondary.onClick}>{secondary.label}</button> : null}
          </div>
        </div>

        {stageKind ? (
          <div className={styles.stage} data-view={view}>
            {stageKind === "hero" ? <HeroArt /> : null}
            {stageKind === "phone" ? <PhoneScreen scene={scene} platform={platform} device={device} /> : null}
            {stageKind === "loading" ? (
              <div className={styles.codeBox} role="status">
                <span className={styles.spin} aria-hidden="true" />
                <span className={styles.loadingLabel}>{COPY.generating(device).label}</span>
                <span className={styles.loadingHint}>{COPY.generating(device).hint}</span>
              </div>
            ) : null}
            {stageKind === "code" ? (
              <div className={styles.codeBox}>
                {desktop ? (
                  connection.qrCode
                    // eslint-disable-next-line @next/next/no-img-element -- QR dinâmico em base64
                    ? <img key={connection.qrCode} className={cn(styles.qr, styles.st)} alt="QR Code para conectar o WhatsApp" src={connection.qrCode.startsWith("data:") ? connection.qrCode : `data:image/png;base64,${connection.qrCode}`} />
                    : null
                ) : (
                  <>
                    <Tiles code={code} ok={copied} />
                    <span className={styles.copied} role="status">{copied ? COPY.code.copiedLabel : ""}</span>
                  </>
                )}
                {timerLeft !== null && timerLeft > 0 && connection.phase !== "pairing" ? (
                  <span className={styles.timer} role="timer" aria-live="off" data-tone={timerLeft <= 30 ? "warning" : undefined}>{COPY.code.left(formatCodeClock(timerLeft))}</span>
                ) : null}
              </div>
            ) : null}
            {stageKind === "expired" ? (
              <div className={styles.codeBox}>
                {code ? <Tiles code={code} faded /> : null}
                <span className={styles.expiredPill}>{COPY.expired(device).pill}</span>
              </div>
            ) : null}
            {stageKind === "done" ? (
              <div className={styles.hero}>
                <span className={cn(styles.halo, styles.haloOuter)} aria-hidden="true" />
                <span className={cn(styles.halo, styles.haloInner)} aria-hidden="true" />
                <span className={cn(styles.check, styles.st)} aria-hidden="true"><Check size={48} strokeWidth={2.4} aria-hidden="true" /></span>
              </div>
            ) : null}
            {stageKind === "error" ? (
              <div className={styles.hero}>
                <span className={styles.attention} aria-hidden="true"><svg viewBox="0 0 24 24" width="44" height="44"><path d="M12 7v6M12 16.5v.5" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" /></svg></span>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function delay(index: number) {
  return [styles.d1, styles.d2, styles.d3, styles.d4][index] ?? styles.d4;
}

function Tiles({ code, ok = false, faded = false }: { code: string; ok?: boolean; faded?: boolean }) {
  const chars = code.replace(/[^A-Z0-9]/gi, "").toUpperCase().padEnd(8, "•").slice(0, 8).split("");
  const tile = (char: string, index: number) => (
    <span key={index} className={cn(styles.tile, !faded && styles.st)} data-ok={ok} style={faded ? undefined : { animationDelay: `${0.05 + index * 0.05}s` }}>{char}</span>
  );
  return (
    <div className={styles.tiles} data-faded={faded || undefined} role={faded ? undefined : "img"} aria-hidden={faded || undefined} aria-label={faded ? undefined : `Código ${chars.slice(0, 4).join("")} ${chars.slice(4).join("")}`}>
      {chars.slice(0, 4).map(tile)}
      <span className={styles.tileDash} aria-hidden="true" />
      {chars.slice(4).map((char, index) => tile(char, index + 4))}
    </div>
  );
}

function HeroArt() {
  return (
    <div className={styles.hero} aria-hidden="true">
      <div className={styles.heroRing} />
      <div className={cn(styles.phone, styles.st)} data-size="hero">
        <div className={styles.chatHead}>
          <span className={styles.chatAvatar} />
          <span className={styles.waRowText}><span className={styles.chatName}>Maria Souza</span><span className={styles.chatOnline}>online</span></span>
        </div>
        <div className={cn(styles.bubble, styles.bubbleIn)}>Oi! Quero cotar um plano para 3 pessoas.</div>
        <div className={cn(styles.bubble, styles.bubbleOut)}>Claro, Maria! Já te mando as opções.</div>
        <div className={cn(styles.bubble, styles.bubbleIn)}>Obrigada!</div>
      </div>
      <div className={cn(styles.heroCard, styles.heroCardA, styles.st, styles.d2)}>
        <span className={styles.heroInitials}>MS</span>
        <span className={styles.heroCardText}><span className={styles.heroMuted}>Lead novo</span><span className={styles.heroName}>Maria Souza</span></span>
      </div>
      <div className={cn(styles.heroCard, styles.heroCardB, styles.st, styles.d3)}>
        <span className={styles.heroDot} /><span className={styles.heroLabel}>WhatsApp conectado</span>
      </div>
    </div>
  );
}

const ROWS = [
  { name: "Maria Souza", msg: "Quero cotar um plano" },
  { name: "João Lima", msg: "Obrigado!" },
  { name: "Família", msg: "Foto" },
  { name: "Ana Costa", msg: "Pode me ligar?" },
];

function WaRows({ names = false }: { names?: boolean }) {
  return <div className={styles.waList}>{ROWS.map((row) => (
    <div key={row.name} className={styles.waRow}>
      <span className={styles.waRowAvatar} />
      {names ? <span className={styles.waRowName}>{row.name}</span> : <span className={styles.waRowText}><span className={styles.waRowName}>{row.name}</span><span className={styles.waRowMsg}>{row.msg}</span></span>}
    </div>
  ))}</div>;
}

/** Barra de abas do WhatsApp só com ícones (rótulos não cabem no celular desenhado); a aba ativa ganha a pílula. */
function WaTabs({ platform }: { platform: GuidePlatform }) {
  if (platform === "android") {
    return (
      <div className={styles.waTabs}>
        <span className={styles.waTab} data-on="true"><MessageCircle size={16} /></span>
        <span className={styles.waTab}><CircleDashed size={16} /></span>
        <span className={styles.waTab}><Users size={16} /></span>
        <span className={styles.waTab}><Phone size={16} /></span>
      </div>
    );
  }
  return (
    <div className={styles.waTabs}>
      <span className={styles.waTab}><CircleDashed size={16} /></span>
      <span className={styles.waTab}><Phone size={16} /></span>
      <span className={styles.waTab}><MessageCircle size={16} /></span>
      <span className={cn(styles.waTabHot, styles.hot, styles.tap)}><Settings size={14} />Configurações</span>
    </div>
  );
}

/** As telas do WhatsApp no celular, um passo por vez (Android ou iPhone), com o toque marcado em verde. */
function PhoneScreen({ scene, platform, device }: { scene: number; platform: GuidePlatform; device: GuideDevice }) {
  const android = platform === "android";
  return (
    <div className={styles.phone} aria-hidden="true">
      {scene === 1 && android ? (
        <div key="1a" className={cn(styles.screen, styles.st)}>
          <div className={styles.waBar}>
            <span className={styles.waBrand}>WhatsApp</span>
            <span className={styles.waIcons}><span className={styles.waCamera} /><span className={cn(styles.waDots, styles.hot, styles.tap)}>⋮</span></span>
          </div>
          <div className={styles.waSearch}><Search size={12} />Pesquisar</div>
          <div className={styles.waChips}><span className={styles.waChip} data-on="true">Tudo</span><span className={styles.waChip}>Não lidas</span><span className={styles.waChip}>Favoritas</span><span className={styles.waChip}>Grupos</span></div>
          <WaRows />
          <WaTabs platform="android" />
        </div>
      ) : null}
      {scene === 1 && !android ? (
        <div key="1i" className={cn(styles.screen, styles.st)}>
          <span className={styles.iosTitle}>Conversas</span>
          <div className={styles.waSearch}><Search size={12} />Pesquisar</div>
          <WaRows />
          <WaTabs platform="iphone" />
        </div>
      ) : null}
      {scene === 2 && android ? (
        <div key="2a" className={styles.menuWrap}>
          <div className={styles.menuBehind}><div className={styles.waBrand}>WhatsApp</div><WaRows names /></div>
          <div className={cn(styles.menu, styles.st)}>
            <span className={styles.menuItem}>Novo grupo</span><span className={styles.menuItem}>Nova comunidade</span><span className={styles.menuItem}>Nova transmissão</span>
            <span className={cn(styles.menuHot, styles.hot, styles.tap)}>Dispositivos conectados</span>
            <span className={styles.menuItem}>Mensagens favoritas</span><span className={styles.menuItem}>Configurações</span>
          </div>
        </div>
      ) : null}
      {scene === 2 && !android ? (
        <div key="2i" className={cn(styles.screen, styles.st)}>
          <span className={styles.iosTitle}>Configurações</span>
          <div className={styles.profile}><span className={styles.profileAvatar} /><span className={styles.waRowText}><span className={styles.waRowName}>Seu nome</span><span className={styles.waRowMsg}>Disponível</span></span></div>
          <div className={styles.group}><span className={styles.groupItem}>Mensagens favoritas</span><span className={cn(styles.groupHot, styles.hot, styles.tap)}>Dispositivos conectados</span></div>
          <div className={styles.group}><span className={styles.groupItem}>Conta</span><span className={styles.groupItem}>Privacidade</span><span className={styles.groupItem}>Conversas</span></div>
        </div>
      ) : null}
      {scene === 3 ? (
        <div key="3" className={cn(styles.screen, styles.screenGap, styles.st)}>
          <div className={styles.linkedHead}><ChevronLeft size={16} className={styles.linkedBack} />Dispositivos conectados</div>
          <div className={styles.linkedArt}><span className={styles.linkedLaptop} /></div>
          <span className={styles.linkedText}>Use o WhatsApp no navegador, no computador ou em outros aparelhos.</span>
          <span className={cn(styles.linkedBtn, styles.tap)}>Conectar dispositivo</span>
          <span className={styles.linkedStatus}>Status do dispositivo</span>
          <span className={styles.linkedEmpty}>Nenhum aparelho conectado.</span>
        </div>
      ) : null}
      {scene === 4 ? (
        <div key="4" className={cn(styles.screen, styles.screenGap, styles.scanner, styles.st)}>
          <div className={styles.scannerHead}><ChevronLeft size={16} />Ler o QR code</div>
          <div className={styles.scannerFrame} />
          <span className={styles.scannerText}>Aponte a câmera para o QR code na tela do computador.</span>
          {device === "mobile" ? <span className={cn(styles.scannerLink, styles.tap)}>Conectar com número de telefone</span> : null}
        </div>
      ) : null}
    </div>
  );
}

function WaIcon() {
  return <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 3.5a8.5 8.5 0 0 0-7.3 12.8L3.5 20.5l4.3-1.1A8.5 8.5 0 1 0 12 3.5Z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" /></svg>;
}

export type { ConnectView };
