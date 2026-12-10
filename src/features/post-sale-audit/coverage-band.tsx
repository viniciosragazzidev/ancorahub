"use client";

import Link from "next/link";
import { useState } from "react";
import { ChevronDown } from "@/components/icons";
import { cn } from "@/lib/utils";
import { COVERAGE_STATE_LABELS, coveragePercent, type PostSaleCoverage } from "./coverage";

const fmt = (value: number) => value.toLocaleString("pt-BR");
const when = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });

/**
 * Faixa "Cobertura" (10/12/2026): dos leads distribuídos no período, quantos receberam a confirmação de contato ou de
 * fechamento, quantos responderam e quais ainda estão sem pós-contato. Mesma faixa em Equipe > Pós-venda (empresa)
 * e na aba Pós-venda do corretor (só dele).
 */
export function PostSaleCoverageBand({ coverage, periodText, showBroker }: {
  coverage: (PostSaleCoverage & { truncated?: boolean }) | null;
  periodText: string;
  /** Lista mostra o corretor de cada lead (tela da empresa). */
  showBroker: boolean;
}) {
  const [open, setOpen] = useState(false);
  if (!coverage) return null;
  const pending = coverage.missing + coverage.skipped;
  const numbers: Array<{ label: string; value: number; tone?: "danger" | "warning" }> = [
    { label: "Responderam", value: coverage.answered },
    { label: "Aguardando resposta", value: coverage.awaitingReply },
    { label: "Não responderam", value: coverage.noReply },
    { label: "Ainda no prazo", value: coverage.waiting },
    { label: "Não saiu", value: coverage.skipped, tone: coverage.skipped ? "warning" : undefined },
    { label: "Sem confirmação", value: coverage.missing, tone: coverage.missing ? "danger" : undefined },
  ];
  return (
    <section className="rounded-2xl border border-border" aria-labelledby="cobertura-titulo">
      <div className="px-4 py-3">
        <h3 id="cobertura-titulo" className="text-sm font-medium">Cobertura</h3>
        {coverage.distributed === 0 ? (
          <p className="mt-0.5 text-xs text-muted-foreground">Nenhum lead distribuído {periodText}.</p>
        ) : (
          <p className="mt-0.5 text-sm">
            <span className="font-medium tabular-nums">{fmt(coverage.reached)}</span> de <span className="tabular-nums">{fmt(coverage.distributed)}</span> leads distribuídos {periodText} receberam a confirmação de contato ou de fechamento (<span className="tabular-nums">{coveragePercent(coverage.reached, coverage.distributed)}%</span>).
            {coverage.closedBefore ? <span className="text-xs text-muted-foreground"> <span className="tabular-nums">{fmt(coverage.closedBefore)}</span> foram vendidos ou perdidos antes.</span> : null}
          </p>
        )}
      </div>
      {coverage.distributed > 0 ? (
        <>
          <dl className="grid grid-cols-2 gap-px border-t border-border bg-[var(--border)] sm:grid-cols-3 lg:grid-cols-6">
            {numbers.map((item) => (
              <div key={item.label} className="bg-[var(--surface)] px-4 py-2">
                <dt className="text-xs text-muted-foreground">{item.label}</dt>
                <dd className={cn("text-lg font-medium tabular-nums", item.tone === "danger" && "text-[var(--danger)]", item.tone === "warning" && "text-[var(--warning)]")}>{fmt(item.value)}</dd>
              </div>
            ))}
          </dl>
          {coverage.skippedReasons.length ? (
            <p className="border-t border-border px-4 py-2 text-xs text-[var(--text-secondary)]">
              Não saiu: {coverage.skippedReasons.slice(0, 4).map((item) => `${item.reason} (${fmt(item.count)})`).join(" · ")}
            </p>
          ) : null}
          {pending > 0 ? (
            <div className="border-t border-border">
              <button type="button" className="flex min-h-11 w-full items-center gap-2 px-4 text-left text-sm hover:bg-[var(--surface-muted)]" aria-expanded={open} aria-controls="cobertura-pendentes" onClick={() => setOpen(!open)}>
                <span className="flex-1">Ver {pending === 1 ? "o lead" : `os ${fmt(Math.min(pending, coverage.pending.length))} leads`} sem pós-contato</span>
                <ChevronDown aria-hidden="true" size={16} className={cn("shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
              </button>
              {open ? (
                <ul id="cobertura-pendentes" className="grid gap-1 px-4 pb-3">
                  {coverage.pending.map((lead) => (
                    <li key={lead.leadId}>
                      <Link href={`/leads/${lead.leadId}`} className="flex min-h-11 flex-wrap items-center gap-x-2 rounded-2xl px-3 py-1 text-xs hover:bg-[var(--surface-muted)]">
                        <span className="text-sm font-medium">{lead.name}</span>
                        <span className="text-muted-foreground">
                          {showBroker ? `${lead.brokerName ?? "sem corretor"} · ` : ""}aceito em <span className="tabular-nums">{when(lead.assignedAt)}</span> · {lead.state === "skipped" ? `não saiu: ${lead.reason}` : COVERAGE_STATE_LABELS[lead.state].toLowerCase()}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
          {coverage.truncated ? <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">Período grande: a conta considera os 3.000 primeiros leads distribuídos.</p> : null}
        </>
      ) : null}
    </section>
  );
}
