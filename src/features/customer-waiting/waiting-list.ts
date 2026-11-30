import "server-only";

/**
 * Lista e contador "Esperando resposta" (27/11/2026): quem tem cliente esperando uma pessoa da equipe, no escopo de
 * /leads (`buildLeadScopeWhere`: diretor a empresa, gestor a unidade, supervisor a equipe, corretor só os dele).
 * Quem está esperando vem de `loadCustomerWaitingLeads` (a mesma regra do vigia); os tempos, da configuração da empresa.
 */
import { and, count, inArray, isNull, type SQL } from "drizzle-orm";

import { selectLeadRadarRows } from "@/features/leads/cooling-radar-query";
import { buildLeadScopeWhere } from "@/features/leads/lead-authorization";
import { getSystemSetting } from "@/features/system-settings/queries";
import type { TenantContext } from "@/shared/auth/types";
import { getDatabase, schema } from "@/shared/db";

import { loadCustomerWaitingLeads, type CustomerWaitingLead } from "./queries";
import { parseResponseGuardSettings, responseGuardSettingKey, type ResponseGuardSettings } from "./response-guard-settings";
import { brokerOwnsWaiting, shortQuote, sortWaitingRows, waitingPolicyFromSettings, type WaitingSummary } from "./waiting-list-rules";

/** Duas semanas de mensagens: cobre o caso de dias sem resposta sem varrer o histórico inteiro. */
export const WAITING_LOOKBACK_DAYS = 14;
/** Teto da visão: os que esperam há mais tempo vêm primeiro. */
export const WAITING_LIST_LIMIT = 200;
/** O menu pede o número a cada minuto por pessoa: a leitura da empresa fica guardada por 60 s. */
const CACHE_MS = 60_000;

const cache = new Map<string, { at: number; leads: CustomerWaitingLead[] }>();

export async function getResponseGuardSettings(tenantId: string): Promise<ResponseGuardSettings> {
  try {
    return parseResponseGuardSettings(await getSystemSetting(responseGuardSettingKey(tenantId)));
  } catch {
    return parseResponseGuardSettings(null);
  }
}

async function loadTenantWaiting(tenantId: string, settings: ResponseGuardSettings, now: Date) {
  const key = `${tenantId}:${settings.brokerMinutes}:${settings.teamMinutes}:${settings.directorMinutes}`;
  const hit = cache.get(key);
  if (hit && now.getTime() - hit.at < CACHE_MS) return hit.leads;
  const leads = await loadCustomerWaitingLeads({ tenantId, now, lookbackDays: WAITING_LOOKBACK_DAYS, policy: waitingPolicyFromSettings(settings) });
  cache.set(key, { at: now.getTime(), leads });
  return leads;
}

/** Só para testes: esquece as leituras guardadas. */
export function clearWaitingCache() {
  cache.clear();
}

function summaryOf(lead: CustomerWaitingLead): WaitingSummary {
  return {
    waitingMinutes: lead.assessment.waitingBusinessMinutes,
    unansweredCount: lead.assessment.unansweredCount,
    customerQuote: shortQuote(lead.assessment.customerQuote),
    clockStartedAt: lead.assessment.clockStartedAt,
    lastCustomerMessageAt: lead.assessment.lastCustomerMessageAt,
    urgent: lead.assessment.urgent,
  };
}

export type WaitingOptions = {
  requestedBranchId?: string | null;
  /** Os outros filtros da tela (busca, fila, corretor...), já montados pela página. */
  extra?: SQL | null;
  now?: Date;
};

function scopedWhere(context: TenantContext, ids: string[], options: WaitingOptions) {
  return and(
    buildLeadScopeWhere(context, { requestedBranchId: options.requestedBranchId }),
    isNull(schema.leads.deletedAt),
    isNull(schema.leads.archivedAt),
    inArray(schema.leads.id, ids),
    ...(options.extra ? [options.extra] : []),
  )!;
}

export type WaitingLeadRow = Awaited<ReturnType<typeof selectLeadRadarRows>>[number] & { waiting: WaitingSummary };

/** A visão: leads do escopo com cliente esperando, de quem espera há mais tempo para quem espera há menos. */
export async function listWaitingLeads(context: TenantContext, options: WaitingOptions = {}): Promise<{ rows: WaitingLeadRow[]; settings: ResponseGuardSettings }> {
  const now = options.now ?? new Date();
  const settings = await getResponseGuardSettings(context.tenantId);
  const waiting = (await loadTenantWaiting(context.tenantId, settings, now))
    .filter((lead) => brokerOwnsWaiting(context.role, context.userId, lead.brokerId));
  if (!waiting.length) return { rows: [], settings };
  const byId = new Map(waiting.map((lead) => [lead.leadId, lead]));
  const leads = await selectLeadRadarRows().where(scopedWhere(context, [...byId.keys()], options));
  const rows = leads.flatMap((lead) => {
    const found = byId.get(lead.id);
    return found ? [{ ...lead, waiting: summaryOf(found) }] : [];
  });
  return { rows: sortWaitingRows(rows).slice(0, WAITING_LIST_LIMIT), settings };
}

/** O número do menu e do Ctrl+K: mesmo escopo da visão, sem os filtros da tela. */
export async function countWaitingLeads(context: TenantContext, now = new Date()): Promise<number> {
  const settings = await getResponseGuardSettings(context.tenantId);
  const waiting = (await loadTenantWaiting(context.tenantId, settings, now))
    .filter((lead) => brokerOwnsWaiting(context.role, context.userId, lead.brokerId));
  if (!waiting.length) return 0;
  const [row] = await getDatabase()
    .select({ value: count() })
    .from(schema.leads)
    .where(scopedWhere(context, waiting.map((lead) => lead.leadId), {}));
  return Number(row?.value ?? 0);
}
