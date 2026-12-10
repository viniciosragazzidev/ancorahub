"use client";

/**
 * Plantões da unidade 1:1 (28/11/2026, artifact "Equipe", prancheta Plantões): faixa de números, tabela dos plantões
 * de hoje e dos próximos 7 dias com busca e abas (todos, hoje, próximos dias) e a gaveta do plantão com os corretores
 * da unidade. Só leitura, como antes: criar, editar e escalar continua com o diretor.
 *
 * Mesmos dados de getManagerUnitDuties: só os plantões em que há corretor da unidade e, dentro deles, só esses
 * corretores. A tabela também serve à aba "Plantões da unidade" do perfil do gestor.
 */
import Link from "next/link";
import { useMemo, useState } from "react";
import { CalendarClock, CalendarDays, PauseCircle, Users } from "@/components/icons";

import { StatusDot } from "@/components/lite/vivo";
import { PlSheet, initials } from "@/app/(dashboard)/leads/distribuicao/plantao/_components/plantoes-1a1-kit";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ComercialPage, FilterTabs, ListFoot, SearchField, StatStrip, cm } from "@/features/comercial-lite/comercial-kit";
import type { UnitDutyOccurrence } from "@/features/manager-scope/unit-duty-domain";
import { cn } from "@/lib/utils";

import t from "./team-1a1.module.css";
import x from "./equipe-sec-1a1.module.css";

const PAGE_SIZE = 20;
const COLUMNS = "minmax(0,1.5fr) minmax(0,1.3fr) 140px minmax(0,2fr) 110px";
const weekday = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });

type Filter = "all" | "today" | "next";

/** "Hoje" em azul (informação, com texto) e "Agendado" neutro: situação com ponto (Equipe vivo, 29/11/2026). */
function DayDot({ today }: { today: boolean }) {
  return <StatusDot tone={today ? "info" : "neutral"}>{today ? "Hoje" : "Agendado"}</StatusDot>;
}

export function dutyDayLabel(day: string, today: string) {
  const label = weekday.format(new Date(`${day}T12:00:00-03:00`));
  return day === today ? `Hoje, ${label}` : label.charAt(0).toLocaleUpperCase("pt-BR") + label.slice(1);
}

function names(list: string[]) {
  if (list.length <= 1) return list.join("");
  return `${list.slice(0, -1).join(", ")} e ${list.at(-1)}`;
}

function brokerCount(count: number) {
  return `${count} ${count === 1 ? "corretor" : "corretores"}`;
}

/** Tabela dos plantões com a gaveta. `note` vai à direita da busca. */
export function UnitDutyTable({ occurrences, today, note }: { occurrences: UnitDutyOccurrence[]; today: string; note?: string }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [page, setPage] = useState(1);
  const [openKey, setOpenKey] = useState<string | null>(null);

  const counts = useMemo(() => ({
    all: occurrences.length,
    today: occurrences.filter((item) => item.date === today).length,
    next: occurrences.filter((item) => item.date !== today).length,
  }), [occurrences, today]);
  const rows = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("pt-BR");
    return occurrences
      .filter((item) => filter === "all" || (filter === "today" ? item.date === today : item.date !== today))
      .filter((item) => !needle || [item.scheduleName, ...item.brokers.map((broker) => broker.name)].some((value) => value.toLocaleLowerCase("pt-BR").includes(needle)));
  }, [occurrences, filter, query, today]);
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const current = Math.min(page, totalPages);
  const pageRows = rows.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const opened = openKey ? occurrences.find((item) => item.key === openKey) ?? null : null;
  const paused = (item: UnitDutyOccurrence) => item.brokers.filter((broker) => broker.paused).length;

  return (
    <section className={cm.card} aria-label="Plantões">
      <div className={cm.bar}>
        <SearchField value={query} onChange={(value) => { setQuery(value); setPage(1); }} placeholder="Buscar plantão ou corretor" label="Buscar plantão ou corretor" />
        {note ? <span className={x.barNote}>{note}</span> : null}
      </div>
      <FilterTabs<Filter> label="Dia do plantão" value={filter} onChange={(value) => { setFilter(value); setPage(1); }} items={[
        { value: "all", label: "Todos", count: counts.all },
        { value: "today", label: "Hoje", count: counts.today },
        { value: "next", label: "Próximos dias", count: counts.next },
      ]} />
      <div className={cm.desktopOnly}>
        <ScrollArea orientation="horizontal">
          <div className={t.tableMin} role="table" aria-label="Plantões da unidade">
            <div className={cn(cm.row, cm.th)} role="row" style={{ gridTemplateColumns: COLUMNS }}>
              <span role="columnheader">Plantão</span><span role="columnheader">Dia</span><span role="columnheader">Horário</span><span role="columnheader">Corretores da unidade</span><span role="columnheader">Situação</span>
            </div>
            {pageRows.length ? pageRows.map((item) => (
              <div key={item.key} className={cm.row} role="row" tabIndex={0} style={{ gridTemplateColumns: COLUMNS }} onClick={() => setOpenKey(item.key)} onKeyDown={(event) => { if (event.key === "Enter") setOpenKey(item.key); }}>
                <span role="cell" className={cm.t1}>{item.scheduleName}</span>
                <span role="cell" className={cm.cell}>{dutyDayLabel(item.date, today)}</span>
                <span role="cell" className={cm.num}>{item.startsAt} às {item.endsAt}</span>
                <span role="cell" style={{ minWidth: 0 }}>
                  <span className={cm.cell} style={{ display: "block" }}>{names(item.brokers.map((broker) => broker.name))}</span>
                  <span className={cm.sub}>{brokerCount(item.brokers.length)}{paused(item) ? ` · ${paused(item)} ${paused(item) === 1 ? "pausado" : "pausados"}` : ""}</span>
                </span>
                <span role="cell"><DayDot today={item.date === today} /></span>
              </div>
            )) : (
              <div className={cm.empty}><p className={cm.emptyTitle}>Nenhum plantão encontrado</p><p className={cm.emptyText}>Ajuste a busca ou troque de aba.</p></div>
            )}
          </div>
        </ScrollArea>
      </div>
      <div className={cm.mobileOnly}>
        {pageRows.map((item) => (
          <div key={item.key} className={cm.mRow} role="button" tabIndex={0} onClick={() => setOpenKey(item.key)} onKeyDown={(event) => { if (event.key === "Enter") setOpenKey(item.key); }}>
            <div className={cm.mBody}>
              <span className={cm.t1}>{item.scheduleName}</span>
              <span className={cm.sub}>{dutyDayLabel(item.date, today)} · {item.startsAt} às {item.endsAt}</span>
            </div>
            <div className={cm.mEnd}>
              <DayDot today={item.date === today} />
              <span className={cm.sub}>{brokerCount(item.brokers.length)}</span>
            </div>
          </div>
        ))}
        {pageRows.length ? null : <div className={cm.empty}><p className={cm.emptyTitle}>Nenhum plantão encontrado</p></div>}
      </div>
      <ListFoot page={current} totalPages={totalPages} total={rows.length} pageSize={PAGE_SIZE} noun={rows.length === 1 ? "plantão" : "plantões"} onPage={setPage} label="Páginas de plantões" />

      <PlSheet
        open={opened !== null}
        onOpenChange={(open) => { if (!open) setOpenKey(null); }}
        title={opened?.scheduleName ?? ""}
        description={opened ? `${dutyDayLabel(opened.date, today)} · ${opened.startsAt} às ${opened.endsAt}` : undefined}
        badges={opened ? (
          <>
            <DayDot today={opened.date === today} />
            <span className={cm.badge}>{brokerCount(opened.brokers.length)} da unidade</span>
          </>
        ) : null}
      >
        {opened ? (
          <>
            <dl className={cn(cm.dl, cm.num)}>
              <dt>Dia</dt><dd>{dutyDayLabel(opened.date, today)}</dd>
              <dt>Horário</dt><dd>{opened.startsAt} às {opened.endsAt}</dd>
              <dt>Corretores</dt><dd>{opened.brokers.length} da sua unidade</dd>
            </dl>
            <section aria-label="Corretores da unidade">
              <h3 className={x.h3}>Corretores da unidade</h3>
              {opened.brokers.map((broker) => (
                <div key={broker.id} className={x.person}>
                  <span className={t.av} aria-hidden="true">{initials(broker.name)}</span>
                  <span className={x.liBody}>
                    <Link href={`/equipe/${encodeURIComponent(broker.id)}`} className={x.personName}>{broker.name}</Link>
                    <span className={cm.sub}>{broker.startsAt} às {broker.endsAt}</span>
                  </span>
                  {broker.paused ? <StatusDot tone="warning">Pausado</StatusDot> : null}
                  {opened.date === today ? <Link href={`/plantoes/corretor/${encodeURIComponent(broker.id)}?plantao=${encodeURIComponent(opened.scheduleId)}`} className={x.sheetLink}>Ver plantão agora</Link> : null}
                </div>
              ))}
            </section>
            <p className={x.sheetNote}>Só aparecem os corretores da sua unidade. Para mudar a escala, fale com o diretor.</p>
          </>
        ) : null}
      </PlSheet>
    </section>
  );
}

export function UnitDuties1a1({ occurrences, today, state }: {
  occurrences: UnitDutyOccurrence[];
  today: string;
  /** "error": não carregou; "no-branch": gestor sem unidade; "ok": lista (pode estar vazia). */
  state: "ok" | "error" | "no-branch";
}) {
  const brokerIds = new Set(occurrences.flatMap((item) => item.brokers.map((broker) => broker.id)));
  const pausedCount = occurrences.reduce((total, item) => total + item.brokers.filter((broker) => broker.paused).length, 0);
  const todayCount = occurrences.filter((item) => item.date === today).length;
  const summary = state === "ok"
    ? `${occurrences.length.toLocaleString("pt-BR")} ${occurrences.length === 1 ? "plantão" : "plantões"} · ${brokerIds.size.toLocaleString("pt-BR")} ${brokerIds.size === 1 ? "corretor" : "corretores"} da unidade`
    : undefined;

  return (
    <ComercialPage title="Plantões da unidade" summary={summary}>
      {state === "error" ? (
        <div className={cm.card} role="alert"><div className={cm.empty}><p className={cm.emptyTitle}>Não deu para carregar os plantões agora</p><p className={cm.emptyText}>Tente de novo em instantes.</p></div></div>
      ) : state === "no-branch" ? (
        <div className={cm.card} role="status"><div className={cm.empty}><p className={cm.emptyTitle}>Sua conta ainda não tem unidade</p><p className={cm.emptyText}>Peça ao diretor para vincular você a uma unidade.</p></div></div>
      ) : (
        <>
          <StatStrip vivo items={[
            { label: "Hoje", value: todayCount, detail: "plantões com gente da unidade", icon: <CalendarDays aria-hidden="true" /> },
            { label: "Próximos 7 dias", value: occurrences.length - todayCount, detail: "plantões agendados", icon: <CalendarClock aria-hidden="true" /> },
            { label: "Corretores escalados", value: brokerIds.size, detail: "da sua unidade", icon: <Users aria-hidden="true" /> },
            { label: "Pausados", value: pausedCount, detail: "escalas com pausa", icon: <PauseCircle aria-hidden="true" /> },
          ]} />
          {occurrences.length === 0 ? (
            <div className={cm.card} role="status"><div className={cm.empty}><p className={cm.emptyTitle}>Nenhum plantão nos próximos dias</p><p className={cm.emptyText}>Nenhum corretor da sua unidade está escalado. Para mudar a escala, fale com o diretor.</p></div></div>
          ) : (
            <UnitDutyTable occurrences={occurrences} today={today} note="Para mudar a escala, fale com o diretor." />
          )}
        </>
      )}
    </ComercialPage>
  );
}
