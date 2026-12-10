"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { MoreHorizontal, Search } from "@/components/icons";

import { PlSheet } from "@/app/(dashboard)/leads/distribuicao/plantao/_components/plantoes-1a1-kit";
import { toast } from "@/components/ui/sonner";
import { distributeTeamListAction, renameTeamListAction } from "@/features/supervisor-workspace/lead-import/actions";
import { TeamListImport, type TeamListBroker } from "@/features/supervisor-workspace/lead-import/team-list-import";
import type { SupervisorLeadList } from "@/features/supervisor-workspace/lead-import/service";

import s from "./team-lists-board.module.css";

type Broker = TeamListBroker & { open: number };

const n = (value: number) => value.toLocaleString("pt-BR");
const day = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });

/** Distribuição igual: `perBroker` para cada marcado, sem passar do que espera. */
function plan(ids: string[], perBroker: number, pending: number) {
  const counts: Record<string, number> = {};
  let left = pending;
  for (const id of ids) {
    const take = Math.max(0, Math.min(perBroker, left));
    counts[id] = take;
    left -= take;
  }
  return { counts, total: pending - left, left };
}

function DistributeDrawer({ list, team, onClose }: { list: SupervisorLeadList; team: Broker[]; onClose: () => void }) {
  const router = useRouter();
  const [chosen, setChosen] = useState<string[]>(team.map((broker) => broker.id));
  const [perBroker, setPerBroker] = useState(() => Math.max(1, Math.ceil(list.pending / Math.max(1, team.length))));
  const [pending, startTransition] = useTransition();
  const result = plan(chosen, perBroker, list.pending);
  const distribute = () => startTransition(async () => {
    const response = await distributeTeamListAction({ counts: result.counts, listId: list.id }).catch(() => null);
    if (!response?.ok) {
      toast.error(response && !response.ok ? response.error : "Não deu para distribuir agora. Nada foi alterado. Tente de novo.");
      return;
    }
    toast.success(`${n(result.total)} ${result.total === 1 ? "contato distribuído" : "contatos distribuídos"} para a equipe.`);
    router.refresh();
    onClose();
  });
  return (
    <PlSheet
      open
      onOpenChange={(open) => { if (!open) onClose(); }}
      title={list.name}
      description={`${n(list.total)} contatos · ${n(list.pending)} para distribuir`}
      footer={(
        <div className={s.drawerFoot}>
          <button type="button" className={s.primary} disabled={pending || result.total === 0} onClick={distribute}>
            {pending ? "Distribuindo…" : `Distribuir ${n(result.total)} ${result.total === 1 ? "contato" : "contatos"}`}
          </button>
        </div>
      )}
    >
      <div className={s.body}>
        <section aria-label="Quantos distribuir" className={s.box}>
          <h3 className={s.boxTitle}>Quantos contatos por corretor</h3>
          <label className={s.field}>Por corretor
            <input className={s.number} type="number" min={1} max={list.pending || 1} value={perBroker} aria-label="Contatos por corretor"
              onChange={(event) => setPerBroker(Math.max(1, Number(event.target.value) || 1))} />
          </label>
          <span className={s.note}>{n(chosen.length)} {chosen.length === 1 ? "corretor" : "corretores"} × {n(perBroker)} = {n(result.total)} contatos. Sobra {n(result.left)}.</span>
        </section>
        <section aria-label="Corretores" className={s.box} style={{ gap: 4 }}>
          <div className={s.boxHead}>
            <h3 className={s.boxTitle}>Para quem</h3>
            <span className={s.note}>{n(chosen.length)} de {n(team.length)} da equipe</span>
          </div>
          {team.map((broker) => (
            <label key={broker.id} className={s.check}>
              <input type="checkbox" checked={chosen.includes(broker.id)} aria-label={broker.name}
                onChange={(event) => setChosen((current) => event.target.checked ? [...current, broker.id] : current.filter((id) => id !== broker.id))} />
              <span className={s.checkName}>{broker.name}</span>
              <span className={s.note} style={{ fontVariantNumeric: "tabular-nums" }}>{n(broker.open)} em aberto</span>
            </label>
          ))}
        </section>
      </div>
    </PlSheet>
  );
}

/**
 * Listas da equipe (1/12/2026), cópia 1:1 do artboard Listas: importar, o resumo, as listas ativas e concluídas, a
 * busca e a tabela. A linha abre a gaveta de distribuir (ListaGaveta); o ⋯ renomeia.
 */
export function TeamListsBoard({ teamName, lists, team, canImport, pendingTotal, embedded = false }: { teamName: string; lists: SupervisorLeadList[]; team: Broker[]; canImport: boolean; pendingTotal: number; /** Dentro de Leads Listagens (1/12/2026): sem título e moldura de página; os leads ficam logo abaixo. */ embedded?: boolean }) {
  const router = useRouter();
  const [filter, setFilter] = useState<"active" | "done">("active");
  const [query, setQuery] = useState("");
  const [opened, setOpened] = useState<SupervisorLeadList | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [pending, startTransition] = useTransition();

  const active = lists.filter((list) => list.pending > 0);
  const done = lists.filter((list) => list.pending === 0);
  const visible = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("pt-BR");
    return (filter === "active" ? active : done).filter((list) => !q || list.name.toLocaleLowerCase("pt-BR").includes(q));
  }, [active, done, filter, query]);
  const sum = (key: "total" | "pending" | "replied", items: SupervisorLeadList[]) => items.reduce((total, list) => total + list[key], 0);
  const totals = { total: sum("total", active), pending: sum("pending", active), replied: sum("replied", active) };

  const saveName = () => {
    if (!renaming) return;
    startTransition(async () => {
      const response = await renameTeamListAction({ listId: renaming.id, name: renaming.name }).catch(() => null);
      if (!response?.ok) {
        toast.error(response && !response.ok ? response.error : "Não deu para renomear agora. Tente de novo.");
        return;
      }
      toast.success("Lista renomeada.");
      setRenaming(null);
      router.refresh();
    });
  };

  const Wrapper = embedded ? "section" : "main";
  return (
    <Wrapper className={embedded ? undefined : `arc-venancor ${s.page}`} data-skin={embedded ? undefined : "diretor"} aria-label={embedded ? "Listas da equipe" : undefined}>
      <div className={embedded ? s.embedded : s.inner}>
        <div className={s.top}>
          <div>
            {embedded ? <h2 className={s.embeddedTitle}>Listas da equipe</h2> : <h1 className={s.title}>Listas da equipe</h1>}
            <p className={s.lead}>Contatos que você importa e distribui só para os corretores da {teamName}.</p>
          </div>
          {canImport ? <TeamListImport pending={pendingTotal} team={team} onImported={() => router.refresh()} /> : null}
        </div>

        <section aria-label="Resumo das listas" className={s.stats}>
          <div className={s.stat}><span className={s.statLabel}>Contatos nas listas</span><span className={s.statValue}>{n(totals.total)}</span><span className={s.statHint}>nas {n(active.length)} listas ativas</span></div>
          <div className={s.stat}><span className={s.statLabel}>Para distribuir</span><span className={s.statValue}>{n(totals.pending)}</span><span className={s.statHint}>ainda sem corretor</span></div>
          <div className={s.stat}><span className={s.statLabel}>Com corretor</span><span className={s.statValue}>{n(totals.total - totals.pending)}</span><span className={s.statHint}>entregues à equipe</span></div>
          <div className={s.stat}><span className={s.statLabel}>Responderam</span><span className={s.statValue}>{n(totals.replied)}</span><span className={s.statHint}>voltaram a falar</span></div>
        </section>

        <section aria-label="Listas" className={s.card}>
          <div className={s.bar}>
            <div role="group" aria-label="Situação" className={s.seg}>
              <button type="button" aria-pressed={filter === "active"} className={`${s.segItem} ${filter === "active" ? s.segOn : ""}`} onClick={() => setFilter("active")}>Ativas <span className={s.segCount}>{n(active.length)}</span></button>
              <button type="button" aria-pressed={filter === "done"} className={`${s.segItem} ${filter === "done" ? s.segOn : ""}`} onClick={() => setFilter("done")}>Concluídas <span className={s.segCount}>{n(done.length)}</span></button>
            </div>
            <label className={s.search}>
              <Search size={16} aria-hidden="true" />
              <input type="search" aria-label="Buscar lista" placeholder="Buscar lista" value={query} onChange={(event) => setQuery(event.target.value)} />
            </label>
          </div>
          <div className={s.scroll}>
            <div role="table" aria-label="Listas da equipe">
              <div role="row" className={`${s.grid} ${s.th}`}>
                <span role="columnheader">Lista</span>
                <span role="columnheader" className={s.r}>Contatos</span>
                <span role="columnheader" className={s.r}>Para distribuir</span>
                <span role="columnheader" className={s.r}>Com corretor</span>
                <span role="columnheader" className={s.r}>Responderam</span>
                <span role="columnheader">Importada</span>
                <span role="columnheader" aria-hidden="true" />
              </div>
              {visible.length === 0 ? <div role="row" className={s.empty}><span role="cell">{filter === "active" ? "Nenhuma lista com contatos para distribuir." : "Nenhuma lista concluída."}</span></div> : null}
              {visible.map((list) => (
                <div key={list.id} role="row" className={`${s.grid} ${s.row}`} tabIndex={0}
                  onClick={() => { if (renaming?.id !== list.id && list.pending > 0) setOpened(list); }}
                  onKeyDown={(event) => { if (event.key === "Enter" && renaming?.id !== list.id && list.pending > 0) setOpened(list); }}>
                  <span role="cell" className={s.listName}>
                    {renaming?.id === list.id ? (
                      <span className={s.rename} onClick={(event) => event.stopPropagation()}>
                        <input className={s.renameInput} aria-label="Nome da lista" value={renaming.name} maxLength={200} autoFocus
                          onChange={(event) => setRenaming({ id: list.id, name: event.target.value })}
                          onKeyDown={(event) => { event.stopPropagation(); if (event.key === "Enter") saveName(); if (event.key === "Escape") setRenaming(null); }} />
                        <button type="button" className={s.small} disabled={pending} onClick={saveName}>{pending ? "Salvando…" : "Salvar"}</button>
                      </span>
                    ) : (
                      <>
                        <span className={s.listTitle}>{list.name}</span>
                        <span className={s.listHint}>{list.importedBy ? `Importada por ${list.importedBy}` : "Importada pela supervisão"}{list.duplicates ? ` · ${n(list.duplicates)} repetidos` : ""}</span>
                      </>
                    )}
                  </span>
                  <span role="cell" className={s.r}>{n(list.total)}</span>
                  <span role="cell" className={s.r}>{n(list.pending)}</span>
                  <span role="cell" className={s.r}>{n(list.total - list.pending)}</span>
                  <span role="cell" className={s.r}>{n(list.replied)}</span>
                  <span role="cell" className={s.date}>{day.format(new Date(list.createdAt))}</span>
                  <span role="cell">
                    <button type="button" className={s.more} aria-label={`Renomear ${list.name}`}
                      onClick={(event) => { event.stopPropagation(); setRenaming({ id: list.id, name: list.name }); }}>
                      <MoreHorizontal size={16} aria-hidden="true" />
                    </button>
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div className={s.foot}>
            <span>{n(visible.length)} {visible.length === 1 ? "lista" : "listas"} {filter === "active" ? (visible.length === 1 ? "ativa" : "ativas") : (visible.length === 1 ? "concluída" : "concluídas")}</span>
            <span>Clique na linha para distribuir · ⋯ para renomear</span>
          </div>
        </section>
      </div>
      {opened ? <DistributeDrawer list={opened} team={team} onClose={() => setOpened(null)} /> : null}
    </Wrapper>
  );
}
