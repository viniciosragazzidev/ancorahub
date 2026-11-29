"use client";

/**
 * Visão "Esperando resposta" de /leads (?view=esperando, 27/11/2026, plano "Ninguém fica sem resposta"): leads com
 * cliente esperando uma pessoa da equipe, de quem espera há mais tempo para quem espera há menos. Selo por degrau
 * (tempos da empresa) e "Redistribui em X" quando o vigia redistribui sozinho. Tocar na linha abre a gaveta do lead.
 * Diretor, gestor e supervisor têm o ⋯ com as ações do Esfriando (Assumir, Cobrar corretor, Redistribuir); o corretor
 * vê só os dele, sem o ⋯. Regras em `features/customer-waiting/waiting-list-rules.ts`.
 */
import { LiteMenu } from "@/components/lite/controls";
import { COOLING_ACTION_LABELS, canRunCoolingActions, coolingActionsFor, type CoolingActionId } from "@/features/leads/cooling-lead-actions-rules";
import type { ResponseGuardSettings } from "@/features/customer-waiting/response-guard-settings";
import {
  formatBusinessMinutes,
  redistributeHint,
  waitingStep,
  waitingStepLabel,
  waitingStepTone,
} from "@/features/customer-waiting/waiting-list-rules";
import type { LeadWorkspaceItem } from "@/features/leads/components/lead-workspace-types";

import a1 from "./leads-1a1.module.css";

const plural = (count: number) => (count === 1 ? "1 mensagem" : `${count} mensagens`);

export function LeadsLiteWaiting({ leads, settings, onOpen, actor, onAction }: {
  /** Já na ordem do servidor (quem espera há mais tempo primeiro), cada um com `waiting`. */
  leads: LeadWorkspaceItem[];
  settings: ResponseGuardSettings;
  onOpen: (lead: LeadWorkspaceItem) => void;
  actor?: { role: string; userId: string };
  onAction?: (lead: LeadWorkspaceItem, action: CoolingActionId, waitingMs: number) => void;
}) {
  const rows = leads.filter((lead) => lead.waiting);
  const canAct = Boolean(actor && onAction && canRunCoolingActions(actor.role));

  if (rows.length === 0) {
    return (
      <div className={`arc-venancor ${a1.gx}`} data-skin="diretor">
        <section className={`${a1.card} ${a1.empty}`} aria-label="Clientes esperando resposta">
          <p>Nenhum cliente esperando resposta agora.</p>
        </section>
      </div>
    );
  }

  const stepOf = (lead: LeadWorkspaceItem) => waitingStep(lead.waiting!.waitingMinutes, settings);
  const hintOf = (lead: LeadWorkspaceItem) => redistributeHint({ waitingMinutes: lead.waiting!.waitingMinutes, status: lead.status }, settings);
  const menuOf = (lead: LeadWorkspaceItem) => {
    if (!actor || !canAct) return null;
    const actions = coolingActionsFor(actor, lead);
    if (!actions.length) return null;
    return (
      <LiteMenu
        label={`Ações de ${lead.nome}`}
        items={actions.map((action) => ({
          id: action,
          label: COOLING_ACTION_LABELS[action],
          onSelect: () => onAction?.(lead, action, lead.waiting!.waitingMinutes * 60_000),
        }))}
      />
    );
  };

  return (
    <div className={`arc-venancor ${a1.gx}`} data-skin="diretor">
      <section className={`${a1.card} ${a1.tableCard} ${a1.tableOnly}`} aria-label="Clientes esperando resposta">
        <div className={a1.wide} role="table" aria-label="Clientes esperando resposta">
          <div className={`${a1.waitRow} ${a1.coolHead}`} data-actions={canAct ? "true" : "false"} role="row">
            <span role="columnheader">Lead</span>
            <span role="columnheader">Corretor</span>
            <span role="columnheader">Esperando há</span>
            <span role="columnheader">Sem resposta</span>
            <span role="columnheader">Última fala</span>
            <span role="columnheader">Situação</span>
            {canAct ? <span role="columnheader"><span className="sr-only">Ações</span></span> : null}
          </div>
          {rows.map((lead) => {
            const step = stepOf(lead);
            const hint = hintOf(lead);
            return (
              <div key={lead.id} role="row" className={a1.waitRow} data-actions={canAct ? "true" : "false"} onClick={() => onOpen(lead)} style={{ cursor: "pointer" }}>
                <span role="cell"><button type="button" className={a1.coolName} onClick={(event) => { event.stopPropagation(); onOpen(lead); }}>{lead.nome}</button></span>
                <span role="cell">{lead.corretorNome ?? "Sem corretor"}</span>
                <span role="cell" className={a1.num} title="Em horário comercial">{formatBusinessMinutes(lead.waiting!.waitingMinutes)}</span>
                <span role="cell" className={a1.num}>{plural(lead.waiting!.unansweredCount)}</span>
                <span role="cell" className={a1.waitQuote} title={lead.waiting!.customerQuote ?? undefined}>{lead.waiting!.customerQuote ?? "Mídia sem texto"}</span>
                <span role="cell" className={a1.waitStep}>
                  <span className={a1.badge} data-tone={waitingStepTone(step)}>{waitingStepLabel(step, settings)}</span>
                  {hint ? <span className={a1.waitHint}>{hint}</span> : null}
                </span>
                {canAct ? <span role="cell">{menuOf(lead)}</span> : null}
              </div>
            );
          })}
        </div>
      </section>
      <div className={`${a1.mCards} ${a1.cardsOnly}`} aria-label="Clientes esperando resposta">
        {rows.map((lead) => {
          const step = stepOf(lead);
          const hint = hintOf(lead);
          return (
            <article key={lead.id} className={`${a1.card} ${a1.mCard}`}>
              <div className={a1.mTop}>
                <button type="button" className={`${a1.coolName} ${a1.mName}`} onClick={() => onOpen(lead)}>{lead.nome}</button>
                <span className={a1.badge} data-tone={waitingStepTone(step)}>{waitingStepLabel(step, settings)}</span>
                {menuOf(lead)}
              </div>
              <p className={a1.mSub}>
                {lead.corretorNome ?? "Sem corretor"} · esperando há {formatBusinessMinutes(lead.waiting!.waitingMinutes)} · {plural(lead.waiting!.unansweredCount)}
              </p>
              {lead.waiting!.customerQuote ? <p className={a1.waitQuote}>{lead.waiting!.customerQuote}</p> : null}
              {hint ? <p className={a1.waitHint}>{hint}</p> : null}
            </article>
          );
        })}
      </div>
    </div>
  );
}
