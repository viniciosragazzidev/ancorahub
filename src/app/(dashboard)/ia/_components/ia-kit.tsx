/**
 * Peças das telas do Atendimento IA no Lite (29/11/2026, artifact "Crescimento: IA acompanhar"). Sem estado e sem
 * "use client": servem à página de servidor (/ia) e às telas de cliente (alertas, execuções, perguntas, qualificação).
 */
import Link from "next/link";
import type { ReactNode } from "react";

import cm from "@/features/comercial-lite/comercial-1a1.module.css";
import { cn } from "@/lib/utils";

import ia from "./ia-1a1.module.css";

export type IaStripItem = {
  label: string;
  /** Rótulo mais curto no celular (cabe em meia largura). */
  shortLabel?: string;
  value: ReactNode;
  detail?: ReactNode;
  href?: string;
};

/** Os números da tela numa faixa só (um cartão, divisórias finas); com `href` a célula abre a tela do número. */
export function IaStrip({ items, label = "Resumo" }: { items: IaStripItem[]; label?: string }) {
  return (
    <section
      className={cn(cm.card, ia.strip)}
      aria-label={label}
      data-count={items.length}
      style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
    >
      {items.map((item) => {
        const body = (
          <>
            <p className={ia.sl}>
              {item.shortLabel ? (
                <>
                  <span className={cm.desktopOnly}>{item.label}</span>
                  <span className={cm.mobileOnly}>{item.shortLabel}</span>
                </>
              ) : item.label}
            </p>
            {typeof item.value === "string" || typeof item.value === "number" ? <p className={ia.sv}>{item.value}</p> : item.value}
            {item.detail ? <p className={ia.sd}>{item.detail}</p> : null}
          </>
        );
        return item.href ? (
          <Link key={item.label} href={item.href} className={ia.stat}>{body}</Link>
        ) : (
          <div key={item.label} className={ia.stat}>{body}</div>
        );
      })}
    </section>
  );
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

/** Selo de situação no tom do kit: neutro, bom, atenção ou perigo (sempre com texto). */
export function IaBadge({ tone, children, big = false }: { tone?: "success" | "warning" | "danger"; children: ReactNode; big?: boolean }) {
  return (
    <span className={cn(cm.badge, tone === "success" && cm.bGood, tone === "warning" && cm.bWarn, tone === "danger" && ia.bBad, big && ia.badgeBig)}>
      {children}
    </span>
  );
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
