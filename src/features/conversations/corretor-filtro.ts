import "server-only";
import { and, asc, eq, exists, gte, isNull, sql, type SQL } from "drizzle-orm";

import { buildConversationLeadScope } from "./lead-scope";
import { filtroCorretorDisponivel, JANELA_CONVERSAS_DIAS } from "./corretor-filtro-regras";
import type { TenantContext } from "@/shared/auth/types";
import { getDatabase, schema } from "@/shared/db";

export type CorretorFiltro = { id: string; nome: string; conversas: number };

/**
 * Condição de quais corretores o viewer pode listar. Null quando o papel não tem o filtro.
 * Usa as mesmas colunas de `tenant_memberships` que o escopo da query de leads.
 */
export function condicaoCorretoresVisiveis(context: TenantContext): SQL | null {
  if (!filtroCorretorDisponivel(context.role)) return null;
  const membro = schema.tenantMemberships;
  const base = and(
    eq(membro.tenantId, context.tenantId),
    eq(membro.role, "broker"),
    eq(membro.status, "active"),
  )!;
  if (context.role === "director") return base;
  if (context.role === "manager") {
    return context.branchId ? and(base, eq(membro.branchId, context.branchId))! : sql`false`;
  }
  return and(base, eq(membro.supervisorId, context.userId))!;
}

/** Lista de corretores do escopo, com o número de conversas de cada um (leads com mensagem recente). */
export async function listarCorretoresFiltro(context: TenantContext): Promise<CorretorFiltro[]> {
  const condicao = condicaoCorretoresVisiveis(context);
  if (!condicao) return [];
  const db = getDatabase();
  const corretores = await db
    .select({ id: schema.user.id, nome: schema.user.name })
    .from(schema.tenantMemberships)
    .innerJoin(schema.user, eq(schema.tenantMemberships.userId, schema.user.id))
    .where(condicao)
    .orderBy(asc(schema.user.name));
  if (corretores.length === 0) return [];

  const desde = new Date(Date.now() - JANELA_CONVERSAS_DIAS * 24 * 60 * 60 * 1000);
  const contagens = await db
    .select({
      corretorId: schema.leads.corretorId,
      total: sql<number>`count(distinct ${schema.leads.id})::int`,
    })
    .from(schema.leads)
    .where(and(
      buildConversationLeadScope(context),
      isNull(schema.leads.deletedAt),
      isNull(schema.leads.archivedAt),
      exists(db.select({ valor: sql`1` }).from(schema.whatsappMessages).where(and(
        eq(schema.whatsappMessages.tenantId, context.tenantId),
        eq(schema.whatsappMessages.leadId, schema.leads.id),
        gte(schema.whatsappMessages.sentAt, desde),
      ))),
    ))
    .groupBy(schema.leads.corretorId);
  const porCorretor = new Map(contagens.map((linha) => [linha.corretorId, linha.total]));

  return corretores.map((corretor) => ({
    id: corretor.id,
    nome: corretor.nome,
    conversas: porCorretor.get(corretor.id) ?? 0,
  }));
}
