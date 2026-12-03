import "server-only";

import { getSystemSetting } from "@/features/system-settings/queries";

import { managerUnitsSettingKey, parseManagerUnits } from "./manager-units";

/** Unidades do gestor (03/12/2026): a do vínculo primeiro, depois as outras que o diretor deu. */
export async function getManagerUnitIds(tenantId: string, userId: string, branchId: string | null): Promise<string[]> {
  const setting = await getSystemSetting(managerUnitsSettingKey(tenantId, userId)).catch(() => null);
  const extra = parseManagerUnits(setting);
  return [...new Set([...(branchId ? [branchId] : []), ...extra])];
}
