import { eq, sql, type SQL } from "drizzle-orm";

import { schema } from "@/shared/db";

import { isOutsideManagerScope } from "./manager-routes";
import { inContextUnit } from "@/shared/auth/unit-scope";

type ScopeContext = { role: string; jobTitle?: string | null; branchId?: string | null; branchIds?: readonly string[] };

/**
 * Recorte por unidade das telas do diretor abertas ao gestor de unidade (28/11). Diretor: sem recorte (undefined).
 * Gestor de unidade: só a unidade da sessão; sem unidade, nada (fail closed). Outros papéis não chegam a estas telas.
 */
export function managerUnitLeadScope(context: ScopeContext, table: typeof schema.leads = schema.leads): SQL | undefined {
  if (!isOutsideManagerScope(context.role, context.jobTitle)) return undefined;
  return context.branchId ? inContextUnit(table.branchId, context) : sql`false`;
}

/** Quem abre a lista de arquivados: o diretor (empresa toda) e o gestor de unidade (só a unidade, 28/11). */
export function canOpenArchivedLeads(context: ScopeContext) {
  return context.role === "director" || isOutsideManagerScope(context.role, context.jobTitle);
}

/** Seletor de unidade das telas abertas ao gestor: ele só vê o nome da própria unidade. */
export function managerBranchListScope(context: ScopeContext & { tenantId: string }): SQL {
  if (!isOutsideManagerScope(context.role, context.jobTitle)) return eq(schema.branches.tenantId, context.tenantId);
  return context.branchId
    ? sql`${schema.branches.tenantId} = ${context.tenantId} and ${inContextUnit(schema.branches.id, context)}`
    : sql`false`;
}

/**
 * Conversas sem lead (número que escreveu e não virou lead) não têm unidade: o gestor de unidade não vê nem abre
 * (28/11). As mensagens da lista dele vêm só dos leads da unidade já carregados.
 */
export function canSeeUnlinkedConversations(context: ScopeContext) {
  // Supervisor (1/12/2026): também não. Número sem lead não é da equipe dele (ele via os contatos soltos da empresa).
  if (context.role === "supervisor" || context.role === "broker") return false;
  return !isOutsideManagerScope(context.role, context.jobTitle);
}
