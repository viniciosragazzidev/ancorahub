"use client";

/**
 * Unidades 1:1 (28/11/2026, artifact "Equipe", prancheta Unidades): "Nova unidade" como único primário, plantões no
 * ⋯ do topo, faixa de quatro números, tabela com busca, abas (todas, recebendo, pausadas, inativas) e paginação de
 * 20, e a gaveta da unidade com dados, gestor, pessoas, plantões dos próximos 7 dias e as chaves de distribuição.
 * Editar e ativar ou desativar ficam no ⋯ da linha e da gaveta.
 *
 * Mesmas Server Actions e regras de units-lite.tsx (as chaves e o formulário vêm de lá). Feedback (FEEDBACK.md, nível
 * 1): cada chave confirma ao lado depois do servidor; a falha mostra a causa e "Tentar de novo".
 */
import Link from "next/link";
import { useMemo, useState } from "react";
import { Activity, Building2, Inbox, UserCheck } from "@/components/icons";

import { StatusDot } from "@/components/lite/vivo";
import { useRouter } from "next/navigation";

import { DotsIcon, PlMenu, PlSheet } from "@/app/(dashboard)/leads/distribuicao/plantao/_components/plantoes-1a1-kit";
import { ScrollArea } from "@/components/ui/scroll-area";
import { toggleAcceptingLeadsAction, toggleAutoDistributeAction, toggleBranchAction, toggleDistributionHubAction } from "@/features/branches/actions";
import { BranchForm, UnitSwitch, unitTab, useBranchAction, type UnitLite } from "@/features/branches/components/units-lite";
import { ComercialPage, FilterTabs, ListFoot, SearchField, StatStrip, cm } from "@/features/comercial-lite/comercial-kit";
import { cn } from "@/lib/utils";

import { TeamViews1a1 } from "./team-1a1";
import { dutyDayLabel } from "./unit-duties-1a1";
import t from "./team-1a1.module.css";
import x from "./equipe-sec-1a1.module.css";

export type UnitDutySummary = { key: string; date: string; scheduleName: string; startsAt: string; endsAt: string; brokers: number };
export type Unit1a1 = UnitLite & {
  managerNames: string[];
  /** Plantões de hoje e dos próximos 7 dias com corretor da unidade; null = não deu para ler. */
  duties: UnitDutySummary[] | null;
};

const PAGE_SIZE = 20;
const COLUMNS = "minmax(0,1.8fr) minmax(0,1.4fr) 80px 100px 130px 120px 90px 36px";
type Tab = "all" | "receiving" | "paused" | "inactive";

const fmt = (value: number) => value.toLocaleString("pt-BR");
const plural = (count: number, one: string, many: string) => `${fmt(count)} ${count === 1 ? one : many}`;

function StatusBadge({ unit }: { unit: UnitLite }) {
  return <StatusDot tone={unit.status === "active" ? "success" : "neutral"}>{unit.status === "active" ? "Ativa" : "Inativa"}</StatusDot>;
}

export function Units1a1({ units, canManage, summary, today }: { units: Unit1a1[]; canManage: boolean; summary: string; today: string }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<Tab>("all");
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<UnitLite | null>(null);
  const statusAction = useBranchAction();

  const counts = useMemo(() => {
    const result: Record<Tab, number> = { all: units.length, receiving: 0, paused: 0, inactive: 0 };
    for (const unit of units) result[unitTab(unit)] += 1;
    return result;
  }, [units]);
  const rows = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("pt-BR");
    return units.filter((unit) => (tab === "all" || unitTab(unit) === tab)
      && (!needle || unit.name.toLocaleLowerCase("pt-BR").includes(needle) || (unit.externalId ?? "").toLocaleLowerCase("pt-BR").includes(needle)));
  }, [units, tab, query]);
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const current = Math.min(page, totalPages);
  const pageRows = rows.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const opened = openId ? units.find((unit) => unit.id === openId) ?? null : null;

  const active = units.filter((unit) => unit.status === "active").length;
  const accepting = units.filter((unit) => unit.acceptingLeads).length;
  const available = units.reduce((total, unit) => total + unit.availableBrokers, 0);
  const inService = units.reduce((total, unit) => total + unit.activeLeads, 0);

  const toggleStatus = (unit: UnitLite) => {
    const data = new FormData();
    data.set("branchId", unit.id);
    statusAction.run(toggleBranchAction, data);
  };
  const menuOf = (unit: UnitLite, withOpen: boolean) => [
    withOpen ? { label: "Abrir unidade", onSelect: () => router.push(`/unidades/${unit.id}`) } : null,
    canManage ? { label: "Editar", onSelect: () => { setOpenId(null); setEditing(unit); } } : null,
    canManage ? { label: unit.status === "active" ? "Desativar" : "Ativar", onSelect: () => toggleStatus(unit), danger: unit.status === "active" } : null,
  ];
  const identifier = (unit: UnitLite) => unit.externalId ? `Identificador ${unit.externalId}` : "Sem identificador";

  return (
    <ComercialPage
      title="Equipe"
      summary={summary}
      actions={(
        <>
          {canManage ? <button type="button" className={cn(cm.pill, cm.primary)} onClick={() => setCreating(true)}>Nova unidade</button> : null}
          <PlMenu triggerClassName={t.more} triggerLabel="Mais ações" trigger={<DotsIcon />} items={[{ label: "Plantões", onSelect: () => router.push("/distribuicao?view=plantao") }]} />
        </>
      )}
    >
      <TeamViews1a1 active="unidades" />
      <StatStrip vivo items={[
        { label: "Unidades ativas", value: active, detail: `de ${plural(units.length, "unidade", "unidades")}`, icon: <Building2 aria-hidden="true" /> },
        { label: "Recebendo leads", value: accepting, detail: "com recebimento ligado", icon: <Inbox aria-hidden="true" /> },
        { label: "Corretores disponíveis", value: available, detail: "agora, somando as unidades", icon: <UserCheck aria-hidden="true" /> },
        { label: "Em atendimento", value: inService, detail: "leads abertos nas unidades", icon: <Activity aria-hidden="true" /> },
      ]} />

      <section className={cm.card} aria-label="Unidades">
        <div className={cm.bar}>
          <SearchField value={query} onChange={(value) => { setQuery(value); setPage(1); }} placeholder="Buscar pelo nome ou identificador" label="Buscar unidade" />
        </div>
        <div className={t.noteRow}>{openId ? null : statusAction.note}</div>
        <FilterTabs<Tab> label="Filtrar unidades" value={tab} onChange={(value) => { setTab(value); setPage(1); }} items={[
          { value: "all", label: "Todas", count: counts.all },
          { value: "receiving", label: "Recebendo leads", count: counts.receiving },
          { value: "paused", label: "Recebimento pausado", count: counts.paused },
          { value: "inactive", label: "Inativas", count: counts.inactive },
        ]} />
        {units.length === 0 ? (
          <div className={cm.empty}><p className={cm.emptyTitle}>Nenhuma unidade cadastrada</p><p className={cm.emptyText}>Crie a primeira unidade para organizar a equipe e o recebimento de leads.</p></div>
        ) : (
          <>
            <div className={cm.desktopOnly}>
              <ScrollArea orientation="horizontal">
                <div className={t.tableMin} role="table" aria-label="Unidades">
                  <div className={cn(cm.row, cm.th)} role="row" style={{ gridTemplateColumns: COLUMNS }}>
                    <span role="columnheader">Unidade</span><span role="columnheader">Gestor</span><span role="columnheader">Pessoas</span><span role="columnheader">Disponíveis</span><span role="columnheader">Em atendimento</span><span role="columnheader">Recebe leads</span><span role="columnheader">Status</span><span role="columnheader"><span className={t.sr}>Ações</span></span>
                  </div>
                  {pageRows.length ? pageRows.map((unit) => (
                    <div key={unit.id} className={cn(cm.row, unit.status !== "active" && t.rowOff)} role="row" tabIndex={0} style={{ gridTemplateColumns: COLUMNS }} onClick={() => setOpenId(unit.id)} onKeyDown={(event) => { if (event.key === "Enter" && event.target === event.currentTarget) setOpenId(unit.id); }}>
                      <span role="cell" style={{ minWidth: 0 }}><span className={cm.t1}>{unit.name}</span><span className={cm.sub}>{identifier(unit)}{unit.isDistributionHub ? " · central" : ""}</span></span>
                      <span role="cell" className={cn(cm.cell, !unit.managerNames.length && cm.muted)}>{unit.managerNames.length ? unit.managerNames.join(", ") : "Sem gestor"}</span>
                      <span role="cell" className={cm.num}>{fmt(unit.memberCount)}</span>
                      <span role="cell" className={cm.num}>{unit.availableBrokers === 0 && unit.status === "active" ? <span className={cn(cm.badge, cm.bWarn)}>0</span> : fmt(unit.availableBrokers)}</span>
                      <span role="cell" className={cm.num}>{fmt(unit.activeLeads)}</span>
                      <span role="cell"><UnitSwitch compact branchId={unit.id} label="Recebe leads" enabled={unit.acceptingLeads} action={toggleAcceptingLeadsAction} readOnly={!canManage} readOnlyText={unit.acceptingLeads ? "Sim" : "Pausado"} /></span>
                      <span role="cell"><StatusBadge unit={unit} /></span>
                      <span role="cell" onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
                        <PlMenu triggerClassName={cm.icon} triggerLabel={`Ações de ${unit.name}`} trigger={<DotsIcon />} items={menuOf(unit, true)} />
                      </span>
                    </div>
                  )) : (
                    <div className={cm.empty}><p className={cm.emptyTitle}>Nenhuma unidade encontrada</p><p className={cm.emptyText}>Ajuste a busca, troque de aba ou cadastre uma nova unidade.</p></div>
                  )}
                </div>
              </ScrollArea>
            </div>
            <div className={cm.mobileOnly}>
              {pageRows.map((unit) => (
                <div key={unit.id} className={cn(cm.mRow, unit.status !== "active" && t.rowOff)} role="button" tabIndex={0} onClick={() => setOpenId(unit.id)} onKeyDown={(event) => { if (event.key === "Enter") setOpenId(unit.id); }}>
                  <div className={cm.mBody}><span className={cm.t1}>{unit.name}</span><span className={cm.sub}>{unit.managerNames.length ? unit.managerNames.join(", ") : "Sem gestor"} · {plural(unit.memberCount, "pessoa", "pessoas")}</span></div>
                  <div className={cm.mEnd}><StatusBadge unit={unit} /><span className={cm.sub}>{plural(unit.activeLeads, "em atendimento", "em atendimento")}</span></div>
                </div>
              ))}
              {pageRows.length ? null : <div className={cm.empty}><p className={cm.emptyTitle}>Nenhuma unidade encontrada</p></div>}
            </div>
            <ListFoot page={current} totalPages={totalPages} total={rows.length} pageSize={PAGE_SIZE} noun={rows.length === 1 ? "unidade" : "unidades"} onPage={setPage} label="Páginas de unidades" />
          </>
        )}
      </section>

      <PlSheet
        open={opened !== null}
        onOpenChange={(open) => { if (!open) setOpenId(null); }}
        title={opened?.name ?? ""}
        description={opened ? identifier(opened) : undefined}
        badges={opened ? (
          <>
            <StatusBadge unit={opened} />
            <span className={cm.badge}>{opened.acceptingLeads ? "Recebendo leads" : "Recebimento pausado"}</span>
            {opened.isDistributionHub ? <span className={cm.badge}>Central</span> : null}
          </>
        ) : null}
        footer={opened ? (
          <>
            <Link href={`/unidades/${opened.id}`} className={cn(cm.pill, cm.primary)} style={{ flex: 1 }}>Abrir unidade</Link>
            {canManage ? <PlMenu side="top" triggerClassName={t.more} triggerLabel="Mais ações da unidade" trigger={<DotsIcon />} items={menuOf(opened, false)} /> : null}
          </>
        ) : undefined}
      >
        {opened ? (
          <>
            <dl className={cn(cm.dl, cm.num)}>
              <dt>Gestor</dt><dd>{opened.managerNames.length ? opened.managerNames.join(", ") : "Sem gestor"}</dd>
              <dt>Pessoas</dt><dd>{plural(opened.memberCount, "pessoa", "pessoas")} na unidade</dd>
              <dt>Disponíveis agora</dt><dd>{plural(opened.availableBrokers, "corretor", "corretores")}</dd>
              <dt>Em atendimento</dt><dd>{plural(opened.activeLeads, "lead", "leads")}</dd>
              <dt>Novos leads</dt><dd>{plural(opened.newLeads, "lead", "leads")}</dd>
            </dl>
            {statusAction.note ? <div>{statusAction.note}</div> : null}
            <section aria-label="Plantões">
              <h3 className={x.h3}>Plantões nos próximos 7 dias</h3>
              {opened.duties === null ? <p className={x.sheetNote}>Não deu para carregar os plantões agora.</p>
                : opened.duties.length === 0 ? <p className={x.sheetNote}>Nenhum plantão com corretor da unidade.</p>
                  : opened.duties.slice(0, 6).map((duty) => (
                    <div key={duty.key} className={x.sheetLi}>
                      <span style={{ minWidth: 0 }}><span className={cm.t1}>{duty.scheduleName}</span><span className={cm.sub}>{duty.date === today ? "Hoje" : dutyDayLabel(duty.date, today)} · {duty.startsAt} às {duty.endsAt}</span></span>
                      <span className={cm.badge}>{plural(duty.brokers, "corretor", "corretores")}</span>
                    </div>
                  ))}
            </section>
            <section aria-label="Distribuição">
              <h3 className={x.h3}>Distribuição</h3>
              <div className={x.sheetLi}><UnitSwitch branchId={opened.id} label="Recebe leads" enabled={opened.acceptingLeads} action={toggleAcceptingLeadsAction} readOnly={!canManage} readOnlyText={opened.acceptingLeads ? "Sim" : "Pausado"} /></div>
              <div className={x.sheetLi}><UnitSwitch branchId={opened.id} label="Distribuição automática" enabled={opened.autoDistribute} action={toggleAutoDistributeAction} readOnly={!canManage} readOnlyText={opened.autoDistribute ? "Sim" : "Não"} /></div>
              <div className={x.sheetLi}><UnitSwitch branchId={opened.id} label="Central de redistribuição" enabled={opened.isDistributionHub} action={toggleDistributionHubAction} readOnly={!canManage} readOnlyText={opened.isDistributionHub ? "Sim" : "Não"} /></div>
            </section>
          </>
        ) : null}
      </PlSheet>

      <PlSheet open={creating} onOpenChange={setCreating} title="Nova unidade" description="Adicione uma unidade da corretora para organizar a equipe.">
        {creating ? <BranchForm onDone={() => setCreating(false)} /> : null}
      </PlSheet>
      <PlSheet open={editing !== null} onOpenChange={(open) => { if (!open) setEditing(null); }} title="Editar unidade" description="Atualize o nome e o identificador desta unidade.">
        {editing ? <BranchForm key={editing.id} branch={editing} onDone={() => setEditing(null)} /> : null}
      </PlSheet>
    </ComercialPage>
  );
}
