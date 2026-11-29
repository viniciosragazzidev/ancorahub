"use client";

/**
 * "Prompt e comportamento" (Crescimento · Configurar IA, 29/11/2026): cópia 1:1 do artifact
 * https://claude.ai/artifact/5672ATuAL4L13uK6Q6Jkhn#artboard-Main. Números do dia numa faixa, os cartões Operação e
 * Identidade lado a lado e Conhecimento e diretrizes embaixo. Os campos são controlados pelo hub (o mesmo salvar do topo).
 */
import type { QualificationStatsSummary } from "@/features/ai-qualification/stats-service";
import { cn } from "@/lib/utils";

import { Card, cf, Strip, Toggle } from "../configurar/configurar-kit";
import { ActionNote, type ActionStatus } from "./action-status-lite";

const PAUSE_OPTIONS = [
  { value: "handoff_active", label: "Transferir ativas para corretores (recomendado)" },
  { value: "finish_active", label: "Concluir conversas já iniciadas" },
  { value: "pause_immediately", label: "Pausar imediatamente todas as conversas" },
];

export type OverviewFields = {
  enabled: boolean;
  pauseMode: string;
  timeoutMinutes: number;
  assistantName: string;
  initialMessage: string;
  businessContext: string;
  customInstructions: string;
};

const BRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const COUNT = new Intl.NumberFormat("pt-BR");

/** Valores no formato brasileiro (20/11): "R$ 6.057,70" e "8.921", nunca "R$ 6057.70". */
export function brl(value: number) {
  return BRL.format(value);
}

export function n(value: number) {
  return COUNT.format(value);
}

export function OverviewTabLite({ stats, fields, onChange, onToggleEnabled, enabledStatus }: {
  stats: QualificationStatsSummary;
  fields: OverviewFields;
  onChange: (patch: Partial<OverviewFields>) => void;
  onToggleEnabled: (value: boolean) => void;
  enabledStatus?: ActionStatus;
}) {
  const numbers = [
    { label: "Leads atendidos", value: n(stats.operation.startedToday), detail: `${n(stats.operation.active)} ativos · ${n(stats.operation.transferredToHuman)} passados a humano` },
    { label: "Qualificados", value: n(stats.qualification.totalQualified), detail: `${n(stats.qualification.hotLeads)} quentes · ${stats.qualification.completionRatePct}% de conclusão` },
    { label: "Fila de espera", value: n(stats.distribution.waitingQueue), detail: "aguardando corretor" },
    { label: "Custo de operação", value: brl(stats.costs.aiCostBrl + stats.costs.whatsappCostBrl), detail: `${brl(stats.costs.avgCostPerSessionBrl)} por atendimento` },
    { phoneHidden: true, label: "Follow-ups (30 dias)", value: n(stats.followup.sent), detail: `${n(stats.followup.responded)} responderam · ${n(stats.followup.conversionsPostFollowup)} recuperados` },
  ];
  const busy = enabledStatus?.state === "busy";
  return (
    <>
      <Strip label="Números de hoje" columns={numbers.length} items={numbers} />

      <div className={cf.cols}>
        <Card id="ai-operation-title" title="Operação" description="O robô responde os novos atendimentos pelo WhatsApp.">
          <div className={cf.cb}>
            <div className={cf.swrow}>
              <div>
                <div id="ai-status-title" className={cf.swt}>IA de qualificação ligada</div>
                <div className={cf.swd}>{fields.enabled ? "Desligada, as mensagens vão direto para a fila humana." : "Automação pausada. As mensagens vão direto para a fila humana."}</div>
                <ActionNote status={enabledStatus} />
              </div>
              <Toggle checked={fields.enabled} onChange={onToggleEnabled} labelledBy="ai-status-title" busy={busy} />
            </div>
            <label className={cf.field}>
              <span className={cf.label}>Ao pausar</span>
              <select className={cf.select} value={fields.pauseMode} onChange={(event) => onChange({ pauseMode: event.target.value })}>
                {PAUSE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
            <label className={cf.field}>
              <span className={cf.label}>Tempo limite sem resposta</span>
              <span className={cf.suffix}>
                <input className={cf.input} type="number" min={5} max={120} value={fields.timeoutMinutes} placeholder="20" onChange={(event) => onChange({ timeoutMinutes: Number(event.target.value) })} />
                <span>min</span>
              </span>
              <span className={cf.hint}>Depois de {fields.timeoutMinutes} minutos sem resposta, a qualificação termina, o lead fica frio e vai para a fila dos corretores.</span>
            </label>
          </div>
        </Card>

        <Card id="ai-identity-title" title="Identidade" description="Como a IA se apresenta para o lead.">
          <div className={cf.cb}>
            <label className={cf.field}>
              <span className={cf.label}>Nome de exibição</span>
              <input className={cf.input} value={fields.assistantName} placeholder="Ex.: Ana, da Âncora Saúde" onChange={(event) => onChange({ assistantName: event.target.value })} />
            </label>
            <label className={cf.field}>
              <span className={cf.label}>Mensagem inicial</span>
              <textarea className={cf.textarea} rows={3} value={fields.initialMessage} onChange={(event) => onChange({ initialMessage: event.target.value })} />
            </label>
          </div>
        </Card>
      </div>

      <Card id="ai-context-title" title="Conhecimento e diretrizes" description="O que a IA sabe da empresa e como ela deve conversar. Vale depois de salvar.">
        <div className={cf.cb}>
          <div className={cf.g2}>
            <label className={cf.field}>
              <span className={cf.label}>Base de conhecimento</span>
              <textarea className={cn(cf.textarea, cf.textareaTall)} rows={6} value={fields.businessContext} placeholder="Ex.: corretora especialista em planos individuais, familiares e PME..." onChange={(event) => onChange({ businessContext: event.target.value })} />
              <span className={cf.hint}>A IA usa estas informações para tirar dúvidas do cliente.</span>
            </label>
            <label className={cf.field}>
              <span className={cf.label}>Diretrizes e tom de voz</span>
              <textarea className={cn(cf.textarea, cf.textareaTall)} rows={6} value={fields.customInstructions} placeholder="Ex.: seja cordial, empático e objetivo. Nunca peça documentos sensíveis no chat..." onChange={(event) => onChange({ customInstructions: event.target.value })} />
              <span className={cf.hint}>Regras de conduta, tom e limites que a IA respeita.</span>
            </label>
          </div>
        </div>
      </Card>
    </>
  );
}
