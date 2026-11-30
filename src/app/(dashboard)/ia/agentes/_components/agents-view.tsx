"use client";

/**
 * IA › Agentes (30/11/2026): lista 1:1 com o artifact aprovado. Chave da área no topo, faixa de números, "Onde cada
 * agente atua" (clique troca ou separa por regra) e "Agentes" (prontos, meus e arquivados).
 */
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { LiteActionButton } from "@/components/lite/controls";
import {
  archiveAgentAction,
  assignAgentAction,
  createAgentAction,
  removeAssignmentAction,
  restoreAgentVersionAction,
  setAiAgentsEnabledAction,
  unarchiveAgentAction,
} from "@/features/ai-agents/actions";
import { AGENT_FUNCTIONS, type AgentFunctionKey } from "@/features/ai-agents/functions";
import type { AgentListItem, AgentOption, AgentsPageData, AgentFunctionView } from "@/features/ai-agents/queries";
import { cn } from "@/lib/utils";

import { AgentSheet, Badge, formatDayTime, Icon, Tile, Toggle } from "./agent-ui";
import s from "./agentes.module.css";

type Filter = "all" | "ready" | "mine" | "arch";
type SheetState =
  | { kind: "agent"; id: string }
  | { kind: "swap"; fn: AgentFunctionKey }
  | { kind: "new" }
  | { kind: "archived-blocked"; id: string }
  | { kind: "toggle"; next: boolean }
  | null;

const number = (value: number | null) => (value === null ? "—" : value.toLocaleString("pt-BR"));

function stateBadge(agent: AgentListItem) {
  if (agent.state === "archived") return <Badge>Arquivado</Badge>;
  if (agent.state === "draft_only") return <Badge tone="warn">Rascunho</Badge>;
  if (agent.state === "draft") return <Badge tone="warn">Rascunho em teste</Badge>;
  return <Badge tone="good">Publicado</Badge>;
}

function failed(result: { ok: boolean; message?: string }) {
  return result.ok ? { ok: true as const } : { ok: false as const, message: result.message };
}

export function AgentsView({ data }: { data: AgentsPageData }) {
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>("all");
  const [sheet, setSheet] = useState<SheetState>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const byId = useMemo(() => new Map(data.agents.map((agent) => [agent.id, agent])), [data.agents]);
  const fnById = useMemo(() => new Map(data.functions.map((fn) => [fn.key, fn])), [data.functions]);

  useEffect(() => {
    if (!menu) return;
    const close = (event: MouseEvent) => { if (!(event.target as HTMLElement).closest(`.${s.menu}`)) setMenu(null); };
    const esc = (event: KeyboardEvent) => { if (event.key === "Escape") setMenu(null); };
    document.addEventListener("click", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("click", close); document.removeEventListener("keydown", esc); };
  }, [menu]);

  const live = data.agents.filter((agent) => agent.state !== "archived");
  const counts = { all: live.length, ready: data.agents.filter((a) => a.kind === "ready").length, mine: live.filter((a) => a.kind === "custom").length, arch: data.agents.filter((a) => a.state === "archived").length };
  const list = data.agents.filter((agent) => filter === "all" ? agent.state !== "archived" : filter === "ready" ? agent.kind === "ready" : filter === "mine" ? agent.kind === "custom" && agent.state !== "archived" : agent.state === "archived");
  const openEditor = (id: string, test = false) => router.push(`/ia/agentes/${encodeURIComponent(id)}${test ? "?teste=1" : ""}`);
  const close = () => setSheet(null);

  const duplicate = async (id: string) => {
    const result = await createAgentAction({ fromId: id });
    if (result.ok) { close(); openEditor(result.id); }
    return failed(result);
  };

  const handoffRate = data.stats.conversations7d ? Math.round(((data.stats.handoffs7d ?? 0) / data.stats.conversations7d) * 1000) / 10 : null;

  return (
    <>
      {!data.ready ? (
        <section className={cn(s.card, s.notice)} aria-label="Banco">
          <p className={s.bt}>Falta rodar a atualização do banco</p>
          <p className={s.bx}>Falta aplicar a migration 0249 (docs/runbooks/sql/2026-11-30-ai-agentes-0249.sql). Até lá dá para ver os prontos, e a IA segue o padrão atual.</p>
        </section>
      ) : null}

      <section className={cn(s.card, s.keyCard)} aria-label="Chave dos agentes">
        <div className={s.keyText}>
          <b>{data.enabled ? "Agentes ligados" : "Agentes desligados: a IA segue o padrão atual"}</b>
          <span>
            {data.enabled ? "Agentes personalizados valem para os leads das regras deles. O resto segue com os prontos." : "Nenhuma função muda. Dá para montar e testar agentes; eles só valem depois de ligar."}
            {data.lastToggle ? ` ${data.lastToggle.enabled ? "Ligados" : "Desligados"} por ${data.lastToggle.by ?? "alguém da equipe"} em ${formatDayTime(data.lastToggle.at)}.` : ""}
          </span>
        </div>
        <Toggle checked={data.enabled} label="Agentes ligados" disabled={!data.canEdit} onChange={(next) => setSheet({ kind: "toggle", next })} />
      </section>

      <section className={cn(s.card, s.strip)} aria-label="Últimos 7 dias">
        <div className={s.stat}><p className={s.sl}>Funções com agente</p><p className={s.sv}>{data.functions.length} de {data.functions.length}</p><p className={s.sd}>{data.stats.customFunctions} com agente personalizado</p></div>
        <div className={s.stat}><p className={s.sl}>Conversas em 7 dias</p><p className={s.sv}>{number(data.stats.conversations7d)}</p><p className={s.sd}>no Atendimento</p></div>
        <div className={s.stat}><p className={s.sl}>Passaram para pessoa</p><p className={s.sv}>{handoffRate === null ? "—" : `${handoffRate.toLocaleString("pt-BR")}%`}</p><p className={s.sd}>{number(data.stats.handoffs7d)} conversas</p></div>
        <div className={s.stat}><p className={s.sl}>Rascunhos</p><p className={s.sv}>{data.stats.drafts}</p><p className={s.sd}>{data.stats.draftHint ?? "nenhum esperando teste"}</p></div>
      </section>

      <section className={s.card} aria-labelledby="fnTitle">
        <div className={s.ch}>
          <div><h2 className={s.ct} id="fnTitle">Onde cada agente atua</h2><p className={s.cd}>Cada função usa um agente. Toque para separar por fila, campanha ou tipo de lead.</p></div>
        </div>
        <div className={cn(s.row, s.th, s.fnRow)}><span>Função</span><span>Agente ativo</span><span>Versão</span><span className={s.r}>Conversas 7 d</span><span>Situação</span><span /></div>
        {data.functions.map((fn) => {
          const extra = fn.assignments.length;
          return (
            <div key={fn.key} className={cn(s.row, s.fnRow, s.click)} tabIndex={0} role="button" aria-label={`Trocar agente de ${fn.label}`}
              onClick={() => setSheet({ kind: "swap", fn: fn.key })}
              onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setSheet({ kind: "swap", fn: fn.key }); } }}>
              <span className={s.who}><Tile color={fn.color} icon={fn.icon} /><span style={{ minWidth: 0 }}><span className={s.t1}>{fn.label}</span><span className={s.sub}>{fn.description}</span></span></span>
              <span className={s.hideM} style={{ minWidth: 0 }}>
                <span className={s.t1}>{fn.readyName}</span>
                <span className={s.sub}>{extra ? `${fn.assignments.map((item) => item.modelName).join(", ")} por regra` : "para todos os leads"}</span>
              </span>
              <span className={cn(s.muted, s.hideM)}>Pronto</span>
              <span className={cn(s.r, s.num, s.hideM)}>{number(fn.conversations7d)}</span>
              <span className={s.hideM}>{extra ? <Badge tone="good">Com regra</Badge> : <Badge tone="good">Ativo</Badge>}</span>
              <span className={s.r}><span className={cn(s.mobOnly, s.badge)} style={{ marginRight: 4 }}>{fn.readyName}</span><Icon name="chevron" className={s.hideM} style={{ width: 16, height: 16, color: "var(--fg3)" }} /></span>
            </div>
          );
        })}
      </section>

      <section className={s.card} aria-labelledby="agTitle">
        <div className={s.ch}>
          <div><h2 className={s.ct} id="agTitle">Agentes</h2><p className={s.cd}>Os prontos repetem o comportamento de hoje. Duplique um para personalizar.</p></div>
        </div>
        <div className={s.tabs} role="tablist" aria-label="Filtrar agentes">
          {([["all", "Todos", counts.all], ["ready", "Prontos", counts.ready], ["mine", "Meus", counts.mine], ["arch", "Arquivados", counts.arch]] as const).map(([key, label, count]) => (
            <button key={key} type="button" role="tab" aria-selected={filter === key} className={cn(s.tab, filter === key && s.tabOn)} onClick={() => setFilter(key)}>
              {label} <span className={cn(s.cnt, s.num)}>{count}</span>
            </button>
          ))}
        </div>
        <div className={cn(s.row, s.th, s.agRow)}><span>Agente</span><span>Função</span><span>Tipo</span><span>Em uso</span><span>Atualizado</span><span>Situação</span><span /></div>
        {list.length ? list.map((agent) => {
          const fn = AGENT_FUNCTIONS[agent.fn];
          const editable = agent.kind === "custom";
          return (
            <div key={agent.id} className={cn(s.row, s.agRow, s.click)} tabIndex={0} role="button" aria-label={`Abrir ${agent.name}`}
              onClick={(event) => { if ((event.target as HTMLElement).closest(`.${s.menuWrap}`)) return; setSheet({ kind: "agent", id: agent.id }); }}
              onKeyDown={(event) => { if ((event.key === "Enter" || event.key === " ") && event.target === event.currentTarget) { event.preventDefault(); setSheet({ kind: "agent", id: agent.id }); } }}>
              <span className={s.who}><Tile color={agent.color} icon={fn.icon} size="sm" /><span style={{ minWidth: 0 }}><span className={s.t1}>{agent.name}</span><span className={s.sub}>{agent.description || fn.description}</span></span></span>
              <span className={cn(s.ell, s.hideM)}>{fn.label}</span>
              <span className={s.hideM}><Badge>{agent.kind === "ready" ? "Pronto" : "Personalizado"}</Badge></span>
              <span className={cn(s.ell, s.muted, s.hideM)}>{agent.inUse}</span>
              <span className={cn(s.muted, s.num, s.hideM)}>{agent.updatedAt ? formatDayTime(agent.updatedAt) : "Hoje do sistema"}</span>
              <span className={s.hideM}>{stateBadge(agent)}</span>
              <span className={cn(s.menuWrap, s.r)}>
                <button type="button" className={s.iconBtn} aria-label={`Mais ações de ${agent.name}`} aria-haspopup="menu" aria-expanded={menu === agent.id}
                  onClick={(event) => { event.stopPropagation(); setMenu(menu === agent.id ? null : agent.id); }}>
                  <Icon name="more" />
                </button>
                {menu === agent.id ? (
                  <div className={s.menu} role="menu">
                    {editable && agent.state !== "archived" ? <button type="button" role="menuitem" onClick={() => { setMenu(null); openEditor(agent.id); }}><Icon name="edit" />Editar</button> : null}
                    <button type="button" role="menuitem" onClick={() => { setMenu(null); openEditor(agent.id, true); }}><Icon name="play" />Testar</button>
                    {data.canEdit ? <button type="button" role="menuitem" onClick={() => { setMenu(null); void duplicate(agent.id); }}><Icon name="copy" />Duplicar</button> : null}
                    {editable && data.canEdit && agent.state !== "archived" ? (
                      <><hr /><button type="button" role="menuitem" className={s.danger} onClick={() => { setMenu(null); if (agent.inUseCount) setSheet({ kind: "archived-blocked", id: agent.id }); else void archiveAgentAction(agent.id).then(() => router.refresh()); }}><Icon name="archive" />Arquivar</button></>
                    ) : null}
                    {editable && data.canEdit && agent.state === "archived" ? <button type="button" role="menuitem" onClick={() => { setMenu(null); void unarchiveAgentAction(agent.id).then(() => router.refresh()); }}><Icon name="archive" />Tirar do arquivo</button> : null}
                  </div>
                ) : null}
              </span>
            </div>
          );
        }) : <div className={cn(s.row, s.emptyRow)}><p className={s.bx}>{filter === "arch" ? "Nenhum agente arquivado." : "Nenhum agente personalizado ainda. Duplique um pronto para começar."}</p></div>}
        <p className={s.foot}>{filter === "ready" ? "Prontos não dão para editar: duplique para personalizar." : `${list.length} agentes`}</p>
      </section>

      {/* ------------------------------------------------------------ gavetas */}
      {sheet?.kind === "agent" && byId.get(sheet.id) ? (
        <AgentDetailSheet agent={byId.get(sheet.id)!} canEdit={data.canEdit} onClose={close} onOpen={openEditor} onDuplicate={duplicate} />
      ) : null}
      {sheet?.kind === "swap" && fnById.get(sheet.fn) ? (
        <SwapSheet fn={fnById.get(sheet.fn)!} agents={data.agents.filter((agent) => agent.fn === sheet.fn && agent.kind === "custom" && agent.state !== "archived")} options={data.options} canEdit={data.canEdit} ready={data.ready} onClose={close} onDone={() => router.refresh()} />
      ) : null}
      {sheet?.kind === "new" ? <NewAgentSheet onClose={close} onCreated={(id) => { close(); openEditor(id); }} /> : null}
      {sheet?.kind === "archived-blocked" && byId.get(sheet.id) ? (
        <AgentSheet open onOpenChange={(open) => !open && close()} tile={{ color: byId.get(sheet.id)!.color, icon: AGENT_FUNCTIONS[byId.get(sheet.id)!.fn].icon }} title={`${byId.get(sheet.id)!.name} está em uso`} description="Tire o agente das regras da função antes de arquivar"
          footer={<button type="button" className={cn(s.pill, s.primary)} style={{ flex: 1 }} onClick={() => setSheet({ kind: "swap", fn: byId.get(sheet.id)!.fn })}>Trocar agente de {AGENT_FUNCTIONS[byId.get(sheet.id)!.fn].label}</button>}>
          <div className={s.blk}><p className={s.bt}>Onde está em uso</p><p className={s.bx}>{byId.get(sheet.id)!.inUse}. Se tirar a regra, esses leads voltam para o pronto.</p></div>
        </AgentSheet>
      ) : null}
      {sheet?.kind === "toggle" ? (
        <AgentSheet open onOpenChange={(open) => !open && close()} tile={{ color: "blue", icon: "spark" }} title={sheet.next ? "Ligar os agentes?" : "Desligar os agentes?"} description={sheet.next ? "Os agentes personalizados passam a valer nas regras deles" : "Toda função volta ao padrão atual na próxima mensagem"}
          footer={<>
            <LiteActionButton busyLabel={sheet.next ? "Ligando…" : "Desligando…"} doneLabel={sheet.next ? "Agentes ligados" : "Agentes desligados"} keeps="Nada mudou na IA." className={s.grow}
              onAction={async () => failed(await setAiAgentsEnabledAction(sheet.next))} onDone={() => { setTimeout(() => { close(); router.refresh(); }, 600); }}>
              {sheet.next ? "Ligar os agentes" : "Desligar os agentes"}
            </LiteActionButton>
            <button type="button" className={cn(s.pill, s.quiet)} onClick={close}>Cancelar</button>
          </>}>
          <div className={s.blk}>
            <p className={s.bt}>O que muda</p>
            <p className={s.bx}>{sheet.next
              ? "Com os agentes ligados, cada lead que bate numa regra é atendido pelo agente personalizado da regra. Os demais seguem com os prontos, iguais a hoje. Se um agente falhar, ele sai sozinho e o pronto volta."
              : "Com os agentes desligados, Atendimento, Venda, Pós-venda, Reativação, Follow-up, Fora do horário, Sasá e Agente da direção voltam ao padrão atual. Os agentes e as regras ficam guardados para ligar de novo."}</p>
          </div>
        </AgentSheet>
      ) : null}

      <NewAgentTrigger canEdit={data.canEdit} onOpen={() => setSheet({ kind: "new" })} />
    </>
  );
}

/** O "Novo agente" mora no cabeçalho (ComercialPage); este gatilho escuta o clique de lá. */
function NewAgentTrigger({ canEdit, onOpen }: { canEdit: boolean; onOpen: () => void }) {
  const onOpenRef = useRef(onOpen);
  useEffect(() => { onOpenRef.current = onOpen; });
  useEffect(() => {
    if (!canEdit) return;
    const handler = () => onOpenRef.current();
    window.addEventListener("ai-agents:new", handler);
    return () => window.removeEventListener("ai-agents:new", handler);
  }, [canEdit]);
  return null;
}

export function NewAgentButton({ canEdit }: { canEdit: boolean }) {
  if (!canEdit) return null;
  return (
    <button type="button" className={cn(s.pill, s.primary, s.newBtn)} onClick={() => window.dispatchEvent(new Event("ai-agents:new"))}>
      <Icon name="plus" />Novo agente
    </button>
  );
}

function AgentDetailSheet({ agent, canEdit, onClose, onOpen, onDuplicate }: { agent: AgentListItem; canEdit: boolean; onClose: () => void; onOpen: (id: string, test?: boolean) => void; onDuplicate: (id: string) => Promise<{ ok: true } | { ok: false; message?: string }> }) {
  const router = useRouter();
  const fn = AGENT_FUNCTIONS[agent.fn];
  return (
    <AgentSheet open onOpenChange={(open) => !open && onClose()} tile={{ color: agent.color, icon: fn.icon }} title={agent.name} description={`${fn.label} · ${agent.kind === "ready" ? "Pronto" : "Personalizado"}`}
      footer={agent.kind === "custom" ? (
        <>
          {agent.state !== "archived" ? <button type="button" className={cn(s.pill, s.primary)} style={{ flex: 1 }} onClick={() => onOpen(agent.id)}><Icon name="edit" />Editar</button> : null}
          {canEdit ? <LiteActionButton tone="secondary" busyLabel="Duplicando…" doneLabel="Cópia criada" onAction={() => onDuplicate(agent.id)}>Duplicar</LiteActionButton> : null}
        </>
      ) : (
        <>
          {canEdit ? <LiteActionButton className={s.grow} busyLabel="Criando rascunho…" doneLabel="Rascunho criado" keeps="O pronto continua valendo." onAction={() => onDuplicate(agent.id)}>Duplicar para editar</LiteActionButton> : null}
          <button type="button" className={cn(s.pill, s.quiet)} onClick={() => onOpen(agent.id, true)}><Icon name="play" />Testar</button>
        </>
      )}>
      <div className={s.blk}><p className={s.bt}>O que faz</p><p className={s.bx}>{agent.description || fn.description}</p></div>
      {agent.kind === "custom" ? (
        <div className={s.blk}><p className={s.bt}>Últimos 7 dias</p><div className={s.minis}><div className={s.mini}><b>{agent.uses7d.toLocaleString("pt-BR")}</b><span>mensagens com ele</span></div><div className={s.mini}><b>{agent.fallbacks7d.toLocaleString("pt-BR")}</b><span>caíram no padrão</span></div><div className={s.mini}><b>{agent.inUseCount}</b><span>regras ativas</span></div></div></div>
      ) : null}
      <dl className={cn(s.blk, s.dl)}>
        <dt>Onde atua</dt><dd>{agent.inUse}</dd>
        <dt>Função</dt><dd>{fn.label}</dd>
        <dt>Atualizado</dt><dd className={s.num}>{agent.updatedAt ? formatDayTime(agent.updatedAt) : "Hoje do sistema"}</dd>
      </dl>
      <div className={s.blk}>
        <p className={s.bt}>Versões</p>
        {agent.kind === "ready" ? (
          <div className={s.ver}><span>Comportamento atual do sistema</span><Badge tone="good">Em uso</Badge></div>
        ) : agent.versions.length ? agent.versions.map((version) => (
          <div key={version.id} className={s.ver}>
            <span><span className={s.t1}>Versão {version.number}</span><span className={cn(s.sub, s.num)}>{formatDayTime(version.at)}{version.by ? ` · ${version.by}` : ""}</span></span>
            {version.status === "PUBLISHED" ? <Badge tone="good">Publicada</Badge> : version.status === "DRAFT" ? <Badge tone="warn">Rascunho</Badge> : canEdit ? (
              <LiteActionButton size="sm" tone="secondary" busyLabel="Voltando…" doneLabel={`Versão ${version.number} no ar`} onAction={async () => failed(await restoreAgentVersionAction(agent.id, version.id))} onDone={() => router.refresh()}>Voltar para esta</LiteActionButton>
            ) : <Badge>Anterior</Badge>}
          </div>
        )) : <p className={s.bm}>Nenhuma versão ainda.</p>}
      </div>
    </AgentSheet>
  );
}

function RuleSelect({ label, options, values, onChange, disabled }: { label: string; options: AgentOption[]; values: string[]; onChange: (values: string[]) => void; disabled?: boolean }) {
  const name = (id: string) => options.find((option) => option.id === id)?.label ?? id;
  return (
    <div className={s.field}>
      <label className={s.lbl}>{label}</label>
      <select className={s.sel} value="" disabled={disabled || !options.length} onChange={(event) => { const id = event.target.value; if (id && !values.includes(id)) onChange([...values, id]); }}>
        <option value="">{options.length ? "Escolher…" : "Nada cadastrado"}</option>
        {options.filter((option) => !values.includes(option.id)).map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
      </select>
      {values.length ? (
        <div className={s.chips}>{values.map((id) => <span key={id} className={s.chip}>{name(id)}<button type="button" aria-label={`Tirar ${name(id)}`} onClick={() => onChange(values.filter((value) => value !== id))}><Icon name="x" /></button></span>)}</div>
      ) : null}
    </div>
  );
}

function SwapSheet({ fn, agents, options, canEdit, ready, onClose, onDone }: { fn: AgentFunctionView; agents: AgentListItem[]; options: AgentsPageData["options"]; canEdit: boolean; ready: boolean; onClose: () => void; onDone: () => void }) {
  const publishable = agents.filter((agent) => agent.publishedVersion !== null);
  const [adding, setAdding] = useState(false);
  const [modelId, setModelId] = useState(publishable[0]?.id ?? "");
  const [rules, setRules] = useState({ queueIds: [] as string[], campaignIds: [] as string[], leadTypes: [] as string[], userIds: [] as string[] });
  const leadBased = AGENT_FUNCTIONS[fn.key].audience === "client";
  const hasRule = rules.queueIds.length + rules.campaignIds.length + rules.leadTypes.length + rules.userIds.length > 0;
  return (
    <AgentSheet open onOpenChange={(open) => !open && onClose()} tile={{ color: fn.color, icon: fn.icon }} title={fn.label} description={fn.description}
      footer={adding ? (
        <>
          <LiteActionButton className={s.grow} busyLabel="Salvando…" doneLabel="Regra salva" keeps="Os leads seguem com o agente de antes." disabled={!modelId || !hasRule}
            onAction={async () => failed(await assignAgentAction({ fn: fn.key, modelId, rules }))} onDone={() => { setTimeout(() => { setAdding(false); setRules({ queueIds: [], campaignIds: [], leadTypes: [], userIds: [] }); onDone(); }, 500); }}>
            Salvar agente da função
          </LiteActionButton>
          <button type="button" className={cn(s.pill, s.quiet)} onClick={() => setAdding(false)}>Cancelar</button>
        </>
      ) : <button type="button" className={cn(s.pill, s.quiet)} style={{ flex: 1 }} onClick={onClose}>Fechar</button>}>
      <div className={s.blk}>
        <p className={s.bt}>Agente para todos os leads</p>
        <label className={cn(s.opt, s.optStatic)}>
          <input type="radio" name="swapAg" checked readOnly />
          <span className={s.grow}><span className={s.t1}>{fn.readyName}</span><span className={s.sub}>Pronto · o comportamento de hoje</span></span>
        </label>
        <p className={s.bm}>Agente personalizado entra por regra: comece por uma {leadBased ? "fila" : "pessoa"}. Conversas que já começaram continuam com o agente de antes.</p>
      </div>
      <div className={s.blk}>
        <div className={s.rowLine}>
          <p className={s.bt}>Regras de entrada</p>
          {canEdit && ready && !adding ? <button type="button" className={cn(s.pill, s.ghost, s.smallPill)} onClick={() => setAdding(true)} disabled={!publishable.length}><Icon name="plus" />Regra</button> : null}
        </div>
        {fn.assignments.length ? fn.assignments.map((item) => (
          <div key={item.id} className={cn(s.opt, s.optStatic)}>
            <Tile color={fn.color} icon={fn.icon} size="sm" />
            <span className={s.grow}><span className={s.t1}>{item.modelName}</span><span className={cn(s.sub, s.wrap)}>{item.rulesLabel}</span></span>
            {canEdit ? <button type="button" className={s.iconBtn} aria-label={`Tirar regra de ${item.modelName}`} onClick={() => { void removeAssignmentAction(item.id).then(onDone); }}><Icon name="x" /></button> : null}
          </div>
        )) : <p className={s.bx}>Nenhuma regra. Use para ter um agente diferente por {leadBased ? "fila, campanha ou tipo de lead" : "pessoa"}.</p>}
        {!publishable.length && canEdit ? <p className={s.bm}>Publique um agente desta função para criar uma regra.</p> : null}
        {adding ? (
          <>
            <div className={s.field}>
              <label className={s.lbl} htmlFor="ruleAgent">Agente</label>
              <select id="ruleAgent" className={s.sel} value={modelId} onChange={(event) => setModelId(event.target.value)}>
                {publishable.map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
              </select>
            </div>
            {leadBased ? (
              <>
                <RuleSelect label="Filas" options={options.queues} values={rules.queueIds} onChange={(queueIds) => setRules({ ...rules, queueIds })} />
                <RuleSelect label="Campanhas" options={options.campaigns} values={rules.campaignIds} onChange={(campaignIds) => setRules({ ...rules, campaignIds })} />
                <RuleSelect label="Tipo de lead" options={options.leadTypes} values={rules.leadTypes} onChange={(leadTypes) => setRules({ ...rules, leadTypes })} />
              </>
            ) : (
              <RuleSelect label="Pessoas" options={options.people} values={rules.userIds} onChange={(userIds) => setRules({ ...rules, userIds })} />
            )}
            <p className={s.bm}>Comece por uma {leadBased ? "fila" : "pessoa"}. Os demais leads seguem com o pronto.</p>
          </>
        ) : null}
      </div>
      {fn.conversations7d !== null ? (
        <div className={s.blk}><p className={s.bt}>Últimos 7 dias</p><div className={s.minis}><div className={s.mini}><b>{fn.conversations7d.toLocaleString("pt-BR")}</b><span>conversas</span></div><div className={s.mini}><b>{fn.conversations7d ? `${Math.round(((fn.handoffs7d ?? 0) / fn.conversations7d) * 100)}%` : "—"}</b><span>para pessoa</span></div><div className={s.mini}><b>{fn.assignments.length}</b><span>regras</span></div></div></div>
      ) : null}
    </AgentSheet>
  );
}

function NewAgentSheet({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const [fn, setFn] = useState<AgentFunctionKey>("attendance");
  return (
    <AgentSheet open onOpenChange={(open) => !open && onClose()} tile={{ color: "blue", icon: "plus" }} title="Novo agente" description="Comece de um pronto: ele já traz as travas da função"
      footer={<LiteActionButton className={s.grow} busyLabel="Criando rascunho…" doneLabel="Rascunho criado" keeps="Nada mudou na IA."
        onAction={async () => { const result = await createAgentAction({ fn }); if (result.ok) onCreated(result.id); return failed(result); }}>Criar rascunho</LiteActionButton>}>
      <div className={s.blk}>
        <p className={s.bt}>Para qual função?</p>
        {(Object.keys(AGENT_FUNCTIONS) as AgentFunctionKey[]).map((key) => {
          const def = AGENT_FUNCTIONS[key];
          return (
            <label key={key} className={s.opt}>
              <input type="radio" name="newFn" value={key} checked={fn === key} onChange={() => setFn(key)} />
              <Tile color={def.color} icon={def.icon} size="sm" />
              <span className={s.grow}><span className={s.t1}>{def.label}</span><span className={s.sub}>{def.description}</span></span>
            </label>
          );
        })}
      </div>
    </AgentSheet>
  );
}
