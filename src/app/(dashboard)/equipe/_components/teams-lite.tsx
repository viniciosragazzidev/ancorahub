"use client";

/**
 * Equipes (16/11/2026): lista das equipes (uma por supervisão). A página de cada equipe é team-detail-viva.tsx
 * (estilo vivo, 30/11/2026). Mesmo padrão da aba Membros: tabela no computador, cartões no celular, busca.
 */
import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Search } from "@/components/icons";

import { LiteResponsiveData, type LiteColumn } from "@/components/lite/data/data";
import page from "@/components/lite/page/lite-page.module.css";
import { teamAvatarHue } from "@/features/supervisor-workspace/my-team-page";
import type { TeamSummary } from "@/features/team/teams-overview";

import styles from "./team-lite.module.css";

const fmt = (n: number) => n.toLocaleString("pt-BR");
const normalize = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const initialsOf = (name: string) => name.split(/\s+/).filter((word) => word.length > 2 || /^[A-ZÀ-Ú]/.test(word)).slice(0, 2).map((word) => word[0]?.toUpperCase()).join("") || "E";

/** Logo da equipe: a foto que a supervisora salvou ou as iniciais na cor da equipe (mesma cor do perfil dela). */
function TeamLogo({ name, image, size }: { name: string; image: string | null; size: "sm" | "lg" }) {
  return (
    <span className={styles.teamLogo} data-size={size} style={{ "--team-hue": teamAvatarHue(name) } as React.CSSProperties} aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element -- foto pequena salva como data URL no perfil da equipe */}
      {image ? <img src={image} alt="" /> : <span>{initialsOf(name.replace(/^Equipe\s+/i, ""))}</span>}
    </span>
  );
}

function SearchBox({ value, onChange, label, placeholder }: { value: string; onChange: (value: string) => void; label: string; placeholder: string }) {
  return (
    <div className={page.toolbar}>
      <label className={page.search}>
        <Search aria-hidden="true" size={18} className={page.searchIcon} />
        <input type="search" className={page.searchInput} aria-label={label} placeholder={placeholder} value={value} onChange={(event) => onChange(event.target.value)} />
      </label>
    </div>
  );
}

/** Equipes com leads para distribuir primeiro (é o que o gestor resolve no dia); empate por leads em aberto. */
export function sortTeamsForDistribution<T extends Pick<TeamSummary, "listPending" | "companyOpen">>(teams: T[]) {
  return [...teams].sort((a, b) => b.listPending - a.listPending || b.companyOpen - a.companyOpen);
}

export function TeamsListLite({ teams }: { teams: TeamSummary[] }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const rows = useMemo(() => {
    const q = normalize(query.trim());
    const found = q ? teams.filter((team) => normalize(team.teamName).includes(q) || normalize(team.supervisorName).includes(q) || normalize(team.branchName ?? "").includes(q)) : teams;
    return sortTeamsForDistribution(found);
  }, [teams, query]);
  const columns: LiteColumn<TeamSummary>[] = [
    {
      id: "team", label: "Equipe", primary: true, nowrap: true,
      render: (team) => (
        <span className={styles.teamCell}>
          <TeamLogo name={team.teamName} image={team.teamImage} size="sm" />
          <Link href={`/equipe/equipes/${encodeURIComponent(team.supervisorId)}`} className={`${page.cellTitle} ${page.cellLink}`} title={team.teamName}>{team.teamName}</Link>
        </span>
      ),
    },
    { id: "supervisor", label: "Supervisão", secondary: true, nowrap: true, render: (team) => team.supervisorName },
    { id: "branch", label: "Unidade", nowrap: true, render: (team) => team.branchName ?? "Sem unidade" },
    { id: "brokers", label: "Corretores", numeric: true, render: (team) => fmt(team.brokers) },
    { id: "company", label: "Leads da empresa em aberto", numeric: true, render: (team) => fmt(team.companyOpen) },
    { id: "list", label: "Lista importada", numeric: true, render: (team) => fmt(team.listTotal) },
    { id: "pending", label: "Para distribuir", numeric: true, render: (team) => fmt(team.listPending) },
    { id: "replied", label: "Responderam", numeric: true, render: (team) => fmt(team.listReplied) },
  ];
  return (
    <section className={page.stack} aria-label="Equipes">
      <SearchBox value={query} onChange={setQuery} label="Buscar equipe" placeholder="Buscar pela supervisora ou unidade" />
      <LiteResponsiveData
        caption="Equipes da corretora"
        columns={columns}
        rows={rows}
        rowKey={(team) => team.supervisorId}
        onRowOpen={(team) => router.push(`/equipe/equipes/${encodeURIComponent(team.supervisorId)}`)}
        empty={<p>{query ? "Nenhuma equipe com essa busca." : "Nenhuma supervisora ativa ainda. As equipes aparecem aqui quando houver supervisoras com corretores."}</p>}
      />
    </section>
  );
}
