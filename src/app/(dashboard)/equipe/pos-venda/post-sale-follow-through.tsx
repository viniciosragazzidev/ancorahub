"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { Switch } from "@/components/ui/switch";
import { getPostSaleFollowThroughAction, savePostSaleFollowThroughAction, type PostSaleFollowThroughView } from "@/features/post-sale-audit/actions";
import type { FollowThroughSettings } from "@/features/post-sale-audit/follow-through";
import { RowMessage, type RowFeedback } from "./post-sale-auto-rules";

const fmt = (value: number) => value.toLocaleString("pt-BR");
const when = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });

const TOGGLES: Array<{ key: keyof FollowThroughSettings; label: string; hint: string }> = [
  { key: "reminder", label: "Lembrete em 48 h", hint: "Um lembrete só, quando o cliente não responde à confirmação de contato ou de fechamento. No número oficial, só com o modelo de lembrete aprovado." },
  { key: "brokerTask", label: "Tarefa para o corretor", hint: "Sem resposta depois do lembrete, o corretor recebe uma tarefa na agenda para confirmar no lead: contato feito ou venda saiu." },
];

/**
 * Ninguém sem retorno (10/12/2026): lembrete, tarefa ao corretor e o vigia dos leads aceitos sem confirmação de
 * contato. Fica em Automações, ao lado da régua, para tudo do pós-venda estar num lugar só.
 */
export function PostSaleFollowThrough() {
  const [view, setView] = useState<PostSaleFollowThroughView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<RowFeedback>(null);
  const [busy, startTransition] = useTransition();

  function load() {
    setError(null);
    getPostSaleFollowThroughAction()
      .then((result) => { if (result.ok) setView(result.data); else setError(result.error); })
      .catch(() => setError("Não consegui ler o retorno dos leads agora."));
  }

  useEffect(load, []);

  function toggle(key: keyof FollowThroughSettings, value: boolean) {
    if (!view) return;
    const before = view.settings;
    const next = { ...before, [key]: value };
    setView({ ...view, settings: next });
    setFeedback(null);
    startTransition(async () => {
      const result = await savePostSaleFollowThroughAction(next);
      if (!result.ok) {
        setView((current) => current ? { ...current, settings: before } : current);
        setFeedback({ tone: "error", text: `Não salvou: ${result.error} Continua como estava.` });
        return;
      }
      setView(result.data);
      setFeedback({ tone: "ok", text: `${TOGGLES.find((item) => item.key === key)!.label} ${value ? "ligado" : "desligado"}.` });
    });
  }

  return (
    <section className="rounded-2xl border border-border" aria-labelledby="sem-retorno-titulo" aria-busy={busy}>
      <div className="px-4 py-3">
        <h3 id="sem-retorno-titulo" className="text-sm font-medium">Ninguém sem retorno</h3>
        <p className="mt-0.5 text-xs text-muted-foreground">O que acontece quando o cliente não responde à confirmação de contato (R1) ou de fechamento (C2), e quais leads ainda não receberam nenhuma.</p>
      </div>

      {error ? (
        <div className="border-t border-border px-4 py-3 text-xs" role="alert">
          <p className="text-[var(--danger)]">{error}</p>
          <button type="button" className="mt-2 inline-flex min-h-11 items-center rounded-full border border-border px-4 text-sm font-medium hover:bg-[var(--surface-muted)]" onClick={load}>Tentar de novo</button>
        </div>
      ) : view === null ? (
        <p className="border-t border-border px-4 py-3 text-xs text-muted-foreground" aria-busy="true">Lendo o retorno dos leads…</p>
      ) : (
        <>
          <ul className="border-t border-border">
            {TOGGLES.map((item) => (
              <li key={item.key} className="flex min-h-11 items-start gap-3 border-t border-border px-4 py-3 first:border-t-0">
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{item.label}</span>
                  <span className="block text-xs text-muted-foreground">{item.hint}</span>
                </span>
                <Switch checked={view.settings[item.key]} onCheckedChange={(value) => toggle(item.key, Boolean(value))} disabled={!view.canEdit || busy} aria-label={item.label} />
              </li>
            ))}
          </ul>
          <RowMessage feedback={feedback} />

          <div className="grid gap-2 border-t border-border px-4 py-3">
            <p className="text-sm">
              <span className="font-medium tabular-nums">{fmt(view.missingContact)}</span>{" "}
              {view.missingContact === 1 ? "lead aceito há mais de 36 h está" : "leads aceitos há mais de 36 h estão"} sem confirmação de contato (últimos 7 dias).
            </p>
            {view.missingContact > 0 && !view.contactRuleEnabled ? <p className="text-xs text-[var(--warning)]">A confirmação de contato (R1) está desligada. Ligue na régua abaixo para esses leads receberem.</p> : null}
            {view.missingContact > 0 && view.contactRuleEnabled ? <p className="text-xs text-muted-foreground">Com a R1 ligada, esses leads estão esperando a proteção contra excesso de mensagens ou o número de origem não pode enviar. O motivo de cada um aparece na prévia da R1.</p> : null}
            {view.examples.length ? (
              <ul className="grid gap-1">
                {view.examples.map((lead) => (
                  <li key={lead.leadId} className="text-xs">
                    <Link className="inline-flex min-h-11 items-center gap-1 text-[var(--text-secondary)] hover:text-foreground sm:min-h-0" href={`/leads/${lead.leadId}`}>
                      <span className="font-medium text-foreground">{lead.name}</span>
                      <span>· {lead.brokerName ?? "sem corretor"} · aceito em <span className="tabular-nums">{when(lead.assignedAt)}</span></span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : null}
            <p className="text-sm">
              <span className="font-medium tabular-nums">{fmt(view.overdueTasks)}</span>{" "}
              {view.overdueTasks === 1 ? "tarefa de confirmação vencida" : "tarefas de confirmação vencidas"} há mais de 1 dia.
            </p>
            {!view.closingRuleEnabled ? <p className="text-xs text-muted-foreground">A confirmação de fechamento (C2) está desligada.</p> : null}
          </div>
          {!view.canEdit ? <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">Só a direção pode alterar o lembrete e a tarefa.</p> : null}
        </>
      )}
    </section>
  );
}
