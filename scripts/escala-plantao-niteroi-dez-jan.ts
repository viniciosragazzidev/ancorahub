/**
 * Plantão Niterói, escala de 10/12/2026 a 08/01/2027 (pedido do Vinicios, 10/12/2026, tabela "Plantão Loja").
 *
 * A escala muda por data, então segue o formato de outubro (scripts/create-plantao-niteroi.ts):
 * 1. Os plantões semanais de Niterói (repetem toda semana) terminam no fim de 10/12. Hoje o turno
 *    15:00–18:00 de quinta recebe o Luiz Marques, como na tabela.
 * 2. De 11/12 em diante, um plantão de um dia por data e turno (09:00–12:00, 12:00–15:00, 15:00–18:00),
 *    copiando modo, prioridade e limite de leads do plantão semanal mais recente. "Oportunidade" vira
 *    plantão sem corretor.
 * 3. Cada plantão novo fica ligado à fila "Alessandra Leads", como os de antes.
 *
 * Simulação (lê com a URL só de leitura):  npx tsx scripts/escala-plantao-niteroi-dez-jan.ts --env <arquivo>
 * Gravar (URL de escrita):                 npx tsx scripts/escala-plantao-niteroi-dez-jan.ts --env <arquivo> --apply
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { and, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import * as schema from "../src/shared/db/schema";
import { dayOfWeekOf, occurrenceValidity, shiftEnd } from "../src/features/lead-distribution/monthly-duty-plan";

const apply = process.argv.includes("--apply");
const envFile = process.argv[process.argv.indexOf("--env") + 1];
const TENANT_ID = "d47a4d41-4e45-450d-a0b8-a9e1be286903";
const QUEUE_ID = "3a8f6f3e-af4e-4b1d-8994-6fd93a6c3733"; // Alessandra Leads
const ACTOR_EMAIL = "crm@ancorasaude.com.br";
const TYPE_NAME = "Plantão Niterói";
const TZ = "America/Sao_Paulo";
const TODAY = "2026-12-10";
const SHIFTS = [
  { startsAt: "09:00", endsAt: "12:00" },
  { startsAt: "12:00", endsAt: "15:00" },
  { startsAt: "15:00", endsAt: "18:00" },
] as const;

/** Código da tabela -> nome na tabela (o CRM é achado pelo código no nome). */
const SHEET_NAMES: Record<string, string> = {
  "9805": "Bruna Soares", "10765": "Virgínia Monteiro", "12374": "Kelly Santana", "12552": "Hamilton Souza",
  "12031": "Luiz Marques", "4130": "Suzana Lipe", "12296": "Ariane Valentim", "890": "Marco Aurélio",
};

/** A tabela, de 11/12 em diante: manhã, meio-dia, tarde. null = Oportunidade (sem corretor). */
const SHEET: Array<[string, string | null, string | null, string | null]> = [
  ["2026-12-11", "4130", "12031", null],
  ["2026-12-14", "4130", "12296", null],
  ["2026-12-15", "4130", null, null],
  ["2026-12-16", "12374", "890", null],
  ["2026-12-17", "12296", "12031", null],
  ["2026-12-18", "10765", "10765", null],
  ["2026-12-21", "4130", "12296", null],
  ["2026-12-22", null, "12031", null],
  ["2026-12-28", "890", "890", "890"],
  ["2026-12-29", "4130", "12296", null],
  ["2027-01-04", "9805", "9805", "9805"],
  ["2027-01-05", "890", "890", "10765"],
  ["2027-01-06", "9805", "9805", "9805"],
  ["2027-01-07", "890", "890", "890"],
  ["2027-01-08", "890", "890", "890"],
];
/** Hoje, o turno que ainda não acabou e está vazio no plantão semanal. */
const TODAY_FILL = { startsAt: "15:00", endsAt: "18:00", code: "12031" };

const short = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;

function databaseUrl() {
  if (!envFile || envFile.startsWith("--")) throw new Error("Informe --env <arquivo>.");
  const text = readFileSync(envFile, "utf8");
  const key = apply ? "PROD_WRITE_DATABASE_URL" : "PROD_READONLY_DATABASE_URL";
  const url = text.match(new RegExp(`^${key}="?([^"\\r\\n]+)"?`, "m"))?.[1];
  if (!url) throw new Error(`${key} não está em ${envFile}.`);
  return url;
}

async function main() {
  const client = postgres(databaseUrl(), { prepare: false, max: 1, connect_timeout: 15 });
  const db = drizzle(client, { schema });
  try {
    const now = new Date();
    const endOfToday = occurrenceValidity(TODAY, TZ).validUntil;

    const [actor] = await db.select({ id: schema.user.id, name: schema.user.name }).from(schema.tenantMemberships)
      .innerJoin(schema.user, eq(schema.user.id, schema.tenantMemberships.userId))
      .where(and(eq(schema.tenantMemberships.tenantId, TENANT_ID), eq(schema.tenantMemberships.role, "director"), eq(schema.tenantMemberships.status, "active"), eq(schema.user.email, ACTOR_EMAIL)))
      .limit(1);
    if (!actor) throw new Error(`Nenhum Diretor ativo com o e-mail ${ACTOR_EMAIL}.`);
    const [type] = await db.select({ id: schema.dutyScheduleTypes.id }).from(schema.dutyScheduleTypes)
      .where(and(eq(schema.dutyScheduleTypes.tenantId, TENANT_ID), sql`lower(${schema.dutyScheduleTypes.name}) = lower(${TYPE_NAME})`)).limit(1);
    if (!type) throw new Error(`O tipo "${TYPE_NAME}" não existe.`);
    const [queue] = await db.select({ id: schema.leadQueues.id, name: schema.leadQueues.name, status: schema.leadQueues.status, ids: schema.leadQueues.exclusiveDutyScheduleIds, single: schema.leadQueues.exclusiveDutyScheduleId })
      .from(schema.leadQueues).where(and(eq(schema.leadQueues.id, QUEUE_ID), eq(schema.leadQueues.tenantId, TENANT_ID))).limit(1);
    if (!queue || queue.status !== "active") throw new Error("A fila Alessandra Leads não está ativa.");

    // ---------- corretores, pelo código no nome
    const brokers = await db.select({ id: schema.user.id, name: schema.user.name, branchId: schema.tenantMemberships.branchId })
      .from(schema.tenantMemberships).innerJoin(schema.user, eq(schema.user.id, schema.tenantMemberships.userId))
      .where(and(eq(schema.tenantMemberships.tenantId, TENANT_ID), eq(schema.tenantMemberships.role, "broker"), eq(schema.tenantMemberships.status, "active")));
    const brokerByCode = new Map<string, (typeof brokers)[number]>();
    for (const code of Object.keys(SHEET_NAMES)) {
      const found = brokers.filter((broker) => new RegExp(`(^|\\D)0*${code}(\\D|$)`).test(broker.name));
      if (found.length !== 1) throw new Error(`Código ${code} (${SHEET_NAMES[code]}): ${found.length ? `mais de um (${found.map((b) => b.name).join(" | ")})` : "não encontrado"}.`);
      if (!found[0].branchId) throw new Error(`${found[0].name} não tem unidade.`);
      brokerByCode.set(code, found[0]);
    }

    // ---------- plantões semanais de Niterói que seguem depois de hoje
    const weekly = await db.select().from(schema.unitDutySchedules).where(and(
      eq(schema.unitDutySchedules.tenantId, TENANT_ID),
      eq(schema.unitDutySchedules.typeId, type.id),
      eq(schema.unitDutySchedules.status, "active"),
      or(isNull(schema.unitDutySchedules.validUntil), gt(schema.unitDutySchedules.validUntil, endOfToday)),
    ));
    if (!weekly.length) throw new Error("Nenhum plantão semanal de Niterói em vigor.");
    const template = [...weekly].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
    const todayDow = dayOfWeekOf(TODAY);
    const todayTarget = weekly.find((row) => row.dayOfWeek === todayDow && row.startsAt === TODAY_FILL.startsAt && row.endsAt === TODAY_FILL.endsAt);
    if (!todayTarget) throw new Error("Não achei o plantão semanal de hoje, 15:00–18:00.");
    const todayBroker = brokerByCode.get(TODAY_FILL.code)!;
    const todayRoster = await db.select({ brokerId: schema.dutyRosterAssignments.brokerId }).from(schema.dutyRosterAssignments)
      .where(and(eq(schema.dutyRosterAssignments.scheduleId, todayTarget.id), eq(schema.dutyRosterAssignments.status, "active"), isNull(schema.dutyRosterAssignments.dutyDate)));
    const todayAlready = todayRoster.some((row) => row.brokerId === todayBroker.id);
    const todayEnded = shiftEnd({ ...TODAY_FILL, timezone: TZ }, TODAY).getTime() <= now.getTime();

    // ---------- plantões de um dia
    type Slot = { date: string; startsAt: string; endsAt: string; code: string | null; id: string; name: string };
    const slots: Slot[] = SHEET.flatMap(([date, ...codes]) => SHIFTS.map((shift, index) => ({
      date, ...shift, code: codes[index], id: randomUUID(), name: `${TYPE_NAME} ${short(date)} · ${shift.startsAt}–${shift.endsAt}`,
    })));
    const clash = await db.select({ id: schema.unitDutySchedules.id, name: schema.unitDutySchedules.name }).from(schema.unitDutySchedules)
      .where(and(eq(schema.unitDutySchedules.tenantId, TENANT_ID), eq(schema.unitDutySchedules.status, "active"), inArray(schema.unitDutySchedules.name, slots.map((slot) => slot.name))));
    if (clash.length) throw new Error(`Já existem plantões com esses nomes: ${clash.map((row) => row.name).join(", ")}. Nada foi feito.`);

    console.log(`Diretor: ${actor.name}. Fila: ${queue.name}. Modelo: plantão de ${template.attendanceMode}, prioridade ${template.priority}, até ${template.maxLeadsPerBroker ?? "sem limite de"} leads por corretor.`);
    console.log(`Corretores: ${[...brokerByCode].map(([code, broker]) => `${code} ${SHEET_NAMES[code]} → ${broker.name}`).join("; ")}`);
    console.log(`\n1. Plantões semanais encerrados no fim de ${short(TODAY)}: ${weekly.length}`);
    for (const row of [...weekly].sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.startsAt.localeCompare(b.startsAt))) console.log(`   dia ${row.dayOfWeek} ${row.startsAt}–${row.endsAt} (${row.id.slice(0, 8)})`);
    console.log(`   Hoje ${TODAY_FILL.startsAt}–${TODAY_FILL.endsAt}: ${todayEnded ? "já acabou, nada a fazer" : todayAlready ? `${todayBroker.name} já está` : `entra ${todayBroker.name}`}.`);
    console.log(`\n2. Plantões de um dia a criar: ${slots.length} (${slots.filter((slot) => !slot.code).length} Oportunidade, sem corretor)`);
    for (const [date] of SHEET) {
      const day = slots.filter((slot) => slot.date === date);
      console.log(`   ${short(date)}: ${day.map((slot) => `${slot.startsAt} ${slot.code ? brokerByCode.get(slot.code)!.name : "vazio"}`).join(" | ")}`);
    }
    if (!apply) { console.log("\nSimulação: nada foi gravado. Rode com --apply para gravar."); return; }

    const result = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${TENANT_ID}), hashtext('duty-plan'))`);
      const stamp = new Date();
      const weeklyIds = weekly.map((row) => row.id);

      // 1. Semanais terminam hoje (o plantão e as linhas de escala dele).
      await tx.update(schema.unitDutySchedules).set({ validUntil: endOfToday, updatedAt: stamp })
        .where(and(eq(schema.unitDutySchedules.tenantId, TENANT_ID), inArray(schema.unitDutySchedules.id, weeklyIds)));
      await tx.update(schema.dutyRosterAssignments).set({ validUntil: endOfToday, updatedBy: actor.id, updatedAt: stamp })
        .where(and(eq(schema.dutyRosterAssignments.tenantId, TENANT_ID), inArray(schema.dutyRosterAssignments.scheduleId, weeklyIds), eq(schema.dutyRosterAssignments.status, "active"), isNull(schema.dutyRosterAssignments.dutyDate),
          or(isNull(schema.dutyRosterAssignments.validUntil), gt(schema.dutyRosterAssignments.validUntil, endOfToday))));
      await tx.insert(schema.auditLogs).values(weeklyIds.map((id) => ({ id: randomUUID(), userId: actor.id, entidade: "unit_duty_schedule", entidadeId: id, acao: "duty_schedule.ended_by_import" })));
      if (!todayEnded && !todayAlready) {
        await tx.insert(schema.dutyRosterAssignments).values({
          id: randomUUID(), tenantId: TENANT_ID, branchId: todayBroker.branchId!, scheduleId: todayTarget.id, brokerId: todayBroker.id,
          dayOfWeek: todayDow, startsAt: TODAY_FILL.startsAt, endsAt: TODAY_FILL.endsAt, validFrom: stamp, validUntil: endOfToday,
          status: "active", createdBy: actor.id, updatedBy: actor.id, createdAt: stamp, updatedAt: stamp,
        });
      }

      // 2. Plantões de um dia, com o corretor da tabela.
      await tx.insert(schema.unitDutySchedules).values(slots.map((slot) => ({
        id: slot.id, tenantId: TENANT_ID, branchId: null, queueId: null, name: slot.name, typeId: type.id,
        dayOfWeek: dayOfWeekOf(slot.date), startsAt: slot.startsAt, endsAt: slot.endsAt, priority: template.priority,
        minimumBrokers: 1, maximumBrokers: null, maxLeadsPerBroker: template.maxLeadsPerBroker, shiftSplitAt: null,
        attendanceMode: template.attendanceMode, status: "active", timezone: TZ, ...occurrenceValidity(slot.date, TZ),
        webhookCredentialId: template.webhookCredentialId, createdBy: actor.id, createdAt: stamp, updatedAt: stamp,
      })));
      const staffed = slots.filter((slot) => slot.code);
      await tx.insert(schema.dutyRosterAssignments).values(staffed.map((slot) => {
        const broker = brokerByCode.get(slot.code!)!;
        return {
          id: randomUUID(), tenantId: TENANT_ID, branchId: broker.branchId!, scheduleId: slot.id, brokerId: broker.id,
          dayOfWeek: dayOfWeekOf(slot.date), startsAt: slot.startsAt, endsAt: slot.endsAt, ...occurrenceValidity(slot.date, TZ),
          status: "active", createdBy: actor.id, updatedBy: actor.id, createdAt: stamp, updatedAt: stamp,
        };
      }));
      await tx.insert(schema.auditLogs).values(slots.map((slot) => ({ id: randomUUID(), userId: actor.id, entidade: "unit_duty_schedule", entidadeId: slot.id, acao: "duty_schedule.created_by_import" })));

      // 3. A fila recebe desses plantões, como dos anteriores.
      const current = [...new Set([...(queue.ids ?? []), ...(queue.single ? [queue.single] : [])])];
      const next = [...new Set([...current, ...slots.map((slot) => slot.id)])];
      await tx.update(schema.leadQueues).set({ exclusiveDutyScheduleIds: next, exclusiveDutyScheduleId: next[0] ?? null, updatedAt: stamp })
        .where(and(eq(schema.leadQueues.id, QUEUE_ID), eq(schema.leadQueues.tenantId, TENANT_ID)));
      await tx.insert(schema.auditLogs).values({ id: randomUUID(), userId: actor.id, entidade: "lead_queue", entidadeId: QUEUE_ID, acao: "queue.duty_schedule_linked" });
      return { ended: weeklyIds.length, created: slots.length, staffed: staffed.length };
    });
    console.log(`\nAplicado: ${result.ended} semanais encerrados hoje, ${result.created} plantões de um dia criados, ${result.staffed} com corretor.`);
  } finally {
    await client.end({ timeout: 5 });
  }
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});

export {};
