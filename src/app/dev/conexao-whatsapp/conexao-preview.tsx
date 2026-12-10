"use client";

import * as React from "react";

import { ConnectFlow, type ConnectFlowConnection, type ConnectFlowPreview } from "@/components/chat/connect-flow/connect-flow";
import type { GuideDevice, GuidePlatform } from "@/components/chat/presence-guide/presence-guide-steps";

import styles from "./conexao.module.css";

/** Laboratório do fluxo guiado de conexão (só em dev): a conexão é simulada, a tela é a do app. */
type Screen = "intro" | "como" | "passo" | "pergunta" | "numero" | "gerando" | "codigo" | "copiado" | "expirado" | "conectado" | "erro";
const SCREENS: Screen[] = ["intro", "como", "passo", "pergunta", "numero", "gerando", "codigo", "copiado", "expirado", "conectado", "erro"];
const CODE = "K7QM2HXA";
const FAKE_QR = `data:image/svg+xml;utf8,${encodeURIComponent(fakeQrSvg())}`;

type Facts = Omit<ConnectFlowConnection, "onPhoneChange" | "onGenerate">;
const IDLE: Facts = {
  ready: false, phase: "idle", qrCode: null, qrSecondsLeft: 48, code: null, codeIssuedAt: null, generating: false, expired: false,
  cooldownSeconds: 0, stalled: false, connectivity: null, issue: null, phone: "21987654321", phoneValid: true, phoneChecked: true, phoneSuffix: "4821",
};

function setupFor(screen: Screen, device: GuideDevice): { facts: Facts; preview: ConnectFlowPreview } {
  const live = (facts: Partial<Facts>) => ({ ...IDLE, phase: "qr" as const, ...facts });
  switch (screen) {
    case "intro": case "como": case "pergunta": return { facts: IDLE, preview: { stage: screen } };
    case "passo": return { facts: IDLE, preview: { stage: "passo", passo: 1 } };
    case "numero": return { facts: { ...IDLE, phone: "", phoneValid: false }, preview: { stage: "numero" } };
    case "gerando": return { facts: { ...IDLE, phase: "starting", generating: true }, preview: { stage: "live" } };
    case "codigo": return { facts: device === "desktop" ? live({ qrCode: FAKE_QR }) : live({ code: CODE, codeIssuedAt: Date.now() - 21_000 }), preview: { stage: "live" } };
    case "copiado": return { facts: live({ code: CODE, codeIssuedAt: Date.now() - 21_000 }), preview: { stage: "live", copied: true } };
    case "expirado": return { facts: live({ code: CODE, codeIssuedAt: Date.now() - 200_000 }), preview: { stage: "live" } };
    case "conectado": return { facts: { ...IDLE, ready: true, phase: "ready" }, preview: { stage: "live" } };
    case "erro": return { facts: { ...IDLE, phase: "idle", issue: null }, preview: { stage: "live", timedOut: true } };
  }
}

export function ConexaoWhatsappPreview({ aparelho, tela, passo: passoParam, celular }: { aparelho: string | null; tela: string | null; passo: string | null; celular: string | null }) {
  const [device, setDevice] = React.useState<GuideDevice>(aparelho === "computador" ? "desktop" : "mobile");
  const [screen, setScreen] = React.useState<Screen>((SCREENS as string[]).includes(tela ?? "") ? (tela as Screen) : "intro");
  const passo = Number(passoParam ?? "1");
  const platform: GuidePlatform = celular === "iphone" ? "iphone" : "android";
  const [mount, setMount] = React.useState(0);
  // Só no navegador: a contagem do código usa o relógio, que muda entre o servidor e o navegador.
  const [mounted, setMounted] = React.useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- liga a tela depois de montar
  React.useEffect(() => setMounted(true), []);
  const initial = setupFor(screen, device);
  const [facts, setFacts] = React.useState<Facts>(initial.facts);
  const timer = React.useRef<number | null>(null);

  function show(next: Screen, nextDevice = device) {
    setScreen(next);
    setDevice(nextDevice);
    setFacts(setupFor(next, nextDevice).facts);
    setMount((value) => value + 1);
  }

  // "Gerar": sobe em 1,5 s e entrega o código ou o QR (simulado).
  function generate() {
    if (timer.current) window.clearTimeout(timer.current);
    setFacts((current) => ({ ...current, phase: "starting", generating: true, code: null, qrCode: null, issue: null }));
    timer.current = window.setTimeout(() => {
      setFacts((current) => ({ ...current, generating: false, phase: "qr", ...(device === "desktop" ? { qrCode: FAKE_QR } : { code: CODE, codeIssuedAt: Date.now() }) }));
    }, 1_500);
  }

  const setup = setupFor(screen, device);
  const preview: ConnectFlowPreview = { ...setup.preview, passo: setup.preview.passo ? passo : undefined, platform };
  const flow = !mounted ? null : (
    <ConnectFlow
      key={`${mount}-${device}`}
      device={device}
      preview={preview}
      onClose={() => show("intro")}
      onFinish={() => show("intro")}
      connection={{ ...facts, onPhoneChange: (phone) => setFacts((current) => ({ ...current, phone, phoneValid: /^\d{10,11}$/.test(phone) })), onGenerate: generate }}
    />
  );

  return (
    <div className={`arc-venancor ${styles.root}`}>
      <div className={styles.bar}>
        <button type="button" className={styles.chip} aria-pressed={device === "mobile"} onClick={() => show(screen, "mobile")}>Celular 375</button>
        <button type="button" className={styles.chip} aria-pressed={device === "desktop"} onClick={() => show(screen, "desktop")}>Computador 1440</button>
        <span className={styles.sep} />
        {SCREENS.map((id) => <button key={id} type="button" className={styles.chip} aria-pressed={screen === id} onClick={() => show(id)}>{id}</button>)}
        <span className={styles.sep} />
        <button type="button" className={styles.chip} onClick={() => setFacts((current) => ({ ...current, ready: true, phase: "ready" }))}>Simular: conectou</button>
      </div>
      {device === "mobile" ? (
        <div className={styles.phone}>{flow}</div>
      ) : (
        <div className={styles.desktop}>
          <div className={styles.scrim} />
          <div className={styles.modal}>{flow}</div>
        </div>
      )}
    </div>
  );
}

function fakeQrSvg() {
  const n = 25;
  let rects = "";
  for (let y = 0; y < n; y += 1) for (let x = 0; x < n; x += 1) {
    const finder = (fx: number, fy: number) => x >= fx && x < fx + 7 && y >= fy && y < fy + 7 && (x === fx || x === fx + 6 || y === fy || y === fy + 6 || (x >= fx + 2 && x <= fx + 4 && y >= fy + 2 && y <= fy + 4));
    const inFinder = (x < 8 && y < 8) || (x > n - 9 && y < 8) || (x < 8 && y > n - 9);
    const on = inFinder ? finder(0, 0) || finder(n - 7, 0) || finder(0, n - 7) : ((x * 7 + y * 13 + x * y) % 5) < 2;
    if (on) rects += `<rect x="${x}" y="${y}" width="1" height="1"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges"><rect width="${n}" height="${n}" fill="#fff"/><g fill="#0b0b12">${rects}</g></svg>`;
}
