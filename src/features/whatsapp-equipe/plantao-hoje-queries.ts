import "server-only";

import { and, eq, gt, inArray, isNotNull, isNull, lte, or } from "drizzle-orm";

import { getPublishedDutyScheduleIds, getSaoPauloDateKey } from "@/features/lead-distribution/dated-duty-roster";
import type { TenantContext } from "@/shared/auth/types";
import { getDatabase, schema } from "@/shared/db";

import { plantonistasDeHoje, resumirWhatsAppDoPlantao, type ConexaoDoCorretor, type WhatsAppDoPlantao } from "./plantao-hoje";
import { numeroEmpresaDoAviso } from "./reconexao";
import { escopoCorretores } from "./queries";
import { classificarSituacao } from "./situacao";

function diaDaSemana(data: string) {
  const [ano, mes, dia] = data.split("-").map(Number);
  return new Date(Date.UTC(ano, mes - 1, dia)).getUTCDay();
}

/**
 * Corretores escalados hoje (todos os plantões do escopo, ou só `scheduleId`) e a situação do WhatsApp de cada um.
 * Null quando o papel não vê a equipe (mesmo recorte do WhatsApp da equipe: diretor, a empresa; gestor, a unidade).
 */
export async function getDutyWhatsAppToday(context: TenantContext, options: { scheduleId?: string | null } = {}, agora = new Date()): Promise<WhatsAppDoPlantao | null> {
  const escopo = escopoCorretores(context);
  if (escopo === null) return null;
  const hoje = getSaoPauloDateKey(agora);
  const db = getDatabase();

  const linhas = await db.select({
    id: schema.dutyRosterAssignments.id,
    scheduleId: schema.dutyRosterAssignments.scheduleId,
    scheduleName: schema.unitDutySchedules.name,
    scheduleTimezone: schema.unitDutySchedules.timezone,
    scheduleValidFrom: schema.unitDutySchedules.validFrom,
    scheduleValidUntil: schema.unitDutySchedules.validUntil,
    brokerId: schema.dutyRosterAssignments.brokerId,
    brokerName: schema.user.name,
    dayOfWeek: schema.dutyRosterAssignments.dayOfWeek,
    startsAt: schema.dutyRosterAssignments.startsAt,
    endsAt: schema.dutyRosterAssignments.endsAt,
    validFrom: schema.dutyRosterAssignments.validFrom,
    validUntil: schema.dutyRosterAssignments.validUntil,
    dutyDate: schema.dutyRosterAssignments.dutyDate,
    pausedAt: schema.dutyRosterAssignments.pausedAt,
    status: schema.dutyRosterAssignments.status,
  }).from(schema.dutyRosterAssignments)
    .innerJoin(schema.unitDutySchedules, and(
      eq(schema.unitDutySchedules.id, schema.dutyRosterAssignments.scheduleId),
      eq(schema.unitDutySchedules.tenantId, schema.dutyRosterAssignments.tenantId),
    ))
    .innerJoin(schema.user, eq(schema.user.id, schema.dutyRosterAssignments.brokerId))
    .innerJoin(schema.tenantMemberships, and(
      eq(schema.tenantMemberships.userId, schema.dutyRosterAssignments.brokerId),
      eq(schema.tenantMemberships.tenantId, schema.dutyRosterAssignments.tenantId),
    ))
    .where(and(
      eq(schema.dutyRosterAssignments.tenantId, context.tenantId),
      options.scheduleId ? eq(schema.dutyRosterAssignments.scheduleId, options.scheduleId) : undefined,
      eq(schema.dutyRosterAssignments.status, "active"),
      eq(schema.unitDutySchedules.status, "active"),
      lte(schema.unitDutySchedules.validFrom, agora),
      or(isNull(schema.unitDutySchedules.validUntil), gt(schema.unitDutySchedules.validUntil, agora)),
      eq(schema.tenantMemberships.role, "broker"),
      eq(schema.tenantMemberships.status, "active"),
      eq(schema.user.active, true),
      eq(schema.user.status, "active"),
      or(
        and(isNull(schema.dutyRosterAssignments.dutyDate), eq(schema.dutyRosterAssignments.dayOfWeek, diaDaSemana(hoje))),
        and(isNotNull(schema.dutyRosterAssignments.dutyDate), eq(schema.dutyRosterAssignments.dutyDate, hoje)),
      ),
      escopo,
    ));

  const plantonistas = plantonistasDeHoje(linhas, hoje, await getPublishedDutyScheduleIds(context.tenantId, hoje));
  const ids = plantonistas.map((plantonista) => plantonista.corretorId);
  const conexoes = new Map<string, ConexaoDoCorretor>();
  if (ids.length) {
    const rows = await db.select({
      userId: schema.whatsappConnections.userId,
      status: schema.whatsappConnections.status,
      connectedAt: schema.whatsappConnections.connectedAt,
      updatedAt: schema.whatsappConnections.updatedAt,
    }).from(schema.whatsappConnections)
      .where(and(eq(schema.whatsappConnections.tenantId, context.tenantId), inArray(schema.whatsappConnections.userId, ids)));
    // Mais de uma conexão (dado legado): vale a `ready`, senão a mais recente.
    for (const row of rows) {
      if (!row.userId) continue;
      const atual = conexoes.get(row.userId);
      const pronta = (status: string | null) => classificarSituacao({ status, connectedAt: null }) === "conectado";
      const maisNova = !atual || new Date(row.updatedAt ?? 0).getTime() > new Date(atual.updatedAt ?? 0).getTime();
      if (!atual || (pronta(row.status) && !pronta(atual.status)) || (pronta(row.status) === pronta(atual.status) && maisNova)) {
        conexoes.set(row.userId, { status: row.status, connectedAt: row.connectedAt, updatedAt: row.updatedAt });
      }
    }
  }
  return { ...resumirWhatsAppDoPlantao(hoje, plantonistas, conexoes), numeroEmpresa: await numeroEmpresaDoAviso(context.tenantId) };
}
