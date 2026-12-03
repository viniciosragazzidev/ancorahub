import "server-only";

import { and, desc, eq, isNull, sql } from "drizzle-orm";

import { assertTenantAccess } from "@/shared/auth/authorization";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { AuthorizationService } from "@/shared/auth/authorization-service";
import { buildLeadResourceScope, toEffectiveLeadAccessContext } from "@/features/leads/lead-authorization";
import { evaluateShadowAuthorization } from "@/shared/auth/shadow-mode";
import { getDatabase, schema } from "@/shared/db";
import { INITIAL_MESSAGE_FAILURE_NOTE_PREFIX } from "@/features/communication-channels/meta-delivery-failure";
import { inContextUnit, isContextUnit } from "@/shared/auth/unit-scope";

export async function getLeadTimeline(leadId: string) {
  const context = await getRequiredTenantContext();
  const db = getDatabase();

  const [lead] = await db
    .select({
      id: schema.leads.id,
      tenantId: schema.leads.tenantId,
      corretorId: schema.leads.corretorId,
      branchId: schema.leads.branchId,
    })
    .from(schema.leads)
    .where(and(eq(schema.leads.id, leadId), eq(schema.leads.tenantId, context.tenantId)))
    .limit(1);

  if (!lead) return null;
  assertTenantAccess(context, lead.tenantId);

  const resourceScope = buildLeadResourceScope(lead);
  const legacyAllowed =
    context.role === "director" ||
    (context.role === "broker" && lead.corretorId === context.userId) ||
    (context.role === "manager" && Boolean(context.branchId) && isContextUnit(context, lead.branchId));

  const accessContext = toEffectiveLeadAccessContext(context);

  await evaluateShadowAuthorization({
    operationKey: "lead.timeline.read",
    legacyAllowed,
    context: accessContext,
    capability: "acessar_leads",
    resource: resourceScope,
  });

  if (!AuthorizationService.can(accessContext, "acessar_leads", resourceScope)) {
    return null;
  }

  return db
    .select({
      id: schema.leadInteractions.id,
      tipo: schema.leadInteractions.tipo,
      conteudo: schema.leadInteractions.conteudo,
      metadata: schema.leadInteractions.metadata,
      userId: schema.leadInteractions.userId,
      createdAt: schema.leadInteractions.createdAt,
      userName: schema.user.name,
      actorRole: schema.tenantMemberships.role,
      actorIsInSupervisorTeam: context.role === "supervisor" && context.supervisorTeamScope && context.branchId
        ? sql<boolean>`(${schema.tenantMemberships.role} = 'broker' and ${schema.tenantMemberships.status} = 'active' and ${schema.tenantMemberships.supervisorId} = ${context.userId} and ${schema.tenantMemberships.branchId} = ${context.branchId})`
        : sql<boolean>`false`,
    })
    .from(schema.leadInteractions)
    .leftJoin(schema.user, eq(schema.leadInteractions.userId, schema.user.id))
    .leftJoin(schema.tenantMemberships, and(
      eq(schema.tenantMemberships.tenantId, context.tenantId),
      eq(schema.tenantMemberships.userId, schema.leadInteractions.userId),
    ))
    .where(
      and(
        eq(schema.leadInteractions.leadId, leadId),
        // The Meta delivery failure note is for the distribution team, not the broker.
        context.role === "broker"
          ? sql`not (${schema.leadInteractions.tipo} = 'note' and coalesce(${schema.leadInteractions.conteudo}, '') like ${`${INITIAL_MESSAGE_FAILURE_NOTE_PREFIX}%`})`
          : undefined,
      ),
    )
    .orderBy(desc(schema.leadInteractions.createdAt));
}

export async function getUrgentLeadForUser() {
  const context = await getRequiredTenantContext();
  const db = getDatabase();

  if (context.role === "broker") {
    // 1. First check for assigned leads that are awaiting first contact
    const [uncontacted] = await db
      .select({
        id: schema.leads.id,
        nome: schema.leads.nome,
        status: schema.leads.status,
      })
      .from(schema.leads)
      .where(
        and(
          eq(schema.leads.tenantId, context.tenantId),
          eq(schema.leads.corretorId, context.userId),
          eq(schema.leads.status, "distributed"),
          isNull(schema.leads.deletedAt),
          isNull(schema.leads.archivedAt),
        ),
      )
      .orderBy(schema.leads.assignedAt)
      .limit(1);

    if (uncontacted) {
      return { ...uncontacted, urgentReason: "Aguardando 1º contato" };
    }

    // 2. Next check for active assigned leads in contact / negotiation
    const [active] = await db
      .select({
        id: schema.leads.id,
        nome: schema.leads.nome,
        status: schema.leads.status,
      })
      .from(schema.leads)
      .where(
        and(
          eq(schema.leads.tenantId, context.tenantId),
          eq(schema.leads.corretorId, context.userId),
          isNull(schema.leads.deletedAt),
          isNull(schema.leads.archivedAt),
        ),
      )
      .orderBy(schema.leads.updatedAt)
      .limit(1);

    if (active && active.status !== "converted" && active.status !== "lost") {
      return { ...active, urgentReason: "Atendimento em andamento" };
    }

    return null;
  }

  // For manager or director: find lead waiting distribution or SLA attention
  const [urgentManagerLead] = await db
    .select({
      id: schema.leads.id,
      nome: schema.leads.nome,
      status: schema.leads.status,
    })
    .from(schema.leads)
    .where(
      and(
        eq(schema.leads.tenantId, context.tenantId),
        isNull(schema.leads.deletedAt),
        isNull(schema.leads.archivedAt),
        ...(context.role === "manager" && context.branchId ? [inContextUnit(schema.leads.branchId, context)] : []),
      ),
    )
    .orderBy(desc(schema.leads.createdAt))
    .limit(1);

  if (urgentManagerLead && urgentManagerLead.status !== "converted" && urgentManagerLead.status !== "lost") {
    return { ...urgentManagerLead, urgentReason: "Requer atenção na fila" };
  }

  return null;
}

