"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { Plus } from "@/components/huge-icons";
import { Button } from "@/components/arc/button/button";
import { Input } from "@/components/arc/input/input";
import { cn } from "@/lib/utils";
import { typeStripe } from "./duty-type-tag";
import { useDirectorLitePage } from "@/components/arc/use-director-lite-page";
import { formatLiteDate } from "@/components/lite/format/date";
import styles from "./director-duty-calendar.module.css";
import { DutyMonthCalendar1a1 } from "./plantoes-1a1-calendar";

type CalendarSchedule = { id: string; name: string; startsAt: string; endsAt: string; status: string; validFrom: Date; validUntil: Date | null; typeName?: string | null; typeHue?: number | null };
type Progress = { dates: Array<{ date: string; done: boolean }> };

// Plantões run on weekdays: the board shows Monday to Friday only.
const WEEKDAY_HEADERS = ["Seg", "Ter", "Qua", "Qui", "Sex"] as const;

function todayKey() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

function nowClock() {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
}

/** Running now first, then the ones still ahead, then the closed ones; by start time inside each. */
function dayOrder(date: string, today: string, clock: string, item: { schedule: CalendarSchedule; done: boolean }) {
  if (item.done) return 2;
  const running = date === today && item.schedule.startsAt.slice(0, 5) <= clock && clock < item.schedule.endsAt.slice(0, 5);
  return running ? 0 : 1;
}

export type ShiftState = "running" | "upcoming" | "done";

/**
 * Estado do plantão no quadro (20/11, pedido do Vinicios: o dia lotado confundia): "running" acontece agora,
 * "upcoming" ainda não começou (hoje mais tarde ou dia futuro) e "done" já encerrou.
 */
export function shiftState(date: string, today: string, clock: string, startsAt: string, endsAt: string, done: boolean): ShiftState {
  if (done || date < today) return "done";
  if (date > today) return "upcoming";
  const start = startsAt.slice(0, 5);
  const end = endsAt.slice(0, 5);
  if (clock >= end && end > start) return "done";
  return start <= clock ? "running" : "upcoming";
}

/** Quantos "por começar" aparecem antes do "+N" quando o dia está cheio. */
export const UPCOMING_VISIBLE = 3;

function lastDayOfMonth(month: string) {
  const [year, monthNumber] = month.split("-").map(Number);
  const day = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return `${month}-${String(day).padStart(2, "0")}`;
}

/**
 * The month as a calendar: each day lists the plantões that happen on it.
 * Past days are muted and compact; today is highlighted.
 */
export function DutyMonthCalendar<T extends CalendarSchedule>({
  month,
  schedules,
  progressById,
  publishedScheduleIds,
  draftScheduleIds,
  gapScheduleIds,
  repeatingScheduleIds,
  canCreate,
  onOpen,
  onCreateOnDate,
}: {
  month: string;
  schedules: T[];
  progressById: ReadonlyMap<string, Progress>;
  publishedScheduleIds: ReadonlySet<string>;
  /** In an escala that is still a draft (not covering yet, but not missing either). */
  draftScheduleIds?: ReadonlySet<string>;
  /** Weekly plantões below their minimum (upcoming dates get a warning). */
  gapScheduleIds: ReadonlySet<string>;
  /** Weekly rules (more than one date): shown with ↻. */
  repeatingScheduleIds: ReadonlySet<string>;
  canCreate: boolean;
  onOpen: (schedule: T) => void;
  onCreateOnDate: (date: string) => void;
}) {
  const today = todayKey();
  const clock = nowClock();
  const directorLite = useDirectorLitePage();
  const [openFullDays, setOpenFullDays] = useState<ReadonlySet<string>>(new Set());
  const toggleFullDay = (date: string) => setOpenFullDays((current) => {
    const next = new Set(current);
    if (next.has(date)) next.delete(date);
    else next.add(date);
    return next;
  });
  const desktopViewRef = useRef<HTMLDivElement>(null);
  const mobileViewRef = useRef<HTMLElement>(null);
  const [newDutyDate, setNewDutyDate] = useState(today);
  // Past weeks and the plantões of past days start closed: the board opens on what is still running.
  const [showPastWeeks, setShowPastWeeks] = useState(false);
  const [openPastDays, setOpenPastDays] = useState<ReadonlySet<string>>(new Set());
  const togglePastDay = (date: string) => setOpenPastDays((current) => {
    const next = new Set(current);
    if (next.has(date)) next.delete(date);
    else next.add(date);
    return next;
  });
  useEffect(() => {
    if (!directorLite) return;

    const desktopView = desktopViewRef.current;
    const mobileView = mobileViewRef.current;
    if (!desktopView || !mobileView) return;

    const mobileViewport = window.matchMedia("(max-width: 767px)");
    const syncVisibility = () => {
      const desktopHidden = mobileViewport.matches;
      if (desktopHidden) {
        desktopView.setAttribute("inert", "");
        desktopView.setAttribute("aria-hidden", "true");
        mobileView.removeAttribute("inert");
        mobileView.removeAttribute("aria-hidden");
      } else {
        desktopView.removeAttribute("inert");
        desktopView.removeAttribute("aria-hidden");
        mobileView.setAttribute("inert", "");
        mobileView.setAttribute("aria-hidden", "true");
      }
    };

    syncVisibility();
    mobileViewport.addEventListener("change", syncVisibility);
    return () => mobileViewport.removeEventListener("change", syncVisibility);
  }, [directorLite]);
  // Mês que já acabou (01/12/2026): todas as semanas são passadas, então abrem direto, sem o "Mostrar N semanas".
  const monthOver = month < today.slice(0, 7);
  const { cells, byDate, weekendCount, pastWeekCount } = useMemo(() => {
    const clock = nowClock();
    const [year, monthNumber] = month.split("-").map(Number);
    const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
    const firstWeekday = (new Date(Date.UTC(year, monthNumber - 1, 1)).getUTCDay() + 6) % 7; // Monday first
    const days: Array<string | null> = [
      ...Array.from({ length: firstWeekday }, () => null),
      ...Array.from({ length: lastDay }, (_, index) => `${month}-${String(index + 1).padStart(2, "0")}`),
    ];
    while (days.length % 7) days.push(null);
    const map = new Map<string, Array<{ schedule: T; done: boolean }>>();
    for (const schedule of schedules) {
      for (const item of progressById.get(schedule.id)?.dates ?? []) {
        map.set(item.date, [...(map.get(item.date) ?? []), { schedule, done: item.done }]);
      }
    }
    for (const [date, list] of map) list.sort((a, b) => dayOrder(date, today, clock, a) - dayOrder(date, today, clock, b) || a.schedule.startsAt.localeCompare(b.schedule.startsAt) || a.schedule.name.localeCompare(b.schedule.name, "pt-BR"));
    // Drop whole weeks that are already over and had no plantão: the month
    // starts at the first week that still matters (never removes single days).
    const weeks: Array<Array<string | null>> = [];
    for (let index = 0; index < days.length; index += 7) weeks.push(days.slice(index, index + 7));
    const relevantWeeks = weeks.filter((week) => week.slice(0, 5).some((date) => date && (date >= today || map.has(date))));
    const isPastWeek = (week: Array<string | null>) => week.slice(0, 5).every((date) => !date || date < today);
    const pastWeekCount = monthOver ? 0 : relevantWeeks.filter(isPastWeek).length;
    const visibleWeeks = showPastWeeks || monthOver ? relevantWeeks : relevantWeeks.filter((week) => !isPastWeek(week));
    // Saturday and Sunday are left out of the board (count shown below if any).
    const weekendCount = weeks.flatMap((week) => week.slice(5)).reduce((sum, date) => sum + (date ? map.get(date)?.length ?? 0 : 0), 0);
    return { cells: visibleWeeks.flatMap((week) => week.slice(0, 5)), byDate: map, weekendCount, pastWeekCount };
  }, [month, monthOver, progressById, schedules, showPastWeeks, today]);

  // Lite (27/11/2026): calendário 1:1 ao artifact "Distribuição · Plantões".
  if (directorLite) {
    return (
      <DutyMonthCalendar1a1
        month={month}
        today={today}
        cells={cells}
        byDate={byDate}
        stateOf={(date, item) => shiftState(date, today, clock, item.schedule.startsAt, item.schedule.endsAt, item.done)}
        weekendCount={weekendCount}
        pastWeekCount={pastWeekCount}
        showPastWeeks={showPastWeeks}
        onTogglePastWeeks={() => setShowPastWeeks((current) => !current)}
        openFullDays={openFullDays}
        onToggleFullDay={toggleFullDay}
        openPastDays={openPastDays}
        onTogglePastDay={togglePastDay}
        upcomingVisible={UPCOMING_VISIBLE}
        publishedScheduleIds={publishedScheduleIds}
        draftScheduleIds={draftScheduleIds}
        gapScheduleIds={gapScheduleIds}
        repeatingScheduleIds={repeatingScheduleIds}
        canCreate={canCreate}
        onOpen={onOpen}
        onCreateOnDate={onCreateOnDate}
      />
    );
  }

  return (
    <>
    <div ref={desktopViewRef} className={cn("overflow-x-auto", directorLite && styles.desktop)}>
      {pastWeekCount ? (
        <button
          type="button"
          aria-expanded={showPastWeeks}
          onClick={() => setShowPastWeeks((current) => !current)}
          className="mb-2 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
        >
          {showPastWeeks
            ? "Esconder as semanas que já passaram"
            : `Mostrar ${pastWeekCount} ${pastWeekCount === 1 ? "semana que já passou" : "semanas que já passaram"}`}
        </button>
      ) : null}
      <div className="grid min-w-[640px] grid-cols-5 overflow-hidden rounded-[var(--radius-card)] border border-border bg-border gap-px" role="grid" aria-label="Calendário de plantões">
        {WEEKDAY_HEADERS.map((day) => (
          <div key={day} role="columnheader" className="bg-muted/40 px-2 py-1.5 text-[11px] font-semibold text-muted-foreground">{day}</div>
        ))}
        {cells.map((date, index) => {
          if (!date) return <div key={`empty-${index}`} className="bg-[color-mix(in_oklab,var(--card)_65%,var(--muted))]" aria-hidden="true" />;
          const items = byDate.get(date) ?? [];
          const past = date < today;
          const isToday = date === today;
          
          return (
            <div
              key={date}
              role="gridcell"
              aria-label={`${date.slice(8, 10)}/${date.slice(5, 7)}: ${items.length} plantões`}
              className={cn(
                "group/day flex min-h-24 flex-col gap-1 p-1.5",
                past
                  ? "bg-[color-mix(in_oklab,var(--card)_65%,var(--muted))]"
                  : "bg-card", // o destaque fica no plantão que acontece agora, não no dia inteiro (20/11)
                isToday && "ring-2 ring-inset ring-primary/60",
              )}
            >
              <div className="flex items-center justify-between">
                <span className={cn("text-[11px] font-semibold tabular-nums", past ? "text-muted-foreground/70" : "text-foreground", isToday && "text-primary")}>
                  {Number(date.slice(8, 10))}
                  {isToday ? <span className="ml-1 font-medium">hoje</span> : null}
                </span>
                {canCreate && !past ? (
                  <button
                    type="button"
                    onClick={() => onCreateOnDate(date)}
                    aria-label={`Novo plantão em ${date.slice(8, 10)}/${date.slice(5, 7)}`}
                    className={directorLite ? styles.dayAction : "grid size-5 place-items-center rounded text-muted-foreground opacity-0 transition-opacity hover:bg-muted hover:text-foreground focus-visible:opacity-100 group-hover/day:opacity-100"}
                  >
                    <Plus className="size-3" />
                  </button>
                ) : null}
              </div>
              {(() => {
                // Três camadas por dia: o que acontece agora em destaque, o que ainda vai começar compacto e
                // apagado, e o que já encerrou recolhido em "N encerrados" (também no dia de hoje).
                const states = items.map((item) => ({ ...item, state: shiftState(date, today, clock, item.schedule.startsAt, item.schedule.endsAt, item.done) }));
                const running = states.filter((item) => item.state === "running");
                const upcoming = states.filter((item) => item.state === "upcoming");
                const closed = states.filter((item) => item.state === "done");
                const showAllUpcoming = openFullDays.has(date) || upcoming.length <= UPCOMING_VISIBLE + 1;
                const visibleUpcoming = showAllUpcoming ? upcoming : upcoming.slice(0, UPCOMING_VISIBLE);
                const closedOpen = openPastDays.has(date);
                const status = (scheduleId: string) => {
                  const published = publishedScheduleIds.has(scheduleId);
                  const inDraft = !published && Boolean(draftScheduleIds?.has(scheduleId));
                  const gap = !published && !inDraft && gapScheduleIds.has(scheduleId);
                  return { published, inDraft, gap };
                };
                const title = (schedule: T, label: string) => `${schedule.typeName ? `${schedule.typeName} · ` : ""}${schedule.name} · ${schedule.startsAt.slice(0, 5)}–${schedule.endsAt.slice(0, 5)}${repeatingScheduleIds.has(schedule.id) ? " · repete toda semana" : ""} · ${label}`;
                return (
                  <>
                    {running.map(({ schedule }) => {
                      const { published, inDraft, gap } = status(schedule.id);
                      return (
                        <button
                          key={schedule.id}
                          type="button"
                          onClick={() => onOpen(schedule)}
                          title={title(schedule, "acontecendo agora")}
                          data-shift-state="running"
                          style={schedule.typeName ? typeStripe(schedule.typeHue) : undefined}
                          // Raio de cartão (não a pílula do controle Lite, que cortava o horário) e uma faixa só:
                          // a cor do tipo quando há tipo; senão a cor de destaque (20/11).
                          className={cn(
                            "w-full min-w-0 rounded-lg border border-primary/50 bg-card py-1 pl-2 pr-1.5 text-left transition-colors hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            !schedule.typeName && "border-l-[3px] border-l-primary",
                          )}
                        >
                          <span className="flex items-center gap-1">
                            <span className="shrink-0 rounded-full bg-primary/10 px-1.5 text-[10px] font-semibold text-primary">Agora</span>
                            <span className="truncate text-[11px] font-semibold text-foreground">{schedule.name}</span>
                          </span>
                          <span className="block truncate text-[10px] text-muted-foreground">
                            {schedule.startsAt.slice(0, 5)}–{schedule.endsAt.slice(0, 5)}{published ? " · escala publicada" : inDraft ? " · na escala (rascunho)" : gap ? " · falta corretor" : ""}
                          </span>
                        </button>
                      );
                    })}
                    {visibleUpcoming.map(({ schedule }) => {
                      const { gap } = status(schedule.id);
                      return (
                        <button
                          key={schedule.id}
                          type="button"
                          onClick={() => onOpen(schedule)}
                          title={title(schedule, gap ? "ainda não começou · falta corretor" : "ainda não começou")}
                          data-shift-state="upcoming"
                          className="flex w-full min-w-0 items-center gap-1 rounded px-1 py-px text-left text-[10px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <span className="shrink-0 tabular-nums">{schedule.startsAt.slice(0, 5)}</span>
                          {repeatingScheduleIds.has(schedule.id) ? <span aria-label="repete toda semana" className="shrink-0">↻</span> : null}
                          <span className="truncate">{schedule.name}</span>
                          {gap ? <span aria-label="falta corretor" className="ml-auto size-1.5 shrink-0 rounded-full bg-warning" /> : null}
                        </button>
                      );
                    })}
                    {!showAllUpcoming ? (
                      <button type="button" onClick={() => toggleFullDay(date)} aria-expanded={false}
                        className="w-full rounded px-1 py-px text-left text-[10px] font-medium text-primary hover:underline">
                        +{upcoming.length - UPCOMING_VISIBLE} por começar
                      </button>
                    ) : openFullDays.has(date) ? (
                      <button type="button" onClick={() => toggleFullDay(date)} aria-expanded
                        className="w-full rounded px-1 py-px text-left text-[10px] text-muted-foreground hover:underline">
                        Mostrar menos
                      </button>
                    ) : null}
                    {closed.length ? (
                      <button
                        type="button"
                        aria-expanded={closedOpen}
                        onClick={() => togglePastDay(date)}
                        className="mt-auto w-full rounded-md border border-dashed border-border px-1.5 py-0.5 text-left text-[10px] text-muted-foreground hover:bg-muted/60"
                      >
                        {closedOpen ? "Recolher encerrados" : `${closed.length} ${closed.length === 1 ? "encerrado" : "encerrados"}`}
                      </button>
                    ) : null}
                    {closedOpen ? closed.map(({ schedule }) => (
                      <button
                        key={schedule.id}
                        type="button"
                        onClick={() => onOpen(schedule)}
                        title={title(schedule, "encerrado")}
                        data-shift-state="done"
                        className="w-full min-w-0 truncate rounded px-1 py-px text-left text-[10px] text-muted-foreground/80 line-through decoration-muted-foreground/40 hover:bg-muted/60"
                      >
                        {schedule.startsAt.slice(0, 5)} {schedule.name}
                      </button>
                    )) : null}
                  </>
                );
              })()}
            </div>
          );
        })}
      </div>
      {weekendCount ? (
        <p className="mt-2 text-xs text-muted-foreground">
          {weekendCount} {weekendCount === 1 ? "plantão cai" : "plantões caem"} no sábado ou domingo e não {weekendCount === 1 ? "aparece" : "aparecem"} no quadro.
        </p>
      ) : null}
    </div>
    {directorLite ? (
      <section ref={mobileViewRef} className={styles.mobile} aria-label="Plantões do mês">
        {[false, true].map((pastGroup) => {
          const dates = [...byDate.keys()].filter((date) => date.startsWith(`${month}-`) && (date < today) === pastGroup).sort();
          if (!dates.length) return null;
          const list = (
        <ul className={styles.days}>
          {dates.map((date) => {
            const items = byDate.get(date) ?? [];
            return (
              <li key={date} className={styles.day}>
                <h3>
                  <time dateTime={date}>{formatLiteDate(new Date(`${date}T12:00:00.000Z`), { weekday: "long", day: "numeric", month: "long" })}</time>
                  {date === today ? <span className={styles.today}>Hoje</span> : null}
                </h3>
                <ul className={styles.shifts}>
                  {items.map(({ schedule, done }) => {
                    const published = publishedScheduleIds.has(schedule.id);
                    const inDraft = !published && Boolean(draftScheduleIds?.has(schedule.id));
                    const gap = !done && !published && !inDraft && gapScheduleIds.has(schedule.id);
                    return (
                      <li key={schedule.id}>
                        <Button type="button" variant="secondary" className={styles.shift} onClick={() => onOpen(schedule)}>
                          <span className={styles.shiftContent}>
                            <span className={styles.shiftName}>{schedule.name}</span>
                            <span className={styles.shiftMeta}>
                              {schedule.startsAt.slice(0, 5)} às {schedule.endsAt.slice(0, 5)}
                              {done ? " · encerrado" : published ? " · escala publicada" : inDraft ? " · na escala, rascunho" : gap ? " · falta corretor" : ""}
                            </span>
                          </span>
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              </li>
            );
          })}
        </ul>
          );
          return pastGroup ? (
            <details key="past" className="mt-3 text-sm">
              <summary className="cursor-pointer text-xs text-muted-foreground">{dates.length} {dates.length === 1 ? "dia que já passou" : "dias que já passaram"}</summary>
              {list}
            </details>
          ) : <div key="upcoming">{list}</div>;
        })}
        {canCreate && lastDayOfMonth(month) >= today ? (
          <div className={styles.create}>
            <div>
              <Input
                id="director-new-duty-date"
                type="date"
                label="Data do novo plantão"
                min={month === today.slice(0, 7) ? today : `${month}-01`}
                max={lastDayOfMonth(month)}
                value={newDutyDate.startsWith(`${month}-`) ? newDutyDate : (month === today.slice(0, 7) ? today : `${month}-01`)}
                onChange={(event) => setNewDutyDate(event.target.value)}
              />
              <Button type="button" onClick={() => onCreateOnDate(newDutyDate.startsWith(`${month}-`) ? newDutyDate : `${month}-01`)}>Novo plantão</Button>
            </div>
          </div>
        ) : null}
      </section>
    ) : null}
    </>
  );
}
