import "server-only";

import { and, eq } from "drizzle-orm";
import type { PermissionKey } from "@/shared/auth/permissions";
import { getRequiredTenantContext } from "./tenant-context";
import type {
  AccessScope,
  AccessScopeType,
  ResourceOwnershipScope,
  ScopeProvenance,
  TenantContext,
} from "./types";
import { listEffectiveCapabilities } from "@/features/custom-roles/service";
import { getDatabase, schema, type DatabaseExecutor } from "@/shared/db";
import { withPerfSpan } from "@/shared/observability/request-timing";
import { contextUnitIds } from "@/shared/auth/unit-scope";

/**
 * Leitura que pode falhar e é engolida (03/12/2026). Dentro de uma transação, um erro engolido deixa a transação
 * abortada e a próxima consulta falha ("failed query" no lançamento do Financeiro, porque tenant_manager_branches não
 * existe em produção). Por isso, com transação, a leitura roda num savepoint: se falhar, só ela volta atrás.
 */
function softRead<T>(database: DatabaseExecutor | undefined, read: (db: DatabaseExecutor) => Promise<T>): Promise<T> {
  if (!database) return read(getDatabase());
  return database.transaction((savepoint) => read(savepoint));
}

export type { AccessScopeType };

export type AccessContext = TenantContext & {
  /** Capacidades e permissões efetivas (RBAC base + Custom Roles) */
  permissions: Set<PermissionKey>;
  /** Modelo canônico de escopo de autorização */
  scope: AccessScope;
  /** Propriedades de compatibilidade com código existente */
  scopeType: AccessScopeType;
  allowedUnitIds: string[];
  canAccessAllUnits: boolean;
};

/**
 * Converte um AccessContext canônico para a visão TenantContext legada.
 */
export function toLegacyTenantContext(context: AccessContext): TenantContext {
  return {
    userId: context.userId,
    tenantId: context.tenantId,
    role: context.role,
    jobTitle: context.jobTitle,
    customRoleId: context.customRoleId,
    customRoleScope: context.customRoleScope,
    branchId: context.branchId,
  };
}

/**
 * Resolve o AccessContext canônico do usuário autenticado no servidor.
 * Separa estritamente ROLE (capacidades) de SCOPE (onde o usuário pode atuar)
 * e resolve gestores multi-unidade a partir de tenant_manager_branches com fallback seguro.
 */
export async function resolveAccessContext(
  existingContext?: TenantContext,
  database?: DatabaseExecutor,
): Promise<AccessContext> {
  return withPerfSpan("access_context.resolve", async () => {
    const context = existingContext ?? (await getRequiredTenantContext());

    const permissionList = await withPerfSpan("rbac.resolve", () =>
      listEffectiveCapabilities({
        tenantId: context.tenantId,
        role: context.role,
        jobTitle: context.jobTitle,
        customRoleId: context.customRoleId ?? null,
      }, database),
    );

    const permissions = new Set<PermissionKey>(permissionList);

    let scopeType: AccessScopeType = "GLOBAL";
    let allowedUnitIds: string[] = [];
    let canAccessAllUnits = false;
    let ownership: ResourceOwnershipScope = "ANY";
    let unitsProvenance: ScopeProvenance = "TENANT_WIDE";

    if (context.role === "director" || context.customRoleScope === "tenant") {
      scopeType = "GLOBAL";
      canAccessAllUnits = true;
      ownership = "ANY";
      unitsProvenance = context.role === "director" ? "TENANT_WIDE" : "CUSTOM_ROLE_SCOPE";
    } else if (context.customRoleScope === "none") {
      scopeType = "NONE";
      ownership = "NONE";
      unitsProvenance = "NONE";
    } else if (
      context.role === "broker" &&
      (!context.customRoleScope || context.customRoleScope === "own")
    ) {
      scopeType = "SELF";
      ownership = "SELF";
      unitsProvenance = "SELF_BROKER";
      if (context.branchId) {
        allowedUnitIds = [context.branchId];
      }
    } else {
      // Manager, Supervisor ou Custom Role com escopo de unidade (branch)
      // Resolução canônica de filiais vinculadas via tenant_manager_branches
      const managerBranches = await withPerfSpan("scope.manager_branches", async () => {
        try {
          return await softRead(database, (db) => db
            .select({ branchId: schema.tenantManagerBranches.branchId })
            .from(schema.tenantManagerBranches)
            .innerJoin(
              schema.branches,
              and(
                eq(schema.tenantManagerBranches.branchId, schema.branches.id),
                eq(schema.branches.tenantId, context.tenantId),
                eq(schema.branches.status, "active"),
              ),
            )
            .where(
              and(
                eq(schema.tenantManagerBranches.tenantId, context.tenantId),
                eq(schema.tenantManagerBranches.userId, context.userId),
              ),
            ));
        } catch {
          return [];
        }
      });

      if (managerBranches.length > 0) {
        // Multi-unidades explicitamente atribuídas no tenant_manager_branches
        allowedUnitIds = managerBranches.map((r) => r.branchId);
        scopeType = "UNITS";
        ownership = "SCOPED";
        unitsProvenance = "TENANT_MANAGER_BRANCHES";
      } else if (context.branchId) {
        // Fallback legado temporário: filial do membership (ou as do gestor em "Todas as unidades", 03/12/2026)
        allowedUnitIds = contextUnitIds(context);
        scopeType = "UNITS";
        ownership = "SCOPED";
        unitsProvenance = "LEGACY_MEMBERSHIP_BRANCH";
      } else {
        // Sem filiais vinculadas nem fallback: fail closed
        allowedUnitIds = [];
        scopeType = "NONE";
        ownership = "NONE";
        unitsProvenance = "EMPTY_FALLBACK";
      }
    }

    // Supervisor with the team scope: the brokers pointing to them (empty team = nothing).
    // One rule everywhere (lists, detail, search): the team scope wins over any custom role scope.
    const teamScoped = context.role === "supervisor" && Boolean(context.supervisorTeamScope);
    const teamIds = teamScoped
      ? await softRead(database, (db) => db.select({ userId: schema.tenantMemberships.userId }).from(schema.tenantMemberships)
        .where(and(eq(schema.tenantMemberships.tenantId, context.tenantId), eq(schema.tenantMemberships.supervisorId, context.userId), eq(schema.tenantMemberships.status, "active"))))
        .then((rows) => rows.map((row) => row.userId))
        .catch(() => [] as string[])
      : [];

    if (teamScoped) canAccessAllUnits = false;
    const scope: AccessScope = {
      tenantWide: canAccessAllUnits,
      unitIds: Object.freeze([...allowedUnitIds]),
      teamIds: Object.freeze([...teamIds]),
      ...(teamScoped ? { teamScoped: true } : {}),
      ownership,
      provenance: {
        units: unitsProvenance,
      },
    };

    return {
      ...context,
      permissions,
      scope,
      scopeType,
      allowedUnitIds,
      canAccessAllUnits,
    };
  });
}

