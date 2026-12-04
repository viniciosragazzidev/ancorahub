import "server-only";

import { getSystemSettings, setSystemSetting } from "@/features/system-settings/queries";

/**
 * "Auto aprovar" por plantão (04/12/2026, pedido do diretor): ligado por padrão. O corretor que confirma a presença
 * já fica aprovado e liberado para receber leads, também no presencial com foto (a foto continua salva para consulta).
 * Desligado, a foto do presencial espera a aprovação, como antes.
 *
 * Sem migration, como o padrão de foto por unidade: uma linha de system_settings por plantão,
 * `duty_presence_auto_approve:<tenantId>:<scheduleId>` = "on" | "off". Sem linha = ligado.
 */
const PREFIX = "duty_presence_auto_approve:";

export function dutyAutoApproveSettingKey(tenantId: string, scheduleId: string) {
  return `${PREFIX}${tenantId}:${scheduleId}`;
}

/** Plantões com o Auto aprovar desligado (o resto está ligado). Nunca derruba a tela nem a confirmação. */
export async function loadDutyAutoApproveOff(tenantId: string): Promise<Set<string>> {
  const prefix = `${PREFIX}${tenantId}:`;
  const rows = await Promise.resolve().then(() => getSystemSettings()).catch(() => [] as { key: string; value: string }[]);
  return new Set(rows.filter((row) => row.key.startsWith(prefix) && row.value === "off").map((row) => row.key.slice(prefix.length)));
}

export async function isDutyAutoApprove(tenantId: string, scheduleId: string): Promise<boolean> {
  return !(await loadDutyAutoApproveOff(tenantId)).has(scheduleId);
}

export async function saveDutyAutoApprove(input: { tenantId: string; scheduleIds: readonly string[]; enabled: boolean }) {
  for (const scheduleId of new Set(input.scheduleIds)) {
    await setSystemSetting(dutyAutoApproveSettingKey(input.tenantId, scheduleId), input.enabled ? "on" : "off");
  }
}
