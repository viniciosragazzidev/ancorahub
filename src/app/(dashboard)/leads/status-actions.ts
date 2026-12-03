"use server";

import { isOutsideManagerScope } from "@/features/manager-scope/manager-routes";
import { randomUUID } from "node:crypto";
import { recordStageChange, stageActorType } from "@/features/leads/stage-history";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { changeLeadStatus, type ChangeLeadStatusInput } from "@/features/leads/change-lead-status";
import { assignLeadToBroker } from "@/features/lead-distribution/service";
import { routeLeadToBranch } from "@/features/lead-distribution/service";
import { enqueueLeadDistributionJob, runLeadDistributionProcessor } from "@/features/lead-distribution/jobs";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { getDatabase, schema } from "@/shared/db";
import { publishLeadInvalidation } from "@/features/leads/publish-lead-invalidation";
import { scheduleAfterResponse } from "@/shared/async/after-response";
import { runLeadEffectOutboxProcessor } from "@/features/leads/webhooks/services/lead-effect-outbox";
import { getSystemSetting } from "@/features/system-settings/queries";
import { findBranchDefaultQueueName, isPostSaleQueueName } from "@/features/lead-distribution/post-sale-transfer";
import { isContextUnit } from "@/shared/auth/unit-scope";

export type StatusChangeState = {
  success?: boolean;
  error?: string;
  message?: string;
  mutationId?: string;
  changedLeadIds?: string[];
  newStatus?: string;
};

// ─── Bulk reassign leads to a broker ────────────────────────────

export type BulkReassignState = {
  success?: boolean;
  error?: string;
  message?: string;
  mutationId?: string;
  changedLeadIds?: string[];
  brokerId?: string;
};

export async function bulkReassignLeadsAction(
  _previous: BulkReassignState,
  formData: FormData,
): Promise<BulkReassignState> {
  const mutationId = randomUUID();
  const parsed = z.object({
    leadIds: z.array(z.string().uuid()).min(1),
    brokerId: z.string().uuid(),
  }).safeParse({ leadIds: formData.getAll("leadIds"), brokerId: formData.get("brokerId") });

  if (!parsed.success) return { mutationId, error: "Selecione leads e um corretor válidos." };
  const { leadIds, brokerId } = parsed.data;

  try {
    const context = await getRequiredTenantContext();
    if (isOutsideManagerScope(context.role, context.jobTitle)) return { mutationId, error: "Ação em lote de leads é feita pelo diretor." };
    if (context.role !== "director" && context.role !== "manager") {
      return { mutationId, error: "Apenas diretores e gestores podem reatribuir leads." };
    }
    if ((await getSystemSetting("feature_lead_management_actions_enabled")) === "false") return { mutationId, error: "As ações de gestão de leads estão desativadas pelo Super-admin." };
    const [targetBroker] = await getDatabase().select({ branchId: schema.tenantMemberships.branchId })
      .from(schema.tenantMemberships).innerJoin(schema.user, eq(schema.tenantMemberships.userId, schema.user.id))
      .where(and(eq(schema.tenantMemberships.tenantId, context.tenantId), eq(schema.tenantMemberships.userId, brokerId), eq(schema.tenantMemberships.role, "broker"), eq(schema.tenantMemberships.status, "active"), eq(schema.user.active, true), eq(schema.user.status, "active"))).limit(1);
    if (!targetBroker?.branchId) return { mutationId, error: "O corretor de destino não está ativo em uma unidade." };
    if (context.role === "manager" && !isContextUnit(context, targetBroker.branchId)) return { mutationId, error: "O corretor de destino está fora da unidade autorizada." };

    const source = context.role === "director" ? "manual_director" : "manual_manager";
    let successCount = 0;
    let errorCount = 0;
    let lastError = "";
    const changedLeadIds: string[] = [];
    const affectedLeads = await getDatabase()
      .select({ id: schema.leads.id, branchId: schema.leads.branchId, corretorId: schema.leads.corretorId })
      .from(schema.leads)
      .where(and(eq(schema.leads.tenantId, context.tenantId), inArray(schema.leads.id, leadIds)));

    for (const leadId of leadIds) {
      try {
        const result = await assignLeadToBroker(
          context,
          leadId,
          brokerId,
          source,
          "Transferência manual em lote entre unidades e corretores",
          undefined,
          targetBroker.branchId,
          { manualTransferOverride: true },
        );
        if (result.status === "assigned") {
          successCount++;
          changedLeadIds.push(leadId);
          if (result.notificationWarnings?.length) {
            lastError = `Notificação: ${result.notificationWarnings.join("; ")}`;
          }
        } else {
          errorCount++;
          lastError = result.reason;
        }
      } catch (error) {
        errorCount++;
        lastError = error instanceof Error ? error.message : "Erro desconhecido";
      }
    }

    if (changedLeadIds.length) {
      const changedLeadIdSet = new Set(changedLeadIds);
      const changedLeads = affectedLeads.filter((lead) => changedLeadIdSet.has(lead.id));
      void publishLeadInvalidation({
        tenantId: context.tenantId,
        actorId: context.userId,
        branchIds: [...changedLeads.map((lead) => lead.branchId), targetBroker.branchId],
        brokerIds: [brokerId, ...changedLeads.map((lead) => lead.corretorId)],
      }).catch(() => undefined);

      scheduleAfterResponse("lead-reassign-batch-effects", async () => {
        await runLeadEffectOutboxProcessor({
          tenantId: context.tenantId,
          limit: Math.max(changedLeadIds.length * 2, 10),
        });
      });
    }

    if (errorCount === 0) {
      const base = `${successCount} lead${successCount === 1 ? "" : "s"} reatribuído${successCount === 1 ? "" : "s"} com sucesso.`;
      const message = lastError ? `${base} ${lastError}` : base;
      return { success: true, mutationId, changedLeadIds, brokerId, message };
    }

    if (successCount > 0) {
      return {
        success: true,
        mutationId,
        changedLeadIds,
        brokerId,
        message: `${successCount} reatribuído${successCount === 1 ? "" : "s"}, ${errorCount} erro${errorCount === 1 ? "" : "s"}. ${lastError}`,
      };
    }

    return { mutationId, error: `Nenhum lead reatribuído. ${lastError}` };
  } catch (error) {
    return {
      mutationId,
      error: error instanceof Error ? error.message : "Não foi possível reatribuir os leads.",
    };
  }
}

export async function changeLeadStatusAction(
  _previous: StatusChangeState,
  formData: FormData,
): Promise<StatusChangeState> {
  const mutationId = randomUUID();
  const rawInput: ChangeLeadStatusInput = {
    leadId: (formData.get("leadId") ?? "") as string,
    newStatus: (formData.get("newStatus") ?? formData.get("status") ?? "") as string,
    motivoPerda: (formData.get("motivoPerda") ?? formData.get("lossReason")) as string | null,
    justificativaRegressao: (formData.get("justificativaRegressao") ??
      formData.get("regressionJustification")) as string | null,
    observacao: (formData.get("observacao") ?? formData.get("notes")) as string | null,
  };

  try {
    await changeLeadStatus(rawInput);
    return { success: true, mutationId, changedLeadIds: [rawInput.leadId], newStatus: rawInput.newStatus };
  } catch (error) {
    return {
      mutationId,
      error:
        error instanceof Error ? error.message : "Não foi possível alterar o status do lead.",
    };
  }
}

// ─── Bulk status change for directors/managers ────────────────────
// Uses a simpler path that bypasses the per-lead broker-only check
// so directors/managers can change status of any lead in bulk.

async function bulkChangeLeadStatusDirect(
  context: { tenantId: string; userId: string; role: string },
  leadIds: string[],
  newStatus: string,
  motivoPerda: string | null,
) {
  const db = getDatabase();
  const now = new Date();

  const leads = await db
    .select({
      id: schema.leads.id,
      status: schema.leads.status,
      nome: schema.leads.nome,
      stageEnteredAt: schema.leads.stageEnteredAt,
      branchId: schema.leads.branchId,
      queueId: schema.leads.queueId,
      sourceChannel: schema.leads.sourceChannel,
      metaCampaignId: schema.leads.metaCampaignId,
      metaAdId: schema.leads.metaAdId,
      metaFormId: schema.leads.metaFormId,
    })
    .from(schema.leads)
    .where(and(eq(schema.leads.tenantId, context.tenantId), inArray(schema.leads.id, leadIds)));

  if (newStatus === "converted") throw new Error("Status 'Convertido' não pode ser definido manualmente.");
  // Entrei em contato (24/11) leva o relato de cada contato: não cabe em mudança em lote.
  if (newStatus === "contacted") throw new Error("\"Entrei em contato\" é registrado lead a lead, com a observação do contato.");

  const updatedIds: string[] = [];

  await db.transaction(async (tx) => {
    for (const lead of leads) {
      await tx
        .update(schema.leads)
        .set({
          status: newStatus as never,
          stageEnteredAt: now,
          motivoPerda: newStatus === "lost" ? motivoPerda : null,
          stageBeforeAwaiting: newStatus === "awaiting_reply" && lead.status !== "awaiting_reply" ? lead.status : newStatus === "awaiting_reply" ? undefined : null,
        })
        .where(eq(schema.leads.id, lead.id));

      // Histórico de etapas e marco do funil (05/11): o lote também fica registrado.
      await recordStageChange(tx, {
        tenantId: context.tenantId,
        leadId: lead.id,
        fromStatus: lead.status,
        toStatus: newStatus,
        changedAt: now,
        actorType: stageActorType({ role: context.role }),
        actorUserId: context.userId,
        reason: newStatus === "lost" ? motivoPerda : "Mudança em lote",
        lossCode: newStatus === "lost" ? motivoPerda : null,
        previousStageEnteredAt: lead.stageEnteredAt ?? null,
        lead,
      });

      await tx.insert(schema.leadInteractions).values({
        id: randomUUID(),
        leadId: lead.id,
        userId: context.userId,
        tipo: "status_change",
        conteudo: `Status alterado em lote: ${lead.status} → ${newStatus}${newStatus === "lost" ? `. Motivo: ${motivoPerda}` : ""}.`,
      });

      await tx.insert(schema.auditLogs).values({
        id: randomUUID(),
        userId: context.userId,
        entidade: "lead",
        entidadeId: lead.id,
        acao: newStatus === "lost" ? "perdeu" : "alterou",
      });

      updatedIds.push(lead.id);
    }
  });

  return updatedIds;
}

export async function bulkChangeLeadStatusAction(
  _previous: StatusChangeState,
  formData: FormData,
): Promise<StatusChangeState> {
  const mutationId = randomUUID();
  const leadIds = formData.getAll("leadIds") as string[];
  const newStatus = formData.get("newStatus") as string;
  const motivoPerda = (formData.get("motivoPerda") as string) || null;

  const parsedIds = z.array(z.string().uuid()).min(1).safeParse(leadIds);
  if (!parsedIds.success) return { mutationId, error: "Selecione ao menos um lead válido." };
  if (!newStatus) return { mutationId, error: "Selecione um status válido." };

  try {
    const context = await getRequiredTenantContext();
    if (isOutsideManagerScope(context.role, context.jobTitle)) return { mutationId, error: "Ação em lote de leads é feita pelo diretor." };
    if (context.role !== "director" && context.role !== "manager") {
      return { mutationId, error: "Apenas diretores e gestores podem alterar status em lote." };
    }

    const updatedIds = await bulkChangeLeadStatusDirect(context, parsedIds.data, newStatus, motivoPerda);
    if (updatedIds.length) {
      const changedLeads = await getDatabase()
        .select({ branchId: schema.leads.branchId, corretorId: schema.leads.corretorId })
        .from(schema.leads)
        .where(and(eq(schema.leads.tenantId, context.tenantId), inArray(schema.leads.id, updatedIds)));
      void publishLeadInvalidation({
        tenantId: context.tenantId,
        actorId: context.userId,
        branchIds: changedLeads.map((lead) => lead.branchId),
        brokerIds: changedLeads.map((lead) => lead.corretorId),
      }).catch(() => undefined);
    }

    return {
      success: true,
      mutationId,
      changedLeadIds: updatedIds,
      newStatus,
      message: `${updatedIds.length} lead${updatedIds.length === 1 ? "" : "s"} atualizado${updatedIds.length === 1 ? "" : "s"} com sucesso.`,
    };
  } catch (error) {
    return {
      mutationId,
      error: error instanceof Error ? error.message : "Não foi possível alterar o status dos leads.",
    };
  }
}

// ─── Transferir leads em lote para outra unidade ────────────────────

export type BulkBranchReassignState = {
  success?: boolean;
  error?: string;
  message?: string;
  mutationId?: string;
  changedLeadIds?: string[];
  branchId?: string;
  branchIds?: string[];
};

export async function bulkReassignBranchAction(
  _previous: BulkBranchReassignState,
  formData: FormData,
): Promise<BulkBranchReassignState> {
  const mutationId = randomUUID();
  const parsed = z.object({
    leadIds: z.array(z.string().uuid()).min(1),
    branchIds: z.array(z.string().uuid()).min(1),
  }).safeParse({ leadIds: formData.getAll("leadIds"), branchIds: formData.getAll("branchIds").length ? formData.getAll("branchIds") : [formData.get("branchId")] });

  if (!parsed.success) return { mutationId, error: "Selecione leads e uma unidade válidos." };
  const { leadIds, branchIds } = parsed.data;

  try {
    const context = await getRequiredTenantContext();
    if (isOutsideManagerScope(context.role, context.jobTitle)) return { mutationId, error: "Ação em lote de leads é feita pelo diretor." };
    if (context.role !== "director" && context.role !== "manager") {
      return { mutationId, error: "Apenas diretores e gestores podem transferir leads de unidade." };
    }
    if ((await getSystemSetting("feature_lead_management_actions_enabled")) === "false") return { mutationId, error: "As ações de gestão de leads estão desativadas pelo Super-admin." };

    const db = getDatabase();
    const branches = await db.select({ id: schema.branches.id, acceptingLeads: schema.branches.acceptingLeads, status: schema.branches.status })
      .from(schema.branches)
      .where(and(eq(schema.branches.tenantId, context.tenantId), inArray(schema.branches.id, branchIds)));
    if (branches.length !== new Set(branchIds).size) {
      return { mutationId, error: "Selecione apenas unidades ativas e aptas a receber leads." };
    }
    // DEC-133 (Pós Venda): com a Pós Venda entre as unidades de destino, a
    // isenção dispensa a exigência de unidade ativa/aceitando leads no lote;
    // unidades inexistentes/fora do tenant continuam inválidas (peek sem criar fila).
    const postSaleBranchIds = new Set(
      (await Promise.all(branchIds.map(async (branchId) => ({ branchId, queueName: await findBranchDefaultQueueName(context.tenantId, branchId) }))))
        .filter(({ queueName }) => isPostSaleQueueName(queueName))
        .map(({ branchId }) => branchId),
    );
    // Pós Venda como origem (2026-10-08): leads que saem da fila Pós Venda vão para qualquer unidade.
    const originQueueIds = Array.from(new Set((await db.select({ queueId: schema.leads.queueId }).from(schema.leads)
      .where(and(eq(schema.leads.tenantId, context.tenantId), inArray(schema.leads.id, leadIds))))
      .map(({ queueId }) => queueId).filter((queueId): queueId is string => Boolean(queueId))));
    const originQueueNames = originQueueIds.length ? await db.select({ name: schema.leadQueues.name }).from(schema.leadQueues)
      .where(and(eq(schema.leadQueues.tenantId, context.tenantId), inArray(schema.leadQueues.id, originQueueIds))) : [];
    const allFromPostSale = originQueueNames.length > 0 && originQueueNames.every(({ name }) => isPostSaleQueueName(name));
    if (!allFromPostSale && !branchIds.every((branchId) => postSaleBranchIds.has(branchId)) && branches.some((branch) => branch.status !== "active" || !branch.acceptingLeads)) {
      return { mutationId, error: "Selecione apenas unidades ativas e aptas a receber leads." };
    }

    const changedLeadIds: string[] = [];
    for (let index = 0; index < leadIds.length; index += 1) {
      const targetBranchId = branchIds[index % branchIds.length];
      const result = await routeLeadToBranch(context, leadIds[index], targetBranchId, "Distribuição manual por unidade", true);
      if (result.status === "routed") {
        changedLeadIds.push(leadIds[index]);
        await enqueueLeadDistributionJob({ tenantId: context.tenantId, leadId: leadIds[index] });
      }
    }
    if (!changedLeadIds.length) return { mutationId, error: "Nenhum lead elegível para distribuição foi encontrado." };
    scheduleAfterResponse("lead-branch-distribution", () => runLeadDistributionProcessor({ tenantId: context.tenantId, limit: Math.min(changedLeadIds.length, 100) }));

    void publishLeadInvalidation({
      tenantId: context.tenantId,
      actorId: context.userId,
      branchIds,
      brokerIds: [],
    }).catch(() => undefined);

    return {
      success: true,
      mutationId,
      changedLeadIds,
      branchId: branchIds[0],
      branchIds,
      message: `${changedLeadIds.length} lead${changedLeadIds.length === 1 ? "" : "s"} enviado${changedLeadIds.length === 1 ? "" : "s"} para distribuição entre ${branchIds.length === 1 ? "a unidade selecionada" : "as unidades selecionadas"}.`,
    };
  } catch (error) {
    return {
      mutationId,
      error: error instanceof Error ? error.message : "Não foi possível transferir os leads de unidade.",
    };
  }
}

// ─── Devolver leads em lote para a fila de qualificação ──────────────

export type BulkRevertQualificationState = {
  success?: boolean;
  error?: string;
  message?: string;
  mutationId?: string;
  changedLeadIds?: string[];
};

export async function bulkRevertToQualificationAction(
  _previous: BulkRevertQualificationState,
  formData: FormData,
): Promise<BulkRevertQualificationState> {
  const mutationId = randomUUID();
  const leadIds = formData.getAll("leadIds").map(String).filter((id) => z.string().uuid().safeParse(id).success);

  if (!leadIds.length) return { mutationId, error: "Selecione ao menos um lead para devolver à qualificação." };

  try {
    const context = await getRequiredTenantContext();
    if (isOutsideManagerScope(context.role, context.jobTitle)) return { mutationId, error: "Ação em lote de leads é feita pelo diretor." };
    if (context.role !== "director" && context.role !== "manager") {
      return { mutationId, error: "Apenas diretores e gestores podem devolver leads à fila de qualificação." };
    }

    const db = getDatabase();
    const now = new Date();
    await db.update(schema.leads)
      .set({
        qualificationStatus: "qualifying",
        qualificationState: "IN_PROGRESS",
        corretorId: null,
        status: "new",
        distributionStatus: "unassigned",
        assignedAt: null,
        updatedAt: now,
      })
      .where(and(eq(schema.leads.tenantId, context.tenantId), inArray(schema.leads.id, leadIds)));

    void publishLeadInvalidation({
      tenantId: context.tenantId,
      actorId: context.userId,
      branchIds: [],
      brokerIds: [],
    }).catch(() => undefined);

    return {
      success: true,
      mutationId,
      changedLeadIds: leadIds,
      message: `${leadIds.length} lead${leadIds.length === 1 ? "" : "s"} devolvido${leadIds.length === 1 ? "" : "s"} para a fila de qualificação com sucesso.`,
    };
  } catch (error) {
    return {
      mutationId,
      error: error instanceof Error ? error.message : "Não foi possível devolver os leads para qualificação.",
    };
  }
}
