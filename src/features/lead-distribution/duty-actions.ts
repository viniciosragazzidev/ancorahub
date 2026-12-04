"use server";

import { isOutsideManagerScope, MANAGER_DISTRIBUTION_REFUSAL } from "@/features/manager-scope/manager-routes";
import { requireCargoCapability } from "@/shared/auth/authorization";
import { randomUUID } from "node:crypto";
import { and, asc, eq, gt, gte, inArray, isNull, lt, ne, notInArray, or, sql } from "drizzle-orm";
import { z } from "zod";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { getDatabase, schema } from "@/shared/db";
import { isValidDutyWindow } from "./domain";
import { buildDuplicateDutyScheduleValues, dutyScheduleInput, getAttendanceModeUpdate, parseCreateDutyScheduleInput, parseDutyScheduleInput } from "./duty-schedule-input";
import { DEFAULT_SHIFT_SPLIT_AT, retimeAssignmentForHours, retimeAssignmentForSplit, validShiftSplit } from "./duty-shifts";
import { dayOfWeekOf, occurrenceValidity } from "./monthly-duty-plan";
import { previewDutyPresenceInvites, releaseDutyPresenceManually, sendDutyPresenceInviteManually, sendDutyPresenceInvitesToAll, type BulkDutyPresenceInviteResult, type ManualDutyPresenceInviteResult } from "./duty-presence";
import { wakeLeadsAwaitingEligibleBroker } from "./jobs";
import { getBrokerDayHistory, type BrokerDayHistory } from "./broker-day-history";
import { dutyAttendanceOverrideProblem, dutyLeadsCutSettingKey, getRelevantDutyWindow, parseDutyLeadsCustomSince, parseDutyLeadsSince, parseUnitPresencePhotoDefault, presencePhotoChoiceToStore, presencePhotoRequiredToStore } from "./duty-presence-domain";
import { loadSchedulePhotoRequirement, saveSchedulePhotoRequirement, saveUnitPhotoDefault } from "./duty-photo-setting";
import { isDutyAutoApprove, saveDutyAutoApprove } from "./duty-auto-approve-setting";

/** "Auto aprovar" (04/12): só grava quando o formulário traz o campo; ausente (formulário antigo) não mexe. */
function readAutoApprove(formData: FormData): boolean | null {
  if (!formData.has("presenceAutoApprove")) return null;
  return formData.get("presenceAutoApprove") !== "false";
}
import { getDutyScheduleProfile } from "./duty-schedule-profile-queries";
import { brokerOccurrenceAssignmentBounds, getDutyWindowOnDate } from "./duty-presence-domain";
import { assignLeadToBroker } from "./service";
import { assertScheduleInManagerUnit } from "./manager-unit-scope-server";
import { dropScheduleFromMonthlyPlans, saoPauloToday } from "./monthly-duty-plan-assignments";
import { isTypeUsableByUnit } from "./manager-unit-scope";
import { isHotLeadEarlyDistributionEnabled, notHeldByRunningQualificationSql } from "./qualification-hold";
import { getSystemSetting, setSystemSetting } from "@/features/system-settings/queries";
import { publishNotification } from "@/features/notifications/send-push-helper";
import { preconfirmContiguousDutyTarget } from "./duty-presence-preconfirm";
import { inContextUnit, isContextUnit } from "@/shared/auth/unit-scope";

export type DutyActionState = { success?: boolean; error?: string; message?: string; scheduleId?: string; scheduleIds?: string[] };


async function assertBatchDutyAccess() {
  const context = await getRequiredTenantContext();
  await requireCargoCapability(context, "duty_schedules_manage");
  if (isOutsideManagerScope(context.role, context.jobTitle)) throw new Error(MANAGER_DISTRIBUTION_REFUSAL);
  if (context.role === "manager") {
    if (!context.branchId) throw new Error("A unidade do Gestor não está definida.");
  } else if (context.role !== "director") throw new Error("Apenas Diretores e Gestores podem criar plantões.");
  return { context, db: getDatabase() };
}

/**
 * Plantão criado ou editado pelo gestor (05/11): fica gravado na unidade dele, só recebe filas da unidade,
 * só usa tipo existente que vale para a unidade (não cria tipo novo) e não troca a credencial de webhook.
 */
async function assertManagerScheduleInputs(
  db: ReturnType<typeof getDatabase>,
  context: { tenantId: string; role: string; branchId?: string | null },
  input: { queueIds: readonly string[]; typeId?: string | null; typeName?: string | null },
) {
  if (context.role !== "manager") return;
  const unitId = context.branchId;
  if (!unitId) throw new Error("A unidade do Gestor não está definida.");
  if (input.queueIds.length) {
    const queues = await db.select({ id: schema.leadQueues.id, branchId: schema.leadQueues.branchId }).from(schema.leadQueues)
      .where(and(eq(schema.leadQueues.tenantId, context.tenantId), inArray(schema.leadQueues.id, [...input.queueIds])));
    if (queues.length !== new Set(input.queueIds).size || queues.some((queue) => queue.branchId !== unitId)) {
      throw new Error("Escolha só filas da sua unidade.");
    }
  }
  if (input.typeId) {
    const [type] = await db.select({ branchIds: schema.dutyScheduleTypes.branchIds }).from(schema.dutyScheduleTypes)
      .where(and(eq(schema.dutyScheduleTypes.id, input.typeId), eq(schema.dutyScheduleTypes.tenantId, context.tenantId))).limit(1);
    if (!type || !isTypeUsableByUnit(Array.isArray(type.branchIds) ? type.branchIds : [], unitId)) throw new Error("Esse tipo de plantão não vale para a sua unidade.");
  } else if (input.typeName?.trim()) {
    throw new Error("Escolha um tipo de plantão já cadastrado. Tipos novos são criados pelo Diretor.");
  }
}

type ScheduleConflictInput = Pick<z.infer<typeof dutyScheduleInput>, "branchId" | "queueId" | "dayOfWeek" | "startsAt" | "endsAt"> & {
  // Global (branchId null) schedules only: which queue this one is meant to
  // serve. See assertNoScheduleConflict for why this changes the scoping.
  responsibleQueueId?: string | null;
  /** Validity of the new/edited rule: only rules whose periods overlap can collide. */
  validFrom?: Date;
  validUntil?: Date | null;
};

/** Existing rule's [validFrom, validUntil) overlaps the input's period. */
function overlapsValidity(input: Pick<ScheduleConflictInput, "validFrom" | "validUntil">) {
  return and(
    input.validUntil ? lt(schema.unitDutySchedules.validFrom, input.validUntil) : undefined,
    input.validFrom ? or(isNull(schema.unitDutySchedules.validUntil), gt(schema.unitDutySchedules.validUntil, input.validFrom)) : undefined,
  );
}

async function assertNoScheduleConflict(
  db: ReturnType<typeof getDatabase>,
  input: ScheduleConflictInput,
  tenantId: string,
  excludedScheduleId?: string,
) {
  const isGlobal = input.branchId === null || input.branchId === undefined;

  // Global plantões don't collide just by sharing a day/time — each queue's
  // own roster is independent, so two queues can run brokers at the same
  // hour. They only collide when they'd serve the SAME queue at once (which
  // one applies would be ambiguous). Without a chosen queue yet, fall back
  // to the old broad "any overlapping global plantão" check — we can't tell
  // which queue(s) an unlinked plantão might end up serving.
  // The responsible queue is not stored on the schedule — it lives in the
  // queues' exclusivity lists. When editing an existing schedule the form does
  // not resend it, so recover it from the queues that already link this
  // schedule; otherwise an edit would fall into the broad check below and
  // collide with the other queues' plantões.
  let queueIdsToCheck: string[] = input.responsibleQueueId ? [input.responsibleQueueId] : [];
  if (isGlobal && !queueIdsToCheck.length && excludedScheduleId) {
    const linked = await db
      .select({ id: schema.leadQueues.id })
      .from(schema.leadQueues)
      .where(and(
        eq(schema.leadQueues.tenantId, tenantId),
        sql`(${schema.leadQueues.exclusiveDutyScheduleIds} @> ${JSON.stringify([excludedScheduleId])}::jsonb OR ${schema.leadQueues.exclusiveDutyScheduleId} = ${excludedScheduleId})`,
      ));
    queueIdsToCheck = linked.map((queue) => queue.id);
  }

  if (isGlobal && queueIdsToCheck.length) {
    const queues = await db
      .select({ exclusiveDutyScheduleIds: schema.leadQueues.exclusiveDutyScheduleIds })
      .from(schema.leadQueues)
      .where(and(inArray(schema.leadQueues.id, queueIdsToCheck), eq(schema.leadQueues.tenantId, tenantId)));
    const scopedIds = Array.from(new Set(queues.flatMap((queue) => queue.exclusiveDutyScheduleIds ?? []))).filter((id) => id !== excludedScheduleId);
    if (!scopedIds.length) return [];
    const conflicts = await db
      .select({ id: schema.unitDutySchedules.id, name: schema.unitDutySchedules.name })
      .from(schema.unitDutySchedules)
      .where(and(
        eq(schema.unitDutySchedules.tenantId, tenantId),
        eq(schema.unitDutySchedules.dayOfWeek, input.dayOfWeek),
        eq(schema.unitDutySchedules.status, "active"),
        lt(schema.unitDutySchedules.startsAt, input.endsAt),
        gt(schema.unitDutySchedules.endsAt, input.startsAt),
        inArray(schema.unitDutySchedules.id, scopedIds),
        overlapsValidity(input),
      ))
      .limit(10);
    return conflicts.map((conflict) => `Esta fila também está no plantão ${conflict.name} neste horário; os leads serão divididos entre os dois.`);
  }

  const conditions = [
    eq(schema.unitDutySchedules.tenantId, tenantId),
    eq(schema.unitDutySchedules.dayOfWeek, input.dayOfWeek),
    eq(schema.unitDutySchedules.status, "active"),
    lt(schema.unitDutySchedules.startsAt, input.endsAt),
    gt(schema.unitDutySchedules.endsAt, input.startsAt),
    overlapsValidity(input),
    isGlobal
      ? and(isNull(schema.unitDutySchedules.branchId), isNull(schema.unitDutySchedules.queueId))
      : and(eq(schema.unitDutySchedules.branchId, input.branchId as string), input.queueId ? eq(schema.unitDutySchedules.queueId, input.queueId) : isNull(schema.unitDutySchedules.queueId)),
  ];
  if (excludedScheduleId) conditions.push(ne(schema.unitDutySchedules.id, excludedScheduleId));

  const [conflict] = await db
    .select({ id: schema.unitDutySchedules.id })
    .from(schema.unitDutySchedules)
    .where(and(...conditions))
    .limit(1);
  if (!conflict) return [];
  if (conflict) {
    throw new Error(
      isGlobal
        ? "Já existe um plantão ativo no mesmo horário. Escolha a fila responsável para permitir horários sobrepostos em filas diferentes."
        : "Já existe um plantão ativo com o mesmo horário neste escopo.",
    );
  }
  return [];
}

function validateSchedule(input: Pick<z.infer<typeof dutyScheduleInput>, "dayOfWeek" | "startsAt" | "endsAt" | "validFrom" | "validUntil">) {
  if (!isValidDutyWindow(input.dayOfWeek, input.startsAt, input.endsAt)) {
    throw new Error("Informe um horário válido. O fim deve ser depois do início.");
  }
  if (input.validUntil && input.validUntil < input.validFrom) {
    throw new Error("O fim da vigência não pode ser anterior ao início.");
  }
}

async function findScheduleForMutation(scheduleId: string) {
  const context = await getRequiredTenantContext();
  await requireCargoCapability(context, "duty_schedules_manage");
  const db = getDatabase();
  const [schedule] = await db
    .select({
      id: schema.unitDutySchedules.id,
      tenantId: schema.unitDutySchedules.tenantId,
      branchId: schema.unitDutySchedules.branchId,
      queueId: schema.unitDutySchedules.queueId,
      name: schema.unitDutySchedules.name,
      dayOfWeek: schema.unitDutySchedules.dayOfWeek,
      startsAt: schema.unitDutySchedules.startsAt,
      endsAt: schema.unitDutySchedules.endsAt,
      priority: schema.unitDutySchedules.priority,
      minimumBrokers: schema.unitDutySchedules.minimumBrokers,
      maximumBrokers: schema.unitDutySchedules.maximumBrokers,
      maxLeadsPerBroker: schema.unitDutySchedules.maxLeadsPerBroker,
      shiftSplitAt: schema.unitDutySchedules.shiftSplitAt,
      attendanceMode: schema.unitDutySchedules.attendanceMode,
      typeId: schema.unitDutySchedules.typeId,
      validFrom: schema.unitDutySchedules.validFrom,
      validUntil: schema.unitDutySchedules.validUntil,
      webhookCredentialId: schema.unitDutySchedules.webhookCredentialId,
      status: schema.unitDutySchedules.status,
    })
    .from(schema.unitDutySchedules)
    .where(and(eq(schema.unitDutySchedules.id, scheduleId), eq(schema.unitDutySchedules.tenantId, context.tenantId)))
    .limit(1);
  if (!schedule) throw new Error("Plantão não encontrado.");
  if (isOutsideManagerScope(context.role, context.jobTitle)) throw new Error(MANAGER_DISTRIBUTION_REFUSAL);
  if (context.role !== "director" && context.role !== "manager") throw new Error("Sem permissão.");
  // Gestor (05/11): só plantão exclusivo da unidade dele; plantão da empresa toda ou com outra unidade fica fora.
  await assertScheduleInManagerUnit(db, context, schedule.id);
  return { context, db, schedule };
}

async function resolveDutyTypeId(tx: ReturnType<typeof getDatabase>, tenantId: string, userId: string, typeName: string | null | undefined, typeId?: string | null) {
  if (typeId) {
    const [type] = await tx.select({ id: schema.dutyScheduleTypes.id }).from(schema.dutyScheduleTypes)
      .where(and(eq(schema.dutyScheduleTypes.id, typeId), eq(schema.dutyScheduleTypes.tenantId, tenantId))).limit(1);
    if (!type) throw new Error("Tipo de plantão não encontrado.");
    return type.id;
  }
  if (!typeName?.trim()) return null;
  const normalizedName = typeName.trim().replace(/\s+/g, " ");
  return tx.transaction(async (dbtx) => {
    const [existing] = await dbtx.select({ id: schema.dutyScheduleTypes.id })
      .from(schema.dutyScheduleTypes)
      .where(and(eq(schema.dutyScheduleTypes.tenantId, tenantId), sql`lower(${schema.dutyScheduleTypes.name}) = lower(${normalizedName})`, eq(schema.dutyScheduleTypes.status, "active")))
      .limit(1);
    if (existing) return existing.id;
    const id = randomUUID();
    const [inserted] = await dbtx.insert(schema.dutyScheduleTypes).values({ id, tenantId, name: normalizedName, createdBy: userId }).onConflictDoNothing().returning({ id: schema.dutyScheduleTypes.id });
    if (inserted) {
      await dbtx.insert(schema.auditLogs).values({ id: randomUUID(), userId, entidade: "duty_schedule_type", entidadeId: id, acao: "duty_schedule_type.created" });
      return id;
    }
    const [raced] = await dbtx.select({ id: schema.dutyScheduleTypes.id }).from(schema.dutyScheduleTypes)
      .where(and(eq(schema.dutyScheduleTypes.tenantId, tenantId), sql`lower(${schema.dutyScheduleTypes.name}) = lower(${normalizedName})`, eq(schema.dutyScheduleTypes.status, "active"))).limit(1);
    if (!raced) throw new Error("Não foi possível salvar o tipo do plantão.");
    return raced.id;
  });
}

/**
 * Makes `queueIds` (none, one or several) the queues that receive this
 * plantão, in the same exclusivity lists the Filas page edits: removed from
 * every other queue, appended to the chosen ones. Runs inside the caller's
 * transaction.
 */
async function relinkScheduleQueues(
  tx: Parameters<Parameters<ReturnType<typeof getDatabase>["transaction"]>[0]>[0],
  context: { tenantId: string; userId: string },
  scheduleId: string,
  queueIds: readonly string[],
) {
  const chosen = new Set(queueIds);
  const queues = await tx.select({ id: schema.leadQueues.id, exclusiveDutyScheduleIds: schema.leadQueues.exclusiveDutyScheduleIds, exclusiveDutyScheduleId: schema.leadQueues.exclusiveDutyScheduleId })
    .from(schema.leadQueues)
    .where(and(
      eq(schema.leadQueues.tenantId, context.tenantId),
      or(
        sql`${schema.leadQueues.exclusiveDutyScheduleIds} @> ${JSON.stringify([scheduleId])}::jsonb`,
        eq(schema.leadQueues.exclusiveDutyScheduleId, scheduleId),
        chosen.size ? inArray(schema.leadQueues.id, [...chosen]) : undefined,
      ),
    ));
  const now = new Date();
  for (const queue of queues) {
    const current = Array.from(new Set([...(queue.exclusiveDutyScheduleIds ?? []), ...(queue.exclusiveDutyScheduleId ? [queue.exclusiveDutyScheduleId] : [])]));
    const next = chosen.has(queue.id)
      ? Array.from(new Set([...current, scheduleId]))
      : current.filter((id) => id !== scheduleId);
    if (next.length === current.length && next.every((id, index) => id === current[index])) continue;
    await tx.update(schema.leadQueues).set({ exclusiveDutyScheduleIds: next, exclusiveDutyScheduleId: next[0] ?? null, updatedAt: now })
      .where(and(eq(schema.leadQueues.id, queue.id), eq(schema.leadQueues.tenantId, context.tenantId)));
    await tx.insert(schema.auditLogs).values({
      id: randomUUID(), userId: context.userId, entidade: "lead_queue", entidadeId: queue.id,
      acao: chosen.has(queue.id) ? "queue.duty_schedule_linked" : "queue.duty_schedule_unlinked",
    });
  }
}

/** The requested queues, each of the tenant and active (a missing or inactive one is refused). */
async function activeQueueIds(db: ReturnType<typeof getDatabase>, tenantId: string, requested: readonly string[]) {
  const ids = [...new Set(requested.filter(Boolean))];
  if (!ids.length) return [];
  const found = await db.select({ id: schema.leadQueues.id }).from(schema.leadQueues)
    .where(and(inArray(schema.leadQueues.id, ids), eq(schema.leadQueues.tenantId, tenantId), eq(schema.leadQueues.status, "active")));
  if (found.length !== ids.length) throw new Error("Fila não encontrada ou inativa.");
  return ids;
}

const PHOTO_SETTING_PENDING = "A opção de foto na confirmação ainda não está ligada no banco: por enquanto o plantão segue a modalidade.";

function revalidateDutyWorkspace() {
}

/** "Qual tempo vai prevalecer": the receiving queues share one interval between offers. */
function parseUnifiedInterval(formData: FormData) {
  const raw = formData.get("unifyOfferIntervalMinutes");
  if (raw === null || raw === "") return null;
  return z.coerce.number().int().min(0).max(1440).parse(raw);
}

async function unifyQueueOfferInterval(
  tx: Parameters<Parameters<ReturnType<typeof getDatabase>["transaction"]>[0]>[0],
  context: { tenantId: string; userId: string },
  queueIds: readonly string[],
  minutes: number,
) {
  if (!queueIds.length) return;
  const changed = await tx.update(schema.leadQueues).set({ offerIntervalMinutes: minutes, updatedAt: new Date() })
    .where(and(eq(schema.leadQueues.tenantId, context.tenantId), inArray(schema.leadQueues.id, [...queueIds]), ne(schema.leadQueues.offerIntervalMinutes, minutes)))
    .returning({ id: schema.leadQueues.id });
  if (changed.length) {
    await tx.insert(schema.auditLogs).values(changed.map((queue) => ({
      id: randomUUID(), userId: context.userId, entidade: "lead_queue", entidadeId: queue.id, acao: `queue.offer_interval_unified:${minutes}`,
    })));
  }
}

export async function createDutyScheduleAction(_previous: DutyActionState, formData: FormData): Promise<DutyActionState> {
  const parsed = parseCreateDutyScheduleInput(formData);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Revise os dados do plantão." };
  try {
    const base = {
      branchId: null,
      queueId: null,
      name: parsed.data.name,
      startsAt: parsed.data.startsAt,
      endsAt: parsed.data.endsAt,
      minimumBrokers: parsed.data.minimumBrokers,
      maximumBrokers: parsed.data.maximumBrokers ?? null,
      maxLeadsPerBroker: parsed.data.maxLeadsPerBroker ?? null,
      shiftSplitAt: validShiftSplit(parsed.data, parsed.data.shiftSplitAt),
      attendanceMode: parsed.data.attendanceMode,
      webhookCredentialId: parsed.data.webhookCredentialId,
    };
    // "Datas": one plantão per chosen date, valid only on that day.
    // "Toda semana": one weekly rule per weekday over the whole period.
    const perDay = parsed.data.dates?.length
      ? parsed.data.dates.map((dutyDate) => ({ ...base, dayOfWeek: dayOfWeekOf(dutyDate), ...occurrenceValidity(dutyDate, "America/Sao_Paulo") }))
      : parsed.data.daysOfWeek.map((dayOfWeek) => ({ ...base, dayOfWeek, validFrom: parsed.data.validFrom, validUntil: parsed.data.validUntil }));
    // "Possui turnos" (DEC-138): two plantões of the same type and modality per
    // day, cut at 13:30. Each one has its own escala and presence call.
    if (parsed.data.splitIntoShifts && !validShiftSplit(base, DEFAULT_SHIFT_SPLIT_AT)) {
      throw new Error(`Para dividir em turnos, o plantão precisa começar antes das ${DEFAULT_SHIFT_SPLIT_AT} e terminar depois.`);
    }
    const allSchedules = parsed.data.splitIntoShifts
      ? perDay.flatMap((schedule) => [
        { ...schedule, name: `${schedule.name} · Manhã`, endsAt: DEFAULT_SHIFT_SPLIT_AT, shiftSplitAt: null },
        { ...schedule, name: `${schedule.name} · Tarde`, startsAt: DEFAULT_SHIFT_SPLIT_AT, shiftSplitAt: null },
      ])
      : perDay;
    for (const schedule of allSchedules) validateSchedule(schedule);
    const { context, db } = await assertBatchDutyAccess();
    // Plantão do gestor nasce gravado na unidade dele (exclusivo); o do diretor segue da empresa.
    const ownBranchId = context.role === "manager" ? context.branchId ?? null : null;
    const schedules = allSchedules.map((schedule) => ({ ...schedule, branchId: ownBranchId }));
    const receivingQueueIds = await activeQueueIds(db, context.tenantId, [
      ...(parsed.data.responsibleQueueIds ?? []),
      ...(parsed.data.responsibleQueueId ? [parsed.data.responsibleQueueId] : []),
    ]);
    await assertManagerScheduleInputs(db, context, { queueIds: receivingQueueIds, typeId: parsed.data.typeId, typeName: parsed.data.typeName });
    if (context.role === "manager" && parsed.data.webhookCredentialId) throw new Error("A origem do plantão é definida pelo Diretor.");
    const sharedWarnings = new Set<string>();
    for (const schedule of schedules) {
      // Each queue has its own roster: the plantão only collides with another of the same queue.
      if (!receivingQueueIds.length) for (const warning of await assertNoScheduleConflict(db, { ...schedule, responsibleQueueId: null }, context.tenantId)) sharedWarnings.add(warning);
      for (const queueId of receivingQueueIds) for (const warning of await assertNoScheduleConflict(db, { ...schedule, responsibleQueueId: queueId }, context.tenantId)) sharedWarnings.add(warning);
    }
    const scheduleIds = schedules.map(() => randomUUID());
    const unifiedInterval = parseUnifiedInterval(formData);
    const now = new Date();
    const typeId = await resolveDutyTypeId(db, context.tenantId, context.userId, parsed.data.typeName, parsed.data.typeId);
    await db.transaction(async (tx) => {
      await tx.insert(schema.unitDutySchedules).values(schedules.map((schedule, index) => ({
        id: scheduleIds[index],
        tenantId: context.tenantId,
        branchId: schedule.branchId,
        queueId: schedule.queueId,
        name: schedule.name,
        typeId,
        dayOfWeek: schedule.dayOfWeek,
        startsAt: schedule.startsAt,
        endsAt: schedule.endsAt,
        priority: 100,
        minimumBrokers: schedule.minimumBrokers,
        maximumBrokers: schedule.maximumBrokers,
        maxLeadsPerBroker: schedule.maxLeadsPerBroker,
        shiftSplitAt: schedule.shiftSplitAt,
        attendanceMode: schedule.attendanceMode,
        validFrom: schedule.validFrom,
        validUntil: schedule.validUntil ?? null,
        webhookCredentialId: schedule.webhookCredentialId ?? null,
        createdBy: context.userId,
        createdAt: now,
        updatedAt: now,
      })));
      await tx.insert(schema.auditLogs).values(scheduleIds.map((scheduleId) => ({
        id: randomUUID(), userId: context.userId, entidade: "unit_duty_schedule", entidadeId: scheduleId, acao: "duty_schedule.created",
      })));
      if (receivingQueueIds.length) {
        for (const scheduleId of scheduleIds) await relinkScheduleQueues(tx, context, scheduleId, receivingQueueIds);
        if (unifiedInterval !== null) await unifyQueueOfferInterval(tx, context, receivingQueueIds, unifiedInterval);
      }
      // "Exigir foto na confirmação" (25/11): "padrão" (null) segue a unidade; só grava escolha fixa.
      const photo = parsed.data.presencePhotoChoice ? presencePhotoChoiceToStore(parsed.data.presencePhotoChoice) : presencePhotoRequiredToStore(parsed.data.attendanceMode, parsed.data.presencePhotoRequired);
      if (photo != null && !(await saveSchedulePhotoRequirement(tx, { tenantId: context.tenantId, scheduleIds, value: photo }))) sharedWarnings.add(PHOTO_SETTING_PENDING);
    });
    const autoApprove = readAutoApprove(formData);
    if (autoApprove === false) await saveDutyAutoApprove({ tenantId: context.tenantId, scheduleIds, enabled: false });
    revalidateDutyWorkspace();
    return { success: true, scheduleId: scheduleIds[0], scheduleIds, message: [...sharedWarnings].join(" ") || (ownBranchId ? `${scheduleIds.length} plantão(ões) criado(s) para a sua unidade.` : `${scheduleIds.length} plantão(ões) criado(s) para todas as unidades.`) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Não foi possível criar o plantão." };
  }
}

export async function updateDutyScheduleAction(_previous: DutyActionState, formData: FormData): Promise<DutyActionState> {
  const scheduleId = z.string().uuid().safeParse(formData.get("scheduleId"));
  const parsed = parseDutyScheduleInput(formData);
  if (!scheduleId.success || !parsed.success) return { error: "Revise os dados do plantão." };
  try {
    validateSchedule(parsed.data);
    const { context, db, schedule } = await findScheduleForMutation(scheduleId.data);
    if (schedule.status === "archived") throw new Error("Restaure o plantão antes de editá-lo.");
    const nextSplit = validShiftSplit(parsed.data, parsed.data.shiftSplitAt);
    if (parsed.data.shiftSplitAt && !nextSplit) throw new Error("A divisão em turnos precisa ficar entre o início e o fim do plantão.");
    // Optional: the queues that receive this plantão ([] = none). Absent = unchanged.
    // "receivingQueueId" (one queue) is still accepted from forms already open.
    const queuesField = formData.get("receivingQueueIds");
    const singleField = formData.get("receivingQueueId");
    const requestedQueueIds = queuesField !== null
      ? z.array(z.string().uuid()).max(30).parse(JSON.parse(String(queuesField) || "[]"))
      : singleField !== null
        ? [z.union([z.literal(""), z.string().uuid()]).parse(singleField)].filter(Boolean)
        : undefined;
    const receivingQueueIds = requestedQueueIds === undefined ? undefined : await activeQueueIds(db, context.tenantId, requestedQueueIds);
    // Gestor: o plantão continua exclusivo da unidade (filas e tipo da unidade, origem do webhook intocada).
    await assertManagerScheduleInputs(db, context, { queueIds: receivingQueueIds ?? [], typeId: parsed.data.typeId, typeName: parsed.data.typeId ? null : parsed.data.typeName });
    const webhookCredentialId = context.role === "manager" ? schedule.webhookCredentialId ?? null : parsed.data.webhookCredentialId ?? null;
    const sharedWarnings = new Set<string>();
    if (receivingQueueIds?.length) {
      for (const queueId of receivingQueueIds) for (const warning of await assertNoScheduleConflict(db, { ...parsed.data, responsibleQueueId: queueId }, context.tenantId, schedule.id)) sharedWarnings.add(warning);
    } else {
      for (const warning of await assertNoScheduleConflict(db, parsed.data, context.tenantId, schedule.id)) sharedWarnings.add(warning);
    }
    const typeId = await resolveDutyTypeId(db, context.tenantId, context.userId, parsed.data.typeName, parsed.data.typeId);
    await db.transaction(async (tx) => {
      for (let dayOfWeek = 0; dayOfWeek < 7; dayOfWeek += 1) {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${context.tenantId}), hashtext(${`duty-capacity:${schedule.id}:${dayOfWeek}`}))`);
      }
      if (parsed.data.maximumBrokers != null) {
        const currentAssignments = await tx.select({ dayOfWeek: schema.dutyRosterAssignments.dayOfWeek })
          .from(schema.dutyRosterAssignments)
          .where(and(eq(schema.dutyRosterAssignments.tenantId, context.tenantId), eq(schema.dutyRosterAssignments.scheduleId, schedule.id), eq(schema.dutyRosterAssignments.status, "active"), isNull(schema.dutyRosterAssignments.dutyDate)));
        const occupiedByDay = new Map<number, number>();
        for (const assignment of currentAssignments) occupiedByDay.set(assignment.dayOfWeek, (occupiedByDay.get(assignment.dayOfWeek) ?? 0) + 1);
        if ([...occupiedByDay.values()].some((occupied) => occupied > parsed.data.maximumBrokers!)) {
          throw new Error("O máximo não pode ficar abaixo da quantidade de corretores já escalados.");
        }
      }
      await tx.update(schema.unitDutySchedules).set({
        // Gestor: o plantão fica gravado na unidade dele, então trocar o tipo nunca o abre para outras unidades.
        branchId: context.role === "manager" ? context.branchId ?? schedule.branchId : schedule.branchId,
        queueId: schedule.queueId,
        name: parsed.data.name,
        dayOfWeek: parsed.data.dayOfWeek,
        startsAt: parsed.data.startsAt,
        endsAt: parsed.data.endsAt,
        minimumBrokers: parsed.data.minimumBrokers,
        typeId,
        maximumBrokers: parsed.data.maximumBrokers ?? null,
        maxLeadsPerBroker: parsed.data.maxLeadsPerBroker ?? null,
        ...getAttendanceModeUpdate(formData, parsed.data.attendanceMode),
        // Absent from the form = unchanged (older forms, "estender").
        ...(formData.has("shiftSplitAt") ? { shiftSplitAt: nextSplit } : {}),
        validFrom: parsed.data.validFrom,
        validUntil: parsed.data.validUntil ?? null,
        webhookCredentialId,
        updatedAt: new Date(),
      }).where(and(eq(schema.unitDutySchedules.id, schedule.id), eq(schema.unitDutySchedules.tenantId, context.tenantId)));
      // "Exigir foto na confirmação" (25/11): "padrão" grava null (segue a unidade e, sem ela, a modalidade).
      // O interruptor antigo (sem presencePhotoChoice) volta ao padrão quando bate com a modalidade.
      const photo = parsed.data.presencePhotoChoice
        ? presencePhotoChoiceToStore(parsed.data.presencePhotoChoice)
        : presencePhotoRequiredToStore(formData.has("attendanceMode") ? parsed.data.attendanceMode : schedule.attendanceMode, parsed.data.presencePhotoRequired);
      if (photo !== undefined && !(await saveSchedulePhotoRequirement(tx, { tenantId: context.tenantId, scheduleIds: [schedule.id], value: photo })) && photo !== null) sharedWarnings.add(PHOTO_SETTING_PENDING);
      // The weekly roster keeps a copy of the plantão's validity (distribution
      // and presence read it): it must follow the plantão, or a shortened
      // plantão keeps its brokers "on duty" in later weeks.
      await tx.update(schema.dutyRosterAssignments).set({
        validFrom: parsed.data.validFrom,
        validUntil: parsed.data.validUntil ?? null,
        updatedBy: context.userId,
        updatedAt: new Date(),
      }).where(and(
        eq(schema.dutyRosterAssignments.tenantId, context.tenantId),
        eq(schema.dutyRosterAssignments.scheduleId, schedule.id),
        eq(schema.dutyRosterAssignments.status, "active"),
        isNull(schema.dutyRosterAssignments.dutyDate),
      ));
      // The hours changed: the roster windows that touched the old start or end follow the new ones.
      if (schedule.startsAt.slice(0, 5) !== parsed.data.startsAt.slice(0, 5) || schedule.endsAt.slice(0, 5) !== parsed.data.endsAt.slice(0, 5)) {
        const roster = await tx.select({ id: schema.dutyRosterAssignments.id, startsAt: schema.dutyRosterAssignments.startsAt, endsAt: schema.dutyRosterAssignments.endsAt })
          .from(schema.dutyRosterAssignments)
          .where(and(eq(schema.dutyRosterAssignments.tenantId, context.tenantId), eq(schema.dutyRosterAssignments.scheduleId, schedule.id), eq(schema.dutyRosterAssignments.status, "active")));
        const [zone] = await tx.select({ timezone: schema.unitDutySchedules.timezone }).from(schema.unitDutySchedules).where(eq(schema.unitDutySchedules.id, schedule.id));
        const tz = zone?.timezone || "America/Sao_Paulo";
        for (const assignment of roster) {
          const retimed = retimeAssignmentForHours(schedule, parsed.data, assignment);
          if (!retimed) continue;
          await tx.update(schema.dutyRosterAssignments).set({ ...retimed, updatedBy: context.userId, updatedAt: new Date() }).where(eq(schema.dutyRosterAssignments.id, assignment.id));
          // Presence of today on is keyed by the exact window: an extended day keeps the presence
          // already confirmed (otherwise the broker turns "Aguardando presença" mid-plantão).
          const oldStart = assignment.startsAt.slice(0, 5);
          const oldEnd = assignment.endsAt.slice(0, 5);
          if (oldStart >= oldEnd) continue;
          await tx.execute(sql`
            update duty_presence_confirmations
               set shift_starts_at = ((duty_date + ${retimed.startsAt}::time) at time zone ${tz}),
                   shift_ends_at = ((duty_date + ${retimed.endsAt}::time) at time zone ${tz}),
                   updated_at = now()
             where tenant_id = ${context.tenantId}
               and assignment_id = ${assignment.id}
               and duty_date >= (now() at time zone ${tz})::date
               and to_char(shift_starts_at at time zone ${tz}, 'HH24:MI') = ${oldStart}
               and to_char(shift_ends_at at time zone ${tz}, 'HH24:MI') = ${oldEnd}`);
        }
      }
      // The split moved (or was removed): morning brokers keep the morning,
      // afternoon brokers the afternoon, in their roster windows.
      if (formData.has("shiftSplitAt") && nextSplit !== (schedule.shiftSplitAt ?? null)) {
        const roster = await tx.select({ id: schema.dutyRosterAssignments.id, startsAt: schema.dutyRosterAssignments.startsAt, endsAt: schema.dutyRosterAssignments.endsAt })
          .from(schema.dutyRosterAssignments)
          .where(and(eq(schema.dutyRosterAssignments.tenantId, context.tenantId), eq(schema.dutyRosterAssignments.scheduleId, schedule.id), eq(schema.dutyRosterAssignments.status, "active")));
        for (const assignment of roster) {
          const retimed = retimeAssignmentForSplit(parsed.data, schedule.shiftSplitAt ?? null, nextSplit, assignment);
          if (retimed) await tx.update(schema.dutyRosterAssignments).set({ ...retimed, updatedBy: context.userId, updatedAt: new Date() }).where(eq(schema.dutyRosterAssignments.id, assignment.id));
        }
      }
      await tx.insert(schema.auditLogs).values({
        id: randomUUID(), userId: context.userId, entidade: "unit_duty_schedule", entidadeId: schedule.id, acao: "duty_schedule.updated",
      });
      if (receivingQueueIds !== undefined) await relinkScheduleQueues(tx, context, schedule.id, receivingQueueIds);
      const unifiedInterval = parseUnifiedInterval(formData);
      if (receivingQueueIds?.length && unifiedInterval !== null) await unifyQueueOfferInterval(tx, context, receivingQueueIds, unifiedInterval);
    });
    const autoApprove = readAutoApprove(formData);
    if (autoApprove !== null) await saveDutyAutoApprove({ tenantId: context.tenantId, scheduleIds: [schedule.id], enabled: autoApprove });
    revalidateDutyWorkspace();
    return { success: true, scheduleId: schedule.id, message: [...sharedWarnings].join(" ") || "Plantão atualizado." };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Não foi possível editar o plantão." };
  }
}

export async function toggleDutyScheduleAction(_previous: DutyActionState, formData: FormData): Promise<DutyActionState> {
  const scheduleId = z.string().uuid().safeParse(formData.get("scheduleId"));
  if (!scheduleId.success) return { error: "Plantão inválido." };
  try {
    const { context, db, schedule } = await findScheduleForMutation(scheduleId.data);
    if (schedule.status === "archived") throw new Error("Restaure o plantão antes de ativá-lo.");
    const next = schedule.status === "active" ? "inactive" : "active";
    if (next === "active") {
      await assertNoScheduleConflict(db, schedule, context.tenantId, schedule.id);
    }
    await db.transaction(async (tx) => {
      await tx.update(schema.unitDutySchedules).set({ status: next, updatedAt: new Date() })
        .where(and(eq(schema.unitDutySchedules.id, schedule.id), eq(schema.unitDutySchedules.tenantId, context.tenantId)));
      await tx.insert(schema.auditLogs).values({
        id: randomUUID(), userId: context.userId, entidade: "unit_duty_schedule", entidadeId: schedule.id,
        acao: next === "active" ? "duty_schedule.activated" : "duty_schedule.deactivated",
      });
    });
    revalidateDutyWorkspace();
    return { success: true, scheduleId: schedule.id };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Não foi possível atualizar o plantão." };
  }
}

export async function duplicateDutyScheduleAction(_previous: DutyActionState, formData: FormData): Promise<DutyActionState> {
  const scheduleId = z.string().uuid().safeParse(formData.get("scheduleId"));
  if (!scheduleId.success) return { error: "Plantão inválido." };
  try {
    const { context, db, schedule } = await findScheduleForMutation(scheduleId.data);
    if (schedule.status === "archived") throw new Error("Não é possível duplicar um plantão arquivado.");
    const cloneId = randomUUID();
    const now = new Date();
    await db.transaction(async (tx) => {
      await tx.insert(schema.unitDutySchedules).values(buildDuplicateDutyScheduleValues(schedule, cloneId, context.userId, now));
      const photo = await loadSchedulePhotoRequirement(context.tenantId, schedule.id);
      if (photo !== null) await saveSchedulePhotoRequirement(tx, { tenantId: context.tenantId, scheduleIds: [cloneId], value: photo });
      await tx.insert(schema.auditLogs).values({
        id: randomUUID(), userId: context.userId, entidade: "unit_duty_schedule", entidadeId: cloneId, acao: "duty_schedule.duplicated",
      });
    });
    if (!(await isDutyAutoApprove(context.tenantId, schedule.id))) await saveDutyAutoApprove({ tenantId: context.tenantId, scheduleIds: [cloneId], enabled: false });
    revalidateDutyWorkspace();
    return { success: true, scheduleId: cloneId };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Não foi possível duplicar o plantão." };
  }
}

export async function archiveDutyScheduleAction(_previous: DutyActionState, formData: FormData): Promise<DutyActionState> {
  const scheduleId = z.string().uuid().safeParse(formData.get("scheduleId"));
  if (!scheduleId.success) return { error: "Plantão inválido." };
  try {
    const { context, db, schedule } = await findScheduleForMutation(scheduleId.data);
    if (schedule.status === "archived") return { success: true, scheduleId: schedule.id };
    await db.transaction(async (tx) => {
      const now = new Date();
      await tx.update(schema.unitDutySchedules).set({ status: "archived", updatedAt: now })
        .where(and(eq(schema.unitDutySchedules.id, schedule.id), eq(schema.unitDutySchedules.tenantId, context.tenantId)));
      await tx.update(schema.dutyRosterAssignments).set({ status: "inactive", updatedBy: context.userId, updatedAt: now })
        .where(and(eq(schema.dutyRosterAssignments.scheduleId, schedule.id), eq(schema.dutyRosterAssignments.tenantId, context.tenantId), eq(schema.dutyRosterAssignments.status, "active")));
      // Plantão arquivado sai das escalas mensais de hoje em diante (PDF e planejador).
      await dropScheduleFromMonthlyPlans(tx, { tenantId: context.tenantId, scheduleId: schedule.id, fromDate: saoPauloToday(now), now });
      await tx.insert(schema.auditLogs).values({
        id: randomUUID(), userId: context.userId, entidade: "unit_duty_schedule", entidadeId: schedule.id, acao: "duty_schedule.archived",
      });
    });
    revalidateDutyWorkspace();
    return { success: true, scheduleId: schedule.id };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Não foi possível arquivar o plantão." };
  }
}

export async function deleteDutyScheduleAction(_previous: DutyActionState, formData: FormData): Promise<DutyActionState> {
  const scheduleId = z.string().uuid().safeParse(formData.get("scheduleId"));
  if (!scheduleId.success) return { error: "Plantão inválido." };
  try {
    const { context, db, schedule } = await findScheduleForMutation(scheduleId.data);
    await db.transaction(async (tx) => {
      await tx.insert(schema.auditLogs).values({
        id: randomUUID(),
        userId: context.userId,
        entidade: "unit_duty_schedule",
        entidadeId: schedule.id,
        acao: "duty_schedule.deleted",
      });
      await tx.delete(schema.dutyRosterAssignments).where(and(
        eq(schema.dutyRosterAssignments.scheduleId, schedule.id),
        eq(schema.dutyRosterAssignments.tenantId, context.tenantId),
      ));
      await tx.delete(schema.unitDutySchedules).where(and(
        eq(schema.unitDutySchedules.id, schedule.id),
        eq(schema.unitDutySchedules.tenantId, context.tenantId),
      ));
      // Plantão apagado sai das escalas mensais de hoje em diante: antes o dia seguia no PDF e no
      // planejador apontando para um plantão que não existe mais (05/11).
      await dropScheduleFromMonthlyPlans(tx, { tenantId: context.tenantId, scheduleId: schedule.id, fromDate: saoPauloToday(), now: new Date() });
      // A permanently deleted plantão must stop being anyone's "fila
      // responsável" — otherwise the next save on that queue fails with
      // "Um dos plantões selecionados não pertence a esta corretora." for a
      // schedule the editor never shows as selected (it's gone from the
      // checklist, but the queue row still points at it).
      await tx.execute(sql`
        UPDATE ${schema.leadQueues}
        SET exclusive_duty_schedule_ids = COALESCE(${schema.leadQueues.exclusiveDutyScheduleIds}, '[]'::jsonb) - ${schedule.id}::text,
            exclusive_duty_schedule_id = CASE WHEN ${schema.leadQueues.exclusiveDutyScheduleId} = ${schedule.id} THEN NULL ELSE ${schema.leadQueues.exclusiveDutyScheduleId} END,
            updated_at = now()
        WHERE ${schema.leadQueues.tenantId} = ${context.tenantId}
          AND (
            ${schema.leadQueues.exclusiveDutyScheduleIds} @> ${JSON.stringify([schedule.id])}::jsonb
            OR ${schema.leadQueues.exclusiveDutyScheduleId} = ${schedule.id}
          )
      `);
    });
    revalidateDutyWorkspace();
    return { success: true, scheduleId: schedule.id, message: "Plantão excluído permanentemente." };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Não foi possível excluir o plantão." };
  }
}

export async function restoreDutyScheduleAction(_previous: DutyActionState, formData: FormData): Promise<DutyActionState> {
  const scheduleId = z.string().uuid().safeParse(formData.get("scheduleId"));
  if (!scheduleId.success) return { error: "Plantão inválido." };
  try {
    const { context, db, schedule } = await findScheduleForMutation(scheduleId.data);
    if (schedule.status !== "archived") throw new Error("Este plantão não está arquivado.");
    await assertNoScheduleConflict(db, schedule, context.tenantId, schedule.id);
    await db.transaction(async (tx) => {
      await tx.update(schema.unitDutySchedules).set({ status: "inactive", updatedAt: new Date() })
        .where(and(eq(schema.unitDutySchedules.id, schedule.id), eq(schema.unitDutySchedules.tenantId, context.tenantId)));
      await tx.insert(schema.auditLogs).values({
        id: randomUUID(), userId: context.userId, entidade: "unit_duty_schedule", entidadeId: schedule.id, acao: "duty_schedule.restored",
      });
    });
    revalidateDutyWorkspace();
    return { success: true, scheduleId: schedule.id };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Não foi possível restaurar o plantão." };
  }
}

/**
 * Manual "send/resend now" for one roster row's presence-confirmation
 * invite — the roster page's per-broker button, not a form. Reuses the same
 * director/manager + branch-scope check as every other roster mutation.
 */
export async function sendDutyPresenceInviteManuallyAction(scheduleId: string, assignmentId: string): Promise<ManualDutyPresenceInviteResult> {
  try {
    const { context } = await findScheduleForMutation(scheduleId);
    return await sendDutyPresenceInviteManually({ tenantId: context.tenantId, assignmentId, requestedBy: context.userId });
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "Não foi possível enviar o convite." };
  }
}

/** Prévia do "Enviar convite para todos": quantos recebem e quantos ficam de fora. Não envia nada. */
export async function previewDutyPresenceInvitesAction(scheduleId: string): Promise<Awaited<ReturnType<typeof previewDutyPresenceInvites>>> {
  try {
    const { context } = await findScheduleForMutation(z.string().uuid().parse(scheduleId));
    return await previewDutyPresenceInvites({ tenantId: context.tenantId, scheduleId });
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "Não foi possível conferir os plantonistas." };
  }
}

/**
 * "Enviar convite para todos" (29/11/2026): manda o convite de confirmar presença a todos os escalados da ocorrência
 * do plantão, online e presencial. Quem já confirmou, tem falta ou não tem telefone fica de fora. Mesma permissão do
 * convite individual (diretor ou gestor com o escopo da unidade).
 */
export async function sendDutyPresenceInvitesToAllAction(scheduleId: string): Promise<BulkDutyPresenceInviteResult> {
  try {
    const { context } = await findScheduleForMutation(z.string().uuid().parse(scheduleId));
    return await sendDutyPresenceInvitesToAll({ tenantId: context.tenantId, scheduleId, requestedBy: context.userId });
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "Não foi possível enviar os convites." };
  }
}

/** A rostered broker's day (since 19:00 of the day before): leads received and offers sent. */
export async function getBrokerDayHistoryAction(scheduleId: string, brokerId: string, dutyDate?: string | null): Promise<{ ok: true; history: BrokerDayHistory } | { ok: false; reason: string }> {
  try {
    const { context, db } = await findScheduleForMutation(z.string().uuid().parse(scheduleId));
    const parsedBrokerId = z.string().min(1).max(64).parse(brokerId);
    const [onRoster] = await db.select({ id: schema.dutyRosterAssignments.id }).from(schema.dutyRosterAssignments)
      .where(and(eq(schema.dutyRosterAssignments.tenantId, context.tenantId), eq(schema.dutyRosterAssignments.scheduleId, scheduleId), eq(schema.dutyRosterAssignments.brokerId, parsedBrokerId)))
      .limit(1);
    if (!onRoster) return { ok: false, reason: "Este corretor não está na escala deste plantão." };
    const day = dutyDate ? z.string().regex(/^\d{4}-\d{2}-\d{2}$/).parse(dutyDate) : null;
    const history = await getBrokerDayHistory(context.tenantId, parsedBrokerId, { dutyDate: day, dutyScheduleId: scheduleId });
    return history ? { ok: true, history } : { ok: false, reason: "Corretor não encontrado." };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "Não foi possível carregar o histórico." };
  }
}

/** Releases a broker on the plantão without their presence click (in-person check-in, etc.). */
export async function releaseDutyPresenceAction(scheduleId: string, assignmentId: string, note?: string | null): Promise<{ ok: true } | { ok: false; reason: string; needsNote?: boolean }> {
  try {
    const { context } = await findScheduleForMutation(scheduleId);
    const parsedNote = z.string().max(300).nullish().parse(note);
    return await releaseDutyPresenceManually({ tenantId: context.tenantId, assignmentId, releasedBy: context.userId, note: parsedNote });
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "Não foi possível liberar o corretor." };
  }
}

/** Director with duty_schedules_manage can pre-confirm exactly one contiguous next occurrence. */
export async function preconfirmContiguousDutyPresenceAction(scheduleId: string, assignmentId: string, targetAssignmentId: string): Promise<{ ok: true; alreadyConfirmed?: boolean } | { ok: false; reason: string }> {
  try {
    const parsedScheduleId = z.string().uuid().parse(scheduleId);
    const parsedAssignmentId = z.string().uuid().parse(assignmentId);
    const parsedTargetAssignmentId = z.string().uuid().parse(targetAssignmentId);
    const { context } = await findScheduleForMutation(parsedScheduleId);
    if (context.role !== "director") throw new Error("Somente Diretores com permissão de gerenciar plantões podem pré-confirmar presença.");
    const result = await preconfirmContiguousDutyTarget({
      tenantId: context.tenantId,
      scheduleId: parsedScheduleId,
      sourceAssignmentId: parsedAssignmentId,
      expectedTargetAssignmentId: parsedTargetAssignmentId,
      actorId: context.userId,
    });
    if (result.kind === "unavailable") return { ok: false, reason: "A presença ou o turno contíguo mudou. Atualize a página antes de tentar novamente." };
    revalidateDutyWorkspace();
    return { ok: true, alreadyConfirmed: result.kind === "already_confirmed" };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "Não foi possível pré-confirmar o próximo plantão." };
  }
}

/** Exact, uncapped lead list for the broker drawer, scoped to this schedule's queues and occurrence. */
export async function getBrokerOccurrenceLeadsAction(scheduleId: string, brokerId: string) {
  try {
    const parsedScheduleId = z.string().uuid().parse(scheduleId);
    const parsedBrokerId = z.string().min(1).max(64).parse(brokerId);
    const { context, db } = await findScheduleForMutation(parsedScheduleId);
    const profile = await getDutyScheduleProfile(context, parsedScheduleId);
    if (!profile.roster.some((entry) => entry.brokerId === parsedBrokerId)) return { ok: false as const, reason: "Corretor não está nesta ocorrência." };
    const queueIds = profile.linkedQueues.map((queue) => queue.id);
    const now = new Date();
    const reference = profile.leadsUpcomingStartsAt ?? profile.leadsUntil ?? now;
    const dutyDate = new Intl.DateTimeFormat("en-CA", { timeZone: profile.schedule.timezone }).format(reference);
    const occurrence = getDutyWindowOnDate(profile.schedule, dutyDate);
    const { since: lower, until: upper } = brokerOccurrenceAssignmentBounds({ since: profile.leadsSince, until: profile.leadsUntil }, occurrence);
    const inferredLegacyLeadIds = profile.leads
      .filter((lead) => lead.dutyScheduleId === null && lead.corretorId === parsedBrokerId
        && lead.assignedAt && lead.assignedAt >= lower && (!upper || lead.assignedAt < upper))
      .map((lead) => lead.id);
    const rows = await db.select({ id: schema.leads.id, name: schema.leads.nome, assignedAt: schema.leads.assignedAt, origin: schema.leads.origem, queueName: schema.leadQueues.name, status: schema.leads.status, firstContactAt: schema.leads.firstContactAt })
      .from(schema.leads)
      .leftJoin(schema.leadQueues, and(eq(schema.leadQueues.id, schema.leads.queueId), eq(schema.leadQueues.tenantId, context.tenantId)))
      .where(and(eq(schema.leads.tenantId, context.tenantId), eq(schema.leads.corretorId, parsedBrokerId), or(
        eq(schema.leads.dutyScheduleId, parsedScheduleId),
        inferredLegacyLeadIds.length ? inArray(schema.leads.id, inferredLegacyLeadIds) : sql`false`,
      ), or(
        eq(schema.leads.dutyScheduleId, parsedScheduleId),
        queueIds.length ? and(inArray(schema.leads.queueId, queueIds), inferredLegacyLeadIds.length ? inArray(schema.leads.id, inferredLegacyLeadIds) : sql`false`) : sql`false`,
      ), gte(schema.leads.assignedAt, lower), upper ? lt(schema.leads.assignedAt, upper) : undefined, isNull(schema.leads.deletedAt)))
      .orderBy(schema.leads.assignedAt);
    return { ok: true as const, leads: rows.map((lead) => ({ ...lead, assignedAt: lead.assignedAt?.toISOString() ?? null, firstContactAt: lead.firstContactAt?.toISOString() ?? null })) };
  } catch (error) {
    return { ok: false as const, reason: error instanceof Error ? error.message : "Não foi possível carregar os leads." };
  }
}

function availableDutyLeadConditions(context: Awaited<ReturnType<typeof getRequiredTenantContext>>, queueIds: string[], earlyHot: boolean) {
  return and(
    eq(schema.leads.tenantId, context.tenantId),
    inArray(schema.leads.queueId, queueIds),
    isNull(schema.leads.corretorId),
    inArray(schema.leads.distributionStatus, ["queued", "unassigned", "returned_to_queue"]),
    or(isNull(schema.leads.qualificationStatus), notInArray(schema.leads.qualificationStatus, ["disqualified", "not_qualified", "meta_blocked"])),
    notHeldByRunningQualificationSql(earlyHot),
    or(isNull(schema.leads.qualificationStatus), ne(schema.leads.qualificationStatus, "cold"), isNull(schema.leads.qualificationState), ne(schema.leads.qualificationState, "PARTIAL")),
    isNull(schema.leads.distributionRemovedAt),
    isNull(schema.leads.deletedAt),
    isNull(schema.leads.archivedAt),
    context.role === "manager" ? context.branchId ? inContextUnit(schema.leads.branchId, context) : sql`false` : undefined,
  );
}

export async function getDutyAvailableLeadsAction(scheduleId: string, leadsSince?: string): Promise<
  | { ok: true; leads: Array<{ id: string; name: string; phone: string | null; queueName: string | null; temperature: string | null; createdAt: string }> }
  | { ok: false; reason: string }
> {
  try {
    const parsedScheduleId = z.string().uuid().safeParse(scheduleId);
    if (!parsedScheduleId.success) return { ok: false, reason: "Plantão inválido." };
    const { context, db, schedule } = await findScheduleForMutation(parsedScheduleId.data);
    if (schedule.status !== "active") return { ok: false, reason: "Plantão inativo." };
    // "custom:2026-11-26T18:00" (27/11/2026): o início personalizado da página vale também para atribuir à mão.
    const custom = leadsSince?.startsWith("custom:") ? parseDutyLeadsCustomSince(leadsSince.slice("custom:".length), new Date()) : null;
    if (custom && !custom.ok) return { ok: false, reason: custom.reason };
    const leadsSinceOption = parseDutyLeadsSince(leadsSince);
    const leadsSinceAt = custom?.ok ? custom.at : null;
    const profile = await getDutyScheduleProfile(context, parsedScheduleId.data, { leadsSince: leadsSinceOption, leadsSinceAt });
    const queueIds = profile.linkedQueues.map((queue) => queue.id);
    if (!queueIds.length) return { ok: true, leads: [] };
    // A date chosen on the page limits the list too, by arrival like the page; the default keeps every waiting lead.
    const sinceCondition = leadsSinceOption === "plantao" && !leadsSinceAt ? undefined : sql`coalesce(${schema.leads.assignedAt}, ${schema.leads.createdAt}) >= ${profile.leadsSince.toISOString()}`;
    const rows = await db.select({
      id: schema.leads.id,
      name: schema.leads.nome,
      phone: schema.leads.telefone,
      queueName: schema.leadQueues.name,
      temperature: schema.leads.qualificationStatus,
      createdAt: schema.leads.createdAt,
    }).from(schema.leads)
      .leftJoin(schema.leadQueues, and(eq(schema.leadQueues.id, schema.leads.queueId), eq(schema.leadQueues.tenantId, context.tenantId)))
      .where(and(availableDutyLeadConditions(context, queueIds, await isHotLeadEarlyDistributionEnabled()), sinceCondition))
      .orderBy(asc(schema.leads.createdAt))
      .limit(100);
    return { ok: true, leads: rows.map((lead) => ({
      ...lead,
      temperature: ["hot", "warm", "cold"].includes(lead.temperature ?? "") ? lead.temperature : null,
      createdAt: lead.createdAt.toISOString(),
    })) };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "Não foi possível carregar os leads." };
  }
}

export async function assignDutyLeadToBrokerAction(scheduleId: string, brokerId: string, leadId: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  try {
    const parsed = z.object({ scheduleId: z.string().uuid(), brokerId: z.string().uuid(), leadId: z.string().uuid() }).safeParse({ scheduleId, brokerId, leadId });
    if (!parsed.success) return { ok: false, reason: "Seleção inválida." };
    const { context, db, schedule } = await findScheduleForMutation(parsed.data.scheduleId);
    if ((await getSystemSetting("feature_lead_management_actions_enabled")) === "false") {
      return { ok: false, reason: "Ações de gestão desativadas pelo Super-admin." };
    }
    if (schedule.status !== "active") return { ok: false, reason: "Plantão inativo." };
    const profile = await getDutyScheduleProfile(context, parsed.data.scheduleId);
    const rosterEntry = profile.roster.find((entry) => entry.brokerId === parsed.data.brokerId);
    if (!rosterEntry) return { ok: false, reason: "Corretor fora da escala." };
    // A manual lead never goes around the occurrence: absent or paused brokers do not receive.
    if (rosterEntry.absent) return { ok: false, reason: "Corretor com falta neste plantão." };
    if (rosterEntry.pausedAt || rosterEntry.onSitePending) return { ok: false, reason: "Corretor pausado neste plantão. Retome antes de atribuir." };
    const queueIds = profile.linkedQueues.map((queue) => queue.id);
    if (!queueIds.length) return { ok: false, reason: "Plantão sem fila vinculada." };
    const [lead] = await db.select({ id: schema.leads.id }).from(schema.leads)
      .where(and(eq(schema.leads.id, parsed.data.leadId), availableDutyLeadConditions(context, queueIds, await isHotLeadEarlyDistributionEnabled())))
      .limit(1);
    if (!lead) return { ok: false, reason: "Lead não está disponível neste plantão." };
    const result = await assignLeadToBroker(context, parsed.data.leadId, parsed.data.brokerId, undefined, "Atribuição manual no plantão", undefined, undefined, {
      skipBrokerWhatsApp: true,
      requireUnassigned: true,
      dutyScheduleId: parsed.data.scheduleId,
    });
    return result.status === "assigned" ? { ok: true } : { ok: false, reason: result.reason };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "Não foi possível atribuir o lead." };
  }
}

/** A director/manager records absence for one calendar occurrence, never the weekly roster. */
export async function setDutyAbsenceAction(scheduleId: string, assignmentId: string, absent: boolean): Promise<{ ok: true } | { ok: false; reason: string }> {
  try {
    const parsedScheduleId = z.string().uuid().parse(scheduleId);
    const parsedAssignmentId = z.string().uuid().parse(assignmentId);
    if (typeof absent !== "boolean") throw new Error("Estado de falta inválido.");
    const { context, db, schedule } = await findScheduleForMutation(parsedScheduleId);
    const profile = await getDutyScheduleProfile(context, parsedScheduleId);
    if (!profile.roster.some((entry) => entry.id === parsedAssignmentId)) return { ok: false, reason: "Corretor não está na escala efetiva desta ocorrência." };
    const [assignment] = await db.select({
      id: schema.dutyRosterAssignments.id,
      brokerId: schema.dutyRosterAssignments.brokerId,
      dayOfWeek: schema.dutyRosterAssignments.dayOfWeek,
      startsAt: schema.dutyRosterAssignments.startsAt,
      endsAt: schema.dutyRosterAssignments.endsAt,
      validFrom: schema.dutyRosterAssignments.validFrom,
      validUntil: schema.dutyRosterAssignments.validUntil,
      timezone: schema.unitDutySchedules.timezone,
    }).from(schema.dutyRosterAssignments)
      .innerJoin(schema.unitDutySchedules, eq(schema.unitDutySchedules.id, schema.dutyRosterAssignments.scheduleId))
      .where(and(eq(schema.dutyRosterAssignments.id, parsedAssignmentId), eq(schema.dutyRosterAssignments.scheduleId, parsedScheduleId), eq(schema.dutyRosterAssignments.tenantId, context.tenantId), eq(schema.dutyRosterAssignments.status, "active")))
      .limit(1);
    if (!assignment) return { ok: false, reason: "Corretor não está nesta escala." };
    const now = new Date();
    const window = getRelevantDutyWindow(assignment, now, 24 * 60);
    if (!window || window.startsAt < assignment.validFrom || (assignment.validUntil && window.startsAt >= assignment.validUntil)) return { ok: false, reason: "Não há ocorrência atual ou próxima para este corretor." };
    const occurrence = and(eq(schema.dutyPresenceConfirmations.tenantId, context.tenantId), eq(schema.dutyPresenceConfirmations.assignmentId, assignment.id), eq(schema.dutyPresenceConfirmations.dutyDate, window.dutyDate), eq(schema.dutyPresenceConfirmations.shiftStartsAt, window.startsAt), eq(schema.dutyPresenceConfirmations.shiftEndsAt, window.endsAt));
    const confirmationId = await db.transaction(async (tx) => {
      await tx.insert(schema.dutyPresenceConfirmations).values({ id: randomUUID(), tenantId: context.tenantId, scheduleId: parsedScheduleId, assignmentId: assignment.id, brokerId: assignment.brokerId, dutyDate: window.dutyDate, shiftStartsAt: window.startsAt, shiftEndsAt: window.endsAt, status: "pending", notificationStatus: "pending", createdAt: now, updatedAt: now }).onConflictDoNothing();
      const changed = await tx.update(schema.dutyPresenceConfirmations).set({ status: absent ? "absent" : "pending", confirmedAt: null, confirmedBy: null, updatedAt: now }).where(and(occurrence, absent ? ne(schema.dutyPresenceConfirmations.status, "absent") : eq(schema.dutyPresenceConfirmations.status, "absent"))).returning({ id: schema.dutyPresenceConfirmations.id });
      if (!changed.length) throw new Error(absent ? "Falta já registrada." : "Não há falta para desfazer.");
      await tx.insert(schema.auditLogs).values({ id: randomUUID(), userId: context.userId, entidade: "duty_presence_confirmation", entidadeId: changed[0].id, acao: absent ? "duty_presence.absence_marked" : "duty_presence.absence_undone", createdAt: now });
      return changed[0].id;
    });
    // The broker always learns about it (2026-10-12): an absence, or that it was undone.
    const when = new Intl.DateTimeFormat("pt-BR", { timeZone: assignment.timezone, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(window.startsAt);
    void publishNotification({
      capability: "duty_absence",
      tenantId: context.tenantId,
      recipientUserId: assignment.brokerId,
      type: absent ? "duty_absence_marked" : "duty_absence_undone",
      title: absent ? `Falta registrada no plantão ${schedule.name}` : `Falta desfeita no plantão ${schedule.name}`,
      message: absent
        ? `A gestão marcou falta no plantão de ${when}. Enquanto isso, você não recebe leads deste plantão. Se foi engano, fale com a gestão.`
        : schedule.attendanceMode === "presencial"
          ? `A gestão desfez a falta no plantão de ${when}. Plantão presencial: tire a foto do local no app e espere o diretor liberar.`
          : `A gestão desfez a falta no plantão de ${when}. Confirme sua presença para voltar a receber leads.`,
      pushTitle: absent ? "Falta no plantão" : "Falta desfeita",
      pushBody: absent ? `${schedule.name}, ${when}: falta registrada pela gestão.` : `${schedule.name}, ${when}: a falta foi desfeita.`,
      url: "/plantoes/agora",
      tag: `duty-absence-${confirmationId}`,
      // Duplicates are already stopped by the conditional update above; the time keeps a later
      // mark → undo → mark cycle notifying again (a key without it would swallow the repeat).
      idempotencyKey: `duty-absence:${confirmationId}:${absent ? "marked" : "undone"}:${now.getTime()}`,
    }).catch(() => false);
    if (!absent) await wakeLeadsAwaitingEligibleBroker(context.tenantId).catch(() => 0);
    revalidateDutyWorkspace();
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "Não foi possível atualizar a falta." };
  }
}

const attendanceOverrideSchema = z.object({
  scheduleId: z.string().uuid(),
  assignmentId: z.string().uuid(),
  /** "online": this broker confirms with one tap inside a presencial plantão. null: follows the plantão. */
  mode: z.enum(["online"]).nullable(),
}).strict();

/**
 * The director marks one broker of a presencial plantão as online (20/10):
 * he confirms with one tap, no photo and no release; the others stay
 * presencial. Works on weekly and published rows alike. A confirmation
 * already open for the occurrence keeps working under the new mode, since
 * every presence reader resolves the mode from the assignment.
 */
export async function setDutyAssignmentAttendanceModeAction(input: unknown): Promise<{ ok: true } | { ok: false; reason: string }> {
  try {
    const parsed = attendanceOverrideSchema.safeParse(input);
    if (!parsed.success) return { ok: false, reason: "Dados inválidos para o modo do corretor." };
    const { scheduleId, assignmentId, mode } = parsed.data;
    const { context, db, schedule } = await findScheduleForMutation(scheduleId);
    const problem = dutyAttendanceOverrideProblem({ role: context.role, scheduleMode: schedule.attendanceMode, mode });
    if (problem) return { ok: false, reason: problem };
    const now = new Date();
    const changed = await db.transaction(async (tx) => {
      const rows = await tx.update(schema.dutyRosterAssignments)
        .set({ attendanceMode: mode, updatedBy: context.userId, updatedAt: now })
        .where(and(
          eq(schema.dutyRosterAssignments.id, assignmentId),
          eq(schema.dutyRosterAssignments.tenantId, context.tenantId),
          eq(schema.dutyRosterAssignments.scheduleId, scheduleId),
          eq(schema.dutyRosterAssignments.status, "active"),
        ))
        .returning({ id: schema.dutyRosterAssignments.id });
      if (!rows.length) return false;
      await tx.insert(schema.auditLogs).values({
        id: randomUUID(), userId: context.userId, entidade: "duty_roster_assignment", entidadeId: assignmentId,
        acao: mode === "online" ? "duty_roster.attendance_online" : "duty_roster.attendance_follows_schedule", createdAt: now,
      });
      return true;
    });
    if (!changed) return { ok: false, reason: "Escalação não encontrada." };
    // Online without the presence check is eligible right away: leads waiting get their turn.
    if (mode === "online") await wakeLeadsAwaitingEligibleBroker(context.tenantId).catch(() => 0);
    revalidateDutyWorkspace();
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "Não foi possível mudar o modo do corretor." };
  }
}

/**
 * Pause/resume one escalado's live "próximo lead" countdown — stops
 * automatic distribution from offering them anything while paused, without
 * pulling them off the roster (they stay visible, badge shows "Pausado").
 * Scoped to this one plantão: pausing here does not touch any other
 * schedule the same broker may be escalado on.
 */
export async function toggleDutyRosterPauseAction(scheduleId: string, assignmentId: string, paused: boolean): Promise<{ success: true } | { success: false; error: string }> {
  try {
    const { context, db } = await findScheduleForMutation(scheduleId);
    const now = new Date();
    // A pause for skips (29/10) stops the weekly and the published row of the day together, with
    // the same time: resuming one row resumes its siblings of that same pause.
    const [target] = paused ? [] : await db.select({ brokerId: schema.dutyRosterAssignments.brokerId, pausedAt: schema.dutyRosterAssignments.pausedAt })
      .from(schema.dutyRosterAssignments)
      .where(and(eq(schema.dutyRosterAssignments.id, assignmentId), eq(schema.dutyRosterAssignments.tenantId, context.tenantId), eq(schema.dutyRosterAssignments.scheduleId, scheduleId)))
      .limit(1);
    const updated = await db.update(schema.dutyRosterAssignments)
      .set({ pausedAt: paused ? now : null, pausedBy: paused ? context.userId : null, updatedBy: context.userId, updatedAt: now })
      .where(and(
        target?.pausedAt
          ? or(eq(schema.dutyRosterAssignments.id, assignmentId), and(eq(schema.dutyRosterAssignments.brokerId, target.brokerId), eq(schema.dutyRosterAssignments.pausedAt, target.pausedAt)))
          : eq(schema.dutyRosterAssignments.id, assignmentId),
        eq(schema.dutyRosterAssignments.tenantId, context.tenantId),
        eq(schema.dutyRosterAssignments.scheduleId, scheduleId),
        eq(schema.dutyRosterAssignments.status, "active"),
      ))
      .returning({ id: schema.dutyRosterAssignments.id });
    if (!updated.length) return { success: false, error: "Escalação não encontrada." };
    await db.insert(schema.auditLogs).values({
      id: randomUUID(), userId: context.userId, entidade: "duty_roster_assignment", entidadeId: assignmentId,
      acao: paused ? "duty_roster.paused" : "duty_roster.resumed",
    });
    // Resuming frees this broker right now: leads already waiting must not
    // keep the retry time computed while they were paused.
    if (!paused) await wakeLeadsAwaitingEligibleBroker(context.tenantId).catch(() => 0);
    return { success: true };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Não foi possível atualizar a pausa." };
  }
}

const unitPhotoDefaultSchema = z.object({
  branchId: z.string().uuid(),
  value: z.enum(["default", "always", "never"]),
}).strict();

/**
 * Padrão de foto da unidade (25/11): "Padrão da modalidade", "Sempre exigir foto" ou "Nunca exigir foto".
 * Mesma permissão de criar/editar plantão: Diretor em qualquer unidade do tenant, Gestor só na dele.
 * Plantão com escolha fixa continua vencendo; o resto passa a seguir a unidade na hora.
 */
export async function setUnitPresencePhotoDefaultAction(input: unknown): Promise<{ ok: true } | { ok: false; reason: string }> {
  try {
    const parsed = unitPhotoDefaultSchema.safeParse(input);
    if (!parsed.success) return { ok: false, reason: "Dados inválidos para a foto da unidade." };
    const { context, db } = await assertBatchDutyAccess();
    const { branchId, value } = parsed.data;
    if (context.role === "manager" && !isContextUnit(context, branchId)) return { ok: false, reason: "Você só pode mudar a sua unidade." };
    const [branch] = await db.select({ id: schema.branches.id }).from(schema.branches)
      .where(and(eq(schema.branches.id, branchId), eq(schema.branches.tenantId, context.tenantId))).limit(1);
    if (!branch) return { ok: false, reason: "Unidade não encontrada." };
    await saveUnitPhotoDefault({ tenantId: context.tenantId, branchId, value: parseUnitPresencePhotoDefault(value) });
    await db.insert(schema.auditLogs).values({
      id: randomUUID(), userId: context.userId, entidade: "branch", entidadeId: branchId, acao: `duty_presence_photo_unit:${value}`,
    });
    // "Nunca exigir foto" libera o online de um toque: quem esperava recebe a vez.
    if (value === "never") await wakeLeadsAwaitingEligibleBroker(context.tenantId).catch(() => 0);
    revalidateDutyWorkspace();
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "Não foi possível salvar a foto da unidade." };
  }
}

/**
 * Horário de corte dos leads de um plantão (25/11): a janela começa nesse horário do dia útil anterior.
 * Padrão 19:00; vale para a página do plantão (janela, "Ontem" e "Sexta") e para a atribuição à mão.
 * A distribuição automática não filtra por esta janela. Diretor ou gestor da unidade.
 */
export async function saveDutyLeadsCutAction(scheduleId: string, rawCutAt: string): Promise<{ ok: true; cutAt: string } | { ok: false; reason: string }> {
  try {
    const parsedScheduleId = z.string().uuid().safeParse(scheduleId);
    if (!parsedScheduleId.success) return { ok: false, reason: "Plantão inválido." };
    const parsedCut = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).safeParse(rawCutAt);
    if (!parsedCut.success) return { ok: false, reason: "Informe um horário entre 00:00 e 23:59." };
    const { context, db, schedule } = await findScheduleForMutation(parsedScheduleId.data);
    await setSystemSetting(dutyLeadsCutSettingKey(schedule.id), parsedCut.data);
    await db.insert(schema.auditLogs).values({
      id: randomUUID(),
      userId: context.userId,
      entidade: "unit_duty_schedule",
      entidadeId: schedule.id,
      acao: "duty_schedule.leads_cut_updated",
      metadata: { tenantId: context.tenantId, cutAt: parsedCut.data },
      createdAt: new Date(),
    });
    return { ok: true, cutAt: parsedCut.data };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "Não foi possível salvar o horário agora." };
  }
}
