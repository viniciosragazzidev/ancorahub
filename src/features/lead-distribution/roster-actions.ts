"use server";

import { isOutsideManagerScope, MANAGER_DISTRIBUTION_REFUSAL } from "@/features/manager-scope/manager-routes";
import { requireCargoCapability } from "@/shared/auth/authorization";
import { assertScheduleInManagerUnit } from "./manager-unit-scope-server";
import { randomUUID } from "node:crypto";
import { and, eq, gt, lt, ne, or, sql, isNull } from "drizzle-orm";
import { z } from "zod";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { getDatabase, schema } from "@/shared/db";
import { isValidDutyWindow } from "./domain";
import { wakeLeadsAwaitingEligibleBroker } from "./jobs";
import { getRosterBrokerAccountFilter } from "./roster-broker-account-filter";
import { publishNotification } from "@/features/notifications/send-push-helper";
import { lockMonthlyDutyPlans, removeDatedRosterAssignmentFromMonthlyPlans } from "./monthly-duty-plan-assignments";
import { shiftEnd } from "./monthly-duty-plan";
import { moveWeeklyRosterAssignment } from "./roster-assignment-move";
import { inContextUnit, isContextUnit } from "@/shared/auth/unit-scope";

export type RosterActionState = { success?: boolean; error?: string; message?: string };

const assignmentInput = z.object({
  scheduleId: z.string().uuid(),
  brokerId: z.string().min(1),
  dayOfWeek: z.coerce.number().int().min(0).max(6),
  startsAt: z.string(),
  endsAt: z.string(),
});

function parseInput(formData: FormData) {
  const parsed = assignmentInput.safeParse(Object.fromEntries(formData));
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Escala inválida.");
  if (!isValidDutyWindow(parsed.data.dayOfWeek, parsed.data.startsAt, parsed.data.endsAt)) {
    throw new Error("Informe um horário válido para a escala.");
  }
  return parsed.data;
}

async function assertRosterScope(scheduleId: string, brokerId: string) {
  const context = await getRequiredTenantContext();
  await requireCargoCapability(context, "duty_schedules_manage");
  if (isOutsideManagerScope(context.role, context.jobTitle)) throw new Error(MANAGER_DISTRIBUTION_REFUSAL);
  if (context.role !== "director" && context.role !== "manager") throw new Error("Apenas Gestores e Diretores podem editar a escala.");
  const db = getDatabase();
  const [schedule] = await db.select({ id: schema.unitDutySchedules.id, name: schema.unitDutySchedules.name, branchId: schema.unitDutySchedules.branchId, validFrom: schema.unitDutySchedules.validFrom, validUntil: schema.unitDutySchedules.validUntil, status: schema.unitDutySchedules.status, maximumBrokers: schema.unitDutySchedules.maximumBrokers })
    .from(schema.unitDutySchedules)
    .where(and(eq(schema.unitDutySchedules.id, scheduleId), eq(schema.unitDutySchedules.tenantId, context.tenantId)))
    .limit(1);
  if (!schedule || schedule.status !== "active") throw new Error("O plantão selecionado não está ativo.");
  // Gestor (05/11): só a escala de plantão exclusivo da unidade dele.
  await assertScheduleInManagerUnit(db, context, schedule.id);
  const [broker] = await db.select({ id: schema.user.id, branchId: schema.tenantMemberships.branchId })
    .from(schema.tenantMemberships)
    .innerJoin(schema.user, eq(schema.tenantMemberships.userId, schema.user.id))
    .where(and(
      eq(schema.tenantMemberships.tenantId, context.tenantId),
      eq(schema.tenantMemberships.userId, brokerId),
      schedule.branchId ? eq(schema.tenantMemberships.branchId, schedule.branchId) : undefined,
      context.role === "manager" && context.branchId ? inContextUnit(schema.tenantMemberships.branchId, context) : undefined,
      eq(schema.tenantMemberships.role, "broker"),
      eq(schema.tenantMemberships.jobTitle, "broker"),
      await getRosterBrokerAccountFilter(),
    ))
    .limit(1);
  if (!broker) throw new Error("O corretor está fora do escopo ou da política de inclusão na escala.");
  return { context, db, schedule, broker };
}

type Database = ReturnType<typeof getDatabase>;
/** The caller's transaction: checks must run on its connection, not on a second pooled one. */
type DatabaseOrTransaction = Database | Parameters<Parameters<Database["transaction"]>[0]>[0];

type Validity = { validFrom: Date; validUntil: Date | null };

/** Overlap warning returned to the caller; saving is allowed (DEC-132). */
type BrokerOverlapWarning = { name: string; startsAt: string; endsAt: string } | null;

/**
 * Same broker, same weekday, overlapping hours, in an active plantão whose
 * validity shares at least one date with `period`. The plantão's own validity
 * is the source of truth: a plantão from another week (e.g. "PME 24/09" when
 * adding to "PME 01/10") never collides.
 *
 * Since DEC-132 an overlap no longer blocks the save: the caller decides how
 * to surface it (UI warning) and must audit it when saving anyway.
 */
async function findBrokerOverlap(db: DatabaseOrTransaction, tenantId: string, brokerId: string, dayOfWeek: number, startsAt: string, endsAt: string, period: Validity, excludedId?: string): Promise<BrokerOverlapWarning> {
  const conditions = [
    eq(schema.dutyRosterAssignments.tenantId, tenantId),
    eq(schema.dutyRosterAssignments.brokerId, brokerId),
    eq(schema.dutyRosterAssignments.dayOfWeek, dayOfWeek),
    eq(schema.dutyRosterAssignments.status, "active"),
    isNull(schema.dutyRosterAssignments.dutyDate),
    lt(schema.dutyRosterAssignments.startsAt, endsAt),
    gt(schema.dutyRosterAssignments.endsAt, startsAt),
    eq(schema.unitDutySchedules.status, "active"),
    or(isNull(schema.unitDutySchedules.validUntil), gt(schema.unitDutySchedules.validUntil, period.validFrom)),
    period.validUntil ? lt(schema.unitDutySchedules.validFrom, period.validUntil) : undefined,
  ];
  if (excludedId) conditions.push(ne(schema.dutyRosterAssignments.id, excludedId));
  const [conflict] = await db.select({ name: schema.unitDutySchedules.name, startsAt: schema.dutyRosterAssignments.startsAt, endsAt: schema.dutyRosterAssignments.endsAt })
    .from(schema.dutyRosterAssignments)
    .innerJoin(schema.unitDutySchedules, eq(schema.unitDutySchedules.id, schema.dutyRosterAssignments.scheduleId))
    .where(and(...conditions))
    .limit(1);
  return conflict ?? null;
}

const DUPLICATE_ROSTER_MESSAGE = "Esse corretor já está nesse plantão neste dia.";

/**
 * The same broker twice in the same plantão and day is never valid (24/11: Adriana was added twice
 * a minute apart and showed twice on the presencial roster). An overlap with ANOTHER plantão stays
 * allowed (DEC-132); this only refuses a second active weekly row on the same schedule and day.
 */
async function assertNotAlreadyOnSchedule(db: DatabaseOrTransaction, tenantId: string, scheduleId: string, brokerId: string, dayOfWeek: number, excludedId?: string) {
  const conditions = [
    eq(schema.dutyRosterAssignments.tenantId, tenantId),
    eq(schema.dutyRosterAssignments.scheduleId, scheduleId),
    eq(schema.dutyRosterAssignments.brokerId, brokerId),
    eq(schema.dutyRosterAssignments.dayOfWeek, dayOfWeek),
    eq(schema.dutyRosterAssignments.status, "active"),
    isNull(schema.dutyRosterAssignments.dutyDate),
  ];
  if (excludedId) conditions.push(ne(schema.dutyRosterAssignments.id, excludedId));
  const [existing] = await db.select({ id: schema.dutyRosterAssignments.id }).from(schema.dutyRosterAssignments).where(and(...conditions)).limit(1);
  if (existing) throw new Error(DUPLICATE_ROSTER_MESSAGE);
}

/** DEC-132: saving an overlapping scale is allowed, but always audited. */
async function auditOverlapAllowed(db: DatabaseOrTransaction, userId: string, brokerId: string) {
  await db.insert(schema.auditLogs).values({
    id: randomUUID(),
    userId,
    entidade: "duty_roster_assignment",
    entidadeId: brokerId,
    acao: "duty_roster_assignment.overlap_allowed",
  });
}

async function assertScheduleCapacity(db: DatabaseOrTransaction, tenantId: string, scheduleId: string, dayOfWeek: number, maximumBrokers: number | null, excludedId?: string) {
  if (maximumBrokers === null) return;
  const conditions = [
    eq(schema.dutyRosterAssignments.tenantId, tenantId),
    eq(schema.dutyRosterAssignments.scheduleId, scheduleId),
    eq(schema.dutyRosterAssignments.dayOfWeek, dayOfWeek),
    eq(schema.dutyRosterAssignments.status, "active"),
    isNull(schema.dutyRosterAssignments.dutyDate),
  ];
  if (excludedId) conditions.push(ne(schema.dutyRosterAssignments.id, excludedId));
  const occupied = await db.select({ id: schema.dutyRosterAssignments.id }).from(schema.dutyRosterAssignments).where(and(...conditions));
  if (occupied.length >= maximumBrokers) throw new Error("Este plantão atingiu o máximo de corretores definido.");
}

const WEEKDAYS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const ROSTER_LOOKAHEAD_DAYS = 56;

function spDateKey(date: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

function shortDate(key: string) {
  return `${key.slice(8, 10)}/${key.slice(5, 7)}`;
}

/** Next dates (up to 8 weeks, inside the plantão's validity) a weekly row covers: for the broker's notification. */
function upcomingDates(schedule: { validFrom: Date; validUntil: Date | null }, dayOfWeek: number, now: Date) {
  const fromKey = [spDateKey(now), spDateKey(schedule.validFrom)].sort()[1];
  const untilKey = schedule.validUntil ? spDateKey(schedule.validUntil) : null;
  const dates: string[] = [];
  for (let offset = 0; offset <= ROSTER_LOOKAHEAD_DAYS; offset += 1) {
    const key = spDateKey(new Date(Date.parse(`${fromKey}T12:00:00-03:00`) + offset * 86_400_000));
    if (untilKey && key >= untilKey) break;
    if (new Date(`${key}T12:00:00Z`).getUTCDay() === dayOfWeek) dates.push(key);
  }
  return dates;
}

export async function createRosterAssignmentAction(_previous: RosterActionState, formData: FormData): Promise<RosterActionState> {
  try {
    const input = parseInput(formData);
    const { context, db, schedule, broker } = await assertRosterScope(input.scheduleId, input.brokerId);
    const now = new Date();
    if (!broker.branchId) throw new Error("O corretor não está vinculado a uma unidade ativa.");
    const brokerBranchId = broker.branchId;
    const firstDate = upcomingDates(schedule, input.dayOfWeek, now)[0];
    const overlapWarning = await db.transaction(async (tx): Promise<BrokerOverlapWarning> => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${context.tenantId}), hashtext(${`duty-capacity:${schedule.id}:${input.dayOfWeek}`}))`);
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${context.tenantId}), hashtext(${`duty-broker:${input.brokerId}:${input.dayOfWeek}`}))`);
      await assertNotAlreadyOnSchedule(tx, context.tenantId, schedule.id, input.brokerId, input.dayOfWeek);
      const overlap = await findBrokerOverlap(tx, context.tenantId, input.brokerId, input.dayOfWeek, input.startsAt, input.endsAt, schedule);
      if (overlap) await auditOverlapAllowed(tx, context.userId, input.brokerId);
      await assertScheduleCapacity(tx, context.tenantId, schedule.id, input.dayOfWeek, schedule.maximumBrokers);
      await tx.insert(schema.dutyRosterAssignments).values({ id: randomUUID(), tenantId: context.tenantId, branchId: brokerBranchId, scheduleId: schedule.id, brokerId: input.brokerId, dayOfWeek: input.dayOfWeek, startsAt: input.startsAt, endsAt: input.endsAt, validFrom: schedule.validFrom, validUntil: schedule.validUntil, status: "active", createdBy: context.userId, updatedBy: context.userId, createdAt: now, updatedAt: now });
      await tx.insert(schema.auditLogs).values({ id: randomUUID(), userId: context.userId, entidade: "duty_roster_assignment", entidadeId: input.brokerId, acao: "duty_roster_assignment.created" });
      return overlap;
    });
    await wakeLeadsAwaitingEligibleBroker(context.tenantId).catch(() => 0);
    void publishNotification({
      capability: "duty_assignment",
      tenantId: context.tenantId,
      recipientUserId: input.brokerId,
      type: "duty_assignment",
      title: `Você foi escalado no plantão ${schedule.name}`,
      message: `${WEEKDAYS[input.dayOfWeek]}, das ${input.startsAt} às ${input.endsAt}${firstDate ? `. Começa em ${shortDate(firstDate)}` : ""}.`,
      pushTitle: "Novo plantão na sua escala",
      pushBody: `${schedule.name}: ${WEEKDAYS[input.dayOfWeek]}, ${input.startsAt} às ${input.endsAt}`,
      url: "/plantoes",
      tag: `duty-${schedule.id}-${input.dayOfWeek}`,
    }).catch(() => false);
    return overlapWarning
      ? { success: true, message: `Corretor também está no plantão "${overlapWarning.name}" das ${overlapWarning.startsAt} às ${overlapWarning.endsAt}; ele ficará nos dois plantões neste horário.` }
      : { success: true };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Não foi possível adicionar o corretor à escala." };
  }
}

export async function moveRosterAssignmentAction(_previous: RosterActionState, formData: FormData): Promise<RosterActionState> {
  const assignmentId = z.string().uuid().safeParse(formData.get("assignmentId"));
  if (!assignmentId.success) return { error: "Alocação inválida." };
  try {
    const input = parseInput(formData);
    const { context, db, schedule } = await assertRosterScope(input.scheduleId, input.brokerId);
    const [assignment] = await db.select({ id: schema.dutyRosterAssignments.id, brokerId: schema.dutyRosterAssignments.brokerId, tenantId: schema.dutyRosterAssignments.tenantId, scheduleId: schema.dutyRosterAssignments.scheduleId, dayOfWeek: schema.dutyRosterAssignments.dayOfWeek, startsAt: schema.dutyRosterAssignments.startsAt, endsAt: schema.dutyRosterAssignments.endsAt })
      .from(schema.dutyRosterAssignments)
      .where(and(eq(schema.dutyRosterAssignments.id, assignmentId.data), eq(schema.dutyRosterAssignments.tenantId, context.tenantId), eq(schema.dutyRosterAssignments.status, "active"), isNull(schema.dutyRosterAssignments.dutyDate)))
      .limit(1);
    if (!assignment || assignment.brokerId !== input.brokerId) throw new Error("A alocação não pertence a este corretor.");
    await assertScheduleInManagerUnit(db, context, assignment.scheduleId);
    const overlapWarning = await db.transaction(async (tx): Promise<BrokerOverlapWarning> => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${context.tenantId}), hashtext(${`duty-capacity:${schedule.id}:${input.dayOfWeek}`}))`);
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${context.tenantId}), hashtext(${`duty-broker:${input.brokerId}:${input.dayOfWeek}`}))`);
      const moved = await moveWeeklyRosterAssignment(tx, {
        expected: assignment,
        target: { scheduleId: schedule.id, dayOfWeek: input.dayOfWeek, startsAt: input.startsAt, endsAt: input.endsAt, actorId: context.userId, now: new Date() },
        prepare: async (lockedAssignment) => {
          await assertNotAlreadyOnSchedule(tx, context.tenantId, schedule.id, input.brokerId, input.dayOfWeek, lockedAssignment.id);
          const overlap = await findBrokerOverlap(tx, context.tenantId, input.brokerId, input.dayOfWeek, input.startsAt, input.endsAt, schedule, lockedAssignment.id);
          await assertScheduleCapacity(tx, context.tenantId, schedule.id, input.dayOfWeek, schedule.maximumBrokers, lockedAssignment.id);
          return overlap;
        },
      });
      if (!moved) throw new Error("Esta alocação foi alterada por outra pessoa. Atualize a escala antes de mover.");
      const overlap = moved.prepared;
      if (overlap) await auditOverlapAllowed(tx, context.userId, input.brokerId);
      await tx.insert(schema.auditLogs).values({ id: randomUUID(), userId: context.userId, entidade: "duty_roster_assignment", entidadeId: assignment.id, acao: "duty_roster_assignment.moved" });
      return overlap;
    });
    return overlapWarning
      ? { success: true, message: `Corretor também está no plantão "${overlapWarning.name}" das ${overlapWarning.startsAt} às ${overlapWarning.endsAt}; ele ficará nos dois plantões neste horário.` }
      : { success: true };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Não foi possível mover a escala." };
  }
}

export async function removeRosterAssignmentAction(_previous: RosterActionState, formData: FormData): Promise<RosterActionState> {
  const assignmentId = z.string().uuid().safeParse(formData.get("assignmentId"));
  if (!assignmentId.success) return { error: "Alocação inválida." };
  try {
    const context = await getRequiredTenantContext();
    await requireCargoCapability(context, "duty_schedules_manage");
    if (isOutsideManagerScope(context.role, context.jobTitle)) throw new Error(MANAGER_DISTRIBUTION_REFUSAL);
    if (context.role !== "director" && context.role !== "manager") throw new Error("Sem permissão.");
    const db = getDatabase();
    return await db.transaction(async (tx) => {
      await lockMonthlyDutyPlans(tx, context.tenantId);
      const [assignment] = await tx.select({
        id: schema.dutyRosterAssignments.id,
        branchId: schema.dutyRosterAssignments.branchId,
        scheduleId: schema.dutyRosterAssignments.scheduleId,
        brokerId: schema.dutyRosterAssignments.brokerId,
        dutyDate: schema.dutyRosterAssignments.dutyDate,
        startsAt: schema.dutyRosterAssignments.startsAt,
        endsAt: schema.dutyRosterAssignments.endsAt,
      }).from(schema.dutyRosterAssignments).where(and(
        eq(schema.dutyRosterAssignments.id, assignmentId.data),
        eq(schema.dutyRosterAssignments.tenantId, context.tenantId),
        eq(schema.dutyRosterAssignments.status, "active"),
      )).limit(1);
      if (!assignment || (context.role === "manager" && !isContextUnit(context, assignment.branchId))) throw new Error("Escala fora do seu escopo.");
      await assertScheduleInManagerUnit(db, context, assignment.scheduleId);
      const now = new Date();
      // Dated monthly rows and their JSON plan entries are one write under the same tenant lock.
      const ended = assignment.dutyDate !== null && shiftEnd({
        startsAt: assignment.startsAt,
        endsAt: assignment.endsAt,
        timezone: "America/Sao_Paulo",
      }, assignment.dutyDate).getTime() <= now.getTime();
      if (assignment.dutyDate && !ended) {
        await removeDatedRosterAssignmentFromMonthlyPlans(tx, {
          tenantId: context.tenantId,
          scheduleId: assignment.scheduleId,
          brokerId: assignment.brokerId,
          dutyDate: assignment.dutyDate,
          rosterAssignmentId: assignment.id,
          now,
        });
      }
      await tx.update(schema.dutyRosterAssignments).set({ status: "inactive", updatedBy: context.userId, updatedAt: now })
        .where(and(
          eq(schema.dutyRosterAssignments.id, assignment.id),
          eq(schema.dutyRosterAssignments.tenantId, context.tenantId),
          eq(schema.dutyRosterAssignments.status, "active"),
        ));
      await tx.insert(schema.auditLogs).values({ id: randomUUID(), userId: context.userId, entidade: "duty_roster_assignment", entidadeId: assignment.id, acao: "duty_roster_assignment.removed" });
      return { success: true };
    });
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Não foi possível remover a escala." };
  }
}
