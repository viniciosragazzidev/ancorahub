"use client";

/**
 * Onda de transição (10/12/2026, pacote distortion-waves): abre do elemento que começou a ação e leva uma vista para
 * a outra. Só em marco raro e confirmado pelo servidor (FEEDBACK.md, níveis 2 e 3): venda registrada, WhatsApp
 * conectado, presença confirmada no plantão, campanha de pós-venda iniciada. Nunca em ação frequente.
 * Uma cor só: o azul de ação (`--chat-action`). Respeita o interruptor "Animações", o kill-switch e o
 * prefers-reduced-motion (troca por um fade).
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { DistortionWave, type DistortionWaveHandle } from "distortion-waves";

import { useMotionAllowed } from "@/components/motion/use-motion-allowed";

/** `--chat-action` (oklch(62% .2 255)) em hex, para quando a leitura do token falha. */
const ACTION_BLUE_FALLBACK = "#0c84fa";

let waveSupport: boolean | null = null;
/** WebGL2 e ResizeObserver presentes? Sem eles a onda não roda e a tela troca sem efeito. No servidor: sim. */
function supportsWave() {
  if (typeof window === "undefined") return true;
  if (waveSupport !== null) return waveSupport;
  try {
    waveSupport = typeof ResizeObserver !== "undefined" && Boolean(document.createElement("canvas").getContext("webgl2"));
  } catch {
    waveSupport = false;
  }
  return waveSupport;
}

/** Lê `--chat-action` do elemento e devolve em hex (o pacote só aceita hex). */
function readActionBlue(element: Element | null) {
  if (typeof window === "undefined" || !element) return ACTION_BLUE_FALLBACK;
  const value = getComputedStyle(element).getPropertyValue("--chat-action").trim();
  if (!value) return ACTION_BLUE_FALLBACK;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext("2d");
    if (!context) return ACTION_BLUE_FALLBACK;
    context.fillStyle = value;
    context.fillRect(0, 0, 1, 1);
    const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
    return `#${[r, g, b].map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
  } catch {
    return ACTION_BLUE_FALLBACK;
  }
}

export type LiteWaveProps = {
  /** true leva para `revealedContent`; false volta para `children`. Sem `revealedContent`, use `playKey`. */
  revealed?: boolean;
  /**
   * Sem segunda vista: a onda passa pela própria tela quando esta chave muda para um valor (troca de passo).
   * null não toca.
   */
  playKey?: string | number | null;
  /** De onde a onda abre: o botão que começou a ação. */
  source?: RefObject<HTMLElement | null> | HTMLElement | null;
  /** "vertical" (botão embaixo), "horizontal" (fonte alta à esquerda) ou "center" (avatar, ícone). */
  type?: "vertical" | "horizontal" | "center";
  /** Vista de antes. Precisa de fundo opaco. */
  children: ReactNode;
  /** Vista de depois. Precisa de fundo opaco. */
  revealedContent?: ReactNode;
  /** Fica por cima da onda, vivo e sem dobrar (o botão que começa a ação). */
  overlay?: ReactNode;
  className?: string;
  style?: CSSProperties;
  onFinish?: (revealed: boolean) => void;
};

export function LiteWave({ revealed, playKey = null, source, type = "vertical", children, revealedContent, overlay, className, style, onFinish }: LiteWaveProps) {
  const allowed = useMotionAllowed();
  const [supported] = useState(supportsWave);
  const [color, setColor] = useState(ACTION_BLUE_FALLBACK);
  const handle = useRef<DistortionWaveHandle>(null);
  // Começa com a chave atual: abrir a tela já no passo final não toca a onda.
  const played = useRef<string | number | null>(playKey);
  useEffect(() => {
    setColor(readActionBlue(document.querySelector(".arc-venancor") ?? document.documentElement));
  }, []);
  useEffect(() => {
    if (playKey === null || playKey === played.current) return;
    played.current = playKey;
    if (allowed) handle.current?.play();
  }, [playKey, allowed]);
  // Sem onda, a troca é na hora: avisa como se a onda tivesse terminado (a comemoração da venda depende disso).
  const finishRef = useRef(onFinish);
  finishRef.current = onFinish;
  const lastRevealed = useRef(revealed);
  useEffect(() => {
    if (supported || revealedContent === undefined || revealed === lastRevealed.current) return;
    lastRevealed.current = revealed;
    finishRef.current?.(Boolean(revealed));
  }, [supported, revealed, revealedContent]);
  if (!supported) {
    // Sem WebGL2: mostra a vista certa direto, com o mesmo invólucro (nada muda de lugar).
    const showRevealed = revealedContent !== undefined && Boolean(revealed);
    return (
      <div className={className} style={{ position: "relative", overflow: "hidden", ...style }}>
        {showRevealed ? revealedContent : children}
        {overlay}
      </div>
    );
  }
  return (
    <DistortionWave
      ref={handle}
      revealed={revealedContent === undefined ? undefined : revealed}
      source={source ?? undefined}
      type={type}
      palette={color}
      reducedMotion={allowed ? "system" : "always"}
      revealedContent={revealedContent}
      overlay={overlay}
      className={className}
      style={{ overflow: "hidden", ...style }}
      onFinish={onFinish}
    >
      {children}
    </DistortionWave>
  );
}
