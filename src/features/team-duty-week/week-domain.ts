/**
 * Plantões da equipe na semana (02/12/2026, artifact "Plantões · Supervisor e gestor"): para o supervisor e o gestor,
 * cada plantão de segunda a sexta com os corretores dele e a situação de cada um (na escala, convite pendente,
 * presença confirmada, aguardando, faltou, pausado). Funções puras: as consultas ficam em week-queries.ts.
 */
import { buildUnitDutyOccurrences, type UnitDutyRow } from "@/features/manager-scope/unit-duty-domain";

export type TeamDutyStatus = "confirmed" | "pending" | "missed" | "absent" | "scheduled" | "invite" | "paused";
export type TeamDutyPhase = "past" | "today" | "future";

export type TeamDutyBroker = { id: string; name: string; status: TeamDutyStatus; detail: string };
export type TeamDutyShift = { key: string; scheduleId: string; name: string; startsAt: string; endsAt: string; brokers: TeamDutyBroker[] };
export type TeamDutyDay = { date: string; phase: TeamDutyPhase; shifts: TeamDutyShift[] };
export type TeamDutyWeek = {
  days: TeamDutyDay[];
  today: string;
  /** "2026-11-30": segunda-feira da semana mostrada, da anterior e da seguinte (parâmetro ?semana=). */
  weekStart: string;
  previousWeek: string;
  nextWeek: string;
  /** Resumo de hoje: só quando hoje está na semana mostrada. */
  todaySummary: { onDuty: number; confirmed: number; pending: number; absent: number } | null;
};

export type PresenceRow = {
  assignmentId: string;
  dutyDate: string;
  status: string;
  confirmedAt: Date | null;
  confirmedBy: string | null;
  brokerId: string;
  photo: boolean;
  notificationStatus: string | null;
};

export type SwapRow = {
  assignmentAId: string;
  assignmentBId: string;
  brokerAName: string;
  brokerBName: string;
  dutyDateA: string;
  dutyDateB: string;
};

export type PendingInviteRow = { scheduleId: string; name: string; invitedAt: Date | null };

const DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });
const HOUR = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export function saoPauloDay(date: Date) {
  return DAY.format(date);
}

function shiftDay(day: string, offset: number) {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

/** Segunda a sexta da semana de `requested` (AAAA-MM-DD) ou de hoje; sábado e domingo levam à semana seguinte. */
export function teamDutyWeekDays(requested: string | null | undefined, now: Date) {
  const today = saoPauloDay(now);
  const base = requested && /^\d{4}-\d{2}-\d{2}$/.test(requested) && !Number.isNaN(Date.parse(`${requested}T12:00:00Z`)) ? requested : today;
  const weekday = new Date(`${base}T12:00:00Z`).getUTCDay();
  const monday = weekday === 0 ? shiftDay(base, 1) : weekday === 6 ? shiftDay(base, 2) : shiftDay(base, 1 - weekday);
  const days = [0, 1, 2, 3, 4].map((offset) => shiftDay(monday, offset));
  return { today, weekStart: monday, previousWeek: shiftDay(monday, -7), nextWeek: shiftDay(monday, 7), days };
}

function ddmm(day: string) {
  return `${day.slice(8, 10)}/${day.slice(5, 7)}`;
}

function firstName(name: string) {
  return name.trim().split(/\s+/)[0] ?? name;
}

/** Situação de um corretor numa data: pausa, presença do dia, falta e troca. */
export function teamDutyBrokerState(input: {
  phase: TeamDutyPhase;
  paused: boolean;
  brokerId: string;
  presence: PresenceRow | undefined;
  swapDetail: string | null;
}): { status: TeamDutyStatus; detail: string } {
  const { presence } = input;
  if (presence?.status === "absent") return { status: "absent", detail: "Falta registrada" };
  if (presence?.status === "confirmed") {
    const at = presence.confirmedAt ? ` às ${HOUR.format(presence.confirmedAt)}` : "";
    const byManager = presence.confirmedBy && presence.confirmedBy !== input.brokerId;
    return { status: "confirmed", detail: input.swapDetail ?? (byManager ? `Liberado pela gestão${at}` : presence.photo ? `Confirmou com foto${at}` : `Confirmou${at}`) };
  }
  if (input.paused) return { status: "paused", detail: "Pausado pelo diretor" };
  if (input.phase === "future") return { status: "scheduled", detail: input.swapDetail ?? "Na escala" };
  if (presence?.status === "expired") return { status: "missed", detail: "Não confirmou a presença" };
  if (input.phase === "today") {
    const reminded = presence && ["sent", "queued"].includes(presence.notificationStatus ?? "");
    return { status: "pending", detail: input.swapDetail ?? (reminded ? "Lembrete de presença enviado" : "Aguardando confirmação") };
  }
  return { status: "scheduled", detail: input.swapDetail ?? "Na escala" };
}

/** A semana montada: plantões por dia, só com os corretores da equipe (ou da unidade), mais os convites pendentes. */
export function buildTeamDutyWeek(input: {
  rows: readonly UnitDutyRow[];
  brokerIds: readonly string[];
  week: ReturnType<typeof teamDutyWeekDays>;
  presence: readonly PresenceRow[];
  swaps: readonly SwapRow[];
  invites: readonly PendingInviteRow[];
}): TeamDutyWeek {
  const { week } = input;
  const occurrences = buildUnitDutyOccurrences(input.rows, new Set(input.brokerIds), week.days);
  const presenceByKey = new Map(input.presence.map((row) => [`${row.assignmentId}|${row.dutyDate}`, row]));
  const swapDetail = (assignmentId: string | undefined, date: string) => {
    if (!assignmentId) return null;
    for (const swap of input.swaps) {
      if (swap.assignmentAId === assignmentId && swap.dutyDateA === date) return `Troca feita com ${firstName(swap.brokerAName)} (antes em ${ddmm(swap.dutyDateB)})`;
      if (swap.assignmentBId === assignmentId && swap.dutyDateB === date) return `Troca feita com ${firstName(swap.brokerBName)} (antes em ${ddmm(swap.dutyDateA)})`;
    }
    return null;
  };
  const phaseOf = (date: string): TeamDutyPhase => (date < week.today ? "past" : date === week.today ? "today" : "future");

  const days: TeamDutyDay[] = week.days.map((date) => {
    const phase = phaseOf(date);
    const shifts = occurrences.filter((occurrence) => occurrence.date === date).map((occurrence) => {
      const brokers: TeamDutyBroker[] = occurrence.brokers.map((broker) => ({
        id: broker.id,
        name: broker.name,
        ...teamDutyBrokerState({
          phase,
          paused: broker.paused,
          brokerId: broker.id,
          presence: broker.assignmentId ? presenceByKey.get(`${broker.assignmentId}|${date}`) : undefined,
          swapDetail: swapDetail(broker.assignmentId, date),
        }),
      }));
      // Convite pendente só nos dias que ainda vêm: quem não entrou não pode ter presença nem falta.
      if (phase !== "past") {
        for (const invite of input.invites.filter((item) => item.scheduleId === occurrence.scheduleId)) {
          brokers.push({ id: `invite:${invite.name}`, name: invite.name, status: "invite", detail: invite.invitedAt ? `Convite enviado em ${ddmm(saoPauloDay(invite.invitedAt))}, ainda não entrou` : "Convite enviado, ainda não entrou" });
        }
      }
      return { key: occurrence.key, scheduleId: occurrence.scheduleId, name: occurrence.scheduleName, startsAt: occurrence.startsAt.slice(0, 5), endsAt: occurrence.endsAt.slice(0, 5), brokers };
    });
    return { date, phase, shifts };
  });

  const todayDay = days.find((day) => day.phase === "today");
  let todaySummary: TeamDutyWeek["todaySummary"] = null;
  if (todayDay) {
    const people = new Map<string, TeamDutyStatus>();
    const rank: Record<TeamDutyStatus, number> = { absent: 5, confirmed: 4, pending: 3, missed: 3, paused: 1, scheduled: 2, invite: 0 };
    for (const shift of todayDay.shifts) for (const broker of shift.brokers) {
      if (broker.status === "invite") continue;
      const current = people.get(broker.id);
      if (!current || rank[broker.status] > rank[current]) people.set(broker.id, broker.status);
    }
    const statuses = [...people.values()];
    todaySummary = {
      onDuty: statuses.length,
      confirmed: statuses.filter((status) => status === "confirmed").length,
      pending: statuses.filter((status) => status === "pending" || status === "missed").length,
      absent: statuses.filter((status) => status === "absent").length,
    };
  }
  return { days, today: week.today, weekStart: week.weekStart, previousWeek: week.previousWeek, nextWeek: week.nextWeek, todaySummary };
}

/** Linha de situação do cartão e o selo (no máximo uma cor por cartão). */
export function teamDutyShiftSummary(shift: TeamDutyShift, phase: TeamDutyPhase): { summary: string; badge: string | null; tone: "danger" | "success" | null } {
  const count = (status: TeamDutyStatus) => shift.brokers.filter((broker) => broker.status === status).length;
  const invites = count("invite");
  const people = shift.brokers.length - invites;
  const absent = count("absent");
  const faltas = absent === 1 ? "1 falta" : `${absent} faltas`;
  if (phase === "future") return { summary: `${people} na escala${invites ? ` · ${invites} ${invites === 1 ? "convite pendente" : "convites pendentes"}` : ""}`, badge: null, tone: null };
  if (phase === "today") {
    const confirmed = count("confirmed");
    if (absent) return { summary: `${confirmed} de ${people} confirmaram`, badge: faltas, tone: "danger" };
    if (people && confirmed === people) return { summary: `${confirmed} de ${people} confirmaram`, badge: "Todos confirmados", tone: "success" };
    return { summary: `${confirmed} de ${people} confirmaram`, badge: null, tone: null };
  }
  return { summary: `${people - absent} de ${people} vieram`, badge: absent ? faltas : null, tone: absent ? "danger" : null };
}
