"use client";

/**
 * Capacidades do agente (Permissões, 29/11/2026): cópia 1:1 do artifact ("Permissões" e "Gaveta da capacidade").
 * Lista com abas Coleta de fatos e Ações; clique na linha abre a gaveta com detalhes e edição. O comportamento é o
 * mesmo do painel antigo (AgentTriggersPanel): a lista vem do registro em código e as mudanças valem nesta tela.
 */
import { useState } from "react";

import { PlSheet } from "@/app/(dashboard)/leads/distribuicao/plantao/_components/plantoes-1a1-kit";
import { toast } from "@/components/ui/sonner";
import { AGENT_CAPABILITIES, type AgentCapabilityDefinition, type AgentExecutionScope, type AgentRepeatPolicy, type AgentRiskLevel } from "@/features/ai-agent/capability-registry";
import { cm } from "@/features/comercial-lite/comercial-kit";
import { cn } from "@/lib/utils";

import { Card, cf, Toggle, ToggleRow } from "./configurar-kit";

type Capability = AgentCapabilityDefinition;
type Kind = "intake" | "action";

export const RISK: Record<AgentRiskLevel, { label: string; tone?: "good" | "warn" | "bad" }> = {
  LOW: { label: "Risco baixo", tone: "good" },
  MEDIUM: { label: "Risco médio" },
  HIGH: { label: "Risco alto", tone: "warn" },
  CRITICAL: { label: "Crítico", tone: "bad" },
};
const REPEAT: Record<AgentRepeatPolicy, string> = {
  ONCE: "Uma vez",
  ONCE_PER_CONVERSATION: "Uma vez por conversa",
  ONCE_PER_SESSION: "Uma vez por sessão",
  UNTIL_VALID: "Até ficar válido",
  REPEATABLE: "Repetível",
  COOLDOWN: "Com intervalo",
  MANUAL_ONLY: "Só manual",
};
const SCOPE: Record<AgentExecutionScope, string> = {
  MESSAGE: "Mensagem",
  CONVERSATION: "Conversa",
  QUALIFICATION_SESSION: "Sessão de qualificação",
  LEAD: "Lead",
  CONTACT: "Contato",
  TENANT: "Empresa",
};
const RISK_OPTIONS: Array<{ value: AgentRiskLevel; label: string }> = [
  { value: "LOW", label: "Baixo" }, { value: "MEDIUM", label: "Médio" }, { value: "HIGH", label: "Alto" }, { value: "CRITICAL", label: "Crítico" },
];
const REPEAT_OPTIONS: Array<{ value: AgentRepeatPolicy; label: string }> = [
  { value: "UNTIL_VALID", label: "Até ficar válido" }, { value: "ONCE", label: "Uma vez" }, { value: "ONCE_PER_SESSION", label: "Uma vez por sessão" }, { value: "REPEATABLE", label: "Repetível" },
];

function riskClass(risk: AgentRiskLevel) {
  const tone = RISK[risk].tone;
  return tone === "good" ? cm.bGood : tone === "warn" ? cm.bWarn : tone === "bad" ? cf.bad : undefined;
}

const COLUMNS = "minmax(0, 1.6fr) 130px 170px 96px 24px";

/** `sheet`: "new" abre a gaveta de registrar (o botão do topo da página); a chave de uma capacidade abre a dela. */
export function CapabilitiesCard({ sheet, onSheet }: { sheet: string | null; onSheet: (sheet: string | null) => void }) {
  const [capabilities, setCapabilities] = useState<Capability[]>(AGENT_CAPABILITIES);
  const [kind, setKind] = useState<Kind>("intake");
  const intake = capabilities.filter((cap) => cap.category === "intake");
  const actions = capabilities.filter((cap) => cap.category !== "intake");
  const shown = kind === "intake" ? intake : actions;
  const opened = sheet && sheet !== "new" ? capabilities.find((cap) => cap.key === sheet) ?? null : null;

  const toggle = (key: string) => {
    setCapabilities((current) => current.map((item) => {
      if (item.key !== key) return item;
      const next = !item.enabled;
      toast.success(`Capacidade "${item.name}" ${next ? "ativada" : "desativada"}.`);
      return { ...item, enabled: next, version: item.version + 1 };
    }));
  };

  const save = (draft: Draft) => {
    if (!draft.name.trim()) {
      toast.error("Informe o nome da capacidade.");
      return;
    }
    const keywords = draft.keywords.split(",").map((word) => word.trim()).filter(Boolean);
    if (opened) {
      setCapabilities((current) => current.map((item) => (item.key === opened.key
        ? { ...item, name: draft.name.trim(), description: draft.description.trim(), riskLevel: draft.riskLevel, repeatPolicy: draft.repeatPolicy, keywords, version: item.version + 1 }
        : item)));
      toast.success(`Capacidade "${draft.name.trim()}" atualizada no Registry.`);
    } else {
      const key = `CUSTOM_${draft.name.trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_")}`;
      setCapabilities((current) => [...current, {
        key, name: draft.name.trim(), description: draft.description.trim(), category: "automation", riskLevel: draft.riskLevel,
        executionScope: "LEAD", repeatPolicy: draft.repeatPolicy, keywords, allowedConversationStates: [], requiredPermissions: [], requiredFacts: [],
        producedFacts: [], preconditions: [], postconditions: [], idempotencyStrategy: `${key.toLowerCase()}:{eventId}`, canRunWhenHumanActive: true,
        canRunAfterOptOut: false, enabled: true, version: 1,
      }]);
      setKind("action");
      toast.success(`Capacidade "${draft.name.trim()}" registrada no Engine.`);
    }
    onSheet(null);
  };

  return (
    <>
      <Card id="capabilities-title" title="Capacidades do agente" description="A IA só pede uma capacidade; o sistema confere escopo, risco e repetição antes de executar.">
        <div className={cm.tabs} role="group" aria-label="Tipo de capacidade" style={{ borderTop: "1px solid var(--c-border)", borderBottom: 0 }}>
          <button type="button" className={cm.tab} aria-pressed={kind === "intake"} onClick={() => setKind("intake")}>Coleta de fatos <span className={cm.tabCount}>{intake.length}</span></button>
          <button type="button" className={cm.tab} aria-pressed={kind === "action"} onClick={() => setKind("action")}>Ações <span className={cm.tabCount}>{actions.length}</span></button>
        </div>
        <div className={cm.desktopOnly}>
          <div className={cn(cm.row, cm.th, cf.thMuted)} style={{ gridTemplateColumns: COLUMNS }}>
            <span>Capacidade</span><span>Risco</span><span>Repetição</span><span className={cf.right}>Ligada</span><span />
          </div>
          {shown.map((cap) => (
            <div key={cap.key} className={cm.row} style={{ gridTemplateColumns: COLUMNS }} role="button" tabIndex={0} aria-label={`Abrir ${cap.name}`} onClick={() => onSheet(cap.key)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onSheet(cap.key); } }}>
              <span><span className={cm.t1}>{cap.name}</span><span className={cm.sub}>{cap.description}</span></span>
              <span><span className={cn(cm.badge, riskClass(cap.riskLevel))}>{RISK[cap.riskLevel].label}</span></span>
              <span className={cm.muted}>{REPEAT[cap.repeatPolicy]}</span>
              <span className={cf.end} onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
                <Toggle checked={cap.enabled} onChange={() => toggle(cap.key)} label={cap.name} />
              </span>
              <span className={cf.chev} aria-hidden="true">›</span>
            </div>
          ))}
        </div>
        <div className={cm.mobileOnly}>
          {shown.map((cap) => (
            <button key={cap.key} type="button" className={cn(cm.mRow, cf.mButton)} onClick={() => onSheet(cap.key)}>
              <span className={cm.mBody}><span className={cm.t1}>{cap.name}</span><span className={cm.sub}>{RISK[cap.riskLevel].label} · {REPEAT[cap.repeatPolicy]}</span></span>
              <span className={cf.chev} aria-hidden="true">›</span>
            </button>
          ))}
        </div>
      </Card>

      <CapabilitySheet
        key={sheet ?? "closed"}
        open={sheet !== null}
        capability={opened}
        onClose={() => onSheet(null)}
        onToggle={opened ? () => toggle(opened.key) : undefined}
        onSave={save}
      />
    </>
  );
}

type Draft = { name: string; description: string; riskLevel: AgentRiskLevel; repeatPolicy: AgentRepeatPolicy; keywords: string };

function CapabilitySheet({ open, capability, onClose, onToggle, onSave }: {
  open: boolean;
  capability: Capability | null;
  onClose: () => void;
  onToggle?: () => void;
  onSave: (draft: Draft) => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => (capability
    ? { name: capability.name, description: capability.description, riskLevel: capability.riskLevel, repeatPolicy: capability.repeatPolicy, keywords: capability.keywords.join(", ") }
    : { name: "", description: "", riskLevel: "MEDIUM", repeatPolicy: "REPEATABLE", keywords: "nova_capacidade, webhook" }));
  const facts = capability ? (capability.category === "intake" ? capability.producedFacts : capability.requiredFacts) : [];
  return (
    <PlSheet
      open={open}
      onOpenChange={(next) => { if (!next) onClose(); }}
      title={capability ? capability.name : "Registrar capacidade"}
      description={capability ? capability.description || undefined : "Configure o risco, a repetição e as palavras-chave da capacidade."}
      badges={capability ? (
        <>
          <span className={cn(cm.badge, riskClass(capability.riskLevel))}>{RISK[capability.riskLevel].label}</span>
          <span className={cm.badge}>{capability.category === "intake" ? "Coleta de fatos" : "Ação"}</span>
          <span className={cm.badge}>Versão {capability.version}</span>
        </>
      ) : null}
      footer={(
        <>
          <button type="button" className={cn(cm.pill, cm.primary)} style={{ flex: 1 }} onClick={() => onSave(draft)}>{capability ? "Salvar capacidade" : "Registrar capacidade"}</button>
          <button type="button" className={cn(cm.pill, cm.quiet)} onClick={onClose}>Cancelar</button>
        </>
      )}
    >
      {capability && onToggle ? (
        <div>
          <ToggleRow id="capability-enabled" flat title="Ligada" description="Desligada, a IA não pede esta capacidade." checked={capability.enabled} onChange={onToggle} />
        </div>
      ) : null}
      {capability ? (
        <div className={cf.blk}>
          <h3 className={cf.blkTitle}>Como ela roda</h3>
          <dl className={cm.dl} style={{ gridTemplateColumns: "120px 1fr" }}>
            <dt>Escopo</dt><dd>{SCOPE[capability.executionScope]}</dd>
            <dt>Repetição</dt><dd>{REPEAT[capability.repeatPolicy]}</dd>
            <dt>{capability.category === "intake" ? "Fatos que gera" : "Fatos exigidos"}</dt>
            <dd>{facts.length ? <span className={cf.chips}>{facts.map((fact) => <span key={fact} className={cm.badge}>{fact}</span>)}</span> : <span className={cm.muted}>Nenhum</span>}</dd>
            <dt>Palavras-chave</dt><dd>{capability.keywords.length ? capability.keywords.join(", ") : <span className={cm.muted}>Nenhuma</span>}</dd>
          </dl>
        </div>
      ) : null}
      <form className={cf.blk} onSubmit={(event) => { event.preventDefault(); onSave(draft); }}>
        <h3 className={cf.blkTitle}>{capability ? "Editar" : "Dados da capacidade"}</h3>
        <label className={cf.field}>
          <span className={cf.label}>Nome</span>
          <input className={cf.input} value={draft.name} required onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))} />
        </label>
        <label className={cf.field}>
          <span className={cf.label}>Descrição</span>
          <textarea className={cf.textarea} style={{ minHeight: 88 }} value={draft.description} onChange={(event) => setDraft((current) => ({ ...current, description: event.target.value }))} />
        </label>
        <div className={cf.g2}>
          <label className={cf.field}>
            <span className={cf.label}>Risco</span>
            <select className={cf.select} value={draft.riskLevel} onChange={(event) => setDraft((current) => ({ ...current, riskLevel: event.target.value as AgentRiskLevel }))}>
              {RISK_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          <label className={cf.field}>
            <span className={cf.label}>Repetição</span>
            <select className={cf.select} value={draft.repeatPolicy} onChange={(event) => setDraft((current) => ({ ...current, repeatPolicy: event.target.value as AgentRepeatPolicy }))}>
              {REPEAT_OPTIONS.some((option) => option.value === draft.repeatPolicy) ? null : <option value={draft.repeatPolicy}>{REPEAT[draft.repeatPolicy]}</option>}
              {REPEAT_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
        </div>
        <label className={cf.field}>
          <span className={cf.label}>Palavras-chave</span>
          <input className={cf.input} value={draft.keywords} onChange={(event) => setDraft((current) => ({ ...current, keywords: event.target.value }))} />
          <span className={cf.hint}>Separadas por vírgula.</span>
        </label>
      </form>
    </PlSheet>
  );
}
