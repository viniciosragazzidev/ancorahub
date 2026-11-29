"use client";

/**
 * Peças da área Comercial no Lite (28/11/2026, artifact "Comercial"): moldura da página com título, resumo, ações e
 * as abas da área (as mesmas do menu, pelo nav-registry e pelas mesmas permissões), faixa de números, abas de filtro
 * e páginas. As telas importam só os componentes; as classes ficam aqui, no cliente.
 */
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import type { CSSProperties, ReactNode } from "react";

import { useNavFlags, useNavUser } from "@/components/navigation/nav-access";
import { useSlidingUnderline, VivoStrip, type VivoTone } from "@/components/lite/vivo";
import { cn } from "@/lib/utils";
import { navRowTabs, resolveNavLocation } from "@/shared/navigation/nav-registry";

import s from "./comercial-1a1.module.css";

export { s as cm };

/** Abas da área Comercial em pílula (some com uma aba só, como a barra de abas de hoje). */
export function ComercialViews() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { negotiationsEnabled, postSaleAuditEnabled, autoSaleEnabled, erpPaths, initialUser, previewPathname } = useNavFlags();
  const user = useNavUser(initialUser);
  const location = previewPathname ? resolveNavLocation(previewPathname) : resolveNavLocation(pathname, searchParams);
  if (!location || !user) return null;
  const tabs = navRowTabs(location.area, { ...user, negotiationsEnabled, postSaleAuditEnabled, autoSaleEnabled, erpPaths }, location.tab.id);
  if (tabs.length < 2) return null;
  return (
    <nav className={s.views} aria-label={`Seções de ${location.area.label}`}>
      {tabs.map((tab) => (
        <Link key={tab.id} href={tab.href} className={s.view} aria-current={tab.id === location.tab.id ? "page" : undefined}>{tab.label}</Link>
      ))}
    </nav>
  );
}

/** Moldura da página: título, resumo e ações em cima e o conteúdo (as abas da área ficam no menu lateral). */
export function ComercialPage({ title, summary, meta, actions, children }: { title: string; summary?: ReactNode; /** Linha abaixo do resumo (a sincronização da Meta em Campanhas). */ meta?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <main className={cn("arc-venancor", s.gx, s.main)} data-skin="diretor">
      <div className={s.head}>
        <div>
          <h1 className={s.h1}>{title}</h1>
          {summary ? <p className={s.sum}>{summary}</p> : null}
          {meta}
        </div>
        {actions ? <div className={s.headActions}>{actions}</div> : null}
      </div>
      {/* As abas da área saíram da página (28/11/2026): o menu lateral já lista as mesmas telas. */}
      {children}
    </main>
  );
}

export type StripItem = { label: string; value: ReactNode; detail?: ReactNode; /** Só na faixa viva. */ unit?: string; tone?: VivoTone; icon?: ReactNode; /** Só na faixa viva: valor em palavra ("há 2 h"), num corpo menor que o de número. */ text?: boolean };

/**
 * Os números de resumo numa faixa só (direção limpa: um cartão, divisórias finas). Com `vivo` (Comercial vivo,
 * 29/11/2026) cada número ganha tile colorido, prefixo e unidade menores (VivoStrip).
 */
export function StatStrip({ items, label = "Resumo", vivo = false }: { items: StripItem[]; label?: string; vivo?: boolean }) {
  if (vivo) return <VivoStrip label={label} items={items} />;
  return (
    <section className={cn(s.card, s.strip)} aria-label={label} style={items.length !== 4 ? ({ "--strip-cols": items.length } as CSSProperties) : undefined}>
      {items.map((item) => (
        <div key={item.label} className={s.stat}>
          <p className={s.sl}>{item.label}</p>
          <p className={s.sv}>{item.value}</p>
          {item.detail ? <p className={s.sd}>{item.detail}</p> : null}
        </div>
      ))}
    </section>
  );
}

/** Abas de filtro com contagem, sublinhadas; o traço desliza até a aba escolhida (estudo "Tab indicator"). */
export function FilterTabs<T extends string>({ value, onChange, items, label }: { value: T; onChange: (value: T) => void; items: Array<{ value: T; label: string; count?: number }>; label: string }) {
  const { listRef, barRef, barClassName } = useSlidingUnderline(value);
  return (
    <div ref={listRef} className={s.tabs} role="group" aria-label={label}>
      <span ref={barRef} className={barClassName} aria-hidden="true" />
      {items.map((item) => (
        <button key={item.value} type="button" className={s.tab} aria-pressed={value === item.value} onClick={() => onChange(item.value)}>
          {item.label}{typeof item.count === "number" ? <span className={s.tabCount}>{item.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

/** Rodapé da lista: "1 a 10 de N" e as páginas (anterior, até 5 números, próxima). */
export function ListFoot({ page, totalPages, total, pageSize, noun, onPage, label }: { page: number; totalPages: number; total: number; pageSize: number; noun: string; onPage: (page: number) => void; label: string }) {
  if (!total) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  const start = Math.max(1, Math.min(page - 2, totalPages - 4));
  const end = Math.min(totalPages, start + 4);
  const numbers: number[] = [];
  for (let n = start; n <= end; n += 1) numbers.push(n);
  return (
    <div className={s.foot}>
      <span>{from} a {to} de {total} {noun}</span>
      {totalPages > 1 ? (
        <nav className={s.pager} aria-label={label}>
          <button type="button" className={s.pg} disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Página anterior">‹</button>
          {numbers.map((n) => <button key={n} type="button" className={s.pg} aria-current={n === page ? "page" : undefined} aria-label={`Página ${n}`} onClick={() => onPage(n)}>{n}</button>)}
          <button type="button" className={s.pg} disabled={page >= totalPages} onClick={() => onPage(page + 1)} aria-label="Próxima página">›</button>
        </nav>
      ) : null}
    </div>
  );
}

export function SearchField({ value, onChange, placeholder, label }: { value: string; onChange: (value: string) => void; placeholder: string; label: string }) {
  return (
    <label className={s.search}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
      <input type="search" value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} aria-label={label} />
    </label>
  );
}

/** Ação do topo como link (servidor não usa as classes daqui; passa só href e rótulo). */
export function HeadLink({ href, label, primary = false }: { href: string; label: string; primary?: boolean }) {
  return <Link href={href} className={cn(s.pill, primary ? s.primary : s.quiet)}>{label}</Link>;
}

/** Atalhos discretos no fim da página (no lugar do bloco de "relacionados"): uma linha de links pequenos. */
export function QuietLinks({ links, label }: { links: Array<{ href: string; label: string }>; label: string }) {
  if (!links.length) return null;
  return (
    <nav className={s.quietLinks} aria-label={label}>
      {links.map((link) => <Link key={link.href} href={link.href}>{link.label}</Link>)}
    </nav>
  );
}
