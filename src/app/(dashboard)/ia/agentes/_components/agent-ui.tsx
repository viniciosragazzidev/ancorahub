"use client";

/**
 * Peças da área IA › Agentes (30/11/2026), 1:1 com o artifact aprovado: ícones, tile de categoria, gaveta e selos.
 */
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import type { ReactNode } from "react";

import { useArcPortalTarget } from "@/components/arc/arc-scope-context";
import type { AgentColor, AgentIcon } from "@/features/ai-agents/functions";
import { cn } from "@/lib/utils";

import s from "./agentes.module.css";

const PATHS: Record<AgentIcon | "more" | "x" | "plus" | "copy" | "edit" | "play" | "archive" | "lock" | "arrow" | "send" | "chevron", ReactNode> = {
  chat: <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />,
  cart: <path d="M3 4h2l2.2 10.2a1.5 1.5 0 0 0 1.5 1.2h8.6a1.5 1.5 0 0 0 1.5-1.1L20.5 8H6.1M9.5 20h.01M17 20h.01" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />,
  shield: <path d="M12 3 5 6v5c0 4.4 2.9 8.3 7 9.5 4.1-1.2 7-5.1 7-9.5V6l-7-3Zm-3 9 2 2 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />,
  flame: <path d="M12 21a6 6 0 0 0 6-6c0-3.5-2.5-5.5-3.5-8.5-1.5 1.5-2 3-2 4.5-1-1-1.5-2.5-1.5-4-2.5 2-5 5-5 8a6 6 0 0 0 6 6Z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />,
  repeat: <path d="M17 2l3 3-3 3M4 11V9a4 4 0 0 1 4-4h12M7 22l-3-3 3-3M20 13v2a4 4 0 0 1-4 4H4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />,
  moon: <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />,
  bot: <path d="M12 4v3M7 7h10a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-6a3 3 0 0 1 3-3Zm2 6h.01M15 11h.01M9.5 15h5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />,
  spark: <path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />,
  more: <path d="M5 12h.01M12 12h.01M19 12h.01" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />,
  x: <path d="M18 6 6 18M6 6l12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />,
  plus: <path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />,
  copy: <path d="M9 9h10v10H9zM5 15V5h10" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />,
  edit: <path d="M4 20h4L19 9l-4-4L4 16v4Z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />,
  play: <path d="M7 5v14l11-7L7 5Z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />,
  archive: <path d="M4 7h16v3H4zM6 10v9h12v-9M10 14h4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />,
  lock: <path d="M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />,
  arrow: <path d="M7 17 17 7M9 7h8v8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />,
  send: <path d="M5 12h13M13 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />,
  chevron: <path d="m9 6 6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />,
};
export type IconName = keyof typeof PATHS;

export function Icon({ name, className, style }: { name: IconName; className?: string; style?: React.CSSProperties }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true" className={className} style={style}>{PATHS[name]}</svg>;
}

export function Tile({ color, icon, size }: { color: AgentColor; icon: IconName; size?: "sm" | "lg" }) {
  return (
    <span className={cn(s.tile, size === "sm" && s.tileSm, size === "lg" && s.tileLg, s[`c-${color}`])}>
      <Icon name={icon} />
    </span>
  );
}

export function Badge({ tone, children, dot }: { tone?: "good" | "warn" | "bad"; children: ReactNode; dot?: boolean }) {
  return (
    <span className={cn(s.badge, tone === "good" && s.bGood, tone === "warn" && s.bWarn, tone === "bad" && s.bBad)}>
      {dot ? <span className={s.dot} /> : null}
      {children}
    </span>
  );
}

/** Gaveta do artifact (direita no computador, de baixo no celular), com a camada fora da moldura em .arc-venancor. */
export function AgentSheet({ open, onOpenChange, tile, title, description, children, footer }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tile: { color: AgentColor; icon: IconName };
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const container = useArcPortalTarget();
  return (
    <DialogPrimitive.Root open={open} onOpenChange={(next) => onOpenChange(next)}>
      <DialogPrimitive.Portal container={container ?? undefined}>
        <div className={cn("arc-venancor", s.layer)} data-skin="diretor" style={{ display: "contents" }}>
          <DialogPrimitive.Backdrop className={s.scrim} />
          <DialogPrimitive.Popup className={s.sheet}>
            <div className={s.sh}>
              <div className={s.shL}>
                <Tile color={tile.color} icon={tile.icon} />
                <div>
                  <DialogPrimitive.Title className={s.st}>{title}</DialogPrimitive.Title>
                  {description ? <DialogPrimitive.Description className={s.sdx}>{description}</DialogPrimitive.Description> : null}
                </div>
              </div>
              <DialogPrimitive.Close className={s.x} aria-label="Fechar"><Icon name="x" /></DialogPrimitive.Close>
            </div>
            <div className={s.sb}>{children}</div>
            {footer ? <div className={s.sf}>{footer}</div> : null}
          </DialogPrimitive.Popup>
        </div>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** Interruptor Arc do artifact (switch com índigo de seleção). */
export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange?: (next: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" className={s.tog} role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange?.(!checked)} />
  );
}

/** Controle segmentado do artifact. */
export function Segmented<T extends string>({ value, options, onChange, disabled, label }: { value: T | undefined; options: readonly { value: T; label: string }[]; onChange?: (value: T) => void; disabled?: boolean; label: string }) {
  return (
    <div className={s.seg} role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button key={option.value} type="button" role="radio" aria-checked={value === option.value} className={cn(value === option.value && s.segOn)} disabled={disabled} onClick={() => onChange?.(option.value)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function formatDayTime(iso: string | null) {
  if (!iso) return "";
  const date = new Date(iso);
  const day = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" }).format(date);
  const time = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }).format(date);
  return `${day}, ${time}`;
}
