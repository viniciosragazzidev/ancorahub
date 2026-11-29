"use client";

/**
 * Peças do lote "Configurar IA" do Crescimento (29/11/2026, artifact https://claude.ai/artifact/5672ATuAL4L13uK6Q6Jkhn):
 * cartão com cabeçalho, chave liga/desliga, linha com chave, faixa de números e o ⋯ do topo. A moldura, a tabela e os
 * selos são do kit do Comercial (`cm`); a gaveta e o menu são os do kit dos plantões (PlSheet, PlMenu).
 */
import type { CSSProperties, ReactNode } from "react";

import { DotsIcon, PlMenu } from "@/app/(dashboard)/leads/distribuicao/plantao/_components/plantoes-1a1-kit";
import { cm } from "@/features/comercial-lite/comercial-kit";
import { cn } from "@/lib/utils";

import cf from "./configurar-1a1.module.css";

export { cf };

export function Card({ title, description, aside, children, id, className, center }: {
  title: ReactNode;
  description?: ReactNode;
  aside?: ReactNode;
  children?: ReactNode;
  id: string;
  className?: string;
  center?: boolean;
}) {
  return (
    <section className={cn(cm.card, className)} aria-labelledby={id}>
      <div className={cn(cf.ch, center && cf.chCenter)}>
        <div>
          <h2 id={id} className={cf.ct}>{title}</h2>
          {description ? <p className={cf.cd}>{description}</p> : null}
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** Chave liga/desliga (alvo de 44px). `label` vira o nome acessível; `labelledBy` aponta para um título visível. */
export function Toggle({ checked, onChange, label, labelledBy, disabled, busy }: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  labelledBy?: string;
  disabled?: boolean;
  busy?: boolean;
}) {
  return (
    <span className={cf.swHit}>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        aria-labelledby={labelledBy}
        aria-busy={busy || undefined}
        className={cf.sw}
        disabled={disabled || busy}
        onClick={() => onChange(!checked)}
      />
    </span>
  );
}

export function ToggleRow({ id, title, description, checked, onChange, disabled, busy, flat }: {
  id: string;
  title: ReactNode;
  description?: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  busy?: boolean;
  flat?: boolean;
}) {
  return (
    <div className={cn(cf.swrow, flat && cf.swrowFlat)}>
      <div>
        <div id={id} className={cf.swt}>{title}</div>
        {description ? <div className={cf.swd}>{description}</div> : null}
      </div>
      <Toggle checked={checked} onChange={onChange} labelledBy={id} disabled={disabled} busy={busy} />
    </div>
  );
}

export type StatItem = { label: string; value: ReactNode; detail?: ReactNode; warn?: boolean; small?: boolean; /** Fica de fora no celular (a faixa do celular mostra 4). */ phoneHidden?: boolean };

/** Faixa de números em 4 colunas (quebra em linhas de 4; 2 colunas no celular). */
export function Strip({ items, label, inCard, columns }: { items: StatItem[]; label: string; inCard?: boolean; columns?: number }) {
  const cols = columns ?? Math.min(items.length, 4);
  return (
    <div
      className={cn(cf.strip, inCard ? cf.stripInCard : cm.card, items.length > cols && cf.rows2)}
      role="group"
      aria-label={label}
      style={{ "--cols": cols } as CSSProperties}
    >
      {items.map((item) => (
        <div key={item.label} className={cn(cf.stat, item.warn && cf.warn, item.phoneHidden && cf.phoneHidden)}>
          <p className={cf.sl}>{item.label}</p>
          <p className={cn(cf.sv, item.small && cf.svSm)}>{item.value}</p>
          {item.detail ? <p className={cf.sd}>{item.detail}</p> : null}
        </div>
      ))}
    </div>
  );
}

/** O ⋯ do topo ou da linha (menu do kit dos plantões). */
export function MoreMenu({ label, items, ghost }: { label: string; items: ReadonlyArray<{ label: ReactNode; onSelect: () => void; danger?: boolean; disabled?: boolean } | null | false>; ghost?: boolean }) {
  return <PlMenu trigger={<DotsIcon />} triggerClassName={cn(cf.more, ghost && cf.moreGhost)} triggerLabel={label} items={items} />;
}
