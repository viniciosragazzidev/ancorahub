/**
 * Peças das telas do Atendimento IA no Lite (29/11/2026, artifact "Crescimento: IA acompanhar"). Sem estado e sem
 * "use client": servem à página de servidor (/ia) e às telas de cliente (alertas, execuções, perguntas, qualificação).
 */
import { Activity, AlertTriangle, BellRing, BookOpen, CheckCircle2, Flame, Hourglass, MessageCircleQuestion, Sparkles, UserX, Users } from "@/components/icons";
import type { ReactNode } from "react";

import { StatusDot, VivoStrip, type VivoStatItem, type VivoTone } from "@/components/lite/vivo";
import { cn } from "@/lib/utils";

import ia from "./ia-1a1.module.css";

export type IaStripItem = {
  label: string;
  /** Mantido por compatibilidade: a faixa viva quebra o rótulo em duas linhas no celular. */
  shortLabel?: string;
  value: ReactNode;
  detail?: ReactNode;
  href?: string;
  tone?: VivoTone;
  /** Cor de status no valor (sempre com texto): falhas em vermelho, alertas em âmbar. */
  valueTone?: "success" | "warning" | "danger";
  /** Valor em palavra ("Ligada"), num corpo menor que o de número. */
  text?: boolean;
};

/** Ícone de cada número da IA (a faixa viva mostra um tile colorido por número). */
function iaIcon(label: string): ReactNode {
  const text = label.toLocaleLowerCase("pt-BR");
  const Icon = (() => {
    if (/^ia$/.test(text)) return Sparkles;
    if (/crític|critic|falh/.test(text)) return AlertTriangle;
    if (/alerta|aberto/.test(text)) return BellRing;
    if (/resolvid|deram certo|respondidas/.test(text)) return CheckCircle2;
    if (/execu/.test(text)) return Activity;
    if (/abertas/.test(text)) return MessageCircleQuestion;
    if (/ensinad/.test(text)) return BookOpen;
    if (/quente/.test(text)) return Flame;
    if (/pararam/.test(text)) return Hourglass;
    if (/nunca/.test(text)) return UserX;
    return Users;
  })();
  return <Icon aria-hidden="true" />;
}

/** Os números da tela numa faixa viva (Crescimento vivo, 29/11/2026): tile colorido, número e nota; com `href` a célula abre a tela do número. */
export function IaStrip({ items, label = "Resumo" }: { items: IaStripItem[]; label?: string }) {
  const mapped: VivoStatItem[] = items.map((item) => ({
    label: item.label,
    value: item.value,
    detail: item.detail,
    href: item.href,
    tone: item.tone,
    valueTone: item.valueTone,
    text: item.text,
    icon: iaIcon(item.label),
  }));
  return <VivoStrip label={label} items={mapped} />;
}

/** Régua da etapa do lead: um traço por passo, os já feitos em preto. */
export function IaSteps({ step, total, label }: { step: number; total: number; label: string }) {
  const count = Math.max(1, Math.min(total, 12));
  return (
    <span className={ia.seg} role="img" aria-label={label}>
      {Array.from({ length: count }, (_, index) => (
        <i key={index} data-done={index < step ? "" : undefined} />
      ))}
    </span>
  );
}

export function IaChevron() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>
  );
}

export function IaMoreIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></svg>
  );
}

export function IaCaretDown() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
  );
}

/** Situação em pílula com ponto (neutro, bom, atenção ou perigo; sempre com texto). */
export function IaBadge({ tone, children }: { tone?: "success" | "warning" | "danger"; children: ReactNode; /** Mantido por compatibilidade. */ big?: boolean }) {
  return <StatusDot tone={tone ?? "neutral"}>{children}</StatusDot>;
}

/** Lista curta de leads no celular: anterior, "1 a 20 de N" e próxima (alvos de 44px). */
export function IaMobilePager({ page, totalPages, total, pageSize, onPage }: { page: number; totalPages: number; total: number; pageSize: number; onPage: (page: number) => void }) {
  if (!total) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  return (
    <div className={ia.mPager}>
      <button type="button" className={ia.mPg} disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Página anterior">‹</button>
      <span>{from} a {to} de {total.toLocaleString("pt-BR")}</span>
      <button type="button" className={ia.mPg} disabled={page >= totalPages} onClick={() => onPage(page + 1)} aria-label="Próxima página">›</button>
    </div>
  );
}
