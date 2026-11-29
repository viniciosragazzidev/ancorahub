"use client";

/**
 * Fluxos de WhatsApp no visual Lite: 1:1 com o artifact "Crescimento: ensinar a IA" (29/11/2026,
 * https://claude.ai/artifact/9pw91oyCcjn9V48jtktM8f). Faixa de números e a tabela "Seus fluxos" no padrão de /equipe;
 * pausar, ativar e excluir no ⋯ de cada linha; "Novo fluxo" abre a gaveta com os modelos e a configuração. Mesmos
 * modelos, campos e Server Actions de antes; excluir pede confirmação Lite.
 *
 * Feedback (FEEDBACK.md, nível 1): criar, pausar ou ativar e excluir mostram o envio e confirmam no cabeçalho de "Seus
 * fluxos" depois do servidor; a falha mostra a causa e "Tentar de novo" (na gaveta, quando ela está aberta).
 */
import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";

import { LiteConfirmDialog, LiteMenu } from "@/components/lite/controls";
import { LiteSidePanel } from "@/components/lite/data/side-panel";
import { EnsinarBadge, EnsinarPlus, EnsinarStrip, EnsinarTable, ensinar as e, type EnsinarColumn } from "@/components/lite/ensinar/ensinar-1a1";
import { formatLiteDate } from "@/components/lite/format/date";

import { ActionNote, BusyLabel, useActionStatus } from "./action-status-lite";
import { createWhatsappFlowAction, deleteWhatsappFlowAction, updateWhatsappFlowAction } from "../actions";

type WhatsappFlow = { id: string; name: string; triggerType: string; status: string; configuration: unknown; createdAt: Date };
type Template = { triggerType: string; name: string; description: string; defaultConfig: Record<string, unknown> };

const FLOW_TEMPLATES: Template[] = [
  { triggerType: "lead_ads", name: "Lead Ads", description: "Captura automática de leads vindos de campanhas pagas do Facebook e Instagram (Meta Ads).", defaultConfig: { campaignFilter: "", formId: "" } },
  { triggerType: "site", name: "Site ou landing page", description: "Recebimento instantâneo de leads de formulários do site institucional e de landing pages.", defaultConfig: { webhookUrl: "", autoWelcome: true } },
  { triggerType: "region_interest", name: "Distribuição por região ou interesse", description: "Roteamento de leads pelo DDD de origem ou pelo plano de interesse do cliente.", defaultConfig: { preferredRegions: "", distributeRoundRobin: true } },
  { triggerType: "b2b_qualification", name: "Qualificação B2B", description: "Perguntas adicionais para leads empresariais (CNPJ, número de vidas).", defaultConfig: { minVidas: 3, askCnpj: true } },
  { triggerType: "handoff_human", name: "Passagem para humano", description: "Regras para transferir do assistente de IA para a fila de corretores.", defaultConfig: { notifyGroup: true, fallbackOnTimeout: true } },
];
const TEMPLATE_NAME = new Map(FLOW_TEMPLATES.map((template) => [template.triggerType, template.name]));

export function WhatsappFlowsLite({ initialFlows }: { initialFlows: WhatsappFlow[] }) {
  const flows = initialFlows;
  const router = useRouter();
  const [panelOpen, setPanelOpen] = useState(false);
  const [active, setActive] = useState<Template | null>(null);
  const [flowName, setFlowName] = useState("");
  const [config, setConfig] = useState<Record<string, unknown>>({});
  const [removing, setRemoving] = useState<WhatsappFlow | null>(null);
  const { status, run, invalid, clear, show } = useActionStatus();
  const [busyId, setBusyId] = useState<string | null>(null);
  const pending = status.flows?.state === "busy" || status.create?.state === "busy";
  const cancelRemove = useCallback(() => setRemoving(null), []);
  const activeCount = flows.filter((flow) => flow.status === "active").length;

  const openPanel = () => {
    clear("create");
    setActive(null);
    setPanelOpen(true);
  };

  const pick = (template: Template) => {
    clear("create");
    setActive(template);
    setFlowName(`Fluxo ${template.name}`);
    setConfig(template.defaultConfig);
  };

  const create = () => {
    if (!active) {
      invalid("create", "Escolha um modelo de fluxo.");
      return;
    }
    if (!flowName) {
      invalid("create", "Informe um nome para o fluxo.");
      return;
    }
    const template = active;
    const name = flowName;
    // O que acontece depois do servidor fica dentro da tarefa: o "Tentar de novo" refaz tudo.
    void run("create", async () => {
      const result = await createWhatsappFlowAction({ name, triggerType: template.triggerType, status: "active", configuration: config });
      if (!result.success) return { ok: false as const, error: result.error };
      setPanelOpen(false);
      setActive(null);
      show("flows", { state: "done", label: `${name} criado e ativo` });
      router.refresh();
      return result;
    }, { done: "Fluxo criado", fallback: "Não deu para criar o fluxo agora.", keeps: "A configuração continua aqui." });
  };

  const toggle = (flow: WhatsappFlow) => {
    const next = flow.status === "active" ? "paused" : "active";
    setBusyId(flow.id);
    void run("flows", async () => {
      const result = await updateWhatsappFlowAction(flow.id, { status: next });
      if (!result.success) return { ok: false as const, error: result.error };
      router.refresh();
      return result;
    }, { done: `${flow.name} ${next === "paused" ? "pausado" : "ativado"}`, fallback: "Não deu para mudar o fluxo agora.", keeps: `O fluxo continua ${flow.status === "active" ? "ativo" : "pausado"}.` }).finally(() => setBusyId(null));
  };

  const remove = (flow: WhatsappFlow) => {
    setBusyId(flow.id);
    void run("flows", async () => {
      const result = await deleteWhatsappFlowAction(flow.id);
      if (!result.success) return { ok: false as const, error: result.error };
      router.refresh();
      return result;
    }, { done: `${flow.name} excluído`, fallback: "Não deu para excluir o fluxo agora.", keeps: "O fluxo continua operando." }).finally(() => setBusyId(null));
  };

  const field = (key: string, label: string, placeholder?: string, type: "text" | "number" = "text") => (
    <label className={e.fieldGroup}>
      <span className={e.label}>{label}</span>
      <input
        className={e.field}
        type={type}
        placeholder={placeholder}
        value={type === "number" ? Number(config[key] ?? 3) : String(config[key] ?? "")}
        onChange={(event) => setConfig({ ...config, [key]: type === "number" ? Number(event.target.value) : event.target.value })}
      />
    </label>
  );

  const menu = (flow: WhatsappFlow) => (
    <LiteMenu triggerClassName={e.menuQuiet}
      label={`Ações de ${flow.name}`}
      items={[
        { id: "toggle", label: busyId === flow.id && status.flows?.state === "busy" ? "Salvando…" : flow.status === "active" ? "Pausar" : "Ativar", onSelect: () => toggle(flow), disabled: pending },
        { id: "remove", label: "Excluir", tone: "danger", onSelect: () => setRemoving(flow), disabled: pending },
      ]}
    />
  );

  const statusBadge = (flow: WhatsappFlow) => <EnsinarBadge tone={flow.status === "active" ? "ok" : undefined}>{flow.status === "active" ? "Ativo" : "Pausado"}</EnsinarBadge>;

  const columns: EnsinarColumn<WhatsappFlow>[] = [
    { id: "name", label: "Fluxo", render: (flow) => <span className={e.t}>{flow.name}</span> },
    { id: "trigger", label: "Gatilho", render: (flow) => TEMPLATE_NAME.get(flow.triggerType) ?? flow.triggerType },
    { id: "created", label: "Criado em", nowrap: true, render: (flow) => <span className={e.muted}>{formatLiteDate(flow.createdAt, { dateStyle: "short" }, "-")}</span> },
    { id: "status", label: "Status", nowrap: true, render: statusBadge },
    { id: "actions", label: "Ações", srOnlyLabel: true, width: 72, render: menu },
  ];

  return (
    <div className={e.page}>
      <EnsinarStrip
        cells={[
          { label: "Fluxos", value: flows.length.toLocaleString("pt-BR"), hint: `de ${FLOW_TEMPLATES.length} modelos` },
          { label: "Ativos", value: activeCount.toLocaleString("pt-BR"), hint: "operando agora" },
          { label: "Pausados", value: (flows.length - activeCount).toLocaleString("pt-BR"), hint: "não recebem leads" },
        ]}
      />
      <section className={e.card} aria-labelledby="flows-title" aria-busy={pending}>
        <div className={e.head}>
          <div className={e.headText}>
            <h2 id="flows-title" className={e.title}>Seus fluxos</h2>
            <p className={e.desc}>Fluxos operando na sua corretora. Pausar, ativar e excluir ficam no ⋯ de cada linha.</p>
            {status.flows?.state === "busy" ? null : <ActionNote status={status.flows} />}
          </div>
          <button type="button" className={`${e.btn} ${e.primary}`} onClick={openPanel}>
            <EnsinarPlus />
            Novo fluxo
          </button>
        </div>
        <EnsinarTable
          caption="Seus fluxos de WhatsApp"
          columns={columns}
          rows={flows}
          rowKey={(flow) => flow.id}
          mobile={(flow) => ({ title: flow.name, sub: TEMPLATE_NAME.get(flow.triggerType) ?? flow.triggerType, end: <>{statusBadge(flow)}{menu(flow)}</> })}
          empty={{ title: "Nenhum fluxo configurado", text: "Toque em Novo fluxo e escolha um modelo para começar." }}
        />
      </section>

      <LiteSidePanel open={panelOpen} onOpenChange={(value) => { setPanelOpen(value); if (!value) setActive(null); }} title="Novo fluxo" description="Escolha um modelo para ativar na sua corretora.">
        <section className={e.block} style={{ gap: 8 }}>
          <h3 className={e.blockTitle}>Modelos</h3>
          {FLOW_TEMPLATES.map((template) => {
            const exists = flows.some((flow) => flow.triggerType === template.triggerType);
            return (
              <button
                key={template.triggerType}
                type="button"
                className={`${e.option} ${exists ? e.optionMuted : ""}`}
                aria-pressed={active?.triggerType === template.triggerType}
                disabled={exists}
                onClick={() => pick(template)}
              >
                <span className={e.grow}>
                  <span className={e.t}>{template.name}</span>
                  <span className={e.s}>{exists ? "Já configurado" : template.description}</span>
                </span>
                {exists ? <EnsinarBadge tone="ok">Configurado</EnsinarBadge> : null}
              </button>
            );
          })}
        </section>
        {active ? (
          <section className={e.block}>
            <h3 className={e.blockTitle}>Configurar</h3>
            <label className={e.fieldGroup}>
              <span className={e.label}>Nome do fluxo</span>
              <input className={e.field} value={flowName} onChange={(event) => setFlowName(event.target.value)} />
            </label>
            {active.triggerType === "lead_ads" ? (
              <>
                {field("campaignFilter", "Filtro de campanha Meta Ads (opcional)", "Nome da campanha para filtrar")}
                {field("formId", "ID do formulário Meta Ads (opcional)", "ID específico do formulário Meta")}
              </>
            ) : null}
            {active.triggerType === "site" ? field("webhookUrl", "URL de webhook externa (opcional)", "https://sua-url-site.com/api") : null}
            {active.triggerType === "region_interest" ? field("preferredRegions", "DDDs preferenciais (separados por vírgula)", "11, 21, 19") : null}
            {active.triggerType === "b2b_qualification" ? field("minVidas", "Mínimo de vidas (PME)", undefined, "number") : null}
          </section>
        ) : null}
        <div className={e.sheetActions}>
          <button type="button" className={e.btn} onClick={() => { setPanelOpen(false); setActive(null); }}>Cancelar</button>
          <button type="button" className={`${e.btn} ${e.primary}`} disabled={pending || !active} aria-busy={status.create?.state === "busy" || undefined} onClick={create}><BusyLabel busy={status.create?.state === "busy"} label="Salvando…">Salvar fluxo</BusyLabel></button>
        </div>
        {status.create?.state === "error" ? <ActionNote status={status.create} /> : null}
      </LiteSidePanel>

      <LiteConfirmDialog
        open={Boolean(removing)}
        title="Excluir este fluxo?"
        description={removing ? `"${removing.name}" para de operar na sua corretora.` : undefined}
        confirmLabel="Excluir fluxo"
        tone="danger"
        hold
        onCancel={cancelRemove}
        onConfirm={() => {
          const target = removing;
          setRemoving(null);
          if (target) remove(target);
        }}
      />
    </div>
  );
}
