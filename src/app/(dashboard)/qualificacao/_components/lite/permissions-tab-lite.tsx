"use client";

/**
 * "Permissões" (Crescimento · Configurar IA, 29/11/2026): cópia 1:1 do artifact
 * https://claude.ai/artifact/5672ATuAL4L13uK6Q6Jkhn#artboard-Permissoes. Ferramentas da IA numa tabela com a chave de
 * permitir (a mesma ação de hoje; ações críticas ficam sempre bloqueadas) e as capacidades do agente com gaveta.
 */
import { useState } from "react";

import { cm } from "@/features/comercial-lite/comercial-kit";
import { cn } from "@/lib/utils";

import type { QualificationHubProps } from "../qualification-hub-types";
import { CapabilitiesCard } from "../configurar/capabilities-1a1";
import { Card, cf, Toggle } from "../configurar/configurar-kit";
import { ActionNote, type ActionStatus } from "./action-status-lite";

type Tool = QualificationHubProps["toolPermissions"][number];

const CATEGORY_LABEL: Record<string, string> = { critical: "Crítica", read_only: "Só leitura", write: "Escrita" };
const COLUMNS = "minmax(0, 1.6fr) 140px 200px";

/** `status.tools`: a última troca de permissão (enviando, confirmada na seção ou o erro com "Tentar de novo"). */
export function PermissionsTabLite({ tools, onToggle, status = {}, capabilitySheet, onCapabilitySheet }: {
  tools: Tool[];
  onToggle: (tool: Tool) => void;
  status?: Record<string, ActionStatus | undefined>;
  capabilitySheet: string | null;
  onCapabilitySheet: (sheet: string | null) => void;
}) {
  const busy = status.tools?.state === "busy";
  const [pendingTool, setPendingTool] = useState<string | null>(null);
  const toggle = (tool: Tool) => {
    setPendingTool(tool.toolName);
    onToggle(tool);
  };
  const permission = (tool: Tool) => (tool.isCritical ? (
    <span className={cn(cm.badge, cf.bad)}>Sempre bloqueada</span>
  ) : (
    <>
      <span className={cf.swState}>{busy && pendingTool === tool.toolName ? "Salvando…" : tool.permission === "allowed" ? "Permitida" : "Bloqueada"}</span>
      <Toggle
        checked={tool.permission === "allowed"}
        onChange={() => toggle(tool)}
        label={`${tool.displayName}: ${tool.permission === "allowed" ? "permitida, clique para bloquear" : "bloqueada, clique para permitir"}`}
        disabled={busy}
        busy={busy && pendingTool === tool.toolName}
      />
    </>
  ));
  return (
    <>
      <Card id="tools-title" title="Ferramentas da IA" description="O que a IA pode consultar ou alterar sozinha. Ações críticas ficam sempre bloqueadas." aside={<ActionNote status={status.tools} />}>
        {tools.length ? (
          <>
            <div className={cm.desktopOnly}>
              <div className={cn(cm.row, cm.th, cf.thMuted)} style={{ gridTemplateColumns: COLUMNS }}>
                <span>Ferramenta</span><span>Categoria</span><span className={cf.right}>Permissão</span>
              </div>
              {tools.map((tool) => (
                <div key={tool.toolName} className={cn(cm.row, cf.static)} style={{ gridTemplateColumns: COLUMNS }}>
                  <span><span className={cm.t1}>{tool.displayName}</span><span className={cm.sub}>{tool.description}</span></span>
                  <span><span className={cn(cm.badge, tool.category === "critical" && cf.bad)}>{CATEGORY_LABEL[tool.category] ?? tool.category}</span></span>
                  <span className={cf.end}>{permission(tool)}</span>
                </div>
              ))}
            </div>
            <div className={cm.mobileOnly}>
              {tools.map((tool) => (
                <div key={tool.toolName} className={cm.mRow} style={{ cursor: "default" }}>
                  <div className={cm.mBody}><span className={cm.t1}>{tool.displayName}</span><span className={cm.sub}>{CATEGORY_LABEL[tool.category] ?? tool.category}</span></div>
                  <span className={cf.end}>{permission(tool)}</span>
                </div>
              ))}
            </div>
          </>
        ) : (
          <div className={cm.empty}><p className={cm.emptyTitle}>Nenhuma ferramenta cadastrada</p></div>
        )}
      </Card>
      <CapabilitiesCard sheet={capabilitySheet} onSheet={onCapabilitySheet} />
    </>
  );
}
