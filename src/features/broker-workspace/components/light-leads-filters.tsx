"use client";

/**
 * Filtros da Minha carteira do corretor (01/12/2026): um botão "Filtros" ao lado da busca abre um painel (popover no
 * computador, BottomSheet no celular) com um grupo de chips por filtro. Cada grupo é de escolha única e vale na hora;
 * tocar no chip ativo tira o filtro. Os filtros ativos aparecem embaixo da busca como chips removíveis.
 */
import { useEffect, useId, useRef, useState } from "react";
import { SlidersHorizontal } from "@/components/icons";

import { BottomSheet } from "@/components/arc/bottom-sheet/bottom-sheet";
import { LiteFilterChips, useLitePhone } from "@/components/lite/controls";

import styles from "./light-leads-filters.module.css";

export type LeadFilterGroup = {
  id: string;
  label: string;
  value: string;
  options: { value: string; label: string; count?: number }[];
  onChange: (value: string) => void;
};

export function LeadFiltersButton({ groups, onClear }: { groups: LeadFilterGroup[]; onClear: () => void }) {
  const [open, setOpen] = useState(false);
  const phone = useLitePhone();
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const visibleGroups = groups.filter((group) => group.options.length > 0);
  const activeCount = visibleGroups.filter((group) => group.value).length;

  // Popover do computador: Esc e clique fora fecham; o foco volta ao botão.
  useEffect(() => {
    if (!open || phone) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    };
    const onPointer = (event: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open, phone]);

  const body = (
    <div className={styles.body}>
      {visibleGroups.map((group) => (
        <section key={group.id} className={styles.group} aria-labelledby={`${titleId}-${group.id}`}>
          <h3 id={`${titleId}-${group.id}`} className={styles.groupTitle}>{group.label}</h3>
          <LiteFilterChips
            label={group.label}
            chips={group.options.map((option) => ({ id: option.value, label: option.label, count: option.count }))}
            active={group.value ? [group.value] : []}
            onToggle={(id) => group.onChange(group.value === id ? "" : id)}
          />
        </section>
      ))}
      {activeCount > 0 ? (
        <button type="button" className={styles.clear} onClick={onClear}>Limpar filtros</button>
      ) : null}
    </div>
  );

  return (
    <div ref={wrapRef} className={styles.wrap}>
      <button
        ref={triggerRef}
        type="button"
        className={styles.trigger}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={activeCount > 0 ? `Filtros, ${activeCount} ${activeCount === 1 ? "ativo" : "ativos"}` : "Filtros"}
        onClick={() => setOpen(!open)}
      >
        <SlidersHorizontal aria-hidden="true" />
        <span className={styles.triggerLabel}>Filtros</span>
        {activeCount > 0 ? <span className={styles.count} aria-hidden="true">{activeCount}</span> : null}
      </button>
      {open && !phone ? (
        <div role="dialog" aria-labelledby={titleId} className={styles.panel}>
          <h2 id={titleId} className={styles.title}>Filtros</h2>
          {body}
        </div>
      ) : null}
      {phone ? (
        <BottomSheet open={open} onOpenChange={setOpen} title="Filtros" description="Valem na hora para a sua carteira" closeLabel="Fechar" detents={[0.92]} className="arc-venancor">
          <div className={styles.sheetBody}>{body}</div>
        </BottomSheet>
      ) : null}
    </div>
  );
}

/** Filtros ativos embaixo da busca: "Etapa: Cotação enviada" com X para tirar. */
export function LeadActiveFilters({ groups }: { groups: LeadFilterGroup[] }) {
  const chips = groups.flatMap((group) => {
    if (!group.value) return [];
    const option = group.options.find((item) => item.value === group.value);
    return option ? [{ id: group.id, label: group.label, value: option.label }] : [];
  });
  if (!chips.length) return null;
  return (
    <LiteFilterChips
      label="Filtros ativos"
      chips={chips}
      onRemove={(id) => groups.find((group) => group.id === id)?.onChange("")}
      scroll
    />
  );
}
