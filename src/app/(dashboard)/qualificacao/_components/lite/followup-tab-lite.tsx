"use client";

/**
 * "Follow-up" (Crescimento · Configurar IA, 29/11/2026): cópia 1:1 do artifact
 * https://claude.ai/artifact/5672ATuAL4L13uK6Q6Jkhn#artboard-Followup. As regras numa tabela com ⋯ por linha (remover
 * pede confirmação) e a regra nova numa gaveta ("Nova regra" no topo da página). A regra nasce desligada, como hoje.
 */
import { useCallback, useState, type FormEvent } from "react";
import Link from "next/link";

import { PlConfirm, PlSegmented, PlSheet } from "@/app/(dashboard)/leads/distribuicao/plantao/_components/plantoes-1a1-kit";
import { cm } from "@/features/comercial-lite/comercial-kit";
import { followUpInertBadge } from "@/features/ai-qualification/followup-execution";
import { cn } from "@/lib/utils";

import type { QualificationHubProps } from "../qualification-hub-types";
import { Card, cf, MoreMenu } from "../configurar/configurar-kit";
import { ActionNote, BusyLabel, type ActionStatus } from "./action-status-lite";

type Rule = QualificationHubProps["followUpRules"][number];
export type FollowUpDraft = { name: string; trigger: string; delay: number; messageMode: "fixed" | "template" | "ai_generated"; messageText: string };

const TRIGGERS = [
  { value: "qualification_abandoned", label: "Lead abandonou a qualificação" },
  { value: "no_first_response", label: "Sem resposta à 1ª mensagem" },
  { value: "waiting_broker", label: "Aguardando corretor no plantão" },
  { value: "quote_without_response", label: "Cotação enviada sem retorno" },
];
const MODES: Array<{ value: FollowUpDraft["messageMode"]; label: string }> = [
  { value: "fixed", label: "Fixa" },
  { value: "template", label: "Template" },
  { value: "ai_generated", label: "IA" },
];
const TRIGGER_LABEL = new Map([...TRIGGERS.map((item) => [item.value, item.label] as const), ["cold_lead_reactivation", "Reativação de lead frio"] as const]);
const MODE_LABEL: Record<string, string> = { fixed: "Mensagem fixa", template: "Template oficial", ai_generated: "Gerada por IA" };
const COLUMNS = "minmax(0, 1.4fr) minmax(0, 1fr) 140px 160px 44px";

function delayText(minutes: number) {
  return `depois de ${minutes.toLocaleString("pt-BR")} min`;
}

export function FollowUpTabLite({ rules, draft, onDraft, onSubmit, onDelete, ruleStatus, rulesStatus, sheetOpen, onSheetOpen }: {
  rules: Rule[];
  draft: FollowUpDraft;
  onDraft: (patch: Partial<FollowUpDraft>) => void;
  onSubmit: (event: FormEvent) => void;
  onDelete: (id: string) => void;
  ruleStatus?: ActionStatus;
  rulesStatus?: ActionStatus;
  sheetOpen: boolean;
  onSheetOpen: (open: boolean) => void;
}) {
  const adding = ruleStatus?.state === "busy";
  const removingBusy = rulesStatus?.state === "busy";
  const [removing, setRemoving] = useState<Rule | null>(null);
  const cancel = useCallback(() => setRemoving(null), []);
  const anyInert = rules.some((rule) => followUpInertBadge(rule));
  const menu = (rule: Rule) => <MoreMenu ghost label={`Ações de ${rule.name}`} items={[{ label: "Remover", danger: true, disabled: removingBusy, onSelect: () => setRemoving(rule) }]} />;

  return (
    <>
      {anyInert ? (
        <p className={cf.note}>
          Estas regras ainda não enviam nada sozinhas. Quem traz de volta quem parou de responder é a <Link href="/qualificacao/recuperacao" className={cf.inlineLink}>Recuperação</Link>.
        </p>
      ) : null}

      <Card
        id="followup-rules-title"
        title="Regras cadastradas"
        description="Respeitam o opt-out e a janela comercial."
        aside={removingBusy ? <p className={cf.status} role="status">Removendo…</p> : <ActionNote status={rulesStatus ?? (ruleStatus?.state === "done" ? ruleStatus : undefined)} />}
      >
        {rules.length ? (
          <>
            <div className={cm.desktopOnly}>
              <div className={cn(cm.row, cm.th, cf.thMuted)} style={{ gridTemplateColumns: COLUMNS }}>
                <span>Regra</span><span>Gatilho</span><span>Mensagem</span><span>Quando</span><span />
              </div>
              {rules.map((rule) => {
                const inert = followUpInertBadge(rule);
                return (
                  <div key={rule.id} className={cn(cm.row, cf.static)} style={{ gridTemplateColumns: COLUMNS }}>
                    <span>
                      <span className={cm.t1}>{rule.name}{inert ? <span className={cn(cm.badge, cm.bWarn, cf.inlineBadge)}>{inert}</span> : null}</span>
                      <span className={cm.sub}>até {rule.maxAttempts} tentativas · {rule.allowedStartTime} às {rule.allowedEndTime}</span>
                    </span>
                    <span className={cm.muted}>{TRIGGER_LABEL.get(rule.trigger) ?? rule.trigger}</span>
                    <span className={cm.muted}>{MODE_LABEL[rule.messageMode] ?? rule.messageMode}</span>
                    <span className={cn(cm.muted, cm.num)}>{delayText(rule.delayMinutes)}</span>
                    {menu(rule)}
                  </div>
                );
              })}
            </div>
            <div className={cm.mobileOnly}>
              {rules.map((rule) => {
                const inert = followUpInertBadge(rule);
                return (
                  <div key={rule.id} className={cm.mRow} style={{ cursor: "default" }}>
                    <div className={cm.mBody}>
                      <span className={cm.t1}>{rule.name}</span>
                      <span className={cm.sub}>{TRIGGER_LABEL.get(rule.trigger) ?? rule.trigger} · {delayText(rule.delayMinutes)}</span>
                      {inert ? <span className={cn(cm.badge, cm.bWarn)} style={{ marginTop: 6 }}>{inert}</span> : null}
                    </div>
                    {menu(rule)}
                  </div>
                );
              })}
            </div>
            <div className={cf.foot}><span>{rules.length.toLocaleString("pt-BR")} {rules.length === 1 ? "regra" : "regras"}</span><span>Remover fica no menu de cada regra</span></div>
          </>
        ) : (
          <div className={cm.empty}>
            <p className={cm.emptyTitle}>Nenhuma regra ainda</p>
            <p className={cm.emptyText}>Crie a primeira em Nova regra.</p>
            <button type="button" className={cn(cm.pill, cm.quiet)} onClick={() => onSheetOpen(true)}>Nova regra</button>
          </div>
        )}
      </Card>

      <PlSheet
        open={sheetOpen}
        onOpenChange={onSheetOpen}
        title="Nova regra de follow-up"
        description="Mensagem de retorno por inatividade ou abandono. A regra nasce com o envio automático desligado."
        footer={(
          <>
            <button type="submit" form="followup-new-rule" className={cn(cm.pill, cm.primary)} style={{ flex: 1 }} disabled={adding} aria-busy={adding || undefined}>
              <BusyLabel busy={adding} label="Adicionando…">Adicionar regra</BusyLabel>
            </button>
            <button type="button" className={cn(cm.pill, cm.quiet)} onClick={() => onSheetOpen(false)}>Cancelar</button>
          </>
        )}
      >
        <form id="followup-new-rule" onSubmit={onSubmit} className={cf.blk}>
          <h3 className={cf.blkTitle}>Quando</h3>
          <label className={cf.field}>
            <span className={cf.label}>Nome da regra</span>
            <input className={cf.input} value={draft.name} placeholder="Ex.: lead abandonou a qualificação" onChange={(event) => onDraft({ name: event.target.value })} />
          </label>
          <label className={cf.field}>
            <span className={cf.label}>Gatilho</span>
            <select className={cf.select} value={draft.trigger} onChange={(event) => onDraft({ trigger: event.target.value })}>
              {TRIGGERS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </label>
          <label className={cf.field}>
            <span className={cf.label}>Esperar antes de enviar</span>
            <span className={cf.suffix}>
              <input className={cf.input} type="number" min={1} value={draft.delay} onChange={(event) => onDraft({ delay: Number(event.target.value) })} />
              <span>min</span>
            </span>
          </label>
        </form>
        <div className={cf.blk}>
          <h3 className={cf.blkTitle}>Mensagem</h3>
          <PlSegmented label="Tipo de mensagem" value={draft.messageMode} options={MODES} onChange={(value) => onDraft({ messageMode: value })} />
          <label className={cf.field}>
            <span className={cf.label}>Texto</span>
            <textarea className={cf.textarea} style={{ minHeight: 96 }} value={draft.messageText} onChange={(event) => onDraft({ messageText: event.target.value })} />
          </label>
          {draft.messageMode === "ai_generated" ? (
            <p className={cn(cf.note, cf.noteWarn)}>Esta regra chama a IA a cada envio (custo estimado de R$ 0,02). <button type="button" className={cf.linkBtn} onClick={() => onDraft({ messageMode: "fixed" })}>Usar mensagem fixa</button></p>
          ) : (
            <span className={cf.hint}>Mensagem fixa é a mais econômica. Gerada por IA custa cerca de R$ 0,02 por envio.</span>
          )}
          {ruleStatus?.state === "error" ? <ActionNote status={ruleStatus} /> : null}
        </div>
      </PlSheet>

      <PlConfirm
        open={Boolean(removing)}
        onOpenChange={(open) => { if (!open) cancel(); }}
        title="Remover esta regra?"
        description={removing ? `"${removing.name}" deixa de existir.` : ""}
        confirmLabel="Remover regra"
        danger
        hold
        onConfirm={() => {
          const target = removing;
          setRemoving(null);
          if (target) onDelete(target.id);
        }}
      />
    </>
  );
}
