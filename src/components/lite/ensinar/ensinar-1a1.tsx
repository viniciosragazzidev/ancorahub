"use client";

/**
 * Peças das telas de "ensinar a IA" (Crescimento, 29/11/2026), 1:1 com o artifact "Crescimento: ensinar a IA"
 * (https://claude.ai/artifact/9pw91oyCcjn9V48jtktM8f): faixa de números, segmentado com contagem, tabela no padrão de
 * /equipe (no celular vira lista), paginação "1 a 6 de 18" com páginas numeradas e busca em pílula.
 */
import { useState, type KeyboardEvent, type ReactNode } from "react";
import { Search } from "@/components/icons";

import e from "./ensinar-1a1.module.css";
import g from "./gaveta-1a1.module.css";

export { e as ensinar };
/** Classe para o `SheetContent` das gavetas que usam o Sheet compartilhado: fica igual à gaveta do lead. */
export const ensinarGaveta = g.gaveta;
export const ensinarGavetaWide = `${g.gaveta} ${g.wide}`;

export type EnsinarCell = { label: string; value: ReactNode; hint?: ReactNode };

export function EnsinarStrip({ cells, label = "Resumo" }: { cells: EnsinarCell[]; label?: string }) {
  return (
    <section className={e.strip} data-cells={cells.length === 3 ? "3" : undefined} aria-label={label}>
      {cells.map((cell) => (
        <div key={cell.label} className={e.cell}>
          <span className={e.cellLabel}>{cell.label}</span>
          <b className={e.cellValue}>{cell.value}</b>
          {cell.hint ? <small className={e.cellHint}>{cell.hint}</small> : null}
        </div>
      ))}
    </section>
  );
}

export type EnsinarSegOption<T extends string> = { id: T; label: string; short?: string; count?: number };

export function EnsinarSeg<T extends string>({ label, options, value, onChange }: { label: string; options: EnsinarSegOption<T>[]; value: T; onChange: (value: T) => void }) {
  return (
    <div className={e.seg} role="group" aria-label={label}>
      {options.map((option) => (
        <button key={option.id} type="button" className={e.segButton} aria-pressed={value === option.id} onClick={() => onChange(option.id)}>
          {option.short ? (
            <>
              <span className={e.segLong}>{option.label}</span>
              <span className={e.segShort}>{option.short}</span>
            </>
          ) : option.label}
          {typeof option.count === "number" ? <em className={e.segCount}>{option.count.toLocaleString("pt-BR")}</em> : null}
        </button>
      ))}
    </div>
  );
}

export function EnsinarSearch({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className={e.search}>
      <Search aria-hidden="true" size={18} />
      <input className={e.searchInput} value={value} onChange={(event) => onChange(event.target.value)} placeholder={label} aria-label={label} />
    </label>
  );
}

export type EnsinarColumn<T> = { id: string; label: string; render: (row: T) => ReactNode; numeric?: boolean; nowrap?: boolean; width?: number | string; srOnlyLabel?: boolean };

function openOnKey(event: KeyboardEvent, open: () => void) {
  if (event.target !== event.currentTarget) return;
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    open();
  }
}

/** Tabela clicável (abre a gaveta) e, no celular, a mesma lista em linhas com título, linha de apoio e selo. */
export function EnsinarTable<T>({ caption, columns, rows, rowKey, onOpen, mobile, empty, openLabel }: {
  caption: string;
  columns: EnsinarColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  onOpen?: (row: T) => void;
  mobile: (row: T) => { title: ReactNode; sub?: ReactNode; end?: ReactNode };
  empty: { title: string; text?: string };
  /** Nome acessível da linha ("Abrir situação X"). */
  openLabel?: (row: T) => string;
}) {
  if (!rows.length) {
    return (
      <div className={e.empty}>
        <p className={e.emptyTitle}>{empty.title}</p>
        {empty.text ? <p className={e.emptyText}>{empty.text}</p> : null}
      </div>
    );
  }
  return (
    <>
      <div className={e.tableWrap}>
        <table className={e.table}>
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column.id} scope="col" className={`${e.th} ${column.numeric ? e.num : ""}`} style={column.width ? { width: column.width } : undefined}>
                  {column.srOnlyLabel ? <span className="sr-only">{column.label}</span> : column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={rowKey(row)}
                className={onOpen ? e.row : undefined}
                tabIndex={onOpen ? 0 : undefined}
                aria-label={onOpen && openLabel ? openLabel(row) : undefined}
                onClick={onOpen ? () => onOpen(row) : undefined}
                onKeyDown={onOpen ? (event) => openOnKey(event, () => onOpen(row)) : undefined}
              >
                {columns.map((column) => (
                  <td key={column.id} className={`${e.td} ${column.numeric ? e.num : ""} ${column.nowrap ? e.nowrap : ""}`}>{column.render(row)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className={e.list} aria-label={caption}>
        {rows.map((row) => {
          const item = mobile(row);
          return (
            <li
              key={rowKey(row)}
              className={e.listItem}
              tabIndex={onOpen ? 0 : undefined}
              aria-label={onOpen && openLabel ? openLabel(row) : undefined}
              onClick={onOpen ? () => onOpen(row) : undefined}
              onKeyDown={onOpen ? (event) => openOnKey(event, () => onOpen(row)) : undefined}
            >
              <span className={e.listText}>
                <span className={e.t}>{item.title}</span>
                {item.sub ? <span className={e.s}>{item.sub}</span> : null}
              </span>
              {item.end}
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** Páginas no cliente (lista já carregada inteira): fatia e props do rodapé. */
export function useEnsinarPages<T>(rows: T[], pageSize = 15) {
  const [page, setPage] = useState(1);
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const current = Math.min(page, totalPages);
  return {
    pageRows: rows.slice((current - 1) * pageSize, current * pageSize),
    pager: { page: current, totalPages, total: rows.length, pageSize, onPage: setPage },
    reset: () => setPage(1),
  };
}

/** Rodapé "1 a 6 de 18" com até 5 páginas numeradas. Some quando tudo cabe numa página. */
export function EnsinarPager({ page, totalPages, total, pageSize, onPage, label }: { page: number; totalPages: number; total: number; pageSize: number; onPage: (page: number) => void; label: string }) {
  if (totalPages <= 1) return null;
  const start = (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, total);
  const first = Math.max(1, Math.min(page - 2, totalPages - 4));
  const pages = Array.from({ length: Math.min(5, totalPages) }, (_, index) => first + index);
  const fmt = (value: number) => value.toLocaleString("pt-BR");
  return (
    <nav className={e.foot} aria-label={label}>
      <span aria-live="polite">{fmt(start)} a {fmt(end)} de {fmt(total)}</span>
      <div className={e.pager}>
        {pages.map((number) => (
          <button key={number} type="button" className={e.pagerButton} aria-current={number === page ? "page" : undefined} aria-label={`Página ${number}`} onClick={() => onPage(number)}>
            {number}
          </button>
        ))}
      </div>
    </nav>
  );
}

export function EnsinarBadge({ tone, children }: { tone?: "ok" | "info" | "warn" | "bad"; children: ReactNode }) {
  return <span className={e.badge} data-tone={tone}>{children}</span>;
}

export function EnsinarPlus() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
  );
}

export function EnsinarChevron() {
  return (
    <svg className={e.chev} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
  );
}
