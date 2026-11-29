import "server-only";

import { eq } from "drizzle-orm";

import { getDatabase, schema } from "@/shared/db";
import { withJobLease } from "@/shared/db/job-lease";
import { getSystemSetting } from "@/features/system-settings/queries";

import { runResponseGuardForTenant } from "./guard";
import { parseResponseGuardSettings, responseGuardSettingKey } from "./response-guard-settings";

/** Registro antigo do modo observação (F1, 04/11). Não é mais gravado; fica para ler o histórico. */
export const CUSTOMER_WAITING_OBSERVED_ACTION = "lead.customer_waiting.observed";

export type CustomerWaitingSweepResult = {
  tenants: number;
  waiting: number;
  fired: number;
  redistributed: number;
  afterHoursReplies: number;
  queueNoBroker: number;
  failedTenants: number;
  skipped?: "lease";
};

/**
 * Vigia "Ninguém fica sem resposta" (27/11/2026), a cada 5 min. Para cada empresa com `response_guard_<tenantId>`
 * ligado (ausente = ligado), percorre os clientes esperando uma pessoa e dispara a escada (corretor, equipe,
 * direção, redistribuição), a resposta da IA fora do horário e o aviso de lead sem corretor na fila.
 * A chave antiga `feature_customer_waiting_guard_<tenantId>` não manda mais aqui.
 */
export async function runCustomerWaitingSweep(now = new Date()): Promise<CustomerWaitingSweepResult> {
  const leased = await withJobLease("customer-waiting", 4 * 60_000, () => guardAllTenants(now));
  return leased.acquired
    ? leased.value
    : { tenants: 0, waiting: 0, fired: 0, redistributed: 0, afterHoursReplies: 0, queueNoBroker: 0, failedTenants: 0, skipped: "lease" };
}

async function guardAllTenants(now: Date): Promise<CustomerWaitingSweepResult> {
  const db = getDatabase();
  const tenants = await db.select({ id: schema.tenants.id }).from(schema.tenants).where(eq(schema.tenants.status, "active"));
  const result: CustomerWaitingSweepResult = { tenants: 0, waiting: 0, fired: 0, redistributed: 0, afterHoursReplies: 0, queueNoBroker: 0, failedTenants: 0 };

  for (const tenant of tenants) {
    const settings = parseResponseGuardSettings(await getSystemSetting(responseGuardSettingKey(tenant.id)).catch(() => null));
    if (!settings.enabled) continue;
    result.tenants += 1;
    try {
      const tenantResult = await runResponseGuardForTenant(tenant.id, settings, now);
      result.waiting += tenantResult.waiting;
      result.fired += tenantResult.fired;
      result.redistributed += tenantResult.redistributed;
      result.afterHoursReplies += tenantResult.afterHoursReplies;
      result.queueNoBroker += tenantResult.queueNoBroker;
    } catch (error) {
      // Uma empresa com erro não para as outras.
      result.failedTenants += 1;
      console.error("[customer-waiting] tenant_failed", { tenantId: tenant.id, error: error instanceof Error ? error.message.slice(0, 160) : "unknown" });
    }
  }
  return result;
}

/** O vigia novo está ligado nesta empresa? (usado para não duplicar o "Cliente voltou a chamar"). */
export async function isResponseGuardEnabled(tenantId: string) {
  return parseResponseGuardSettings(await getSystemSetting(responseGuardSettingKey(tenantId)).catch(() => null)).enabled;
}
