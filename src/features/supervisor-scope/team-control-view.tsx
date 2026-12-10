"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ChevronRight, Search } from "@/components/icons";

import type { SupervisorPendingReason } from "@/features/supervisor-workspace/control-core";
import type { SupervisorControlData } from "@/features/supervisor-workspace/control-queries";

import s from "./team-lists-board.module.css";
import d from "./team-duty-view.module.css";

const REASON_LABEL: Record<SupervisorPendingReason, string> = {
  offer_waiting: "Oferta sem aceite",
  first_contact_overdue: "Primeiro contato atrasado",
  return_overdue: "Retorno vencido",
};
const AVAILABILITY_LABEL: Record<string, string> = { available: "Disponível", paused: "Pausado", offline: "Offline" };

const n = (value: number) => value.toLocaleString("pt-BR");
const time = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
const dateTime = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
const initialsOf = (name: string) => name.replace(/\d+/g, "").trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("") || "?";

/**
 * Controle da equipe (1/12/2026), cópia 1:1 do artboard Controle: o resumo, e numa só tabela os corretores agora ou
 * as pendências que pedem ação. Atualiza a cada minuto com a aba visível (mesma rota de hoje).
 */
export function TeamControlView({ initialData, teamName }: { initialData: SupervisorControlData; teamName: string }) {
  const [data, setData] = useState(initialData);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState<"brokers" | "pending">("brokers");
  const [query, setQuery] = useState("");

  useEffect(() => {
    let disposed = false;
    const refresh = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const response = await fetch("/api/supervisor/control", { cache: "no-store", credentials: "same-origin" });
        if (!response.ok) throw new Error("snapshot_unavailable");
        const next = await response.json() as SupervisorControlData;
        if (!disposed) { setData(next); setFailed(false); }
      } catch {
        if (!disposed) setFailed(true);
      }
    };
    const timer = window.setInterval(() => void refresh(), 60_000);
    const onVisible = () => { if (document.visibilityState === "visible") void refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { disposed = true; window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, []);

  const pendencies = useMemo(() => data.pendencies.flatMap((group) => group.items), [data.pendencies]);
  const totalPending = data.pendencies.reduce((sum, group) => sum + group.count, 0);
  const onDuty = data.brokers.filter((broker) => broker.onDuty).length;
  const inService = data.brokers.reduce((sum, broker) => sum + broker.inService, 0);
  const q = query.trim().toLocaleLowerCase("pt-BR");
  const brokers = data.brokers.filter((broker) => !q || broker.name.toLocaleLowerCase("pt-BR").includes(q));
  const items = pendencies.filter((item) => !q || `${item.leadName} ${item.brokerName}`.toLocaleLowerCase("pt-BR").includes(q));

  return (
    <main className={`arc-venancor ${s.page}`} data-skin="diretor">
      <div className={s.inner}>
        <div className={s.top}>
          <div>
            <h1 className={s.title}>Controle da equipe</h1>
            <p className={s.lead}>O que cada corretor da {teamName} está fazendo agora e o que pede a sua ação.</p>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <span className={s.statHint} role="status" aria-live="polite">{failed ? "Atualização indisponível" : `Atualizado às ${time.format(new Date(data.updatedAt))}`}</span>
            <Link href="/equipe/observacoes" className={s.small} style={{ minHeight: 40, padding: "0 16px", fontSize: 14, fontWeight: 500, color: "var(--foreground)", display: "inline-flex", alignItems: "center", textDecoration: "none" }}>Observações</Link>
          </div>
        </div>

        <section aria-label="Resumo da equipe" className={s.stats}>
          <div className={s.stat}><span className={s.statLabel}>Corretores ativos</span><span className={s.statValue}>{n(data.brokers.length)}</span><span className={s.statHint}>na equipe</span></div>
          <div className={s.stat}><span className={s.statLabel}>Em plantão</span><span className={s.statValue}>{n(onDuty)}</span><span className={s.statHint}>agora</span></div>
          <div className={s.stat}><span className={s.statLabel}>Leads em atendimento</span><span className={s.statValue}>{n(inService)}</span><span className={s.statHint}>com a equipe</span></div>
          <div className={s.stat}><span className={s.statLabel}>Pendências</span><span className={s.statValue}>{n(totalPending)}</span><span className={s.statHint}>ofertas, primeiros contatos e retornos</span></div>
        </section>

        <section aria-label="Equipe agora" className={s.card}>
          <div className={s.bar}>
            <div role="group" aria-label="Ver" className={s.seg}>
              <button type="button" aria-pressed={view === "brokers"} className={`${s.segItem} ${view === "brokers" ? s.segOn : ""}`} onClick={() => setView("brokers")}>Corretores <span className={s.segCount}>{n(data.brokers.length)}</span></button>
              <button type="button" aria-pressed={view === "pending"} className={`${s.segItem} ${view === "pending" ? s.segOn : ""}`} onClick={() => setView("pending")}>Pendências <span className={s.segCount}>{n(totalPending)}</span></button>
            </div>
            <label className={s.search}>
              <Search size={16} aria-hidden="true" />
              <input type="search" aria-label={view === "brokers" ? "Buscar corretor" : "Buscar lead ou corretor"} placeholder={view === "brokers" ? "Buscar corretor" : "Buscar lead ou corretor"} value={query} onChange={(event) => setQuery(event.target.value)} />
            </label>
          </div>
          <div className={d.scroll}>
            {view === "brokers" ? (
              <div role="table" aria-label="Corretores agora">
                <div role="row" className={`${d.grid} ${d.th}`} style={{ gridTemplateColumns: "minmax(260px, 1.6fr) 150px 170px 150px 150px 170px 40px", borderTop: "1px solid var(--border)" }}>
                  <span role="columnheader">Corretor</span><span role="columnheader">Situação</span><span role="columnheader">Plantão</span>
                  <span role="columnheader" className={d.r}>Em atendimento</span><span role="columnheader" className={d.r}>Aceites hoje</span><span role="columnheader" className={d.r}>Primeiros contatos hoje</span><span role="columnheader" aria-hidden="true" />
                </div>
                {brokers.length === 0 ? <div role="row" className={d.empty}><span role="cell">Nenhum corretor com essa busca.</span></div> : null}
                {brokers.map((broker) => (
                  <Link key={broker.id} role="row" href={`/equipe/${encodeURIComponent(broker.id)}`} className={`${d.grid} ${d.row}`} style={{ gridTemplateColumns: "minmax(260px, 1.6fr) 150px 170px 150px 150px 170px 40px" }}>
                    <span role="cell" className={d.who}><span className={d.avatar} aria-hidden="true">{initialsOf(broker.name)}</span><span className={d.name}>{broker.name}</span></span>
                    <span role="cell"><span className={`${d.pill} ${broker.availability === "available" ? d.on : d.paused}`}><i aria-hidden="true" />{AVAILABILITY_LABEL[broker.availability] ?? "Sem status"}</span></span>
                    <span role="cell" className={d.shift}>{broker.onDuty ? broker.dutyName ?? "De plantão" : "Fora do plantão"}</span>
                    <span role="cell" className={d.r}>{n(broker.inService)}</span>
                    <span role="cell" className={d.r}>{n(broker.acceptsToday)}</span>
                    <span role="cell" className={d.r}>{n(broker.firstContactsToday)}</span>
                    <span role="cell" className={d.chev} aria-hidden="true"><ChevronRight size={16} /></span>
                  </Link>
                ))}
              </div>
            ) : (
              <div role="table" aria-label="Pendências da equipe">
                <div role="row" className={`${d.grid} ${d.th}`} style={{ gridTemplateColumns: "minmax(260px, 1.6fr) 200px minmax(220px, 1.2fr) 150px 40px", borderTop: "1px solid var(--border)" }}>
                  <span role="columnheader">Lead</span><span role="columnheader">Motivo</span><span role="columnheader">Corretor</span><span role="columnheader">Prazo</span><span role="columnheader" aria-hidden="true" />
                </div>
                {items.length === 0 ? <div role="row" className={d.empty}><span role="cell">{q ? "Nenhuma pendência com essa busca." : "Nada pedindo a sua ação agora."}</span></div> : null}
                {items.map((item) => (
                  <Link key={item.id} role="row" href={`/leads/${encodeURIComponent(item.leadId)}`} className={`${d.grid} ${d.row}`} style={{ gridTemplateColumns: "minmax(260px, 1.6fr) 200px minmax(220px, 1.2fr) 150px 40px" }}>
                    <span role="cell" className={d.who} style={{ flexDirection: "column", alignItems: "flex-start", gap: 2 }}><span className={d.name}>{item.leadName}</span><span className={s.listHint}>{item.detail}</span></span>
                    <span role="cell" className={d.shift}>{REASON_LABEL[item.reason]}</span>
                    <span role="cell" className={d.shift}>{item.brokerName}</span>
                    <span role="cell" className={d.shift}>{item.dueAt ? dateTime.format(new Date(item.dueAt)).replace(",", " às") : "Agora"}</span>
                    <span role="cell" className={d.chev} aria-hidden="true"><ChevronRight size={16} /></span>
                  </Link>
                ))}
                {data.pendencies.some((group) => group.remaining > 0) ? <div role="row" className={d.empty}><span role="cell">Mostrando as mais urgentes de cada motivo. As outras aparecem conforme estas forem resolvidas.</span></div> : null}
              </div>
            )}
          </div>
          <div className={s.foot}>
            <span>{view === "brokers" ? `${n(brokers.length)} ${brokers.length === 1 ? "corretor" : "corretores"}` : `${n(totalPending)} ${totalPending === 1 ? "pendência" : "pendências"}`}</span>
            <span>Clique na linha para abrir o perfil do corretor · em Pendências, o lead</span>
          </div>
        </section>
      </div>
    </main>
  );
}
