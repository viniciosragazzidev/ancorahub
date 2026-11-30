"use client";

/**
 * Peças de escolha da Central de relacionamento no Lite, usadas pela Jornada da equipe (journey-lite.tsx).
 * As Mensagens passaram para o estilo vivo em 30/11/2026 (messages-vivo.tsx).
 */
import form from "@/components/lite/page/lite-form.module.css";

import styles from "./relationship-lite.module.css";

/** Escolha única em pílulas de 44px (radiogroup), como o seletor da tela de hoje. */
export function LiteChoices<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { id: T; label: string; count?: number }[]; onChange: (next: T) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className={styles.choices}>
      {options.map((option) => (
        <button key={option.id} type="button" role="radio" aria-checked={value === option.id} className={styles.choice} onClick={() => onChange(option.id)}>
          {option.label}
          {option.count !== undefined ? <span className={styles.choiceCount}>{option.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

/** Lista de marcar (corretores, unidades, tipos de plantão): linhas de 44px dentro de uma caixa que rola. */
export function LiteCheckList({ label, items, selected, onToggle, empty }: { label: string; items: { id: string; label: string; detail?: string | null }[]; selected: Set<string>; onToggle: (id: string) => void; empty: string }) {
  if (!items.length) return <p className={styles.hint}>{empty}</p>;
  return (
    <ul className={form.checks} aria-label={label}>
      {items.map((item) => (
        <li key={item.id}>
          <label className={form.check}>
            <input type="checkbox" checked={selected.has(item.id)} onChange={() => onToggle(item.id)} />
            <span className={styles.recipientName}>{item.label}</span>
            {item.detail ? <span className={styles.recipientState}>{item.detail}</span> : null}
          </label>
        </li>
      ))}
    </ul>
  );
}
