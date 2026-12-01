import "server-only";

import type { TenantContext } from "@/shared/auth/types";

import { getExperienceMode } from "./experience-mode";

/**
 * Versão completa do supervisor (1/12/2026): o mesmo visual de gestão do diretor e do gestor, limitado à equipe.
 * A versão de hoje (app, modo Lite) continua; o supervisor alterna pelo botão (modo normal = versão completa).
 * A chave feature_supervisor_management_shell_enabled desligada esconde a versão completa (volta ao visual antigo).
 */
export async function isSupervisorManagementShell(context: TenantContext) {
  if (context.role !== "supervisor" || !context.supervisorTeamScope) return false;
  const { FEATURE_FLAGS, getFeatureFlag } = await import("@/features/system-settings/queries");
  if ((await getFeatureFlag(FEATURE_FLAGS.SUPERVISOR_MANAGEMENT_SHELL).catch(() => "true")) === "false") return false;
  return (await getExperienceMode(context)) === "NORMAL";
}

/**
 * As telas e ações próprias do supervisor (Minha equipe, listas, observações, transferência...) valem para ele? Papel
 * supervisor com o escopo da equipe, no Lite ou no visual de gestão. Substitui a antiga checagem "está no Lite".
 */
export async function isSupervisorWorkspace(context: TenantContext) {
  if (context.role !== "supervisor" || !context.supervisorTeamScope) return false;
  if (await isSupervisorManagementShell(context)) return true;
  return (await getLiteAudience(context)) === "supervisor";
}

/** The supervisor Lite exists for this user (role supervisor, team scope and the Lite flag on). */
export async function isSupervisorLiteAvailable(context: TenantContext) {
  if (context.role !== "supervisor" || !context.supervisorTeamScope) return false;
  const { FEATURE_FLAGS, getFeatureFlag } = await import("@/features/system-settings/queries");
  return (await getFeatureFlag(FEATURE_FLAGS.SUPERVISOR_LITE).catch(() => "false")) === "true";
}

/**
 * Lite do gestor: desligado desde 10/11 (o gestor voltou para a versão antiga, só com a gestão da unidade; ver
 * src/features/manager-scope/manager-routes.ts). A chave feature_manager_lite_enabled deixou de valer; as telas Lite
 * do gestor ficam no código para uma volta futura.
 */
export async function isManagerLiteAvailable(_context: TenantContext): Promise<boolean> {
  return false;
}

export async function getLiteAudience(context: TenantContext): Promise<"broker" | "supervisor" | "manager" | null> {
  if ((await getExperienceMode(context)) !== "LIGHT") return null;
  if (context.role === "broker") return "broker";
  if (await isManagerLiteAvailable(context)) return "manager";
  if (await isSupervisorLiteAvailable(context)) return "supervisor";
  return null;
}

