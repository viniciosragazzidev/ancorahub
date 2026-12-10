"use client";

/**
 * Cargos e permissões 1:1 (28/11/2026, artifact "Equipe", prancheta Cargos): título com "Novo cargo" como único
 * primário, faixa de quatro números, tabela (cargo, pessoas, permissões resumidas, abrangência, estado, atualizado)
 * com busca, abas de estado e paginação de 20, e a gaveta do cargo (molde da gaveta do lead) com identidade,
 * permissões agrupadas com chaves, telas e membros. Mesmos dados (getCustomRolesWorkspace), Server Actions e regras.
 *
 * Feedback (FEEDBACK.md, nível 1): salvar e arquivar mostram o envio no botão; depois que o servidor confirma, a
 * gaveta fecha e a confirmação aparece na lista de cargos. A falha fica na gaveta, com a causa e "Tentar de novo".
 * Aplicar um modelo é nível 0: o aviso aparece ao lado dos modelos, sem som.
 */
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Archive, BadgeCheck, FilePen, Users } from "@/components/icons";

import { StatusDot } from "@/components/lite/vivo";

import { DotsIcon, PlMenu, PlSheet } from "@/app/(dashboard)/leads/distribuicao/plantao/_components/plantoes-1a1-kit";
import { Switch } from "@/components/arc/switch/switch";
import { LiteSelect } from "@/components/lite/controls";
import { liteDateFormatter } from "@/components/lite/format/date";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ComercialPage, FilterTabs, ListFoot, SearchField, StatStrip, cm } from "@/features/comercial-lite/comercial-kit";
import { roleScopeLabel } from "@/features/custom-roles/member-scope";
import type { RouteDefinition } from "@/features/custom-roles/routes";
import { isRoutePermission, routePermissionKey } from "@/features/custom-roles/routes";
import { AREAS_SEM_CORTE_FINO, CARGO_MODELOS, completarAreas, telasDoCargo } from "@/features/custom-roles/presets";
import { cn } from "@/lib/utils";

import t from "../../_components/team-1a1.module.css";
import x from "../../_components/equipe-sec-1a1.module.css";
import { archiveCustomRoleAction, saveCustomRoleAction } from "../actions";
import { ActionNote, BusyLabel, useActionStatus } from "./action-status-lite";

export type CargoCapability = { key: string; label: string; description: string; category: string; delegable: boolean; scopes: readonly string[] };
export type CargoRole = {
  id: string;
  name: string;
  description: string | null;
  color: string;
  icon: string;
  scope: "none" | "own" | "branch" | "tenant";
  status: "draft" | "active" | "archived";
  version: number;
  updatedAt: Date | string;
  memberCount: number;
  members?: { id: string; name: string; role: string }[];
  permissions: string[];
};

const STATUS: Record<CargoRole["status"], { label: string; tone?: "good" | "warn" }> = {
  active: { label: "Ativo", tone: "good" },
  draft: { label: "Rascunho", tone: "warn" },
  archived: { label: "Arquivado" },
};
const SCOPE_OPTIONS: Array<{ value: CargoRole["scope"]; label: string }> = [
  { value: "tenant", label: "Empresa inteira: sem restrição nem vínculo obrigatório" },
  { value: "branch", label: "Uma unidade: vincula o profissional à própria filial" },
  { value: "own", label: "Só os próprios dados: visão restrita ao próprio trabalho" },
  { value: "none", label: "Administrativo: não opera registros gerais" },
];
const PAGE_SIZE = 20;
const COLUMNS = "minmax(0,2.4fr) 80px minmax(0,1.3fr) minmax(0,1.1fr) 110px 110px 36px";
const updatedDate = liteDateFormatter({ dateStyle: "short" });

const sentence = (text: string) => text.charAt(0).toLocaleUpperCase("pt-BR") + text.slice(1).toLocaleLowerCase("pt-BR");

function group<T extends { category: string }>(items: readonly T[]) {
  return Object.entries(items.reduce<Record<string, T[]>>((acc, item) => {
    (acc[item.category] ??= []).push(item);
    return acc;
  }, {}));
}

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

/** Permissões resumidas da linha: "2 permissões · 1 tela". */
export function permissionSummary(permissions: string[]) {
  const routes = permissions.filter(isRoutePermission).length;
  const caps = permissions.length - routes;
  if (!caps && !routes) return "Nenhuma permissão";
  return `${plural(caps, "permissão", "permissões")} · ${routes ? plural(routes, "tela", "telas") : "nenhuma tela"}`;
}

function StatusBadge({ status }: { status: CargoRole["status"] }) {
  const info = STATUS[status];
  return <StatusDot tone={info.tone === "good" ? "success" : info.tone === "warn" ? "warning" : "neutral"}>{info.label}</StatusDot>;
}

function ToggleRow({ id, title, description, detail, checked, onToggle }: { id: string; title: string; description: string; detail?: string; checked: boolean; onToggle: () => void }) {
  return (
    <li className={x.tg}>
      <label htmlFor={id} className={x.tgText}>
        <span className={cm.t1}>{title}</span>
        <span className={cm.sub} style={{ whiteSpace: "normal" }}>{description}</span>
        {detail ? <span className={x.path}>{detail}</span> : null}
      </label>
      <Switch id={id} checked={checked} onCheckedChange={onToggle} aria-label={title} />
    </li>
  );
}

function RoleEditor({ editing, catalog, routeCatalog, enabled, open, onClose, onSaved }: {
  editing: CargoRole | null;
  catalog: CargoCapability[];
  routeCatalog: readonly RouteDefinition[];
  enabled: boolean;
  open: boolean;
  onClose: () => void;
  /** Confirmação na lista depois que a gaveta fecha. */
  onSaved?: (label: string) => void;
}) {
  const [name, setName] = useState(editing?.name ?? "");
  const [description, setDescription] = useState(editing?.description ?? "");
  const [status, setStatus] = useState<"draft" | "active">(editing?.status === "active" ? "active" : "draft");
  const [scope, setScope] = useState<CargoRole["scope"]>(editing?.scope ?? "tenant");
  const [selected, setSelected] = useState<string[]>(editing?.permissions ?? []);
  const [tab, setTab] = useState("identidade");
  const { status: feedback, run, clear } = useActionStatus();
  const [appliedModel, setAppliedModel] = useState<string | null>(null);
  const pending = feedback.save?.state === "busy";
  const archiving = feedback.archive?.state === "busy";

  useEffect(() => {
    if (open) {
      setName(editing?.name ?? "");
      setDescription(editing?.description ?? "");
      setStatus(editing?.status === "active" ? "active" : "draft");
      setScope(editing?.scope ?? "tenant");
      setSelected(editing?.permissions ?? []);
      setTab("identidade");
      setAppliedModel(null);
      clear("save");
      clear("archive");
    }
  }, [open, editing, clear]);

  const toggle = (key: string) => setSelected((current) => (current.includes(key) ? current.filter((item) => item !== key) : completarAreas([...current, key])));
  const aplicarModelo = (id: string) => {
    const modelo = CARGO_MODELOS.find((item) => item.id === id);
    if (!modelo) return;
    setName(modelo.name);
    setDescription(modelo.description);
    setScope(modelo.scope);
    setSelected([...modelo.permissions]);
    setAppliedModel(`Modelo "${modelo.name}" aplicado. Revise as telas e salve.`);
  };
  const telas = telasDoCargo(selected).map((key) => routeCatalog.find((route) => route.key === key)?.label ?? key);
  const changeScope = (next: string) => {
    const value = next as CargoRole["scope"];
    setScope(value);
    setSelected((current) => current.filter((key) => isRoutePermission(key) || catalog.some((item) => item.key === key && item.scopes.includes(value))));
  };
  const available = useMemo(() => catalog.filter((item) => item.scopes.includes(scope)), [catalog, scope]);
  const permissionCount = selected.filter((key) => !isRoutePermission(key)).length;
  const routeCount = selected.filter(isRoutePermission).length;

  const archive = () => {
    if (!editing) return;
    const target = editing;
    // O que acontece depois do servidor fica dentro da tarefa: o "Tentar de novo" refaz tudo.
    void run("archive", async () => {
      await archiveCustomRoleAction(target.id);
      onSaved?.(`Cargo "${target.name}" arquivado`);
      onClose();
      return true;
    }, { done: "Cargo arquivado", fallback: "Não foi possível arquivar o cargo.", keeps: "O cargo continua como estava." });
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const payload = { id: editing?.id, name, description, color: "primary", icon: "shield", scope, permissions: selected, status } as const;
    void run("save", async () => {
      await saveCustomRoleAction(payload);
      onSaved?.(editing ? `Cargo "${name}" atualizado` : `Cargo "${name}" criado`);
      onClose();
      return true;
    }, { done: editing ? "Cargo atualizado" : "Cargo criado", fallback: "Não foi possível salvar o cargo.", keeps: "O que você preencheu continua aqui." });
  };

  const tabs: Array<{ value: string; label: string; count?: number }> = [
    { value: "identidade", label: "Identidade" },
    { value: "permissoes", label: "Permissões", count: permissionCount },
    { value: "rotas", label: "Telas", count: routeCount },
    ...(editing ? [{ value: "membros", label: "Membros", count: editing.memberCount }] : []),
  ];

  return (
    <PlSheet
      open={open}
      onOpenChange={(next) => { if (!next) onClose(); }}
      title={editing ? `Editar cargo: ${editing.name}` : "Novo cargo personalizado"}
      description={editing ? `Versão ${editing.version} · atualizado em ${updatedDate.format(new Date(editing.updatedAt))}` : "Defina nome, abrangência e quais permissões este cargo terá no CRM."}
      footer={(
        <>
          {editing && editing.status !== "archived" ? (
            <button type="button" className={cn(cm.pill, cm.quiet, x.dangerText)} disabled={archiving || pending} aria-busy={archiving || undefined} onClick={archive}><BusyLabel busy={archiving} label="Arquivando…">Arquivar cargo</BusyLabel></button>
          ) : null}
          <span className={x.footEnd}>
            <button type="button" className={cn(cm.pill, cm.quiet)} disabled={pending} onClick={onClose}>Cancelar</button>
            <button type="submit" form="cargo-form" className={cn(cm.pill, cm.primary)} disabled={!enabled || pending || archiving} aria-busy={pending || undefined}><BusyLabel busy={pending} label="Salvando…">{editing ? "Salvar alterações" : "Criar cargo"}</BusyLabel></button>
          </span>
        </>
      )}
    >
      <form id="cargo-form" onSubmit={submit} className={x.contents}>
        {/* Resumo do que quem tem este cargo enxerga (F3, 04/11). */}
        <div className={cn(x.blk, x.blkTight)} role="status">
          <span className={cm.t1}>O que quem tem este cargo vê</span>
          <span className={cm.sub} style={{ whiteSpace: "normal" }}>{telas.length ? `Telas: ${telas.join(", ")}.` : "Nenhuma tela marcada: a pessoa não abre nada do CRM."}</span>
          <span className={cm.sub} style={{ whiteSpace: "normal" }}>O cargo só corta: a pessoa nunca ganha mais do que o papel dela (diretor, gestor, supervisor ou corretor) permite.</span>
        </div>
        {!editing ? (
          <div className={x.blk}>
            <span className={x.label}>Começar de um modelo</span>
            <span className={x.models}>
              {CARGO_MODELOS.map((modelo) => (
                <button key={modelo.id} type="button" className={cn(cm.pill, cm.quiet)} onClick={() => aplicarModelo(modelo.id)} title={modelo.description}>{modelo.name}</button>
              ))}
            </span>
            {appliedModel ? <span className={x.fieldHint} role="status">{appliedModel}</span> : null}
          </div>
        ) : null}
        <div className={x.seg} role="tablist" aria-label="Partes do cargo">
          {tabs.map((item) => (
            <button key={item.value} type="button" role="tab" aria-selected={tab === item.value} className={x.segb} onClick={() => setTab(item.value)}>
              {item.label}{item.count ? <span className={cm.tabCount}>{item.count}</span> : null}
            </button>
          ))}
        </div>

        {tab === "identidade" ? (
          <div className={x.blk} role="tabpanel" aria-label="Identidade">
            <label className={x.field}>
              <span className={x.label}>Nome do cargo</span>
              <input className={x.input} name="name" required value={name} onChange={(event) => setName(event.target.value)} placeholder="Ex.: Operador de suporte" />
            </label>
            <LiteSelect label="Estado" value={status} onChange={(value) => setStatus(value as "draft" | "active")} options={[{ value: "draft", label: "Rascunho" }, { value: "active", label: "Ativo" }]} />
            <label className={x.field}>
              <span className={x.label}>Descrição</span>
              <input className={x.input} name="description" value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Explique em poucas palavras a atribuição do cargo." />
            </label>
            <div className={x.field}>
              <LiteSelect label="Abrangência operacional do cargo" value={scope} onChange={changeScope} options={SCOPE_OPTIONS} />
              <span className={x.fieldHint}>A abrangência define quais permissões ficam disponíveis e o isolamento de dados aplicado.</span>
            </div>
          </div>
        ) : null}

        {tab === "permissoes" ? (
          available.length === 0 ? (
            <p className={x.sheetNote}>Nenhuma permissão disponível para esta abrangência. Troque a abrangência em Identidade.</p>
          ) : (
            <>
              <p className={x.sheetNote}>{permissionCount} de {available.length} permissões ativas. Ative só o necessário.</p>
              {group(available).map(([category, items]) => (
                <section key={category} className={x.blk} aria-label={sentence(category)}>
                  <div className={x.gh}>
                    <span>{sentence(category)}</span>
                    <span className={cm.badge}>{items.filter((item) => selected.includes(item.key)).length}/{items.length}</span>
                  </div>
                  <ul className={x.tgList}>
                    {items.map((item) => <ToggleRow key={item.key} id={`perm-${item.key}`} title={item.label} description={item.description} checked={selected.includes(item.key)} onToggle={() => toggle(item.key)} />)}
                  </ul>
                </section>
              ))}
            </>
          )
        ) : null}

        {tab === "rotas" ? (
          <>
            <p className={x.sheetNote}>{routeCount} de {routeCatalog.length} telas liberadas. Quem tem este cargo só abre as telas marcadas. {Object.keys(AREAS_SEM_CORTE_FINO).map((key) => routeCatalog.find((route) => route.key === key)?.label ?? key).join(" e ")} entram inteiras: ao marcar, as permissões da área vêm junto.</p>
            {group(routeCatalog).map(([category, items]) => (
              <section key={category} className={x.blk} aria-label={sentence(category)}>
                <div className={x.gh}><span>{sentence(category)}</span></div>
                <ul className={x.tgList}>
                  {items.map((route) => {
                    const key = routePermissionKey(route.key);
                    return <ToggleRow key={route.key} id={`route-${route.key}`} title={route.label} description={route.description} detail={route.path} checked={selected.includes(key)} onToggle={() => toggle(key)} />;
                  })}
                </ul>
              </section>
            ))}
          </>
        ) : null}

        {tab === "membros" && editing ? (
          editing.memberCount === 0 ? (
            <div className={x.blk}>
              <span className={cm.t1}>Nenhum membro com este cargo ainda.</span>
              <Link href="/equipe" className={cn(cm.pill, cm.quiet)} style={{ alignSelf: "flex-start" }}>Ir para a equipe</Link>
            </div>
          ) : (
            <>
              <ul className={cn(x.blk, x.tgList)}>
                {(editing.members ?? []).map((member) => (
                  <li key={member.id} className={x.sheetLi}><span className={cm.t1}>{member.name}</span><span className={cm.badge}>{member.role === "director" ? "Diretor" : member.role === "manager" ? "Gestor" : member.role === "supervisor" ? "Supervisor" : "Corretor"}</span></li>
                ))}
              </ul>
              <p className={x.sheetNote}>Para pôr ou tirar o cargo de alguém, edite o perfil da pessoa na <Link href="/equipe">equipe</Link>.</p>
            </>
          )
        ) : null}

        {feedback.save?.state === "error" ? <ActionNote status={feedback.save} /> : null}
        {feedback.archive?.state === "error" ? <ActionNote status={feedback.archive} /> : null}
      </form>
    </PlSheet>
  );
}

export function CargosLite({ enabled, catalog, routeCatalog, roles }: { enabled: boolean; catalog: CargoCapability[]; routeCatalog: readonly RouteDefinition[]; roles: CargoRole[] }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | CargoRole["status"]>("all");
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | "new" | null>(null);
  const needle = query.trim().toLocaleLowerCase("pt-BR");
  const visible = roles.filter((role) => (filter === "all" || role.status === filter) && `${role.name} ${role.description ?? ""}`.toLocaleLowerCase("pt-BR").includes(needle));
  const totalPages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const current = Math.min(page, totalPages);
  const pageRows = visible.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const editing = selectedId && selectedId !== "new" ? roles.find((role) => role.id === selectedId) ?? null : null;
  const count = (status: CargoRole["status"]) => roles.filter((role) => role.status === status).length;
  const people = roles.reduce((total, role) => total + role.memberCount, 0);
  const { status: feedback, show } = useActionStatus();
  const savedInList = (label: string) => show("roles", { state: "done", label });

  return (
    <ComercialPage
      title="Cargos e permissões"
      summary={`${plural(roles.length, "cargo", "cargos")} · ${plural(people, "pessoa com cargo", "pessoas com cargo")}`}
      actions={<button type="button" className={cn(cm.pill, cm.primary)} disabled={!enabled} onClick={() => setSelectedId("new")}>Novo cargo</button>}
    >
      {!enabled ? (
        <div className={cn(cm.card, x.warning)} role="note">
          <span>
            <span className={cm.t1}>Módulo desabilitado</span>
            <span className={cm.sub} style={{ whiteSpace: "normal" }}>Peça ao super admin para liberar os cargos personalizados e habilitar a criação e a edição.</span>
          </span>
        </div>
      ) : null}

      <StatStrip vivo items={[
        { label: "Ativos", value: count("active"), detail: "em uso pela equipe", icon: <BadgeCheck aria-hidden="true" /> },
        { label: "Rascunhos", value: count("draft"), detail: "ainda sem efeito", icon: <FilePen aria-hidden="true" /> },
        { label: "Arquivados", value: count("archived"), detail: "fora de uso", icon: <Archive aria-hidden="true" /> },
        { label: "Pessoas com cargo", value: people, detail: "somando todos os cargos", icon: <Users aria-hidden="true" /> },
      ]} />

      <section className={cm.card} aria-label="Cargos">
        <div className={cm.bar}>
          <SearchField value={query} onChange={(value) => { setQuery(value); setPage(1); }} placeholder="Buscar cargo por nome ou descrição" label="Buscar cargo" />
        </div>
        <div className={t.noteRow}><ActionNote status={feedback.roles} /></div>
        <FilterTabs<"all" | CargoRole["status"]> label="Estado" value={filter} onChange={(value) => { setFilter(value); setPage(1); }} items={[
          { value: "all", label: "Todos", count: roles.length },
          { value: "active", label: "Ativos", count: count("active") },
          { value: "draft", label: "Rascunhos", count: count("draft") },
          { value: "archived", label: "Arquivados", count: count("archived") },
        ]} />
        {visible.length === 0 ? (
          <div className={cm.empty}>
            <p className={cm.emptyTitle}>{roles.length === 0 ? "Nenhum cargo configurado" : "Nenhum resultado encontrado"}</p>
            <p className={cm.emptyText}>{roles.length === 0 ? "Adicione cargos para organizar as permissões da corretora." : "Ajuste a busca ou o estado para encontrar o cargo."}</p>
          </div>
        ) : (
          <>
            <div className={cm.desktopOnly}>
              <ScrollArea orientation="horizontal">
                <div className={t.tableMin} role="table" aria-label="Cargos">
                  <div className={cn(cm.row, cm.th)} role="row" style={{ gridTemplateColumns: COLUMNS }}>
                    <span role="columnheader">Cargo</span><span role="columnheader">Pessoas</span><span role="columnheader">Permissões</span><span role="columnheader">Abrangência</span><span role="columnheader">Estado</span><span role="columnheader">Atualizado</span><span role="columnheader"><span className={t.sr}>Ações</span></span>
                  </div>
                  {pageRows.map((role) => (
                    <div key={role.id} className={cm.row} role="row" style={{ gridTemplateColumns: COLUMNS }} onClick={() => setSelectedId(role.id)}>
                      <span role="cell" style={{ minWidth: 0 }}>
                        <button type="button" className={t.sr} aria-label={`Editar cargo ${role.name}`} onClick={(event) => { event.stopPropagation(); setSelectedId(role.id); }} />
                        <span className={cm.t1}>{role.name}</span>
                        <span className={cm.sub}>{role.description || "Sem descrição"}</span>
                      </span>
                      <span role="cell" className={cn(cm.num, !role.memberCount && cm.muted)}>{role.memberCount}</span>
                      <span role="cell" className={cn(cm.cell, !role.permissions.length && cm.muted)}>{permissionSummary(role.permissions)}</span>
                      <span role="cell" className={cm.cell}>{roleScopeLabel(role.scope)}</span>
                      <span role="cell"><StatusBadge status={role.status} /></span>
                      <span role="cell" className={cm.num}>{updatedDate.format(new Date(role.updatedAt))}</span>
                      <span role="cell" onClick={(event) => event.stopPropagation()}>
                        <PlMenu triggerClassName={cm.icon} triggerLabel={`Ações de ${role.name}`} trigger={<DotsIcon />} items={[{ label: "Editar", onSelect: () => setSelectedId(role.id) }]} />
                      </span>
                    </div>
                  ))}
                </div>
              </ScrollArea>
            </div>
            <div className={cm.mobileOnly}>
              {pageRows.map((role) => (
                <div key={role.id} className={cm.mRow} role="button" tabIndex={0} onClick={() => setSelectedId(role.id)} onKeyDown={(event) => { if (event.key === "Enter") setSelectedId(role.id); }}>
                  <div className={cm.mBody}><span className={cm.t1}>{role.name}</span><span className={cm.sub}>{permissionSummary(role.permissions)}</span></div>
                  <div className={cm.mEnd}><StatusBadge status={role.status} /><span className={cm.sub}>{plural(role.memberCount, "pessoa", "pessoas")}</span></div>
                </div>
              ))}
            </div>
            <ListFoot page={current} totalPages={totalPages} total={visible.length} pageSize={PAGE_SIZE} noun={visible.length === 1 ? "cargo" : "cargos"} onPage={setPage} label="Páginas de cargos" />
          </>
        )}
      </section>

      <RoleEditor editing={editing} catalog={catalog} routeCatalog={routeCatalog} enabled={enabled} open={selectedId !== null} onClose={() => setSelectedId(null)} onSaved={savedInList} />
    </ComercialPage>
  );
}
