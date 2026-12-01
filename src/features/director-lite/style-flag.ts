import "server-only";

import { getSystemSetting } from "@/features/system-settings/queries";
import { FEATURE_FLAGS } from "@/shared/feature-flags/catalog";
import type { TenantContext } from "@/shared/auth/types";

export function directorLiteStyleSettingKey(tenantId: string) {
  return `${FEATURE_FLAGS.DIRECTOR_LITE_STYLE.key}_${tenantId}`;
}

/**
 * 20/11/2026: o Lite é a versão oficial e única das telas internas (pedido do Vinicios: "a oficial e única é a
 * que é mostrada no print"). A chave por empresa deixou de valer: sempre ligado. A leitura antiga fica em
 * `readDirectorLiteStyleSetting` só para histórico e diagnóstico.
 */
export async function isDirectorLiteStyleEnabled(_tenantId: string) {
  return true;
}

/** Valor gravado da antiga chave por empresa (sem efeito desde 20/11/2026). */
export async function readDirectorLiteStyleSetting(tenantId: string) {
  const value = await getSystemSetting(directorLiteStyleSettingKey(tenantId)).catch(() => null);
  return value === "true";
}

/**
 * Regra pura do visual Lite das telas internas (o nome "director" ficou por histórico: desde 25/10 vale para todo o
 * modo normal). Liga só com a chave da empresa ligada E o usuário fora de um Lite próprio (corretor, supervisor ou
 * gestor no modo LIGHT). `ownLiteAudience` é o resultado de getLiteAudience (null = modo normal).
 */
export function directorLiteAppliesTo(keyEnabled: boolean, ownLiteAudience: "broker" | "supervisor" | "manager" | null) {
  return keyEnabled && ownLiteAudience === null;
}

/** Papéis que nunca entram no visual Lite das telas internas, em qualquer modo. */
const DIRECTOR_LITE_EXCLUDED_ROLES: ReadonlySet<string> = new Set(["broker", "supervisor"]);

/**
 * O visual Lite das telas internas vale para este usuário? Chave por empresa (feature_director_lite_style) ligada e
 * usuário no modo normal: diretor, marketing, financeiro, cargo personalizado e gestor fora do Lite de gestor.
 * Corretor e supervisor ficam de fora em qualquer modo. No "ver como" o contexto já é o do usuário visto, então a
 * regra segue o papel visto. A chave é lida primeiro: desligada, nada mais é consultado e o resultado é falso.
 * Isto decide só o VISUAL; permissões continuam nas regras de cada tela.
 */
export async function shouldUseDirectorLiteStyle(context: TenantContext) {
  // Supervisor no visual de gestão (1/12/2026): entra no mesmo visual, limitado à equipe (supervisor-routes.ts).
  if (context.role === "supervisor") {
    const { isSupervisorManagementShell } = await import("@/features/broker-workspace/lite-audience");
    if (await isSupervisorManagementShell(context).catch(() => false)) return isDirectorLiteStyleEnabled(context.tenantId);
  }
  // Corretor e supervisor ficam exatamente como hoje em qualquer modo (inclusive NORMAL): fora da lista do dono (25/10).
  if (DIRECTOR_LITE_EXCLUDED_ROLES.has(context.role)) return false;
  // Gestor de unidade (28/11): entra no mesmo modo de gestão do diretor, limitado à unidade (manager-routes.ts).
  if (!(await isDirectorLiteStyleEnabled(context.tenantId))) return false;
  const { getLiteAudience } = await import("@/features/broker-workspace/lite-audience");
  const audience = await getLiteAudience(context).catch(() => "broker" as const);
  return directorLiteAppliesTo(true, audience);
}

/**
 * Regra de página do Lite no servidor (a mesma do useDirectorLitePage no cliente): a regra acima e a rota fora do
 * opt-out. As páginas que trocam para o Lite no servidor usam só esta função.
 */
export async function isDirectorLitePageOnServer(context: TenantContext, pathname: string) {
  const { isDirectorLiteRouteOptedOut } = await import("@/components/arc/director-lite-routes");
  if (isDirectorLiteRouteOptedOut(pathname)) return false;
  return shouldUseDirectorLiteStyle(context).catch(() => false);
}
