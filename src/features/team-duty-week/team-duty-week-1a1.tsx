"use client";

/**
 * Plantões da equipe (02/12/2026): 1:1 com o artifact "Plantões · Supervisor e gestor". Semana de segunda a sexta, cada
 * plantão com os corretores da equipe (ou da unidade) e a situação de cada um; o clique abre a sheet com a lista.
 * Só leitura: mudar a escala continua com o diretor. Hoje, cada corretor da sheet abre o plantão dele ao vivo.
 */
import { useState } from "react";
import Link from "next/link";
import * as Dialog from "@radix-ui/react-dialog";

import { teamDutyShiftSummary, type TeamDutyDay, type TeamDutyShift, type TeamDutyStatus, type TeamDutyWeek } from "./week-domain";
import s from "./team-duty-week-1a1.module.css";

const WEEKDAY = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"] as const;
const WEEKDAY_LONG = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"] as const;
const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"] as const;

const STATUS: Record<TeamDutyStatus, { label: string; tone: string }> = {
  confirmed: { label: "Presença confirmada", tone: s.tSuccess },
  pending: { label: "Aguardando", tone: s.tPending },
  missed: { label: "Não confirmou", tone: s.tPending },
  absent: { label: "Faltou", tone: s.tDanger },
  scheduled: { label: "Na escala", tone: s.tNeutral },
  invite: { label: "Convite pendente", tone: s.tNeutral },
  paused: { label: "Pausado", tone: s.tNeutral },
};

const weekdayOf = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();
const dayNumber = (date: string) => String(Number(date.slice(8, 10)));
const shortMonth = (date: string) => MONTHS[Number(date.slice(5, 7)) - 1]!.slice(0, 3);
const longDate = (date: string) => `${WEEKDAY_LONG[weekdayOf(date)]}, ${Number(date.slice(8, 10)) === 1 ? "1º" : dayNumber(date)} de ${MONTHS[Number(date.slice(5, 7)) - 1]}`;
const rangeLabel = (days: TeamDutyDay[]) => {
  const first = days[0]!.date;
  const last = days[days.length - 1]!.date;
  return `${dayNumber(first)} ${shortMonth(first)} a ${dayNumber(last)} ${shortMonth(last)}`;
};
const initials = (name: string) => {
  const parts = name.trim().split(/\s+/).filter((part) => /\p{L}/u.test(part));
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1]![0] : "")).toUpperCase() || "?";
};

function Chevron({ back }: { back?: boolean }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true"><path d={back ? "m15 18-6-6 6-6" : "m9 18 6-6-6-6"} /></svg>;
}

type Opened = { shift: TeamDutyShift; day: TeamDutyDay };

function ShiftCard({ shift, day, onOpen, mobile }: { shift: TeamDutyShift; day: TeamDutyDay; onOpen: (opened: Opened) => void; mobile?: boolean }) {
  const { summary, badge, tone } = teamDutyShiftSummary(shift, day.phase);
  const time = `${shift.startsAt} às ${shift.endsAt}`;
  const faces = shift.brokers.slice(0, mobile ? 5 : 4).map((broker) => initials(broker.name));
  if (!mobile && shift.brokers.length > 4) faces.push(`+${shift.brokers.length - 4}`);
  return (
    <button type="button" className={`${s.sh} ${day.phase === "past" && !mobile ? s.shPast : ""}`} onClick={() => onOpen({ shift, day })} aria-label={`${shift.name}, ${time}, ${summary}${badge ? `, ${badge}` : ""}`}>
      <span className={s.shTop}><span className={s.shName}>{shift.name}</span><span className={s.shTime}>{time}</span></span>
      <span className={s.avs} aria-hidden="true">{faces.map((face, index) => <span key={`${face}-${index}`} className={s.av}>{face}</span>)}</span>
      <span className={s.shFoot}>
        <span className={s.sum}>{summary}</span>
        {badge ? <span className={`${s.bd} ${tone === "danger" ? s.tDanger : s.tSuccess}`}>{badge}</span> : null}
      </span>
    </button>
  );
}

function ShiftSheet({ opened, onClose, liveLinks, scopeNote }: { opened: Opened | null; onClose: () => void; liveLinks: boolean; scopeNote: string }) {
  const shift = opened?.shift;
  const day = opened?.day;
  const count = (status: TeamDutyStatus) => shift?.brokers.filter((broker) => broker.status === status).length ?? 0;
  let lead = "";
  if (shift && day) {
    const absent = count("absent");
    const falta = absent ? ` · ${absent === 1 ? "1 falta" : `${absent} faltas`}` : "";
    const people = shift.brokers.length - count("invite");
    lead = day.phase === "future" ? teamDutyShiftSummary(shift, day.phase).summary
      : day.phase === "today" ? `${count("confirmed")} de ${people} confirmaram presença${falta}`
        : `${people - absent} de ${people} vieram${falta}`;
  }
  return (
    <Dialog.Root open={Boolean(opened)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <div className="arc-venancor">
          <Dialog.Overlay className={s.scrim} />
          <Dialog.Content className={s.panel}>
            <div className={s.grab} aria-hidden="true" />
            <div className={s.ph}>
              <div>
                <Dialog.Title className={s.pt}>{shift?.name}</Dialog.Title>
                <Dialog.Description className={s.ps}>{day ? `${longDate(day.date)} · ${shift?.startsAt} às ${shift?.endsAt}` : ""}</Dialog.Description>
              </div>
              <Dialog.Close className={s.ic} aria-label="Fechar"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg></Dialog.Close>
            </div>
            <div className={s.pb}>
              <p className={s.lead}>{lead}</p>
              <p className={s.sec}>Corretores neste plantão</p>
              <ul className={s.rows}>
                {shift?.brokers.map((broker) => {
                  const status = STATUS[broker.status];
                  const content = (
                    <>
                      <span className={s.rav} aria-hidden="true">{initials(broker.name)}</span>
                      <span className={s.rtx}><span className={s.rn}>{broker.name}</span><span className={s.rd}>{broker.detail}</span></span>
                      <span className={`${s.bd} ${status.tone}`}>{status.label}</span>
                    </>
                  );
                  // Hoje: o corretor abre o plantão dele ao vivo (o mesmo link de antes da sheet).
                  const live = liveLinks && day?.phase === "today" && broker.status !== "invite";
                  return (
                    <li key={broker.id}>
                      {live ? <Link className={s.row} href={`/plantoes/corretor/${broker.id}?plantao=${shift.scheduleId}`} prefetch={false}>{content}</Link> : <div className={s.row}>{content}</div>}
                    </li>
                  );
                })}
              </ul>
            </div>
            <div className={s.pf}>
              <p className={s.note}>{scopeNote}</p>
            </div>
          </Dialog.Content>
        </div>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function TeamDutyWeek1a1({ week, basePath, liveLinks = true, scopeNote = "Para mudar a escala, fale com o diretor.", state = "ok" }: {
  week: TeamDutyWeek;
  /** Rota da tela ("/equipe/plantao"): a navegação de semana usa ?semana=. */
  basePath: string;
  liveLinks?: boolean;
  scopeNote?: string;
  state?: "ok" | "error" | "no-team";
}) {
  const [opened, setOpened] = useState<Opened | null>(null);
  const todayInWeek = week.days.find((day) => day.phase === "today");
  const [pickedDay, setPickedDay] = useState<string>(todayInWeek?.date ?? week.days.find((day) => day.shifts.length)?.date ?? week.days[0]!.date);
  const selected = week.days.find((day) => day.date === pickedDay) ?? week.days[0]!;
  const empty = week.days.every((day) => day.shifts.length === 0);
  const prevHref = `${basePath}?semana=${week.previousWeek}`;
  const nextHref = `${basePath}?semana=${week.nextWeek}`;
  const range = rangeLabel(week.days);

  const header = (
    <header className={`${s.top} ${s.desk}`}>
      <div>
        <h1 className={s.h1}>Plantões da equipe</h1>
        <p className={s.sub}>Quem está em cada plantão, quem confirmou presença e quem faltou.</p>
      </div>
      <nav className={s.nav} aria-label="Semana">
        <Link className={s.ic} href={prevHref} aria-label="Semana anterior" scroll={false}><Chevron back /></Link>
        <span className={s.range}>{range}</span>
        <Link className={s.ic} href={nextHref} aria-label="Próxima semana" scroll={false}><Chevron /></Link>
        <Link className={s.today} href={basePath} scroll={false}>Hoje</Link>
      </nav>
    </header>
  );

  if (state !== "ok") {
    return (
      <main className={`arc-venancor ${s.pg}`}>
        <h1 className={s.h1}>Plantões da equipe</h1>
        <section className={s.state} role="status">
          <h2 className={s.stateTitle}>{state === "no-team" ? "Você ainda não tem equipe ligada" : "Não foi possível carregar os plantões agora"}</h2>
          <p className={s.stateText}>{state === "no-team" ? "Quando o diretor ligar corretores a você, os plantões deles aparecem aqui." : "Tente de novo em instantes. Os plantões continuam valendo normalmente."}</p>
          {state === "error" ? <Link className={s.stateAction} href={basePath}>Tentar de novo</Link> : null}
        </section>
      </main>
    );
  }

  return (
    <main className={`arc-venancor ${s.pg}`}>
      {header}

      {empty ? (
        <section className={`${s.state} ${s.desk}`}>
          <h2 className={s.stateTitle}>Nenhum plantão da sua equipe nesta semana</h2>
          <p className={s.stateText}>Quando o diretor escalar alguém da sua equipe, o plantão aparece aqui com quem confirmou presença.</p>
          <Link className={s.stateAction} href={nextHref} scroll={false}>Ver a semana que vem</Link>
        </section>
      ) : (
        <>
          {week.todaySummary ? (
            <section className={`${s.strip} ${s.desk}`} aria-label="Hoje">
              <div className={s.st}><p className={s.sl}>De plantão hoje</p><p className={s.sv}>{week.todaySummary.onDuty}</p></div>
              <div className={s.st}><p className={s.sl}>Confirmaram presença</p><p className={s.sv}>{week.todaySummary.confirmed}</p></div>
              <div className={s.st}><p className={s.sl}>Aguardando confirmação</p><p className={s.sv}>{week.todaySummary.pending}</p></div>
              <div className={s.st}><p className={s.sl}>Faltas hoje</p><p className={s.sv}>{week.todaySummary.absent}</p></div>
            </section>
          ) : null}

          <section className={`${s.cal} ${s.desk}`} aria-label="Plantões da semana">
            {week.days.map((day) => (
              <div key={`h-${day.date}`} className={`${s.ch} ${day.phase === "today" ? s.chToday : ""}`}><span>{WEEKDAY[weekdayOf(day.date)]}</span><b>{dayNumber(day.date)}</b></div>
            ))}
            {week.days.map((day) => (
              <div key={day.date} className={`${s.day} ${day.phase === "today" ? s.dayToday : day.phase === "past" ? s.dayPast : ""}`}>
                {day.shifts.length
                  ? day.shifts.map((shift) => <ShiftCard key={shift.key} shift={shift} day={day} onOpen={setOpened} />)
                  : <p className={s.emptyDay}>Sem plantão</p>}
              </div>
            ))}
          </section>
        </>
      )}

      <div className={s.mob}>
        <h1 className={s.h1}>Plantões da equipe</h1>
        <nav className={s.wk} aria-label="Semana">
          <Link className={s.ic} href={prevHref} aria-label="Semana anterior" scroll={false}><Chevron back /></Link>
          <span className={s.wkRange}>{range}</span>
          <Link className={s.ic} href={nextHref} aria-label="Próxima semana" scroll={false}><Chevron /></Link>
        </nav>
        <div className={s.days} role="group" aria-label="Dia da semana">
          {week.days.map((day) => (
            <button key={day.date} type="button" className={`${s.dy} ${day.date === selected.date ? s.dySel : ""}`} aria-pressed={day.date === selected.date} aria-label={longDate(day.date)} onClick={() => setPickedDay(day.date)}>
              <span>{WEEKDAY[weekdayOf(day.date)]}</span><b>{dayNumber(day.date)}</b>
            </button>
          ))}
        </div>
        <p className={s.dayTitle}>{selected.phase === "today" ? `Hoje, ${longDate(selected.date).split(", ")[1]}` : longDate(selected.date)}</p>
        <div className={s.list}>
          {selected.shifts.length
            ? selected.shifts.map((shift) => <ShiftCard key={shift.key} shift={shift} day={selected} onOpen={setOpened} mobile />)
            : <section className={s.state}><h2 className={s.stateTitle}>Nenhum plantão neste dia</h2><p className={s.stateText}>Escolha outro dia da semana.</p></section>}
        </div>
      </div>

      <ShiftSheet opened={opened} onClose={() => setOpened(null)} liveLinks={liveLinks} scopeNote={scopeNote} />
    </main>
  );
}
