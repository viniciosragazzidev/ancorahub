import Link from "next/link";
import { ChevronRight } from "@/components/icons";

import type { TeamDuty } from "@/features/supervisor-workspace/queries";

import s from "./team-duty-view.module.css";

type Member = { id: string; receivedToday: number; late: number };

const n = (value: number) => value.toLocaleString("pt-BR");
const hhmm = (value: string) => value.slice(0, 5);
/** Iniciais aqui mesmo: a tela é do servidor e o utilitário do kit vivo mora num módulo de cliente. */
const initialsOf = (name: string) => name.replace(/d+/g, "").trim().split(/s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("") || "?";

/**
 * Plantão da equipe (1/12/2026), cópia 1:1 do artboard PlantaoEquipe: quem da equipe está de plantão hoje, quantos
 * leads recebeu e quantos esperam resposta. Só leitura: a escala é da gestão. A linha abre o perfil do corretor.
 */
export function TeamDutyView({ teamName, duty, members, teamSize }: { teamName: string; duty: TeamDuty[]; members: Member[]; teamSize: number }) {
  const byId = new Map(members.map((member) => [member.id, member]));
  const brokers = new Set(duty.map((item) => item.brokerId));
  const received = [...brokers].reduce((sum, id) => sum + (byId.get(id)?.receivedToday ?? 0), 0);
  const waiting = [...brokers].reduce((sum, id) => sum + (byId.get(id)?.late ?? 0), 0);
  return (
    <main className={`arc-venancor ${s.page}`} data-skin="diretor">
      <div className={s.inner}>
        <div>
          <h1 className={s.title}>Plantão da equipe</h1>
          <p className={s.lead}>Quem da {teamName} está de plantão hoje e quantos leads recebeu. A escala é feita pela gestão.</p>
        </div>

        <section aria-label="Resumo do plantão" className={s.stats}>
          <div className={s.stat}><span className={s.statLabel}>De plantão hoje</span><span className={s.statValue}>{n(brokers.size)}</span><span className={s.statHint}>de {n(teamSize)} corretores da equipe</span></div>
          <div className={s.stat}><span className={s.statLabel}>Leads recebidos</span><span className={s.statValue}>{n(received)}</span><span className={s.statHint}>pelos plantonistas hoje</span></div>
          <div className={s.stat}><span className={s.statLabel}>Sem primeiro contato</span><span className={s.statValue}>{n(waiting)}</span><span className={s.statHint}>passou do prazo e o corretor não chamou</span></div>
        </section>

        <section aria-label="Corretores de plantão" className={s.card}>
          <div className={s.scroll}>
            <div role="table" aria-label="Corretores de plantão hoje">
              <div role="row" className={`${s.grid} ${s.th}`}>
                <span role="columnheader">Corretor</span>
                <span role="columnheader">Plantão</span>
                <span role="columnheader">Situação</span>
                <span role="columnheader" className={s.r}>Leads hoje</span>
                <span role="columnheader" className={s.r}>Sem primeiro contato</span>
                <span role="columnheader" aria-hidden="true" />
              </div>
              {duty.length === 0 ? <div role="row" className={s.empty}><span role="cell">Ninguém da equipe está de plantão hoje.</span></div> : null}
              {duty.map((item) => {
                const member = byId.get(item.brokerId);
                return (
                  <Link key={item.assignmentId ?? `${item.brokerId}-${item.scheduleName}`} role="row" href={`/equipe/${encodeURIComponent(item.brokerId)}`} className={`${s.grid} ${s.row}`}>
                    <span role="cell" className={s.who}><span className={s.avatar} aria-hidden="true">{initialsOf(item.brokerName)}</span><span className={s.name}>{item.brokerName}</span></span>
                    <span role="cell" className={s.shift}>{item.scheduleName} · {hhmm(item.startsAt)} às {hhmm(item.endsAt)}</span>
                    <span role="cell"><span className={`${s.pill} ${item.paused ? s.paused : s.on}`}><i aria-hidden="true" />{item.paused ? "Pausado" : "Recebendo"}</span></span>
                    <span role="cell" className={s.r}>{n(member?.receivedToday ?? 0)}</span>
                    <span role="cell" className={s.r}>{n(member?.late ?? 0)}</span>
                    <span role="cell" className={s.chev} aria-hidden="true"><ChevronRight size={16} /></span>
                  </Link>
                );
              })}
            </div>
          </div>
          <div className={s.foot}>
            <span>{n(brokers.size)} de {n(teamSize)} corretores de plantão hoje</span>
            <span>Clique na linha para abrir o perfil do corretor</span>
          </div>
        </section>
      </div>
    </main>
  );
}
