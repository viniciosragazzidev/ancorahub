"use server";

import "server-only";

import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";

import { assertTenantAccess } from "@/shared/auth/authorization";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { AuthorizationService } from "@/shared/auth/authorization-service";
import { buildLeadResourceScope, toEffectiveLeadAccessContext } from "@/features/leads/lead-authorization";
import { evaluateShadowAuthorization } from "@/shared/auth/shadow-mode";
import { getDatabase, schema } from "@/shared/db";
import { publishNotification } from "@/features/notifications/send-push-helper";
import { clientMessageIdSchema, noteIdempotencyLockKey } from "@/features/leads/note-idempotency";
import { isContextUnit } from "@/shared/auth/unit-scope";

type Database = ReturnType<typeof getDatabase>;
type InteractionWriter = Pick<Database, "insert">;

export type LeadNoteState = { success?: boolean; error?: string };

const noteSchema = z.object({
  leadId: z.string().min(1),
  content: z.string().trim().min(1, "A nota não pode ficar vazia.").max(2000, "A nota deve ter no máximo 2.000 caracteres."),
  clientMessageId: clientMessageIdSchema.optional(),
});

export async function createLeadInteraction(
  db: InteractionWriter,
  data: {
    leadId: string;
    userId: string;
    tipo: (typeof schema.leadInteractionTypeValues)[number];
    conteudo: string;
    metadata?: Record<string, unknown>;
  },
) {
  await db.insert(schema.leadInteractions).values({
    id: randomUUID(),
    leadId: data.leadId,
    userId: data.userId,
    tipo: data.tipo,
    conteudo: data.conteudo,
    metadata: data.metadata,
  });
}

export async function addLeadNoteAction(
  _previous: LeadNoteState,
  formData: FormData,
): Promise<LeadNoteState> {
  const parsed = noteSchema.safeParse({
    leadId: formData.get("leadId"),
    content: formData.get("content"),
    clientMessageId: formData.get("clientMessageId") ?? undefined,
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Dados inválidos." };

  try {
    const context = await getRequiredTenantContext();
    const db = getDatabase();
    const [lead] = await db
      .select({ id: schema.leads.id, tenantId: schema.leads.tenantId, corretorId: schema.leads.corretorId, branchId: schema.leads.branchId, nome: schema.leads.nome })
      .from(schema.leads)
      .where(and(eq(schema.leads.id, parsed.data.leadId), eq(schema.leads.tenantId, context.tenantId)))
      .limit(1);

    if (!lead) return { error: "Lead não encontrado." };
    assertTenantAccess(context, lead.tenantId);

    const resourceScope = buildLeadResourceScope(lead);
    const legacyAllowed =
      context.role === "director" ||
      (context.role === "broker" && lead.corretorId === context.userId) ||
      (context.role === "manager" && Boolean(context.branchId) && isContextUnit(context, lead.branchId));

    const accessContext = toEffectiveLeadAccessContext(context);

    await evaluateShadowAuthorization({
      operationKey: "lead.note.create",
      legacyAllowed,
      context: accessContext,
      capability: "acessar_leads",
      resource: resourceScope,
    });

    if (!AuthorizationService.can(accessContext, "acessar_leads", resourceScope)) {
      return { error: "Permissão insuficiente para registrar notas neste lead." };
    }

    const isManagerOrDirector = context.role === "manager" || context.role === "director";

    // A nota e o registro de auditoria entram juntos (perfil do cliente, etapa 5: registrar atendimento auditado).
    // Com clientMessageId (conversa do Lite), um reenvio da mesma mensagem depois de um timeout
    // encontra a nota já salva e não grava de novo; o lock serializa envios simultâneos.
    const { clientMessageId } = parsed.data;
    const interactionId = randomUUID();
    const created = await db.transaction(async (tx) => {
      if (clientMessageId) {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${noteIdempotencyLockKey(lead.id, context.userId, clientMessageId)}))`);
        const [existing] = await tx
          .select({ id: schema.leadInteractions.id })
          .from(schema.leadInteractions)
          .where(and(
            eq(schema.leadInteractions.leadId, lead.id),
            eq(schema.leadInteractions.userId, context.userId),
            eq(schema.leadInteractions.tipo, "note"),
            sql`${schema.leadInteractions.metadata} ->> 'clientMessageId' = ${clientMessageId}`,
          ))
          .limit(1);
        if (existing) return false;
      }
      await tx.insert(schema.leadInteractions).values({
        id: interactionId,
        leadId: lead.id,
        userId: context.userId,
        tipo: "note",
        conteudo: parsed.data.content,
        ...(clientMessageId ? { metadata: { clientMessageId } } : {}),
      });
      await tx.insert(schema.auditLogs).values({
        id: randomUUID(),
        userId: context.userId,
        entidade: "lead_interaction",
        entidadeId: interactionId,
        acao: "registrou_nota",
        metadata: { leadId: lead.id, tenantId: context.tenantId },
      });
      return true;
    });

    // If a manager/director adds a note to a lead owned by a broker, notify the broker
    if (created && isManagerOrDirector && lead.corretorId && lead.corretorId !== context.userId) {
      const roleLabel = context.role === "director" ? "Diretor" : "Gestor";
      void publishNotification({
        capability: "manager_note",
        tenantId: lead.tenantId,
        recipientUserId: lead.corretorId,
        leadId: lead.id,
        type: "manager_note",
        title: "Nova observação da gestão",
        message: `${roleLabel} registrou uma nota sobre o lead ${lead.nome}.`,
        pushTitle: "Nova Nota da Gestão! 📝",
        pushBody: `${roleLabel} registrou uma observação sobre ${lead.nome}.`,
        url: `/leads/${lead.id}`,
        tag: `lead-${lead.id}`,
      }).catch(() => { /* non-blocking */ });
    }

    return { success: true };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Não foi possível registrar a nota." };
  }
}

export async function updateLeadLivesCountAction(
  _previous: { success?: boolean; error?: string },
  formData: FormData,
): Promise<{ success?: boolean; error?: string }> {
  const leadId = String(formData.get("leadId") ?? "");
  const livesCount = Math.max(1, Math.min(100, Number(formData.get("livesCount") ?? 1)));
  if (!leadId) return { error: "ID do lead não fornecido." };

  try {
    const context = await getRequiredTenantContext();
    const db = getDatabase();
    const [lead] = await db
      .select({
        id: schema.leads.id,
        tenantId: schema.leads.tenantId,
        branchId: schema.leads.branchId,
        corretorId: schema.leads.corretorId,
        qualificationDetails: schema.leads.qualificationDetails,
      })
      .from(schema.leads)
      .where(and(eq(schema.leads.id, leadId), eq(schema.leads.tenantId, context.tenantId)))
      .limit(1);

    if (!lead) return { error: "Lead não encontrado." };
    assertTenantAccess(context, lead.tenantId);

    const resourceScope = buildLeadResourceScope(lead);
    const legacyAllowed =
      context.role === "director" ||
      (context.role === "broker" && lead.corretorId === context.userId) ||
      (context.role === "manager" && Boolean(context.branchId) && isContextUnit(context, lead.branchId));

    const accessContext = toEffectiveLeadAccessContext(context);

    await evaluateShadowAuthorization({
      operationKey: "lead.cadastral.update_lives",
      legacyAllowed,
      context: accessContext,
      capability: "acessar_leads",
      resource: resourceScope,
    });

    if (!AuthorizationService.can(accessContext, "acessar_leads", resourceScope)) {
      return { error: "Permissão insuficiente para alterar dados deste lead." };
    }

    const currentDetails = (typeof lead.qualificationDetails === "object" && lead.qualificationDetails !== null)
      ? (lead.qualificationDetails as Record<string, unknown>)
      : {};

    const updatedDetails = {
      ...currentDetails,
      qtdVidas: livesCount,
      quantidadeVidas: livesCount,
    };

    await db
      .update(schema.leads)
      .set({ qualificationDetails: updatedDetails })
      .where(and(eq(schema.leads.id, lead.id), eq(schema.leads.tenantId, context.tenantId)));

    return { success: true };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Não foi possível atualizar a quantidade de vidas." };
  }
}
