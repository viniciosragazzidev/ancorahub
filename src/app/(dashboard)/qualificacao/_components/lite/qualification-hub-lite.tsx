"use client";

/**
 * Qualificação IA no Lite (Crescimento · Configurar IA, 29/11/2026): cópia 1:1 do artifact
 * https://claude.ai/artifact/5672ATuAL4L13uK6Q6Jkhn. Cada seção é uma página do menu lateral (?tab=), com título,
 * resumo e ações próprias no topo; sem abas repetindo o menu. Mesmos dados, as mesmas Server Actions e os mesmos
 * redirecionamentos de abas antigas. O "Salvar alterações" grava os campos de "Prompt e comportamento", como hoje.
 *
 * Feedback (FEEDBACK.md, nível 1): salvar e configurar mostram o envio no botão, confirmam na própria seção depois
 * do servidor e, se falham, mostram a causa e "Tentar de novo". Toast nenhum repete o que já aparece na tela.
 */
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

import { LiteActionButton } from "@/components/lite/controls";
import { ComercialPage, cm } from "@/features/comercial-lite/comercial-kit";
import {
  deleteFollowUpRuleAction,
  saveFollowUpRuleAction,
  toggleQualificationEnabledAction,
  updateQualificationSettingsAction,
  updateToolPermissionAction,
} from "@/features/ai-qualification/actions";
import { BulkQualificationDialog } from "@/features/ai-qualification/components/bulk-qualification-dialog";
import { followUpInertBadge } from "@/features/ai-qualification/followup-execution";
import { useFeedback } from "@/lib/feedback/use-feedback";
import { cn } from "@/lib/utils";

import type { QualificationHubProps } from "../qualification-hub-types";
import { parseInputForFields, type SimMemory } from "../simulator-memory";
import { cf, MoreMenu } from "../configurar/configurar-kit";
import { ConfigHistoryPanelLite } from "./config-history-panel-lite";
import { connectivitySummary, DiagnosticTabLite } from "./diagnostic-tab-lite";
import { FollowUpTabLite, type FollowUpDraft } from "./followup-tab-lite";
import { n, OverviewTabLite, type OverviewFields } from "./overview-tab-lite";
import { PermissionsTabLite } from "./permissions-tab-lite";
import { SimulatorTabLite } from "./simulator-tab-lite";
import { useActionStatus } from "./action-status-lite";

const TAB_REDIRECTS: Record<string, string> = { mcp_governance: "agent_triggers", destinations: "overview", brokers: "overview", system_messages: "overview", alerts: "simulator", training: "overview" };
const TABS = ["overview", "agent_triggers", "followup_rules", "whatsapp_diag", "simulator"] as const;
type Tab = (typeof TABS)[number];
const TITLES: Record<Tab, string> = {
  overview: "Prompt e comportamento",
  agent_triggers: "Permissões",
  followup_rules: "Follow-up",
  whatsapp_diag: "Conectividade",
  simulator: "Simulador",
};
const DEFAULT_INITIAL = "Olá! Sou o assistente virtual do AncoraHub. Vou fazer algumas perguntas rápidas para preparar seu atendimento.";
const DEFAULT_HANDOFF = "Vou encaminhar você para um corretor da equipe agora.";
const DEFAULT_DRAFT: FollowUpDraft = { name: "", trigger: "qualification_abandoned", delay: 120, messageMode: "fixed", messageText: "Olá! Ainda posso te ajudar com a cotação do seu plano?" };

function plural(count: number, one: string, many: string) {
  return `${n(count)} ${count === 1 ? one : many}`;
}

function fieldsFrom(settings: QualificationHubProps["settings"]): OverviewFields {
  return {
    enabled: settings?.enabled ?? false,
    pauseMode: settings?.pauseMode || "handoff_active",
    assistantName: settings?.assistantName || "Assistente AncoraHub",
    timeoutMinutes: settings?.timeoutMinutes ?? 20,
    initialMessage: settings?.initialMessage || DEFAULT_INITIAL,
    businessContext: settings?.businessContext || "",
    customInstructions: settings?.customInstructions || "",
  };
}

function firstBotMessage(settings: QualificationHubProps["settings"]) {
  return { sender: "bot" as const, text: `Olá! Tudo bem? Sou a ${settings?.assistantName || "Ana"} da Âncora Corretora. Que ótimo falar com você! Para te passar as melhores opções de planos, como posso te chamar?` };
}

export function QualificationHubLite({ settings, whatsappDiagnostic, followUpRules: initialRules, toolPermissions: initialTools, stats, alerts: initialAlerts, canSeeConfigHistory = false }: QualificationHubProps) {
  const router = useRouter();
  const fire = useFeedback();
  const searchParams = useSearchParams();
  const [fields, setFields] = useState<OverviewFields>(() => fieldsFrom(settings));
  const [handoffMessage, setHandoffMessage] = useState(settings?.handoffMessage ?? DEFAULT_HANDOFF);
  // Cada edição devolve o "Salvar alterações" ao repouso (o botão confirmado fica travado até mudar algo).
  const [saveRevision, setSaveRevision] = useState(0);
  const { status, run, invalid, clear } = useActionStatus();
  const [rules, setRules] = useState(initialRules);
  const [tools, setTools] = useState(initialTools);
  // Os alertas têm tela própria (/ia/alertas): aqui só contam para o resumo e o link do Simulador.
  const alerts = initialAlerts;
  const [draft, setDraft] = useState<FollowUpDraft>(DEFAULT_DRAFT);
  const [simMemory, setSimMemory] = useState<SimMemory>({});
  const [simConversation, setSimConversation] = useState<Array<{ role: "user" | "assistant"; content: string }>>([]);
  const [simMessages, setSimMessages] = useState<Array<{ sender: "user" | "bot"; text: string }>>(() => [firstBotMessage(settings)]);
  const [simInput, setSimInput] = useState("");
  const [simLoading, setSimLoading] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [ruleSheet, setRuleSheet] = useState(false);
  const [testSheet, setTestSheet] = useState(false);
  const [capabilitySheet, setCapabilitySheet] = useState<string | null>(null);

  useEffect(() => {
    if (!settings) return;
    setFields((current) => ({ ...fieldsFrom(settings), timeoutMinutes: settings.timeoutMinutes || 30, initialMessage: settings.initialMessage || current.initialMessage }));
    if (settings.handoffMessage) setHandoffMessage(settings.handoffMessage);
  }, [settings]);

  const activeAlerts = alerts.filter((alert) => alert.status === "active").length;
  const requested = searchParams.get("tab");
  // A seção vem da URL: o menu lateral do Crescimento troca a query.
  const resolved = TAB_REDIRECTS[requested ?? ""] ?? requested;
  const activeTab: Tab = (TABS as readonly string[]).includes(resolved ?? "") ? (resolved as Tab) : "overview";

  const toggleEnabled = async (next: boolean) => {
    setFields((current) => ({ ...current, enabled: next }));
    // O que acontece depois do servidor fica dentro da tarefa: o "Tentar de novo" refaz tudo.
    const done = await run("enabled", async () => {
      await toggleQualificationEnabledAction(next);
      setFields((current) => ({ ...current, enabled: next }));
      router.refresh();
      return true;
    }, {
      done: next ? "IA ativada" : "IA pausada",
      fallback: "Não deu para mudar a operação da IA agora.",
      keeps: next ? "A IA continua pausada." : "A IA continua operando.",
    });
    if (!done) setFields((current) => ({ ...current, enabled: !next }));
  };

  const save = async () => {
    await updateQualificationSettingsAction({
      enabled: fields.enabled,
      pauseMode: fields.pauseMode as "finish_active" | "handoff_active" | "pause_immediately",
      assistantName: fields.assistantName.trim() || "Assistente AncoraHub",
      initialMessage: fields.initialMessage.trim() || DEFAULT_INITIAL,
      handoffMessage: handoffMessage.trim() || DEFAULT_HANDOFF,
      outOfHoursMessage: settings?.outOfHoursMessage || "Recebemos sua mensagem. Nossa equipe responderá no próximo horário de atendimento.",
      absenceMessage: settings?.absenceMessage || "No momento não há um corretor disponível. Deixaremos seu atendimento na fila.",
      tone: settings?.tone ?? "friendly",
      useEmojis: settings?.useEmojis ?? false,
      timeoutMinutes: Number(fields.timeoutMinutes) || 30,
      businessContext: fields.businessContext,
      customInstructions: fields.customInstructions,
      quickReplyCooldownMinutes: settings?.quickReplyCooldownMinutes ?? 10,
      quickReplyWaitWindowMinutes: settings?.quickReplyWaitWindowMinutes ?? 30,
      quickReplyWaitLimitCount: settings?.quickReplyWaitLimitCount ?? 2,
    });
    router.refresh();
  };

  const saveRule = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft.name.trim()) {
      invalid("rule", "Informe o nome da regra de follow-up.");
      return;
    }
    await run("rule", async () => {
      const updated = await saveFollowUpRuleAction({
        name: draft.name,
        enabled: false,
        trigger: draft.trigger as Parameters<typeof saveFollowUpRuleAction>[0]["trigger"],
        delayMinutes: Number(draft.delay),
        maxAttempts: 3,
        minimumIntervalMinutes: 60,
        allowedDays: [1, 2, 3, 4, 5],
        allowedStartTime: "08:00",
        allowedEndTime: "18:00",
        timezone: "America/Sao_Paulo",
        messageMode: draft.messageMode,
        fixedMessage: draft.messageText,
        stopConditions: ["client_responded", "human_taken", "lead_closed", "sale_completed", "opt_out"],
      });
      setRules(updated);
      setDraft((current) => ({ ...current, name: "" }));
      setRuleSheet(false);
      return updated;
    }, { done: "Regra preparada. O envio automático segue desligado.", fallback: "Não deu para salvar a regra agora.", keeps: "O formulário continua preenchido." });
  };

  const deleteRule = async (id: string) => {
    await run("rules", async () => {
      const updated = await deleteFollowUpRuleAction(id);
      setRules(updated);
      return updated;
    }, { done: "Regra removida", fallback: "Não deu para remover a regra agora.", keeps: "A regra continua cadastrada." });
  };

  const toggleTool = async (tool: QualificationHubProps["toolPermissions"][number]) => {
    if (tool.isCritical) {
      invalid("tools", "Ações críticas são permanentemente bloqueadas para a IA.");
      return;
    }
    const next = tool.permission === "allowed" ? "blocked" : "allowed";
    await run("tools", async () => {
      const updated = await updateToolPermissionAction({ toolName: tool.toolName, permission: next as Parameters<typeof updateToolPermissionAction>[0]["permission"], maxCallsPerSession: 10, requiresHumanConfirmation: false });
      setTools(updated);
      return updated;
    }, {
      done: `${tool.displayName}: ${next === "allowed" ? "permitida" : "bloqueada"}`,
      fallback: "Não deu para mudar a permissão agora.",
      keeps: `${tool.displayName} continua ${tool.permission === "allowed" ? "permitida" : "bloqueada"}.`,
    });
  };

  const sendSim = async (event: FormEvent) => {
    event.preventDefault();
    if (!simInput.trim() || simLoading) return;
    const userText = simInput.trim();
    const conversation = [...simConversation, { role: "user" as const, content: userText }];
    setSimConversation(conversation);
    setSimMessages((current) => [...current, { sender: "user", text: userText }]);
    setSimInput("");
    setSimLoading(true);
    const memory: SimMemory = { ...simMemory, ...parseInputForFields(userText, simMemory) };
    setSimMemory(memory);
    try {
      const response = await fetch("/api/qualificacao/simulador", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: conversation, memory: Object.fromEntries(Object.entries(memory).filter(([, value]) => Boolean(value))) }),
      });
      const data = (await response.json()) as { reply: string };
      const reply = data.reply ?? "Desculpe, não consegui gerar uma resposta.";
      setSimConversation((current) => [...current, { role: "assistant", content: reply }]);
      setSimMessages((current) => [...current, { sender: "bot", text: reply }]);
    } catch {
      // A falha já aparece como resposta do robô na conversa; só o som e a vibração de erro.
      fire("error");
      setSimMessages((current) => [...current, { sender: "bot", text: "Ops! Não consegui conectar com a IA agora. Tente novamente." }]);
    } finally {
      setSimLoading(false);
    }
  };

  const restartSim = () => {
    setSimConversation([]);
    setSimMemory({});
    setSimInput("");
    setSimMessages([firstBotMessage(settings)]);
  };

  const allowed = tools.filter((tool) => tool.permission === "allowed").length;
  const inertRules = rules.filter((rule) => followUpInertBadge(rule)).length;
  const summaries: Record<Tab, string> = {
    overview: [
      plural(stats.operation.startedToday, "lead atendido hoje", "leads atendidos hoje"),
      `${n(stats.operation.active)} em atendimento`,
      activeAlerts > 0 ? plural(activeAlerts, "alerta ativo", "alertas ativos") : null,
    ].filter(Boolean).join(" · "),
    agent_triggers: `${plural(tools.length, "ferramenta", "ferramentas")} · ${plural(allowed, "permitida", "permitidas")} · ${plural(tools.length - allowed, "bloqueada", "bloqueadas")}`,
    followup_rules: [plural(rules.length, "regra", "regras"), inertRules > 0 ? "envio automático desligado" : null].filter(Boolean).join(" · "),
    whatsapp_diag: connectivitySummary(whatsappDiagnostic),
    simulator: "Teste a IA antes de valer para os leads. Nada é enviado ao cliente.",
  };

  const more = (
    <MoreMenu
      label={activeTab === "overview" && canSeeConfigHistory ? "Mais ações do prompt" : "Mais ações"}
      items={[
        { label: "Qualificar em massa", onSelect: () => setBulkOpen(true) },
        activeTab === "overview" && canSeeConfigHistory ? { label: "Histórico", onSelect: () => setHistoryOpen(true) } : null,
      ]}
    />
  );
  const actions: Record<Tab, ReactNode> = {
    overview: (
      <>
        <span className={cn(cm.badge, fields.enabled && cm.bGood)}>{fields.enabled ? <span className={cf.dot} aria-hidden="true" /> : null}{fields.enabled ? "IA operando" : "IA pausada"}</span>
        {more}
        <LiteActionButton key={saveRevision} busyLabel="Salvando…" doneLabel="Alterações salvas" keeps="O que você escreveu continua aqui." errorFallback="As alterações não foram salvas." onAction={save}>Salvar alterações</LiteActionButton>
      </>
    ),
    agent_triggers: (
      <>
        {more}
        <button type="button" className={cn(cm.pill, cm.primary)} onClick={() => setCapabilitySheet("new")}>Registrar capacidade</button>
      </>
    ),
    followup_rules: (
      <>
        {more}
        <button type="button" className={cn(cm.pill, cm.primary)} onClick={() => { clear("rule"); setRuleSheet(true); }}>Nova regra</button>
      </>
    ),
    whatsapp_diag: (
      <>
        {more}
        <button type="button" className={cn(cm.pill, cm.quiet)} onClick={() => setTestSheet(true)}>Enviar mensagem de teste</button>
      </>
    ),
    simulator: (
      <>
        {more}
        <Link href="/ia/alertas" className={cn(cm.pill, cm.quiet)}>Ver alertas{activeAlerts > 0 ? ` (${plural(activeAlerts, "aberto", "abertos")})` : ""}</Link>
        <button type="button" className={cn(cm.pill, cm.quiet)} onClick={restartSim} disabled={simMessages.length <= 1 && !simLoading}>Recomeçar conversa</button>
      </>
    ),
  };

  return (
    <ComercialPage title={TITLES[activeTab]} summary={summaries[activeTab]} actions={<div className={cf.headActions}>{actions[activeTab]}</div>}>
      {/* IA › Agentes (30/11/2026): esta tela segue valendo para o agente pronto do Atendimento; atalho para a área nova. */}
      {activeTab === "overview" || activeTab === "agent_triggers" || activeTab === "simulator" ? (
        <section className={cm.card} aria-label="Agentes da IA" style={{ padding: "14px 20px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
          <span style={{ fontSize: 14, color: "var(--c-text-secondary)" }}>Esta tela vale para o agente pronto do Atendimento. Agentes por fila ou campanha ficam em IA › Agentes.</span>
          <Link href="/ia/agentes/system%3Aattendance" className={cn(cm.pill, cm.quiet)}>Abrir o agente de Atendimento</Link>
        </section>
      ) : null}
      {activeTab === "overview" ? (
        <OverviewTabLite stats={stats} fields={fields} onChange={(patch) => { setFields((current) => ({ ...current, ...patch })); setSaveRevision((value) => value + 1); }} onToggleEnabled={toggleEnabled} enabledStatus={status.enabled} />
      ) : null}
      {activeTab === "agent_triggers" ? <PermissionsTabLite tools={tools} onToggle={toggleTool} status={status} capabilitySheet={capabilitySheet} onCapabilitySheet={setCapabilitySheet} /> : null}
      {activeTab === "followup_rules" ? (
        <FollowUpTabLite
          rules={rules}
          draft={draft}
          onDraft={(patch) => { setDraft((current) => ({ ...current, ...patch })); if (status.rule?.state !== "busy") clear("rule"); }}
          onSubmit={saveRule}
          onDelete={deleteRule}
          ruleStatus={status.rule}
          rulesStatus={status.rules}
          sheetOpen={ruleSheet}
          onSheetOpen={setRuleSheet}
        />
      ) : null}
      {activeTab === "whatsapp_diag" ? <DiagnosticTabLite diagnostic={whatsappDiagnostic} testOpen={testSheet} onTestOpen={setTestSheet} /> : null}
      {activeTab === "simulator" ? <SimulatorTabLite messages={simMessages} input={simInput} onInput={setSimInput} onSend={sendSim} loading={simLoading} memory={simMemory} /> : null}

      <BulkQualificationDialog open={bulkOpen} onOpenChange={setBulkOpen} />
      {canSeeConfigHistory ? (
        <ConfigHistoryPanelLite
          open={historyOpen}
          onOpenChange={setHistoryOpen}
          onRestored={(restored) => {
            // Os campos da tela passam a mostrar a versão restaurada (o servidor já confirmou).
            setFields((current) => ({ ...fieldsFrom(restored), enabled: current.enabled }));
            if (restored.handoffMessage) setHandoffMessage(restored.handoffMessage);
            setSaveRevision((value) => value + 1);
            router.refresh();
          }}
        />
      ) : null}
    </ComercialPage>
  );
}
