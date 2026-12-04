"use server";

import { and, eq } from "drizzle-orm";
import { getDatabase, schema } from "@/shared/db";
import { getAuth } from "@/shared/auth";
import { headers } from "next/headers";
import { getCachedSession } from "./cached-session";
import { isActivePlatformAdmin, readViewAsTargetId } from "@/features/super-admin/view-as";
import { TtlCache } from "@/shared/cache/ttl-cache";
import type { TenantRole } from "@/shared/db/schema";
import { listEffectiveCapabilities, listEffectiveRoutes } from "@/features/custom-roles/service";
import { builtInCargoId, TEAM_JOB_TITLE_LABELS } from "./cargos";
import { listAgentOffUsers } from "@/features/agent/access";
import { isUserProfileEnabled } from "@/features/user-profile/feature";
import { FEATURE_FLAGS, getFeatureFlag } from "@/features/system-settings/queries";

const ROLE_REDIRECT: Record<TenantRole, string> = {
  director: "/dashboard",
  manager: "/dashboard",
  supervisor: "/dashboard",
  broker: "/dashboard",
};

const ROLE_LABELS: Record<TenantRole, string> = {
  director: "Diretor",
  manager: "Gestor",
  supervisor: "Supervisor",
  broker: "Corretor",
};

export type UserDisplayInfo = {
  name: string;
  role: string | null;
  roleKey: TenantRole | null;
  jobTitle: string | null;
  branchId?: string | null;
  permissions?: string[];
  redirectLogout: string;
  isPlatformAdmin?: boolean;
  activeRoleOverride?: string | null;
  userProfileEnabled?: boolean;
  /** Central de relacionamento flag (shows the sidebar item). */
  relationshipCenterEnabled?: boolean;
};

export async function getRoleRedirect(): Promise<string> {
  const session = await getCachedSession(await headers());

  if (!session) return "/login";

  const [dbUser] = await getDatabase()
    .select({ isPlatformAdmin: schema.user.isPlatformAdmin })
    .from(schema.user)
    .where(eq(schema.user.id, session.user.id))
    .limit(1);

  const [membership] = await getDatabase()
    .select({ tenantId: schema.tenantMemberships.tenantId, role: schema.tenantMemberships.role, jobTitle: schema.tenantMemberships.jobTitle, customRoleId: schema.tenantMemberships.customRoleId, customRoleName: schema.customRoles.name })
    .from(schema.tenantMemberships)
    .leftJoin(schema.customRoles, eq(schema.tenantMemberships.customRoleId, schema.customRoles.id))
    .where(eq(schema.tenantMemberships.userId, session.user.id))
    .limit(1);

  if (!membership) return "/login";

  let role = membership.role;
  let jobTitle: string | null = membership.jobTitle;

  if (dbUser?.isPlatformAdmin) {
    const { getSuperAdminRoleOverride } = await import("@/features/super-admin/role-impersonation");
    const override = await getSuperAdminRoleOverride();
    if (override) {
      role = override.role;
      jobTitle = override.jobTitle;
    }
  }

  if (jobTitle === "marketing") {
    return "/dashboard";
  }

  return ROLE_REDIRECT[role] ?? "/corretor/resumo";
}

const JOB_TITLE_LABELS: Record<string, string> = TEAM_JOB_TITLE_LABELS;

/**
 * Sidebars, the command palette and the agent drawer each call this on every
 * page: kept 30s per user (not for platform admins, whose role simulation is
 * per browser).
 */
const displayInfoCache = new TtlCache<UserDisplayInfo>(30_000, 2000);

export async function getUserDisplayInfo(): Promise<UserDisplayInfo> {
  const session = await getCachedSession(await headers());

  if (!session) {
    return { name: "Usuário", role: null, roleKey: null, jobTitle: null, redirectLogout: "/login" };
  }

  // "Ver como" (29/11): o menu mostra o usuário visto, não o admin. Sem isso o gestor visto ficava sem áreas.
  const viewAsTarget = await readViewAsTargetId();
  if (viewAsTarget && viewAsTarget !== session.user.id && (await isActivePlatformAdmin(session.user.id))) {
    const [target] = await getDatabase()
      .select({ id: schema.user.id, name: schema.user.name })
      .from(schema.user)
      .where(eq(schema.user.id, viewAsTarget))
      .limit(1);
    if (target) return loadUserDisplayInfo({ id: target.id, name: target.name }, { viewingAs: true });
  }

  const cached = displayInfoCache.get(session.user.id);
  if (cached) return cached;
  const info = await loadUserDisplayInfo({ id: session.user.id, name: session.user.name });
  if (!info.isPlatformAdmin) displayInfoCache.set(session.user.id, info);
  return info;
}

async function loadUserDisplayInfo(sessionUser: { id: string; name: string }, options: { viewingAs?: boolean } = {}): Promise<UserDisplayInfo> {
  const [dbUser] = await getDatabase()
    .select({ isPlatformAdmin: schema.user.isPlatformAdmin })
    .from(schema.user)
    .where(eq(schema.user.id, sessionUser.id))
    .limit(1);

  // Vendo como outra pessoa: nada de recursos de admin no menu (a faixa do "ver como" já tem o voltar).
  const isPlatformAdmin = !options.viewingAs && !!dbUser?.isPlatformAdmin;

  const [membership] = await getDatabase()
    .select({
      tenantId: schema.tenantMemberships.tenantId,
      role: schema.tenantMemberships.role,
      jobTitle: schema.tenantMemberships.jobTitle,
      branchId: schema.tenantMemberships.branchId,
      customRoleId: schema.tenantMemberships.customRoleId,
      customRoleName: schema.customRoles.name,
    })
    .from(schema.tenantMemberships)
    .leftJoin(schema.customRoles, eq(schema.tenantMemberships.customRoleId, schema.customRoles.id))
    // Só o vínculo ativo (04/12/2026): quem tem um vínculo antigo inativo em outra empresa via o menu e o cargo dele.
    .where(and(eq(schema.tenantMemberships.userId, sessionUser.id), eq(schema.tenantMemberships.status, "active")))
    .limit(1);

  let role = membership?.role ?? null;
  let jobTitle: string | null = membership?.jobTitle ?? null;
  let activeRoleOverride: string | null = null;
  let displayRoleLabel =
    membership?.customRoleName ??
    (jobTitle && jobTitle !== "broker" && JOB_TITLE_LABELS[jobTitle]
      ? JOB_TITLE_LABELS[jobTitle]
      : role
        ? ROLE_LABELS[role] ?? role
        : null);

  if (isPlatformAdmin) {
    const { getSuperAdminRoleOverride } = await import("@/features/super-admin/role-impersonation");
    const override = await getSuperAdminRoleOverride();
    if (override) {
      role = override.role;
      jobTitle = override.jobTitle;
      activeRoleOverride = override.key;
      displayRoleLabel = `${override.label} (Simulação)`;
    }
  }

  const redirectLogout = role ? ROLE_REDIRECT[role] ?? "/login" : "/login";
  // Cargo embutido (03/12/2026) vale como cargo: o menu e as telas seguem a lista do cargo.
  const cargoId = membership ? membership.customRoleId ?? builtInCargoId(role ?? membership.role, jobTitle) : null;
  // Agente IA desligado na ficha da pessoa (24/11): a permissão sai da lista e a sidebar esconde o link.
  const agentOffUsers = membership ? await listAgentOffUsers(membership.tenantId).catch(() => [] as string[]) : [];
  const permissions = membership
    ? [
      ...(await listEffectiveCapabilities({ tenantId: membership.tenantId, role: role ?? membership.role, jobTitle, customRoleId: cargoId })),
      ...(await listEffectiveRoutes({ tenantId: membership.tenantId, customRoleId: cargoId })),
    ].filter((permission) => permission !== "usar_agente_ia" || !agentOffUsers.includes(sessionUser.id))
    : [];
  const userProfileEnabled = await isUserProfileEnabled();
  const relationshipCenterEnabled = (await getFeatureFlag(FEATURE_FLAGS.RELATIONSHIP_CENTER).catch(() => "false")) === "true";

  return {
    name: sessionUser.name,
    role: displayRoleLabel,
    roleKey: role,
    jobTitle,
    branchId: membership?.branchId ?? null,
    permissions,
    redirectLogout,
    isPlatformAdmin,
    activeRoleOverride,
    userProfileEnabled,
    relationshipCenterEnabled,
  };
}
