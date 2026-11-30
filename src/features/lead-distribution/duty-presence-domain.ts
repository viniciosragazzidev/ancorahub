export type DutyWindow = {
  dutyDate: string;
  startsAt: Date;
  endsAt: Date;
};

/**
 * O corretor pode confirmar a partir de 1 hora antes do plantão (29/11/2026: antes era 30 min). É também quando sai o
 * primeiro convite pelo WhatsApp: o link só funciona com a confirmação aberta.
 */
export const SELF_CONFIRM_OPENS_MINUTES = 60;
/** O plantão extra da noite manda o link quando começa e a confirmação abre 30 min antes dele: não mudou em 29/11/2026. */
export const EXTRA_SHIFT_CONFIRM_OPENS_MINUTES = 30;
/** Segundo convite (29/11/2026): 30 min antes, só para quem ainda não confirmou. */
export const DUTY_PRESENCE_SECOND_INVITE_MINUTES = 30;
/** Entre o primeiro e o segundo convite passa pelo menos isto (quem entrou na escala em cima da hora não recebe dois seguidos). */
export const DUTY_PRESENCE_INVITE_MIN_GAP_MINUTES = 15;

/**
 * O segundo convite sai quando faltam 30 min ou menos para o início (e antes do início), a confirmação ainda está
 * pendente, o corretor não mandou a foto do presencial e o primeiro convite já tem pelo menos 15 min.
 */
export function isSecondDutyPresenceInviteDue(input: {
  startsAt: Date;
  now: Date;
  status: string;
  photoStorageKey?: string | null;
  firstInviteAt: Date | null;
}) {
  if (input.status !== "pending" || input.photoStorageKey || !input.firstInviteAt) return false;
  const untilStart = input.startsAt.getTime() - input.now.getTime();
  if (untilStart <= 0 || untilStart > DUTY_PRESENCE_SECOND_INVITE_MINUTES * 60_000) return false;
  return input.now.getTime() - input.firstInviteAt.getTime() >= DUTY_PRESENCE_INVITE_MIN_GAP_MINUTES * 60_000;
}
/** Tolerância para confirmar depois do início (06/11: de 20 min para 1 hora, pedido do Vinicios). */
export const SELF_CONFIRM_TOLERANCE_MINUTES = 60;
export const SELF_CONFIRM_LATE_MESSAGE = "Seu plantão já passou do tempo de tolerância (1 hora após o início). Entre em contato com seu supervisor para ser liberado.";

/** Decide, sem enviar nada, o que o botão "Convite para todos" faria agora. */
export function summarizeDutyInviteTargets(targets: readonly { phone: string | null; confirmation: { status: string; photoStorageKey: string | null } | null }[]) {
  let confirmed = 0;
  let absent = 0;
  let noPhone = 0;
  let toSend = 0;
  for (const target of targets) {
    if (target.confirmation?.status === "absent") absent += 1;
    else if (target.confirmation?.status === "confirmed" || target.confirmation?.photoStorageKey) confirmed += 1;
    else if (!target.phone) noPhone += 1;
    else toSend += 1;
  }
  return { total: targets.length, toSend, confirmed, absent, noPhone };
}

export type SelfDutyConfirmationWindowState = "not_open" | "available" | "late" | "ended";

/**
 * When the 1-hour tolerance starts counting: the shift start, or the moment the
 * broker was put on the plantão when that happened after it had already started
 * (decision of 2026-10-22). `joinedAt` is the roster row's `createdAt`.
 */
export function selfConfirmToleranceStartsAt(startsAt: Date, joinedAt?: Date | null) {
  return joinedAt && joinedAt.getTime() > startsAt.getTime() ? joinedAt : startsAt;
}

export function getSelfDutyConfirmationWindowState(input: { startsAt: Date; endsAt: Date; now: Date; joinedAt?: Date | null }): SelfDutyConfirmationWindowState {
  if (input.now.getTime() < input.startsAt.getTime() - SELF_CONFIRM_OPENS_MINUTES * 60_000) return "not_open";
  if (input.now.getTime() > selfConfirmToleranceStartsAt(input.startsAt, input.joinedAt).getTime() + SELF_CONFIRM_TOLERANCE_MINUTES * 60_000) return "late";
  if (input.now >= input.endsAt) return "ended";
  return "available";
}

export type ConfirmedDutyOccurrence = {
  assignmentId?: string;
  scheduleId: string;
  brokerId: string;
  dutyDate: string;
  shiftStartsAt: Date;
  shiftEndsAt: Date;
  status: string;
};

/** Selects only the confirmation row belonging to this exact active assignment occurrence. */
export function findDutyOccurrenceConfirmation<T extends ConfirmedDutyOccurrence>(input: {
  confirmations: readonly T[];
  assignment: { id: string; scheduleId: string; brokerId: string };
  window: DutyWindow;
  now: Date;
}): T | undefined {
  if (!isDutyWindowActive(input.window, input.now)) return undefined;
  return input.confirmations.find((confirmation) =>
    confirmation.assignmentId === input.assignment.id
    && confirmation.scheduleId === input.assignment.scheduleId
    && confirmation.brokerId === input.assignment.brokerId
    && confirmation.dutyDate === input.window.dutyDate
    && confirmation.shiftStartsAt.getTime() === input.window.startsAt.getTime()
    && confirmation.shiftEndsAt.getTime() === input.window.endsAt.getTime());
}

export type DutyAttendanceMode = "online" | "presencial";

/**
 * The mode a broker actually works an occurrence in: the assignment's own
 * override (a broker marked online inside a presencial plantão) or, when it
 * has none, the plantão's mode. Every presence and eligibility reader goes
 * through this, so the override can never apply in one place and not another.
 */
export function effectiveAttendanceMode(assignmentMode: string | null | undefined, scheduleMode: string | null | undefined, photoRequired?: boolean | null): DutyAttendanceMode {
  if (assignmentMode === "online" || assignmentMode === "presencial") return assignmentMode;
  // "Exigir foto na confirmação" (25/11): ligado, a confirmação é a do presencial (foto e liberação), mesmo no
  // online; desligado, é a do online (um toque), mesmo no presencial. Vazio: segue a modalidade.
  if (photoRequired === true) return "presencial";
  if (photoRequired === false) return "online";
  return scheduleMode === "presencial" ? "presencial" : "online";
}

/** O padrão do interruptor "Exigir foto na confirmação": ligado no presencial, desligado no online. */
export function defaultPresencePhotoRequired(scheduleMode: string | null | undefined) {
  return scheduleMode === "presencial";
}

/**
 * Padrão de foto da unidade (25/11): "always" = sempre exigir foto, "never" = nunca exigir. Sem valor (null)
 * a unidade segue a modalidade. Gravado em system_settings (ver duty-photo-setting.ts).
 */
export type UnitPresencePhotoDefault = "always" | "never";

export function parseUnitPresencePhotoDefault(value: unknown): UnitPresencePhotoDefault | null {
  return value === "always" || value === "never" ? value : null;
}

/**
 * A regra única de "Exigir foto na confirmação" (25/11). Precedência: escolha explícita do plantão >
 * padrão da unidade > padrão da modalidade. Devolve só a escolha (true/false) ou null quando nada foi
 * configurado e vale a modalidade; é o que `effectiveAttendanceMode` recebe.
 */
export function resolveDutyPhotoOverride(schedule: boolean | null | undefined, unit: UnitPresencePhotoDefault | null | undefined): boolean | null {
  if (typeof schedule === "boolean") return schedule;
  if (unit === "always") return true;
  if (unit === "never") return false;
  return null;
}

/** O que vale de fato: plantão > unidade > modalidade (presencial com foto, online sem). */
export function resolvePresencePhotoRequired(scheduleMode: string | null | undefined, stored: boolean | null | undefined, unit?: UnitPresencePhotoDefault | null) {
  return resolveDutyPhotoOverride(stored, unit) ?? defaultPresencePhotoRequired(scheduleMode);
}

/** Escolha do plantão no formulário: "default" segue a unidade (grava null), "always"/"never" fixam. */
export type SchedulePresencePhotoChoice = "default" | "always" | "never";

export function presencePhotoChoiceToStore(choice: SchedulePresencePhotoChoice): boolean | null {
  return choice === "always" ? true : choice === "never" ? false : null;
}

export function presencePhotoChoiceFromStored(stored: boolean | null | undefined): SchedulePresencePhotoChoice {
  return stored === true ? "always" : stored === false ? "never" : "default";
}

/**
 * O que gravar: null quando a escolha é o padrão da modalidade (trocar a modalidade depois leva o padrão junto),
 * true/false só quando o diretor mudou. Sem o campo no formulário (formulário antigo), undefined: não mexe.
 */
export function presencePhotoRequiredToStore(scheduleMode: string, wanted: boolean | undefined): boolean | null | undefined {
  if (wanted === undefined) return undefined;
  return wanted === defaultPresencePhotoRequired(scheduleMode) ? null : wanted;
}

/**
 * Why the director cannot set this per-broker mode now (null = allowed). Only
 * the Director edits the escala (same rule as adding/removing a broker), and
 * "online" only means something inside a presencial plantão. Clearing the
 * override (null) is always allowed.
 */
export function dutyAttendanceOverrideProblem(input: { role: string; scheduleMode: string; mode: "online" | null }): string | null {
  if (input.role !== "director") return "Apenas o Diretor pode deixar um corretor online no plantão.";
  if (input.mode === "online" && input.scheduleMode !== "presencial") return "Este plantão já é online: todos confirmam com um toque.";
  return null;
}

/** An absence always blocks; an in-person shift requires a manager's check-in. */
export function isDutyBrokerEligible(input: { attendanceMode: string; presenceRequired: boolean; status: string | null; confirmedBy: string | null }) {
  if (input.status === "absent") return false;
  if (input.attendanceMode === "presencial") return input.status === "confirmed" && Boolean(input.confirmedBy);
  return !input.presenceRequired || input.status === "confirmed";
}

/** The drawer uses the occurrence lead window and never includes assignments from a neighbouring shift. */
export function brokerOccurrenceAssignmentBounds(leadWindow: { since: Date; until: Date | null }, shift: DutyWindow | null) {
  return {
    since: shift && shift.startsAt > leadWindow.since ? shift.startsAt : leadWindow.since,
    until: shift?.endsAt ?? leadWindow.until,
  };
}

type WeeklyWindowInput = {
  dayOfWeek: number;
  startsAt: string;
  endsAt: string;
  timezone: string;
};

function zonedParts(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  const weekday = ({ Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 } as const)[values.weekday as "Sun"];
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    weekday: weekday ?? 0,
    hour: Number(values.hour),
    minute: Number(values.minute),
  };
}

function dateKey(year: number, month: number, day: number) {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function addCalendarDays(key: string, amount: number) {
  const [year, month, day] = key.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day + amount));
  return dateKey(value.getUTCFullYear(), value.getUTCMonth() + 1, value.getUTCDate());
}

function localTimeToUtc(day: string, clock: string, timezone: string) {
  const [year, month, date] = day.split("-").map(Number);
  const [hour, minute] = clock.split(":").map(Number);
  const targetMinutes = Date.UTC(year, month - 1, date, hour, minute) / 60_000;
  let candidate = new Date(targetMinutes * 60_000);
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const actual = zonedParts(candidate, timezone);
    const actualMinutes = Date.UTC(actual.year, actual.month - 1, actual.day, actual.hour, actual.minute) / 60_000;
    const difference = targetMinutes - actualMinutes;
    if (difference === 0) break;
    candidate = new Date(candidate.getTime() + difference * 60_000);
  }
  return candidate;
}

/** One immutable calendar occurrence of a weekly rule, including overnight shifts. */
export function getDutyWindowOnDate(input: WeeklyWindowInput, dutyDate: string): DutyWindow | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dutyDate) || !Number.isInteger(input.dayOfWeek) || input.dayOfWeek < 0 || input.dayOfWeek > 6) return null;
  const [year, month, day] = dutyDate.split("-").map(Number);
  const calendarDay = new Date(Date.UTC(year, month - 1, day));
  if (calendarDay.toISOString().slice(0, 10) !== dutyDate || calendarDay.getUTCDay() !== input.dayOfWeek) return null;
  const startsAt = localTimeToUtc(dutyDate, input.startsAt, input.timezone);
  let endsAt = localTimeToUtc(dutyDate, input.endsAt, input.timezone);
  if (endsAt <= startsAt) endsAt = localTimeToUtc(addCalendarDays(dutyDate, 1), input.endsAt, input.timezone);
  return { dutyDate, startsAt, endsAt };
}

export function listCompletedDutyWindows(input: WeeklyWindowInput & { validFrom: Date; validUntil: Date | null }, now: Date, limit = 8): DutyWindow[] {
  const localNow = zonedParts(now, input.timezone);
  const today = dateKey(localNow.year, localNow.month, localNow.day);
  const completed: DutyWindow[] = [];
  for (let offset = 0; offset > -limit * 7 - 7 && completed.length < limit; offset -= 1) {
    const window = getDutyWindowOnDate(input, addCalendarDays(today, offset));
    if (!window || window.endsAt > now) continue;
    if (window.startsAt < input.validFrom || (input.validUntil && window.startsAt >= input.validUntil)) continue;
    completed.push(window);
  }
  return completed;
}

/** Returns this week's matching shift if it is within its reminder window (1 hour before, desde 29/11/2026) or active. */
export function getRelevantDutyWindow(input: WeeklyWindowInput, now: Date, leadMinutes = SELF_CONFIRM_OPENS_MINUTES): DutyWindow | null {
  if (!Number.isInteger(input.dayOfWeek) || input.dayOfWeek < 0 || input.dayOfWeek > 6) return null;
  const localNow = zonedParts(now, input.timezone);
  const today = dateKey(localNow.year, localNow.month, localNow.day);
  for (const offset of [-1, 0, 1, 2, 3, 4, 5, 6, 7]) {
    const dutyDate = addCalendarDays(today, offset);
    const [year, month, day] = dutyDate.split("-").map(Number);
    if (new Date(Date.UTC(year, month - 1, day)).getUTCDay() !== input.dayOfWeek) continue;
    const startsAt = localTimeToUtc(dutyDate, input.startsAt, input.timezone);
    let endsAt = localTimeToUtc(dutyDate, input.endsAt, input.timezone);
    if (endsAt <= startsAt) endsAt = localTimeToUtc(addCalendarDays(dutyDate, 1), input.endsAt, input.timezone);
    const reminderStartsAt = startsAt.getTime() - leadMinutes * 60_000;
    if (now.getTime() >= reminderStartsAt && now < endsAt) return { dutyDate, startsAt, endsAt };
  }
  return null;
}

/** The most recent occurrence of this schedule whose end is at or before `referenceTime`, searching back up to a week. */
function findMostRecentCompletedOccurrence(input: WeeklyWindowInput, referenceTime: Date): DutyWindow | null {
  if (!Number.isInteger(input.dayOfWeek) || input.dayOfWeek < 0 || input.dayOfWeek > 6) return null;
  const localRef = zonedParts(referenceTime, input.timezone);
  const refDay = dateKey(localRef.year, localRef.month, localRef.day);
  // 0 through -6 is 7 consecutive days, so exactly one of them is the
  // schedule's weekday — except when that's today and today's occurrence
  // hasn't ended by `referenceTime` yet, in which case the one before it is
  // a full week back at offset -7.
  for (const offset of [0, -1, -2, -3, -4, -5, -6, -7]) {
    const dutyDate = addCalendarDays(refDay, offset);
    const [year, month, day] = dutyDate.split("-").map(Number);
    if (new Date(Date.UTC(year, month - 1, day)).getUTCDay() !== input.dayOfWeek) continue;
    const startsAt = localTimeToUtc(dutyDate, input.startsAt, input.timezone);
    let endsAt = localTimeToUtc(dutyDate, input.endsAt, input.timezone);
    if (endsAt <= startsAt) endsAt = localTimeToUtc(addCalendarDays(dutyDate, 1), input.endsAt, input.timezone);
    if (endsAt <= referenceTime) return { dutyDate, startsAt, endsAt };
  }
  return null;
}

/** Today's occurrence of this schedule if it hasn't started yet as of `now` (local calendar day in the schedule's timezone). */
function findTodaysUpcomingOccurrence(input: WeeklyWindowInput, now: Date): DutyWindow | null {
  if (!Number.isInteger(input.dayOfWeek) || input.dayOfWeek < 0 || input.dayOfWeek > 6) return null;
  const localNow = zonedParts(now, input.timezone);
  if (localNow.weekday !== input.dayOfWeek) return null;
  const dutyDate = dateKey(localNow.year, localNow.month, localNow.day);
  const startsAt = localTimeToUtc(dutyDate, input.startsAt, input.timezone);
  if (startsAt <= now) return null;
  let endsAt = localTimeToUtc(dutyDate, input.endsAt, input.timezone);
  if (endsAt <= startsAt) endsAt = localTimeToUtc(addCalendarDays(dutyDate, 1), input.endsAt, input.timezone);
  return { dutyDate, startsAt, endsAt };
}

/** The most recently completed occurrence across a family of schedules (e.g. every weekday of the same rotating plantão), whichever of them ended latest at or before `referenceTime`. */
/**
 * The exact window of leads that belong to "this plantão" right now: the
 * occurrence currently in progress (open-ended — still collecting, so
 * `until` is null) if we're inside one; otherwise today's occurrence that
 * hasn't started yet (also open-ended, flagged with `upcomingStartsAt`, so
 * the page lists what is piling up for it instead of last week's shift);
 * otherwise the most recently completed occurrence, bounded on the end so a
 * closed shift's page doesn't keep absorbing leads that arrived after it ended.
 *
 * The lower bound is 19:00 of the day before the occurrence (on Monday, Friday 19:00: the whole weekend): the leads of the
 * previous evening and night belong to the next plantão, older ones do not
 * (it used to reach back to the last plantão of the same queues, which could
 * be days earlier). `_family` is no longer used.
 *
 * Falls back to "show everything" (epoch, no upper bound) if the schedule
 * never had a completed occurrence yet — brand new today, for example.
 */
export function getDutyOccurrenceLeadWindow(schedule: WeeklyWindowInput, _family: WeeklyWindowInput[], now: Date, cutAt = DUTY_LEADS_FROM_PREVIOUS_DAY_AT): { since: Date; until: Date | null; upcomingStartsAt?: Date } {
  const current = getRelevantDutyWindow(schedule, now, 0);
  const active = isDutyWindowActive(current, now);
  if (!active) {
    const upcoming = findTodaysUpcomingOccurrence(schedule, now);
    if (upcoming) return { since: previousEveningOf(upcoming, schedule.timezone, cutAt), until: null, upcomingStartsAt: upcoming.startsAt };
  }
  const relevant = active ? current! : findMostRecentCompletedOccurrence(schedule, now);
  if (!relevant) return { since: new Date(0), until: null };
  return { since: previousEveningOf(relevant, schedule.timezone, cutAt), until: active ? null : relevant.endsAt };
}

/**
 * The leads of an occurrence start at 19:00 of the day before it (the evening's leads go to the next plantão).
 * Padrão; desde 25/11 cada plantão pode ter o próprio horário de corte, escolhido na página do plantão.
 */
export const DUTY_LEADS_FROM_PREVIOUS_DAY_AT = "19:00";

/** Horário de corte salvo ("HH:MM", 00:00 a 23:59). Qualquer outra coisa volta ao padrão (19:00). */
export function parseDutyLeadsCut(value: string | null | undefined) {
  const text = (value ?? "").trim();
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(text);
  return match ? `${match[1]}:${match[2]}` : DUTY_LEADS_FROM_PREVIOUS_DAY_AT;
}

/** "19:00" vira "19h"; "18:30" vira "18h30". */
export function formatDutyLeadsCut(cutAt: string) {
  const [hour, minute] = cutAt.split(":");
  return minute === "00" ? `${Number(hour)}h` : `${Number(hour)}h${minute}`;
}

/** Chave em system_settings do horário de corte de um plantão (o id do plantão é único entre empresas). */
export function dutyLeadsCutSettingKey(scheduleId: string) {
  return `duty_leads_cut_${scheduleId}`;
}

/**
 * How many calendar days back the lead window reaches. Monday's plantão takes
 * the whole weekend: from Friday 19:00 (nobody works the weekend shift, so
 * those leads would otherwise belong to no plantão). Every other day: 1.
 */
export function daysBackForLeadWindow(weekday: number) {
  return weekday === 1 ? 3 : 1;
}

/**
 * National holidays with no plantão (only national ones; state/city holidays are not here). 2026-10-13: Monday 12/10 was a holiday,
 * so Tuesday's plantões take the leads from Friday 19:00). Add new ones here.
 */
export const NO_DUTY_HOLIDAYS: ReadonlySet<string> = new Set([
  "2026-01-01", "2026-04-03", "2026-04-21", "2026-05-01", "2026-09-07", "2026-10-12", "2026-11-02", "2026-11-20", "2026-12-25",
  "2027-01-01", "2027-03-26", "2027-04-21", "2027-05-01", "2027-09-07", "2027-10-12", "2027-11-02", "2027-11-15", "2027-11-20", "2027-12-25",
]);

/**
 * Days back to the previous working day (its 19:00 opens this day's lead
 * window), skipping weekends and holidays: Monday → Friday (3), the day after a
 * Monday holiday → Friday (4), any other day → 1.
 */
export function daysBackForLeadWindowOn(dutyDate: string) {
  for (let back = 1; back <= 10; back += 1) {
    const day = addCalendarDays(dutyDate, -back);
    const [year, month, date] = day.split("-").map(Number);
    const weekday = new Date(Date.UTC(year!, month! - 1, date!)).getUTCDay();
    if (weekday === 0 || weekday === 6 || NO_DUTY_HOLIDAYS.has(day)) continue;
    return back;
  }
  return 1;
}

function previousEveningOf(occurrence: DutyWindow, timezone: string, cutAt = DUTY_LEADS_FROM_PREVIOUS_DAY_AT) {
  const day = zonedParts(occurrence.startsAt, timezone);
  const key = dateKey(day.year, day.month, day.day);
  return localTimeToUtc(
    addCalendarDays(key, -daysBackForLeadWindowOn(key)),
    cutAt,
    timezone,
  );
}

/** "Considerar leads sem distribuição a partir de": the manager's choice on the plantão page. */
export const DUTY_LEADS_SINCE_OPTIONS = ["plantao", "hoje", "ontem", "sexta"] as const;
export type DutyLeadsSinceOption = (typeof DUTY_LEADS_SINCE_OPTIONS)[number];

export function parseDutyLeadsSince(value: string | null | undefined): DutyLeadsSinceOption {
  return (DUTY_LEADS_SINCE_OPTIONS as readonly string[]).includes(value ?? "") ? (value as DutyLeadsSinceOption) : "plantao";
}

/**
 * Start of the lead window for a choice other than the plantão's own window:
 * today 00:00, yesterday 19:00 or the last Friday 19:00 (before today), in the
 * plantão's timezone. Null keeps the plantão window.
 */
export function dutyLeadsSinceStart(option: DutyLeadsSinceOption, now: Date, timezone = "America/Sao_Paulo", cutAt = DUTY_LEADS_FROM_PREVIOUS_DAY_AT): Date | null {
  if (option === "plantao") return null;
  const today = zonedParts(now, timezone);
  const todayKey = dateKey(today.year, today.month, today.day);
  if (option === "hoje") return localTimeToUtc(todayKey, "00:00", timezone);
  if (option === "ontem") return localTimeToUtc(addCalendarDays(todayKey, -1), cutAt, timezone);
  const weekday = new Date(`${todayKey}T12:00:00Z`).getUTCDay();
  const back = ((weekday - 5 + 7) % 7) || 7;
  return localTimeToUtc(addCalendarDays(todayKey, -back), cutAt, timezone);
}

/** "Personalizado" (27/11/2026): até 31 dias atrás, nunca no futuro. */
export const DUTY_LEADS_CUSTOM_SINCE_MAX_DAYS = 31;

/**
 * Início escolhido à mão em "Considerar leads a partir de" (`desde=custom&desdeEm=2026-11-26T18:00`), lido no fuso do
 * plantão. Sem valor: null (a página segue a janela do plantão). Valor inválido: o motivo, para a tela mostrar.
 */
export function parseDutyLeadsCustomSince(value: string | null | undefined, now: Date, timezone = "America/Sao_Paulo"): { ok: true; at: Date; value: string } | { ok: false; reason: string } | null {
  const raw = (value ?? "").trim();
  if (!raw) return null;
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(raw);
  if (!match) return { ok: false, reason: "Data ou hora inválida. Use dia e hora, por exemplo 26/11 às 18:00." };
  const [, day, hour, minute] = match;
  const [year, month, date] = day.split("-").map(Number);
  const check = new Date(Date.UTC(year, month - 1, date));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== date || Number(hour) > 23 || Number(minute) > 59) {
    return { ok: false, reason: "Data ou hora inválida. Use dia e hora, por exemplo 26/11 às 18:00." };
  }
  const at = localTimeToUtc(day, `${hour}:${minute}`, timezone);
  if (at.getTime() > now.getTime()) return { ok: false, reason: "Escolha um momento que já passou." };
  if (now.getTime() - at.getTime() > DUTY_LEADS_CUSTOM_SINCE_MAX_DAYS * 86_400_000) {
    return { ok: false, reason: `Escolha no máximo ${DUTY_LEADS_CUSTOM_SINCE_MAX_DAYS} dias atrás.` };
  }
  return { ok: true, at, value: raw };
}

export function isDutyWindowActive(window: DutyWindow | null, now: Date) {
  return Boolean(window && window.startsAt <= now && window.endsAt > now);
}

/**
 * The plantão running at `now` among several: active, inside its shift, and
 * valid on that date (the shift starts in [validFrom, validUntil), same rule
 * as the roster). Plantões of the same weekday and hours on other dates (next
 * Monday's, say) are never the running one.
 */
export function findRunningDutySchedule<T extends WeeklyWindowInput & { status?: string | null; validFrom: Date; validUntil: Date | null }>(
  schedules: readonly T[],
  now: Date,
): { schedule: T; window: DutyWindow } | null {
  for (const schedule of schedules) {
    if (schedule.status && schedule.status !== "active") continue;
    const window = getRelevantDutyWindow(schedule, now, 0);
    if (!window || !isDutyWindowActive(window, now)) continue;
    if (window.startsAt < schedule.validFrom || (schedule.validUntil && window.startsAt >= schedule.validUntil)) continue;
    return { schedule, window };
  }
  return null;
}

export function isConfirmationForActiveOccurrence(input: {
  confirmation: ConfirmedDutyOccurrence | null | undefined;
  assignment: { scheduleId: string; brokerId: string };
  window: DutyWindow;
  now: Date;
}) {
  const { confirmation, assignment, window, now } = input;
  return Boolean(confirmation
    && confirmation.status === "confirmed"
    && confirmation.scheduleId === assignment.scheduleId
    && confirmation.brokerId === assignment.brokerId
    && confirmation.dutyDate === window.dutyDate
    && confirmation.shiftStartsAt.getTime() === window.startsAt.getTime()
    && confirmation.shiftEndsAt.getTime() === window.endsAt.getTime()
    && isDutyWindowActive(window, now));
}

export function formatDutyStartHour(date: Date, timezone: string) {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date);
}

/** The approved reminder template keeps its hour variable, so include the schedule there. */
/**
 * The night extra is the broker's own plantão of the day, opened a little earlier (28/10): it is called
 * "(plantão) Horário Estendido" and the invite says so. Always online, even when the plantão is presencial.
 */
export const EXTENDED_SHIFT_NAME = "Horário Estendido";
export const EXTENDED_SHIFT_EXPLANATION = "É o mesmo plantão que você tem hoje, só que um pouquinho mais cedo, para aproveitar os leads que chegaram cedo.";
export const EXTENDED_SHIFT_ONLINE_NOTE = "Este horário é online, mesmo com o seu plantão presencial.";

export function extendedShiftHourLabel(date: Date, timezone: string, scheduleName: string | null | undefined, presencial: boolean) {
  const label = `${formatDutyPresenceHourLabel(date, timezone, scheduleName)} ${EXTENDED_SHIFT_NAME}. ${EXTENDED_SHIFT_EXPLANATION}`;
  return presencial ? `${label} ${EXTENDED_SHIFT_ONLINE_NOTE}` : label;
}

export function formatDutyPresenceHourLabel(date: Date, timezone: string, scheduleName?: string | null) {
  const name = scheduleName
    ?.replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!name) return formatDutyStartHour(date, timezone);

  const characters = Array.from(name);
  const conciseName = characters.length > 40 ? `${characters.slice(0, 39).join("").trimEnd()}…` : name;
  // Schedules named "Plantão PME" must not read "Plantão Plantão PME".
  const label = /^plant[aã]o(?=\s|$)/i.test(conciseName) ? conciseName : `Plantão ${conciseName}`;
  return `${formatDutyStartHour(date, timezone)} · ${label}`;
}

/** Hard lookback cap on the plantão lead window, so a schedule with no completed occurrence yet can't reach back forever. */
export const DUTY_LEAD_WINDOW_SAFETY_DAYS = 7;

/**
 * The single rule for "does this lead belong to the plantão's waiting list":
 * created or (re)assigned inside [since, until]. The plantão page filters with
 * the SQL equivalent of this; the distribution engine calls it directly, so
 * what the page lists under "Aguardando distribuição" and what gets offered
 * automatically can never drift apart.
 */
export function resolveDutyLeadWindowBounds(window: { since: Date; until: Date | null }, now: Date): { since: Date; until: Date | null } {
  const floor = new Date(now.getTime() - DUTY_LEAD_WINDOW_SAFETY_DAYS * 24 * 60 * 60 * 1000);
  return { since: window.since > floor ? window.since : floor, until: window.until };
}

export function isLeadInDutyWindow(lead: { createdAt: Date; assignedAt?: Date | null }, bounds: { since: Date; until: Date | null }) {
  const inside = (value: Date | null | undefined) => Boolean(value && value >= bounds.since && (!bounds.until || value <= bounds.until));
  return inside(lead.createdAt) || inside(lead.assignedAt);
}

/*
 * Plantão extra dos leads da noite (DEC-152, 26/10/2026). Os leads que chegaram das 19:00 do dia útil
 * anterior (sexta, na segunda) até as 08:00 vão para os corretores escalados nos plantões da manhã da
 * fila do lead, a partir de um horário configurável (07:00), antes do plantão normal. Sem migração: a
 * confirmação do extra é uma ocorrência própria que termina exatamente quando o plantão normal começa.
 */

/** Fim da janela dos leads da noite. */
export const OVERNIGHT_LEADS_UNTIL = "08:00";
/** Só plantões que começam antes deste horário contam como "da manhã". */
export const MORNING_SHIFT_STARTS_BEFORE = "12:00";
export const DEFAULT_EXTRA_SHIFT_STARTS_AT = "07:00";

const clockMinutes = (clock: string) => {
  const [hour, minute] = clock.split(":").map(Number);
  return (hour ?? 0) * 60 + (minute ?? 0);
};

export function localClock(date: Date, timezone: string) {
  const parts = zonedParts(date, timezone);
  return `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`;
}

/**
 * Janela do plantão extra de uma ocorrência normal: do horário do extra até as 08:00 (ou até o plantão
 * começar, se for antes), no mesmo dia. Null quando o plantão não é da manhã, começa antes do extra ou
 * o extra não chega a abrir.
 */
export function extraShiftWindow(occurrence: DutyWindow, timezone: string, extraStartsAt = DEFAULT_EXTRA_SHIFT_STARTS_AT): DutyWindow | null {
  const start = clockMinutes(localClock(occurrence.startsAt, timezone));
  if (start >= clockMinutes(MORNING_SHIFT_STARTS_BEFORE) || start <= clockMinutes(extraStartsAt)) return null;
  const startsAt = localTimeToUtc(occurrence.dutyDate, extraStartsAt, timezone);
  // Revisto em 28/10: o extra termina às 08:00, com os leads da noite; o que sobrar espera o plantão normal.
  const overnightEnds = localTimeToUtc(occurrence.dutyDate, OVERNIGHT_LEADS_UNTIL, timezone);
  const endsAt = occurrence.startsAt < overnightEnds ? occurrence.startsAt : overnightEnds;
  return startsAt < endsAt ? { dutyDate: occurrence.dutyDate, startsAt, endsAt } : null;
}

/** Leads da noite de um dia de plantão: das 19:00 do dia útil anterior (sexta, na segunda) até as 08:00. */
export function overnightLeadWindow(dutyDate: string, timezone: string) {
  return {
    since: localTimeToUtc(addCalendarDays(dutyDate, -daysBackForLeadWindowOn(dutyDate)), DUTY_LEADS_FROM_PREVIOUS_DAY_AT, timezone),
    until: localTimeToUtc(dutyDate, OVERNIGHT_LEADS_UNTIL, timezone),
  };
}

export function isOvernightLead(createdAt: Date, dutyDate: string, timezone: string) {
  const window = overnightLeadWindow(dutyDate, timezone);
  return createdAt >= window.since && createdAt < window.until;
}

/**
 * Key of one occurrence's confirmation. The night extra has the same
 * assignment and day as the morning shift (it ends when the shift starts):
 * keyed by day only, one row overwrote the other and the plantão screen showed
 * the extra's status for the shift.
 */
export function presenceOccurrenceKey(assignmentId: string, occurrence: { dutyDate: string; startsAt: Date; endsAt: Date }) {
  return `${assignmentId}:${occurrence.dutyDate}:${occurrence.startsAt.getTime()}:${occurrence.endsAt.getTime()}`;
}

/**
 * Confirmação do extra: termina às 08:00 num plantão da manhã que começa depois disso, ou (registros até
 * 28/10, e plantão que começa antes das 08:00) na hora em que o plantão normal do corretor começa.
 */
export function isExtraShiftRecord(input: { shiftEndsAt: Date; assignmentStartsAt: string | null | undefined; timezone: string }) {
  if (!input.assignmentStartsAt) return false;
  const endsAt = localClock(input.shiftEndsAt, input.timezone);
  if (endsAt === input.assignmentStartsAt) return true;
  const start = clockMinutes(input.assignmentStartsAt);
  return endsAt === OVERNIGHT_LEADS_UNTIL && start > clockMinutes(OVERNIGHT_LEADS_UNTIL) && start < clockMinutes(MORNING_SHIFT_STARTS_BEFORE);
}

/** O extra não tem tolerância nem foto: dá para confirmar do início da janela até o plantão normal começar. */
export function getExtraShiftConfirmationWindowState(input: { startsAt: Date; endsAt: Date; now: Date }): SelfDutyConfirmationWindowState {
  if (input.now.getTime() < input.startsAt.getTime() - EXTRA_SHIFT_CONFIRM_OPENS_MINUTES * 60_000) return "not_open";
  if (input.now >= input.endsAt) return "ended";
  return "available";
}
