/**
 * Unidades extras do gestor (03/12/2026): além da unidade do vínculo, o diretor pode dar outras unidades a um gestor.
 * Fica em system_settings (a tabela tenant_manager_branches não existe em produção), valor = lista JSON de ids.
 */
export function managerUnitsSettingKey(tenantId: string, userId: string) {
  return `manager_units:${tenantId}:${userId}`;
}

export function parseManagerUnits(value: string | null | undefined): string[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? [...new Set(parsed.filter((id): id is string => typeof id === "string" && id.length > 0))] : [];
  } catch {
    return [];
  }
}
