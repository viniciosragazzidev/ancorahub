import "server-only";

import { and, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";
import type { AccessContext } from "@/shared/auth/access-context";
import { AuthorizationService } from "@/shared/auth/authorization-service";
import type { ResourceScopeDescriptor, TenantContext } from "@/shared/auth/types";
import { schema } from "@/shared/db";
import { inSupervisorTeam } from "@/features/team/supervisor-scope";
import { visibleToManagement } from "@/features/supervisor-workspace/lead-import/team-list-sql";
import { managerLeadVisibility, managerUnitsSql } from "./manager-lead-visibility";
import { contextUnitIds } from "@/shared/auth/unit-scope";

export type LeadResourceInput = {
  tenantId: string;
  branchId?: string | null;
  corretorId?: string | null;
};

/**
 * Normaliza AccessContext ou TenantContext para contexto de autorização seguro.
 */
export function toEffectiveLeadAccessContext(context: AccessContext | TenantContext): AccessContext {
  if ("permissions" in context && "scope" in context) {
    return context as AccessContext;
  }
  const isDirector = context.role === "director";
  const isBroker = context.role === "broker";
  const allowedUnits = isDirector
    ? []
    : contextUnitIds(context);

  return {
    ...context,
    permissions: new Set(["acessar_leads"]),
    scopeType: isDirector ? "GLOBAL" : isBroker ? "SELF" : "UNITS",
    canAccessAllUnits: isDirector,
    allowedUnitIds: allowedUnits,
    scope: {
      tenantWide: isDirector,
      unitIds: allowedUnits,
      teamIds: [],
      ownership: isDirector ? "ANY" : isBroker ? "SELF" : "SCOPED",
      provenance: {
        units: isDirector ? "TENANT_WIDE" : isBroker ? "SELF_BROKER" : "LEGACY_MEMBERSHIP_BRANCH",
      },
    },
  };
}

/**
 * Converte metadados mínimos do Lead para o descritor de escopo canônico.
 * O core de Auth nunca importa schema de Lead.
 */
export function buildLeadResourceScope(lead: LeadResourceInput): ResourceScopeDescriptor {
  return {
    tenantId: lead.tenantId,
    unitId: lead.branchId ?? null,
    ownerUserId: lead.corretorId ?? null,
  };
}

/**
 * Constrói a cláusula SQL WHERE segura para consultas de Lead no Drizzle ORM.
 *
 * Invariantes invioláveis:
 * 1. Isolamento multi-tenant absoluto (tenantId = context.tenantId)
 * 2. Fail-closed se o usuário não tiver a permissão 'acessar_leads' ou escopo NONE
 * 3. Tenant-wide para diretores / cargos globais (com filtro opcional por filial solicitada)
 * 4. Escopo próprio (SELF) para corretores (corretorId = context.userId)
 * 5. Multi-unidade para gestores (branchId IN allowedUnits) com interseção de filtros da UI
 */
export function buildLeadScopeWhere(
  rawContext: AccessContext | TenantContext,
  options?: {
    requestedBranchId?: string | null;
    leadsTable?: typeof schema.leads;
  },
): SQL {
  const context = toEffectiveLeadAccessContext(rawContext);
  const table = options?.leadsTable ?? schema.leads;
  const constraints = AuthorizationService.getQueryScopeConstraints(context);

  // Invariante 1: Tenant Isolation
  const conditions: SQL[] = [eq(table.tenantId, constraints.tenantId)];

  // Invariante 2: Capacidade e Fail-closed
  if (!context.permissions.has("acessar_leads") || constraints.ownerMode === "NONE" || context.scopeType === "NONE") {
    conditions.push(sql`false`);
    return and(...conditions)!;
  }

  // 1b. Supervisor com escopo de equipe: só leads dos corretores dele, resolvido no banco
  // (cobre TenantContext e AccessContext; equipe vazia = nada, nunca a unidade inteira).
  if (context.role === "supervisor" && (context.supervisorTeamScope || context.scope?.teamScoped)) {
    conditions.push(inSupervisorTeam(table.corretorId, constraints.tenantId, context.userId));
    if (options?.requestedBranchId) conditions.push(eq(table.branchId, options.requestedBranchId));
    return and(...conditions)!;
  }

  // 1. Tenant-wide (Diretores)
  if (constraints.tenantWide) {
    // Lista interna da equipe (16/11): só depois que o cliente respondeu ao corretor.
    conditions.push(visibleToManagement(table));
    if (options?.requestedBranchId) {
      conditions.push(eq(table.branchId, options.requestedBranchId));
    }
    return and(...conditions)!;
  }


  // 2. Corretor / Titularidade própria (SELF)
  if (constraints.ownerMode === "SELF" || context.scopeType === "SELF") {
    conditions.push(eq(table.corretorId, context.userId));
    return and(...conditions)!;
  }

  // 3a. Gestor (03/12): filas da unidade com tudo; fila geral só o que já foi para corretor da unidade e não é frio.
  if (context.role === "manager") {
    // Unidade escolhida no menu (03/12): uma só, ou todas as dele em "Todas as unidades".
    if (!context.branchId && !context.branchIds?.length) {
      conditions.push(sql`false`);
      return and(...conditions)!;
    }
    const units = context.branchIds?.length ? managerUnitsSql(constraints.tenantId, context.userId) : sql`(select ${context.branchId}::text)`;
    const requested = options?.requestedBranchId;
    const effectiveUnits = requested ? sql`(select ${requested}::text where ${requested}::text in ${units})` : units;
    conditions.push(visibleToManagement(table));
    conditions.push(managerLeadVisibility(effectiveUnits, table));
    return and(...conditions)!;
  }

  // 3. Gestores Multi-Unidade (UNITS / SCOPED)
  const allowedUnits = constraints.allowedUnitIds;
  if (!allowedUnits || allowedUnits.length === 0) {
    conditions.push(sql`false`);
    return and(...conditions)!;
  }

  // Lista interna da equipe (16/11): só depois que o cliente respondeu ao corretor.
  conditions.push(visibleToManagement(table));

  // Interseção estrita: requestedScope ∩ allowedScope
  if (options?.requestedBranchId) {
    if (allowedUnits.includes(options.requestedBranchId)) {
      conditions.push(eq(table.branchId, options.requestedBranchId));
    } else {
      // Filial solicitada não autorizada para o gestor -> nega retorno
      conditions.push(sql`false`);
    }
  } else {
    // Retorna todas as filiais autorizadas
    conditions.push(inArray(table.branchId, [...allowedUnits]));
  }

  return and(...conditions)!;
}

/**
 * Base segura para a visão de leads sem atribuição.
 *
 * A lista operacional, o contador da aba e os relatórios devem partir do
 * mesmo conjunto: dentro do escopo do usuário, sem corretor, sem exclusão e
 * sem arquivamento. Regras de fila/qualificação são projeções de distribuição
 * e não fazem parte da definição de "sem atribuição".
 */
export function buildUnassignedLeadWhere(
  context: AccessContext | TenantContext,
  options?: { requestedBranchId?: string | null },
): SQL {
  return and(
    buildLeadScopeWhere(context, options),
    isNull(schema.leads.corretorId),
    isNull(schema.leads.deletedAt),
    isNull(schema.leads.archivedAt),
  )!;
}
