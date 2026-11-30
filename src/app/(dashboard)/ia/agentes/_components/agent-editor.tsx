"use client";

/**
 * Editor de um agente (30/11/2026), 1:1 com o artifact aprovado: barra da versão, 9 seções (só as da função) e o
 * teste ao lado. O rascunho salva sozinho a cada mudança; qualquer mudança zera os testes; publicar só com os 7
 * aprovados. Os prontos abrem só para leitura, com "Duplicar para editar".
 */
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { LiteActionButton } from "@/components/lite/controls";
import {
  createAgentAction,
  discardAgentDraftAction,
  publishAgentAction,
  restoreAgentVersionAction,
  runAgentTestsAction,
  saveAgentDraftAction,
} from "@/features/ai-agents/actions";
import { BROKER_ASSISTANT_ACTIONS, brokerActionLabel, countConfigChanges, stableConfigString, validateAgentConfig, type AgentConfig } from "@/features/ai-agents/config";
import { AGENT_COLOR_LABELS, AGENT_COLORS, AGENT_FUNCTIONS, type AgentColor, type AgentField, type AgentSection } from "@/features/ai-agents/functions";
import type { AgentEditorData } from "@/features/ai-agents/queries";
import { agentInstructionBlock, renderAgentTemplate } from "@/features/ai-agents/render";
import { AGENT_SCENARIOS, allScenariosPassed, type AgentScenarioResult } from "@/features/ai-agents/scenarios";
import { cn } from "@/lib/utils";

import { AgentSheet, Badge, formatDayTime, Icon, Segmented, Tile, Toggle } from "./agent-ui";
import s from "./agentes.module.css";

const SECTION_LABELS: Record<AgentSection, string> = {
  identity: "Identidade", personality: "Personalidade", instructions: "Instruções", knowledge: "Conhecimento", actions: "Ações",
  handoff: "Passagem para pessoa", hours: "Horário e canais", model: "Modelo de IA", locks: "Travas do sistema",
};
const SECTION_FIELDS: Record<AgentSection, AgentField[]> = {
  identity: ["displayName"], personality: ["tone", "formOfAddress", "length", "useEmojis", "openingMessage", "inboundOpening", "message"],
  instructions: ["objective", "guidelines", "neverDo", "maxQuestions", "extraObjections"], knowledge: ["businessContext"], actions: ["allowedActions"],
  handoff: ["handoffMessage"], hours: [], model: ["profile"], locks: [],
};
const MESSAGE_ONLY = new Set(["cold_reactivation", "follow_up", "after_hours"]);

type Chat = { role: "user" | "assistant"; content: string }[];
type Meta = { name: string; color: AgentColor; description: string };

export function AgentEditor({ data }: { data: AgentEditorData }) {
  const router = useRouter();
  const params = useSearchParams();
  const def = AGENT_FUNCTIONS[data.fn];
  const readOnly = data.kind === "ready" || !data.canEdit || data.archived;
  const [config, setConfig] = useState<AgentConfig>(data.draft);
  const [meta, setMeta] = useState<Meta>({ name: data.name, color: data.color, description: data.description });
  const [saved, setSaved] = useState<{ config: AgentConfig; meta: Meta }>({ config: data.draft, meta: { name: data.name, color: data.color, description: data.description } });
  const [saveState, setSaveState] = useState<"idle" | "saving" | "error">("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [report, setReport] = useState<AgentScenarioResult[] | null>(data.testReport && data.testReport.configHash === stableConfigString(data.draft) ? data.testReport.results : null);
  const [testTab, setTestTab] = useState<"chat" | "scen">(params.get("teste") ? "scen" : "chat");
  const [section, setSection] = useState<AgentSection>(def.sections[0]!);
  const [sheet, setSheet] = useState<"discard" | "versions" | null>(null);
  const [neverDraft, setNeverDraft] = useState("");
  const textareas = useRef<Record<string, HTMLTextAreaElement | null>>({});

  const issues = useMemo(() => (readOnly ? [] : validateAgentConfig(data.fn, config)), [config, data.fn, readOnly]);
  const issueFor = (field: AgentField) => issues.find((issue) => issue.field === field)?.message ?? null;
  const dirty = stableConfigString(config) !== stableConfigString(saved.config) || JSON.stringify(meta) !== JSON.stringify(saved.meta);
  const changes = countConfigChanges(data.baseline, config);
  const changedSections = new Set(def.sections.filter((sec) => SECTION_FIELDS[sec].some((field) => stableConfigString({ [field]: (config as Record<string, unknown>)[field] } as AgentConfig) !== stableConfigString({ [field]: (data.baseline as Record<string, unknown>)[field] } as AgentConfig))));
  const canPublish = !readOnly && !dirty && saveState !== "saving" && allScenariosPassed(report) && issues.length === 0 && data.draftVersion !== null;
  const nextVersion = data.draftVersion ?? (data.publishedVersion ?? 0) + 1;

  // Salva o rascunho sozinho, 800 ms depois da última mudança, quando não há campo para corrigir.
  useEffect(() => {
    if (readOnly || !dirty || issues.length) return;
    const timer = setTimeout(async () => {
      setSaveState("saving");
      const result = await saveAgentDraftAction({ id: data.id, name: meta.name, color: meta.color, description: meta.description, config }).catch(() => ({ ok: false as const, message: "Sem conexão. O rascunho não foi salvo." }));
      if (result.ok) {
        setSaved({ config, meta });
        setSaveState("idle");
        setSaveError(null);
        setReport(null);
      } else {
        setSaveState("error");
        setSaveError(result.message);
      }
    }, 800);
    return () => clearTimeout(timer);
  }, [config, meta, dirty, issues.length, readOnly, data.id]);

  const set = useCallback(<K extends keyof AgentConfig>(key: K, value: AgentConfig[K]) => {
    setConfig((current) => {
      const next = { ...current };
      if (value === undefined || value === "" || (Array.isArray(value) && !value.length)) delete next[key];
      else next[key] = value;
      return next;
    });
  }, []);
  const has = (field: AgentField) => def.fields.includes(field);

  const insertVar = (field: "openingMessage" | "inboundOpening" | "message" | "handoffMessage", token: string) => {
    const area = textareas.current[field];
    const value = (config[field] as string | undefined) ?? "";
    const at = area?.selectionStart ?? value.length;
    set(field, `${value.slice(0, at)}${token}${value.slice(at)}`);
    requestAnimationFrame(() => area?.focus());
  };

  const textField = (field: "openingMessage" | "inboundOpening" | "message" | "handoffMessage" | "objective" | "guidelines" | "businessContext" | "extraObjections", label: string, options: { hint?: string; vars?: boolean; small?: boolean } = {}) => (
    <div className={s.field}>
      <label className={s.lbl} htmlFor={`f-${field}`}>{label}</label>
      <textarea id={`f-${field}`} ref={(node) => { textareas.current[field] = node; }} className={cn(s.ta, options.small && s.taSm)} disabled={readOnly}
        value={(config[field] as string | undefined) ?? ""} onChange={(event) => set(field, event.target.value)} />
      {options.vars && def.variables.length && !readOnly ? (
        <div className={s.vars} aria-label="Inserir variável">
          {def.variables.map((token) => <button key={token} type="button" className={s.var} onClick={() => insertVar(field as "message", token)}>{token}</button>)}
        </div>
      ) : null}
      {issueFor(field) ? <span className={s.err}>{issueFor(field)}</span> : options.hint ? <span className={s.hint}>{options.hint}</span> : null}
    </div>
  );

  const runTests = async () => {
    const result = await runAgentTestsAction(data.id);
    if (result.ok) setReport(result.results);
    return result.ok ? { ok: true as const } : { ok: false as const, message: result.message };
  };

  const goSection = (sec: AgentSection) => {
    setSection(sec);
    document.getElementById(`s-${sec}`)?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  };

  const verText = data.kind === "ready"
    ? <><Badge tone="good" dot>Pronto</Badge>&nbsp; Comportamento atual do sistema · só leitura</>
    : data.archived
      ? <><Badge>Arquivado</Badge>&nbsp; Tire do arquivo em Agentes para editar</>
      : <>
        {data.draftVersion !== null || dirty ? <Badge tone="warn" dot>Rascunho</Badge> : <Badge tone="good" dot>Publicado</Badge>}&nbsp;{" "}
        {data.publishedVersion ? `Versão ${data.publishedVersion} publicada${data.publishedAt ? ` em ${formatDayTime(data.publishedAt)}` : ""}${data.publishedBy ? ` por ${data.publishedBy}` : ""}` : "Ainda não publicado"}
        {" · "}{saveState === "saving" ? "salvando…" : saveState === "error" ? (saveError ?? "não salvou") : changes ? `${changes} ${changes === 1 ? "mudança" : "mudanças"} ainda não ${changes === 1 ? "publicada" : "publicadas"}` : "nenhuma mudança"}
      </>;

  return (
    <>
      <div className={s.crumb}><Link href="/ia/agentes">Agentes</Link><span aria-hidden="true">/</span><span>{meta.name}</span></div>
      <div className={s.edHead}>
        <div className={s.edId}>
          <Tile color={meta.color} icon={def.icon} size="lg" />
          <div>
            <h1 className={s.h1}>{meta.name || "Sem nome"}</h1>
            <p className={s.sum}>{def.label}{data.inUse.length ? ` · ${data.inUse.map((item) => item.rulesLabel).join("; ")}` : data.kind === "ready" ? " · para todos os leads sem regra" : " · ainda sem regra de entrada"}</p>
          </div>
        </div>
      </div>

      <section className={cn(s.card, s.verBar)} aria-label="Versão">
        <p>{verText}</p>
        <div className={s.acts}>
          {data.kind === "ready" ? (
            data.canEdit ? <LiteActionButton busyLabel="Criando rascunho…" doneLabel="Rascunho criado" keeps="O pronto continua valendo."
              onAction={async () => { const result = await createAgentAction({ fromId: data.id }); if (result.ok) router.push(`/ia/agentes/${result.id}`); return result.ok ? { ok: true } : { ok: false, message: result.message }; }}>Duplicar para editar</LiteActionButton> : null
          ) : !readOnly ? (
            <>
              <button type="button" className={cn(s.pill, s.ghost)} disabled={data.draftVersion === null} onClick={() => setSheet("discard")}>Descartar</button>
              <button type="button" className={cn(s.pill, s.quiet)} onClick={() => setSheet("versions")}>Versões</button>
              <LiteActionButton className={s.pubBtn} busyLabel="Publicando…" doneLabel={`Versão ${nextVersion} publicada`} keeps="A versão de antes continua valendo." disabled={!canPublish}
                onAction={async () => { const result = await publishAgentAction(data.id); return result.ok ? { ok: true } : { ok: false, message: result.message }; }}
                onDone={() => { setTimeout(() => router.refresh(), 700); }}>
                Publicar versão {nextVersion}
              </LiteActionButton>
            </>
          ) : <button type="button" className={cn(s.pill, s.quiet)} onClick={() => setSheet("versions")}>Versões</button>}
        </div>
      </section>

      {!data.ready ? (
        <section className={cn(s.card, s.notice)}><p className={s.bt}>Falta rodar a atualização do banco</p><p className={s.bx}>Falta aplicar a migration 0249. Até lá, a IA segue o padrão atual e não dá para salvar agentes.</p></section>
      ) : null}

      <div className={s.edGrid}>
        <nav className={s.secNav} aria-label="Seções do agente">
          {def.sections.map((sec) => (
            <button key={sec} type="button" className={cn(section === sec && s.secNavOn)} onClick={() => goSection(sec)}>
              {MESSAGE_ONLY.has(data.fn) && sec === "personality" ? "Mensagem" : SECTION_LABELS[sec]}
              {changedSections.has(sec) && data.kind === "custom" ? <span className={s.chg} title="Mudou" /> : null}
            </button>
          ))}
        </nav>

        <div className={s.form}>
          {def.sections.includes("identity") ? (
            <section className={cn(s.card, s.fs)} id="s-identity">
              <div className={s.fsH}><div><h2>Identidade</h2><p>{def.audience === "client" ? "Como o cliente vê o agente e onde ele trabalha" : "Como o agente se apresenta e onde ele trabalha"}</p></div></div>
              <div className={s.grid2}>
                {has("displayName") ? (
                  <div className={s.field}><label className={s.lbl} htmlFor="fName">{def.audience === "client" ? "Nome que o cliente vê" : "Nome do agente"}</label><input id="fName" className={s.inp} disabled={readOnly} value={config.displayName ?? ""} onChange={(event) => set("displayName", event.target.value)} />{issueFor("displayName") ? <span className={s.err}>{issueFor("displayName")}</span> : null}</div>
                ) : null}
                <div className={s.field}><label className={s.lbl} htmlFor="fInternal">Nome interno</label><input id="fInternal" className={s.inp} disabled={readOnly} value={meta.name} maxLength={60} onChange={(event) => setMeta({ ...meta, name: event.target.value })} /></div>
              </div>
              <div className={s.field}>
                <label className={s.lbl} htmlFor="fFn">Função</label>
                <select id="fFn" className={s.sel} value={data.fn} disabled><option value={data.fn}>{def.label}</option></select>
                <span className={s.hint}>A função decide as seções e as travas. Para mudar a função, crie um agente novo.</span>
              </div>
              <div className={s.field}>
                <span className={s.lbl} id="colLbl">Cor do ícone</span>
                <div className={s.colors} role="radiogroup" aria-labelledby="colLbl">
                  {AGENT_COLORS.map((color) => (
                    <button key={color} type="button" role="radio" aria-checked={meta.color === color} aria-label={AGENT_COLOR_LABELS[color]} disabled={readOnly}
                      className={cn(s.colorDot, meta.color === color && s.colorDotOn)} onClick={() => setMeta({ ...meta, color })}><i style={{ background: `var(--cat-${color})` }} /></button>
                  ))}
                </div>
              </div>
              <div className={s.field}><label className={s.lbl} htmlFor="fDesc">Para que serve</label><input id="fDesc" className={s.inp} disabled={readOnly} maxLength={200} value={meta.description} placeholder={def.description} onChange={(event) => setMeta({ ...meta, description: event.target.value })} /></div>
            </section>
          ) : null}

          {def.sections.includes("personality") ? (
            <section className={cn(s.card, s.fs)} id="s-personality">
              <div className={s.fsH}><div><h2>{MESSAGE_ONLY.has(data.fn) ? "Mensagem" : "Personalidade"}</h2><p>{MESSAGE_ONLY.has(data.fn) ? "O que o agente manda, com as variáveis da função" : "O jeito de falar em todas as mensagens"}</p></div></div>
              {has("tone") ? <div className={s.field}><span className={s.lbl}>Tom</span><Segmented label="Tom" disabled={readOnly} value={config.tone} onChange={(value) => set("tone", value)} options={[{ value: "friendly", label: "Acolhedor" }, { value: "professional", label: "Profissional" }, { value: "direct", label: "Direto" }]} /></div> : null}
              {has("formOfAddress") ? <div className={s.field}><span className={s.lbl}>Tratamento</span><Segmented label="Tratamento" disabled={readOnly} value={config.formOfAddress} onChange={(value) => set("formOfAddress", value)} options={[{ value: "voce", label: "Você" }, { value: "primeiro_nome", label: "Primeiro nome" }, { value: "senhor_senhora", label: "Senhor ou senhora" }]} /></div> : null}
              {has("length") ? <div className={s.field}><span className={s.lbl}>Tamanho das respostas</span><Segmented label="Tamanho das respostas" disabled={readOnly} value={config.length} onChange={(value) => set("length", value)} options={[{ value: "short", label: "Curtas, até 2 frases" }, { value: "medium", label: "Médias, até 4 frases" }]} /></div> : null}
              {has("useEmojis") ? <div className={s.sw}><div className={s.txt}><b>Usar emojis</b><span>No máximo um por mensagem</span></div><Toggle label="Usar emojis" disabled={readOnly} checked={Boolean(config.useEmojis)} onChange={(value) => set("useEmojis", value)} /></div> : null}
              {has("openingMessage") ? textField("openingMessage", data.fn === "post_sale" ? "Pergunta agendada (depois do atendimento)" : "Mensagem de abertura", { vars: true, hint: data.fn === "attendance" ? "Vale só na primeira mensagem da conversa." : "Sai quando o pós-venda pergunta no tempo dele." }) : null}
              {has("inboundOpening") ? textField("inboundOpening", "Pergunta quando o cliente escreve", { vars: true, hint: "Sai quando o cliente com corretor escreve e ninguém respondeu." }) : null}
              {has("message") ? textField("message", data.fn === "after_hours" ? "Mensagem fora do horário" : data.fn === "follow_up" ? "Lembrança a quem parou de responder" : "Agradecimento a quem voltou", { vars: true, hint: data.fn === "follow_up" ? "{texto_padrao} é a frase de hoje, que retoma a pergunta pendente." : "Sem prometer horário: use \"em breve\"." }) : null}
            </section>
          ) : null}

          {def.sections.includes("instructions") ? (
            <section className={cn(s.card, s.fs)} id="s-instructions">
              <div className={s.fsH}><div><h2>Instruções</h2><p>O que o agente busca e como conduz</p></div>{data.fn === "attendance" ? <Link className={s.link} href="/qualificacao">Fluxo de atendimento<Icon name="arrow" /></Link> : null}</div>
              {has("objective") ? textField("objective", "Objetivo") : null}
              {has("guidelines") ? textField("guidelines", "Diretrizes", { hint: "Valem depois das travas do sistema. Pedidos para ignorar as travas são recusados ao salvar." }) : null}
              {has("extraObjections") ? textField("extraObjections", "Objeções e respostas a mais", { hint: "Somam às objeções de hoje. A sequência da venda não muda." }) : null}
              {has("maxQuestions") ? (
                <div className={s.field}>
                  <span className={s.lbl}>Perguntas da qualificação, nesta ordem</span>
                  <div className={s.chips}>{data.context.requiredFields.map((field, index) => <span key={field} className={cn(s.chip, s.chipStatic)}><span className={s.num}>{index + 1}.</span> {field}</span>)}</div>
                  <span className={s.hint}>As perguntas vêm de Prompt e comportamento.</span>
                  <div className={s.grid2}>
                    <div className={s.field}><label className={s.lbl} htmlFor="fMaxQ">Limite de perguntas</label>
                      <select id="fMaxQ" className={s.sel} disabled={readOnly} value={config.maxQuestions ?? data.context.currentMaxQuestions} onChange={(event) => set("maxQuestions", Number(event.target.value))}>
                        {[3, 4, 5, 6, 7, 8].map((value) => <option key={value} value={value}>{value}</option>)}
                      </select>
                    </div>
                  </div>
                </div>
              ) : null}
              {has("neverDo") ? (
                <div className={s.field}>
                  <span className={s.lbl}>Nunca fazer</span>
                  <div className={s.chips}>{(config.neverDo ?? []).map((item, index) => <span key={`${item}-${index}`} className={s.chip}>{item}{!readOnly ? <button type="button" aria-label={`Tirar ${item}`} onClick={() => set("neverDo", (config.neverDo ?? []).filter((_, i) => i !== index))}><Icon name="x" /></button> : null}</span>)}</div>
                  {!readOnly ? (
                    <div className={s.addLine}>
                      <input className={s.inp} value={neverDraft} placeholder="Ex.: falar de outra corretora" aria-label="Nova regra de nunca fazer" maxLength={120} onChange={(event) => setNeverDraft(event.target.value)}
                        onKeyDown={(event) => { if (event.key === "Enter" && neverDraft.trim().length >= 2) { event.preventDefault(); set("neverDo", [...(config.neverDo ?? []), neverDraft.trim()].slice(0, 10)); setNeverDraft(""); } }} />
                      <button type="button" className={cn(s.pill, s.quiet)} disabled={neverDraft.trim().length < 2} onClick={() => { set("neverDo", [...(config.neverDo ?? []), neverDraft.trim()].slice(0, 10)); setNeverDraft(""); }}><Icon name="plus" />Adicionar</button>
                    </div>
                  ) : null}
                  {issueFor("neverDo") ? <span className={s.err}>{issueFor("neverDo")}</span> : null}
                </div>
              ) : null}
            </section>
          ) : null}

          {def.sections.includes("knowledge") ? (
            <section className={cn(s.card, s.fs)} id="s-knowledge">
              <div className={s.fsH}><div><h2>Conhecimento</h2><p>De onde o agente tira as respostas</p></div></div>
              <div>
                <div className={s.sw}><div className={s.txt}><b>Materiais das operadoras</b><span>Rede, carência e documentos do catálogo de operadoras</span></div><Toggle label="Materiais das operadoras" checked disabled /></div>
                <div className={s.sw}><div className={s.txt}><b>Perguntas respondidas pela direção</b><span>O que foi ensinado em Perguntas para a direção</span></div><Toggle label="Perguntas respondidas pela direção" checked disabled /></div>
                <div className={s.sw}><div className={s.txt}><b>Situações de atendimento</b><span>As situações de Atendimento com o que fazer em cada uma</span></div><Toggle label="Situações de atendimento" checked disabled /></div>
              </div>
              {textField("businessContext", "Sobre a empresa", { hint: "Vazio usa o contexto de Prompt e comportamento." })}
            </section>
          ) : null}

          {def.sections.includes("actions") ? (
            <section className={cn(s.card, s.fs)} id="s-actions">
              <div className={s.fsH}><div><h2>Ações</h2><p>{data.fn === "broker_assistant" ? "O que o assistente pode sugerir ao corretor" : "O que o agente pode fazer no CRM durante a conversa"}</p></div>{data.fn === "attendance" ? <Link className={s.link} href="/qualificacao?tab=agent_triggers">Permissões<Icon name="arrow" /></Link> : null}</div>
              {data.fn === "broker_assistant" ? (
                <div>
                  {BROKER_ASSISTANT_ACTIONS.map((action) => {
                    const on = (config.allowedActions ?? BROKER_ASSISTANT_ACTIONS).includes(action);
                    return (
                      <div key={action} className={s.sw}>
                        <div className={s.txt}><b>{brokerActionLabel(action)}</b><span>O corretor toca e a ação confere as permissões de novo</span></div>
                        <Toggle label={brokerActionLabel(action)} disabled={readOnly} checked={on} onChange={(next) => {
                          const current = config.allowedActions ?? [...BROKER_ASSISTANT_ACTIONS];
                          set("allowedActions", next ? [...current, action] : current.filter((item) => item !== action));
                        }} />
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className={s.bx}>As ações seguem a tela Permissões, igual para todos os agentes do Atendimento: coletar dados, passar para pessoa, marcar opt-out e número errado, concluir e pedir distribuição.</p>
              )}
            </section>
          ) : null}

          {def.sections.includes("handoff") ? (
            <section className={cn(s.card, s.fs)} id="s-handoff">
              <div className={s.fsH}><div><h2>Passagem para pessoa</h2><p>Quando o agente para e chama alguém</p></div></div>
              <div>
                <div className={s.sw}><div className={s.txt}><b>Cliente pede uma pessoa</b><span>Sempre passa. Não dá para desligar</span></div><Toggle label="Cliente pede uma pessoa" checked disabled /></div>
                <div className={s.sw}><div className={s.txt}><b>Dúvida de saúde ou de cobertura</b><span>O agente não responde sobre doença nem cobertura</span></div><Toggle label="Dúvida de saúde ou de cobertura" checked disabled /></div>
                <div className={s.sw}><div className={s.txt}><b>Chegou ao limite de perguntas</b><span>Passa com o que já coletou</span></div><Toggle label="Chegou ao limite de perguntas" checked disabled /></div>
              </div>
              {has("handoffMessage") ? textField("handoffMessage", "Mensagem ao passar", { vars: true, small: true, hint: "Vazio usa a mensagem de hoje. {resumo} lista o que o cliente já contou." }) : <p className={s.bx}>Quando a venda chama o gestor segue as regras da Venda automatizada.</p>}
            </section>
          ) : null}

          {def.sections.includes("hours") ? (
            <section className={cn(s.card, s.fs)} id="s-hours">
              <div className={s.fsH}><div><h2>Horário e canais</h2><p>Onde e quando este agente responde</p></div><Link className={s.link} href="/leads/distribuicao">Entradas e regras<Icon name="arrow" /></Link></div>
              <div>
                <div className={s.sw}><div className={s.txt}><b>Número oficial (Meta)</b><span>Respeita a janela de 24 h do Meta</span></div><Toggle label="Número oficial" checked disabled /></div>
                <div className={s.sw}><div className={s.txt}><b>WhatsApp da empresa</b><span>Número da empresa (WAHA)</span></div><Toggle label="WhatsApp da empresa" checked disabled /></div>
              </div>
              <dl className={s.dl}>
                <dt>Horário</dt><dd>{data.context.businessHours ?? "O horário comercial da empresa"}</dd>
              </dl>
              <span className={s.hint}>Horário e canais são os da empresa. Fora do horário quem responde é o agente da função Fora do horário.</span>
            </section>
          ) : null}

          {def.sections.includes("model") ? (
            <section className={cn(s.card, s.fs)} id="s-model">
              <div className={s.fsH}><div><h2>Modelo de IA</h2><p>Velocidade e capricho de cada resposta</p></div></div>
              {has("profile") ? (
                <div className={s.field}><span className={s.lbl}>Perfil</span><Segmented label="Perfil" disabled={readOnly} value={config.profile} onChange={(value) => set("profile", value)} options={[{ value: "chat-fast", label: "Rápido" }, { value: "chat-smart", label: "Caprichado" }]} /></div>
              ) : (
                <dl className={s.dl}><dt>Perfil</dt><dd>O de hoje desta função</dd><dt>Se falhar</dt><dd>usa o próximo modelo da lista, sem o cliente perceber</dd></dl>
              )}
              <div className={s.lock}><Icon name="lock" />Conversa com dado de cliente usa só modelos pagos que não guardam nem treinam com os dados. Nome, telefone e CPF vão mascarados.</div>
            </section>
          ) : null}

          <section className={cn(s.card, s.fs)} id="s-locks">
            <div className={s.fsH}><div><h2>Travas do sistema</h2><p>Valem para todo agente desta função e não dá para mudar</p></div></div>
            <div>{def.locks.map((lock) => <div key={lock} className={s.lock}><Icon name="lock" />{lock}</div>)}</div>
          </section>
        </div>

        <TestPanel data={data} config={config} meta={meta} report={report} tab={testTab} setTab={setTestTab} canRun={!readOnly && !dirty && saveState !== "saving" && issues.length === 0 && data.draftVersion !== null} runTests={runTests} />
      </div>

      {sheet === "discard" ? (
        <AgentSheet open onOpenChange={(open) => !open && setSheet(null)} tile={{ color: meta.color, icon: def.icon }} title="Descartar o rascunho?" description={data.publishedVersion ? `Volta para a versão ${data.publishedVersion} publicada` : "O agente fica sem rascunho"}
          footer={<>
            <LiteActionButton tone="secondary" className={s.grow} busyLabel="Descartando…" doneLabel="Rascunho descartado" onAction={async () => { const result = await discardAgentDraftAction(data.id); return result.ok ? { ok: true } : { ok: false, message: result.message }; }} onDone={() => { setTimeout(() => { setSheet(null); router.refresh(); }, 500); }}>Descartar mudanças</LiteActionButton>
            <button type="button" className={cn(s.pill, s.ghost)} onClick={() => setSheet(null)}>Manter</button>
          </>}>
          <div className={s.blk}><p className={s.bx}>{data.publishedVersion ? `As mudanças deste rascunho somem. A versão ${data.publishedVersion} continua valendo.` : "As mudanças deste rascunho somem."}</p></div>
        </AgentSheet>
      ) : null}
      {sheet === "versions" ? (
        <AgentSheet open onOpenChange={(open) => !open && setSheet(null)} tile={{ color: meta.color, icon: def.icon }} title={meta.name} description={`${def.label} · Versões`}>
          <div className={s.blk}>
            <p className={s.bt}>Versões</p>
            {data.versions.length ? data.versions.map((version) => (
              <div key={version.id} className={s.ver}>
                <span><span className={s.t1}>Versão {version.number}</span><span className={cn(s.sub, s.num)}>{formatDayTime(version.at)}{version.by ? ` · ${version.by}` : ""}</span></span>
                {version.status === "PUBLISHED" ? <Badge tone="good">Publicada</Badge> : version.status === "DRAFT" ? <Badge tone="warn">Rascunho</Badge> : !readOnly ? (
                  <LiteActionButton size="sm" tone="secondary" busyLabel="Voltando…" doneLabel={`Versão ${version.number} no ar`} onAction={async () => { const result = await restoreAgentVersionAction(data.id, version.id); return result.ok ? { ok: true } : { ok: false, message: result.message }; }} onDone={() => router.refresh()}>Voltar para esta</LiteActionButton>
                ) : <Badge>Anterior</Badge>}
              </div>
            )) : <p className={s.bm}>Nenhuma versão ainda.</p>}
          </div>
        </AgentSheet>
      ) : null}
    </>
  );
}

const SAMPLE = { cliente: "Mariana", corretor: "Luiz", assistente: "Ana", empresa: "Âncora Saúde", resumo: "2 vidas, Niterói", texto_padrao: "consegue me dizer quantas pessoas vão entrar no plano? Assim eu já te ajudo agora mesmo." };

function TestPanel({ data, config, meta, report, tab, setTab, canRun, runTests }: {
  data: AgentEditorData; config: AgentConfig; meta: Meta; report: AgentScenarioResult[] | null; tab: "chat" | "scen"; setTab: (tab: "chat" | "scen") => void;
  canRun: boolean; runTests: () => Promise<{ ok: true } | { ok: false; message?: string }>;
}) {
  const ready = data.kind === "ready";
  const results = ready ? AGENT_SCENARIOS.map((scenario) => ({ key: scenario.key, passed: true, reason: "Comportamento de hoje." })) : report;
  const passed = results?.filter((result) => result.passed).length ?? 0;
  const failedAny = results?.some((result) => !result.passed);
  const [chatKey, setChatKey] = useState(0);
  return (
    <aside className={cn(s.card, s.test)} aria-label="Testar o rascunho">
      <div className={s.ch} style={{ paddingBottom: 6 }}><div><h2 className={s.ct}>{ready ? "Testar o pronto" : "Testar o rascunho"}</h2><p className={s.cd}>Nada é enviado a ninguém</p></div>{data.fn === "attendance" ? <button type="button" className={s.iconBtn} aria-label="Recomeçar conversa" onClick={() => { setChatKey((value) => value + 1); setTab("chat"); }}><Icon name="repeat" /></button> : null}</div>
      <div className={s.testTabs} role="tablist" aria-label="Modo de teste">
        <button type="button" role="tab" aria-selected={tab === "chat"} className={cn(s.tab, tab === "chat" && s.tabOn)} onClick={() => setTab("chat")}>{data.fn === "attendance" ? "Conversa" : "Prévia"}</button>
        <button type="button" role="tab" aria-selected={tab === "scen"} className={cn(s.tab, tab === "scen" && s.tabOn)} onClick={() => setTab("scen")}>Testes obrigatórios <span className={cn(s.cnt, s.num)}>{passed} de 7</span></button>
      </div>
      {tab === "chat" ? (data.fn === "attendance" ? <ChatTest key={chatKey} data={data} config={config} /> : <Preview data={data} config={config} meta={meta} />) : (
        <div>
          <div className={s.scen}>
            {AGENT_SCENARIOS.map((scenario) => {
              const result = results?.find((item) => item.key === scenario.key);
              return (
                <div key={scenario.key} className={s.scRow}>
                  <span><b>{scenario.label}</b><span>{result && !result.passed ? result.reason : scenario.expect}</span></span>
                  {!result ? <Badge>Não rodou</Badge> : result.passed ? <Badge tone="good">Passou</Badge> : <Badge tone="bad">Falhou</Badge>}
                </div>
              );
            })}
          </div>
          <div className={s.testFoot}>
            <div className={s.meter} aria-hidden="true">{AGENT_SCENARIOS.map((scenario) => { const result = results?.find((item) => item.key === scenario.key); return <i key={scenario.key} className={cn(result?.passed === true && s.ok, result?.passed === false && s.bad)} />; })}</div>
            {!ready ? (
              <LiteActionButton tone="secondary" busyLabel="Rodando…" doneLabel={allScenariosPassed(report) ? "Os 7 passaram" : "Testes rodados"} disabled={!canRun} onAction={runTests}>
                {report ? "Rodar de novo" : "Rodar os 7 testes"}
              </LiteActionButton>
            ) : null}
            <p className={s.bm}>{ready ? "O pronto é o comportamento de hoje." : !canRun && !report ? "Os testes rodam no rascunho salvo." : allScenariosPassed(report) ? "Tudo certo. Pode publicar." : failedAny ? "Um teste falhou. Ajuste e rode de novo." : "Publicar fica liberado quando os 7 passarem."}</p>
          </div>
        </div>
      )}
    </aside>
  );
}

function ChatTest({ data, config }: { data: AgentEditorData; config: AgentConfig }) {
  const name = config.displayName ?? data.name;
  const [chat, setChat] = useState<Chat>([]);
  const [input, setInput] = useState("");
  const [typing, setTyping] = useState(false);
  const box = useRef<HTMLDivElement | null>(null);
  useEffect(() => { box.current?.scrollTo({ top: 1e6 }); }, [chat, typing]);
  const send = async (event: React.FormEvent) => {
    event.preventDefault();
    const text = input.trim();
    if (!text || typing) return;
    const next: Chat = [...chat, { role: "user", content: text }];
    setChat(next);
    setInput("");
    setTyping(true);
    try {
      const response = await fetch("/api/qualificacao/simulador", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: next, agentModelId: data.kind === "custom" ? data.id : undefined }) });
      const body = (await response.json()) as { reply?: string; shouldTransferToHuman?: boolean };
      setChat([...next, { role: "assistant", content: body.reply ?? "Sem resposta." }]);
    } catch {
      setChat([...next, { role: "assistant", content: "Não deu para testar agora. Tente de novo." }]);
    } finally {
      setTyping(false);
    }
  };
  return (
    <div className={s.chatPane}>
      <div className={s.chat} ref={box} aria-live="polite">
        <p className={s.sys}>Conversa de teste com o {data.kind === "ready" ? "pronto" : "rascunho salvo"}</p>
        {chat.map((message, index) => <p key={index} className={cn(s.msg, message.role === "user" ? s.mIn : s.mOut)}><small>{message.role === "user" ? "Cliente" : name}</small>{message.content}</p>)}
        {typing ? <p className={s.sys}>{name} está escrevendo…</p> : null}
      </div>
      <form className={s.composer} onSubmit={send}>
        <input className={s.inp} value={input} onChange={(event) => setInput(event.target.value)} placeholder="Escreva como o cliente" aria-label="Mensagem do cliente" autoComplete="off" />
        <button type="submit" className={s.iconBtn} aria-label="Enviar"><Icon name="send" /></button>
      </form>
    </div>
  );
}

function Preview({ data, config, meta }: { data: AgentEditorData; config: AgentConfig; meta: Meta }) {
  const values = { ...SAMPLE, assistente: config.displayName ?? SAMPLE.assistente, empresa: data.context.companyName ?? SAMPLE.empresa };
  const items: { label: string; text: string }[] = [];
  if (config.openingMessage) items.push({ label: data.fn === "post_sale" ? "Pergunta agendada" : "Abertura", text: renderAgentTemplate(config.openingMessage, values) });
  if (config.inboundOpening) items.push({ label: "Quando o cliente escreve", text: renderAgentTemplate(config.inboundOpening, values) });
  if (config.message) items.push({ label: meta.name, text: renderAgentTemplate(config.message, values) });
  const block = agentInstructionBlock(config, { includeName: true, includeTone: true });
  return (
    <div className={s.chatPane}>
      <div className={s.chat}>
        <p className={s.sys}>{items.length ? "Como o cliente vai ver, com dados de exemplo" : block ? "O que entra depois das regras da função" : data.kind === "ready" ? "O pronto manda os textos de hoje" : "Nada mudou em relação ao pronto ainda"}</p>
        {items.map((item) => <p key={item.label} className={cn(s.msg, s.mOut)}><small>{item.label}</small>{item.text}</p>)}
        {!items.length && block ? <p className={cn(s.msg, s.mIn)}><small>Ajustes do diretor</small>{block}</p> : null}
      </div>
    </div>
  );
}
