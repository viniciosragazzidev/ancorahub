"use client";

/**
 * Total por supervisor (02/12/2026): a produção do mês agrupada pelo supervisor da planilha, com a fatia de cada
 * equipe e os plantões feitos por ela. A linha abre o painel com os corretores daquele supervisor.
 */
import { useMemo, useState } from "react";

import { LitePagination, useLitePages } from "@/components/lite/data/pagination";
import page from "@/components/lite/page/lite-page.module.css";
import { formatCents } from "../contracts";
import type { SupervisorProductionRow } from "../production-import";
import { ErpCell, ErpList, ErpNote, ErpPanel, type ErpColumn } from "../ui/erp-kit";
import { formatCompetence, plural } from "../ui/format";

import styles from "./production-duty.module.css";

const fmt = (value: number) => value.toLocaleString("pt-BR");
const pct = (value: number) => `${value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;

export function ProductionSupervisors({ groups, competence, query }: { groups: SupervisorProductionRow[]; competence: string; query: string }) {
  const [openKey, setOpenKey] = useState<string | null>(null);
  const visible = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("pt-BR");
    if (!needle) return groups;
    return groups.filter((group) => group.supervisorName.toLocaleLowerCase("pt-BR").includes(needle) || group.members.some((member) => member.name.toLocaleLowerCase("pt-BR").includes(needle)));
  }, [groups, query]);
  const { pageRows, pagination } = useLitePages(visible, 15);
  const max = Math.max(1, ...groups.map((group) => group.monthlyCents));
  const open = groups.find((group) => group.key === openKey) ?? null;
  const month = formatCompetence(competence, "long");

  const columns: ErpColumn<SupervisorProductionRow>[] = [
    {
      id: "supervisor", label: "Supervisor", primary: true,
      render: (group) => <ErpCell title={group.supervisorName} sub={`${group.supervisorCode ? `Código ${group.supervisorCode} · ` : ""}${plural(group.brokers, "corretor", "corretores")}`} />,
    },
    {
      id: "monthly", label: "Mensalidades", numeric: true,
      render: (group) => <span className={styles.amount}>
        <span>{formatCents(group.monthlyCents)}</span>
        <span className={styles.bar} aria-hidden="true"><span className={group.key === "none" ? styles.compareMuted : styles.barFill} style={{ width: `${(group.monthlyCents / max) * 100}%` }} /></span>
      </span>,
    },
    { id: "share", label: "Do mês", numeric: true, render: (group) => pct(group.sharePercent) },
    { id: "contracts", label: "Contratos", numeric: true, phonePriority: "low", render: (group) => fmt(group.contracts) },
    { id: "lives", label: "Vidas", numeric: true, phonePriority: "low", render: (group) => fmt(group.lives) },
    { id: "worked", label: "Plantões feitos", numeric: true, render: (group) => group.worked ? fmt(group.worked) : <span className={page.muted}>Nenhum</span> },
  ];

  return <>
    <ErpList
      title="Total por supervisor"
      description="Agrupado pelo supervisor que veio na planilha. Plantões feitos = presenças confirmadas no mês dos corretores vinculados da equipe."
      columns={columns}
      rows={pageRows}
      rowKey={(group) => group.key}
      onRowOpen={(group) => setOpenKey(group.key)}
      count={visible.length}
      countLabel={["supervisor", "supervisores"]}
      emptyTitle={groups.length ? "Ninguém com essa busca" : `Sem produção em ${month}`}
      emptyText={groups.length ? "Limpe a busca." : "A produção aparece aqui depois que a planilha do mês for importada."}
      footer={<LitePagination label="Páginas do total por supervisor" itemNoun="supervisores" {...pagination} />}
    />

    <ErpPanel open={open !== null} onOpenChange={(next) => { if (!next) setOpenKey(null); }} title={open?.supervisorName ?? "Supervisor"} description={open ? `${plural(open.brokers, "corretor", "corretores")} em ${month}` : undefined}>
      {open ? <>
        <div className={page.stats} style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
          <div className={page.stat}><span className={page.statLabel}>Mensalidades</span><span className={page.statValue}>{formatCents(open.monthlyCents)}</span><span className={page.statHint}>{pct(open.sharePercent)} do mês</span></div>
          <div className={page.stat}><span className={page.statLabel}>Plantões feitos</span><span className={page.statValue}>{fmt(open.worked)}</span><span className={page.statHint}>{plural(open.contracts, "contrato", "contratos")} · {plural(open.lives, "vida", "vidas")}</span></div>
        </div>
        <section className={styles.compare} aria-label={`Corretores de ${open.supervisorName}`}>
          <h3 className={page.sectionTitle}>Corretores</h3>
          {open.members.map((member) => {
            const top = open.members[0]?.monthlyCents || 1;
            return <div key={member.entryId} className={styles.compareRow} style={{ gridTemplateColumns: "minmax(0, 1.6fr) minmax(48px, 1fr) auto" }}>
              <span title={member.name} style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{member.name}</span>
              <span className={styles.bar} aria-hidden="true"><span className={styles.barFill} style={{ width: `${(member.monthlyCents / top) * 100}%` }} /></span>
              <span className={page.numeric}>{formatCents(member.monthlyCents)}{member.worked ? <span className={page.muted}> · {plural(member.worked, "plantão", "plantões")}</span> : null}</span>
            </div>;
          })}
        </section>
        {open.members.some((member) => !member.brokerId) ? <ErpNote>Corretores sem vínculo no sistema não somam plantões. Vincule na visão Por corretor.</ErpNote> : null}
      </> : null}
    </ErpPanel>
  </>;
}
