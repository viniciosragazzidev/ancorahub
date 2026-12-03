"use server";

import { isOutsideManagerScope, MANAGER_DISTRIBUTION_REFUSAL } from "@/features/manager-scope/manager-routes";
import { requireCargoCapability } from "@/shared/auth/authorization";
import { aliasedTable, and, desc, eq, gte, inArray, isNull, ne, or } from "drizzle-orm";
import { z } from "zod";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { resolveAccessContext } from "@/shared/auth/access-context";
import { buildLeadResourceScope, toEffectiveLeadAccessContext } from "@/features/leads/lead-authorization";
import { evaluateShadowAuthorization } from "@/shared/auth/shadow-mode";
import {
  routeLeadToBranch,
  assignLeadToBroker,
  offerLeadToBrokerManually,
  routeLeadToBranchAndAssignBroker,
} from "./service";
import { enqueueAndProcessLeadDistribution, enqueueLeadDistributionJob, queueHoldsColdLeadsSql, runLeadDistributionProcessor, wakeLeadDistributionJob } from "./jobs";
import { isHotLeadEarlyDistributionEnabled } from "./qualification-hold";
import { getDatabase, schema } from "@/shared/db";
import { randomUUID } from "node:crypto";
import { retryLeadEffectForTenant, runLeadEffectOutboxProcessor } from "@/features/leads/webhooks/services/lead-effect-outbox";
import { processMetaOutboundBatch } from "@/features/communication-channels/outbound-service";
import { publishLeadInvalidation } from "@/features/leads/publish-lead-invalidation";
import { scheduleAfterResponse } from "@/shared/async/after-response";
import { revalidatePath } from "next/cache";
import { runWithConcurrency } from "@/utils/async/run-with-concurrency";
import { deleteDistributionQueue, deleteMetaAdQueueRoute, deleteMetaCampaignQueueRoute, forceDeleteQueue, getQueueDependencies, saveDistributionQueue, saveMetaAdQueueRoute, saveMetaCampaignQueueRoute, simulateDistribution, syncDutySchedulesIntoQueue } from "./control-service";
import { selectBulkDistributionCandidateIds } from "./bulk-recovery";
import { getSystemSetting } from "@/features/system-settings/queries";
import { AuthorizationService } from "@/shared/auth/authorization-service";
import { buildOfferOutcomeHistory } from "./assignment-history";
import { runInBackgroundPool } from "@/shared/db/background-pool";
import { inContextUnit, isContextUnit } from "@/shared/auth/unit-scope";

export type DistributionActionState = {
  success?: boolean;
  message?: string;
  error?: string;
  mutationId?: string;
  entity?: {
    leadId: string;
    branchId?: string;
    corretorId: string | null;
    distributionStatus: "queued" | "unassigned" | "assigned" | "manual_hold";
  };
  processed?: number;
  processedLeadIds?: string[];
  conflicts?: number;
  campaignConflict?: { campaignId: string; queueName: string | null; leadId: string; branchId: string };
};
const leadId = z.string().uuid();
const branchId = z.string().uuid();
const brokerId = z.string().uuid();

/**
 * The transaction/queue insertion is the user-visible commit.  Processor work
 * and cross-tab reconciliation must never keep a Server Action pending.
 */
function continueLeadDistributionAfterResponse(input: {
  tenantId: string;
  leadId: string;
  actorId: string;
  branchId?: string;
}) {
  // Confirma a mutação do commit na UI imediatamente (o commit já aconteceu).
  void publishLeadInvalidation({
    tenantId: input.tenantId,
    actorId: input.actorId,
    branchIds: input.branchId ? [input.branchId] : undefined,
  }).catch(() => {});

  scheduleAfterResponse("lead-distribution-processor", async () => {
    const result = await runLeadDistributionProcessor({
      tenantId: input.tenantId,
      leadId: input.leadId,
      limit: 1,
    });
    // Revalida com o estado PÓS-processamento para que todas as superfícies
    // vejam a oferta/atribuição real, não o estado do commit.
    void publishLeadInvalidation({
      tenantId: input.tenantId,
      actorId: input.actorId,
      branchIds: input.branchId ? [input.branchId] : undefined,
    }).catch(() => {});
    console.info("[lead-distribution] after_response_processed", {
      tenantId: input.tenantId,
      leadId: input.leadId,
      assigned: result.assigned,
      offered: result.offered,
      deferred: result.deferred,
      failed: result.failed,
      skipped: result.skipped,
    });
  });
  scheduleAfterResponse("lead-assignment-effects", async () => {
    await runLeadEffectOutboxProcessor({ tenantId: input.tenantId, leadId: input.leadId, limit: 5 });
  });
}

const distributionPolicySchema = z.object({
  excludedBrokerIds: z.array(z.string().uuid()).default([]),
  excludedBranchIds: z.array(z.string().uuid()).default([]),
  ranking: z.object({
    enabled: z.boolean(),
    conversionWeight: z.number().int().min(0).max(100),
    slaWeight: z.number().int().min(0).max(100),
    manualPriorityWeight: z.number().int().min(0).max(100),
  }),
});

export async function saveDistributionPolicyAction(
  input: unknown,
): Promise<{ success: boolean; error?: string }> {
  const parsed = distributionPolicySchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "Revise as regras de distribuição." };
  const total =
    parsed.data.ranking.conversionWeight +
    parsed.data.ranking.slaWeight +
    parsed.data.ranking.manualPriorityWeight;
  if (total > 100)
    return { success: false, error: "Os pesos do ranking não podem ultrapassar 100." };
  try {
    const context = await getRequiredTenantContext();
    await requireCargoCapability(context, "distribution_settings_manage");
    // Resolve the complete server-side capability set (including custom roles)
    // before evaluating distribution-settings authorization. The legacy adapter
    // intentionally exposes only `acessar_leads` and would make this specific
    // capability appear missing even for an authorized actor.
    const accessContext = await resolveAccessContext(context);
    const legacyAllowed = context.role === "director";

    await evaluateShadowAuthorization({
      operationKey: "lead_distribution.policy_update",
      legacyAllowed,
      context: accessContext,
      capability: "distribution_settings_manage",
      resource: { tenantId: context.tenantId, unitId: null, teamId: null, ownerUserId: null },
    });

    if (context.role !== "director" && !accessContext.canAccessAllUnits)
      return { success: false, error: "Apenas o Diretor pode alterar a política de distribuição." };
    const db = getDatabase();
    const now = new Date();
    const [existing] = await db
      .select({
        id: schema.leadDistributionPolicies.id,
        version: schema.leadDistributionPolicies.version,
      })
      .from(schema.leadDistributionPolicies)
      .where(
        and(
          eq(schema.leadDistributionPolicies.tenantId, context.tenantId),
          isNull(schema.leadDistributionPolicies.queueId),
        ),
      )
      .limit(1);
    if (existing)
      await db
        .update(schema.leadDistributionPolicies)
        .set({
          policy: parsed.data,
          version: existing.version + 1,
          updatedBy: context.userId,
          updatedAt: now,
        })
        .where(eq(schema.leadDistributionPolicies.id, existing.id));
    else
      await db.insert(schema.leadDistributionPolicies).values({
        id: randomUUID(),
        tenantId: context.tenantId,
        enabled: true,
        policy: parsed.data,
        updatedBy: context.userId,
        createdAt: now,
        updatedAt: now,
      });
    await db.insert(schema.auditLogs).values({
      id: randomUUID(),
      userId: context.userId,
      entidade: "lead_distribution_policy",
      entidadeId: existing?.id ?? context.tenantId,
      acao: "distribution_policy.updated",
    });
    return { success: true };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "Não foi possível salvar a política.",
    };
  }
}


/** Contexto com a trava do cargo (04/11, F2): sem cargo, igual a getRequiredTenantContext. */
async function contextoComCargo(permission: Parameters<typeof requireCargoCapability>[1]) {
  const context = await getRequiredTenantContext();
  await requireCargoCapability(context, permission);
  return context;
}

export async function saveDistributionQueueAction(input: unknown) {
  try {
    const result = await saveDistributionQueue(await contextoComCargo("lead_queues_manage"), input);
    return {
      success: true,
      id: result.id,
      warning: result.warning,
      message: result.created ? "Fila criada e pronta para receber regras." : "Fila atualizada.",
    };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Não foi possível salvar a fila." };
  }
}

export async function syncDutySchedulesIntoQueueAction(input: { queueId: string; scheduleIds: string[] }) {
  try {
    await syncDutySchedulesIntoQueue(await contextoComCargo("lead_queues_manage"), input.queueId, input.scheduleIds);
    return { success: true };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Não foi possível vincular o plantão à fila." };
  }
}

export async function deleteDistributionQueueAction(queueId: string) {
  try {
    await deleteDistributionQueue(await contextoComCargo("lead_queues_manage"), queueId);
    return { success: true, message: "Fila removida com sucesso." };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Não foi possível excluir a fila." };
  }
}

export type QueueDependencyInfo = {
  campaignRoutes: Array<{ campaignId: string; campaignName: string | null }>; adRoutes: Array<{ adId: string; adName: string | null }>; queuedLeads: number;
};

export async function getQueueDependenciesAction(queueId: string): Promise<{ success: boolean; dependencies?: QueueDependencyInfo; error?: string }> {
  try {
    const context = await getRequiredTenantContext();
    await requireCargoCapability(context, "lead_queues_manage");
    const deps = await getQueueDependencies(context, queueId);
    return { success: true, dependencies: deps };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Não foi possível verificar dependências da fila." };
  }
}

export async function forceDeleteQueueAction(queueId: string) {
  try {
    await forceDeleteQueue(await contextoComCargo("lead_queues_manage"), queueId);
    return { success: true, message: "Fila excluída e dependências desvinculadas." };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Não foi possível forçar a exclusão da fila." };
  }
}

export async function deleteMetaCampaignQueueRouteAction(campaignId: string) {
  try {
    const route = await deleteMetaCampaignQueueRoute(await contextoComCargo("distribution_settings_manage"), campaignId);
    return { success: true, route, message: "Regra de campanha removida. A campanha voltará a usar a fila geral." };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Não foi possível remover a regra da campanha." };
  }
}

export async function deleteMetaAdQueueRouteAction(adId: string) {
  try {
    const route = await deleteMetaAdQueueRoute(await contextoComCargo("distribution_settings_manage"), adId);
    return { success: true, route, message: "Regra de anúncio removida. O anúncio voltará a usar a fila geral." };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Não foi possível remover a regra do anúncio." };
  }
}

export async function simulateDistributionAction(input: unknown) {
  try {
    return { success: true, ...(await simulateDistribution(await contextoComCargo("lead_queues_view"), input)) };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Não foi possível simular a distribuição." };
  }
}

/** Screens that show where a campaign's leads go: they must not keep the old destination after a change. */
function revalidateCampaignDestinations() {
  revalidatePath("/marketing/campanhas", "layout");
  revalidatePath("/leads/distribuicao");
}

export async function saveMetaCampaignQueueRouteAction(input: unknown) {
  try {
    const route = await saveMetaCampaignQueueRoute(await contextoComCargo("distribution_settings_manage"), input);
    revalidateCampaignDestinations();
    return { success: true, route, message: "Fila de distribuição da campanha atualizada." };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Não foi possível salvar a regra da campanha." };
  }
}

export async function saveMetaAdQueueRouteAction(input: unknown) {
  try {
    const route = await saveMetaAdQueueRoute(await contextoComCargo("distribution_settings_manage"), input);
    revalidateCampaignDestinations();
    return { success: true, route, message: "Regra de anúncio atualizada." };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Não foi possível salvar a regra do anúncio." };
  }
}

export async function retryLeadEffectAction(formData: FormData) {
  const parsed = z.string().uuid().safeParse(formData.get("effectId"));
  if (!parsed.success) throw new Error("Efeito inválido.");
  const context = await getRequiredTenantContext();
  await requireCargoCapability(context, "leads_assign");
  if (isOutsideManagerScope(context.role, context.jobTitle)) throw new Error(MANAGER_DISTRIBUTION_REFUSAL);
  if (context.role !== "director" && context.role !== "manager")
    throw new Error("Sem permissão para reprocessar efeitos.");
  const [effect] = await getDatabase()
    .select({ id: schema.leadEffectOutbox.id, branchId: schema.leads.branchId })
    .from(schema.leadEffectOutbox)
    .innerJoin(schema.leads, eq(schema.leadEffectOutbox.leadId, schema.leads.id))
    .where(
      and(
        eq(schema.leadEffectOutbox.id, parsed.data),
        eq(schema.leadEffectOutbox.tenantId, context.tenantId),
        eq(schema.leads.tenantId, context.tenantId),
      ),
    )
    .limit(1);
  if (!effect || (context.role === "manager" && !isContextUnit(context, effect.branchId)))
    throw new Error("Efeito não encontrado no seu escopo.");
  const retried = await retryLeadEffectForTenant({
    tenantId: context.tenantId,
    effectId: effect.id,
  });
  if (!retried) throw new Error("Este efeito não está disponível para reprocessamento.");
  await getDatabase().insert(schema.auditLogs).values({
    id: randomUUID(),
    userId: context.userId,
    entidade: "lead_effect_outbox",
    entidadeId: effect.id,
    acao: "lead_effect.retry_requested",
  });
}

export async function routeLeadToBranchAction(
  _previous: DistributionActionState,
  formData: FormData,
): Promise<DistributionActionState> {
  const mutationId = randomUUID();
  const parsed = z
    .object({ leadId, branchId, reason: z.string().trim().min(3).max(200).optional(), overrideCampaign: z.coerce.boolean().optional() })
    .safeParse({
      leadId: formData.get("leadId"),
      branchId: formData.get("branchId"),
      reason: String(formData.get("reason") ?? "") || undefined,
      overrideCampaign: formData.get("overrideCampaign") === "true" ? true : undefined,
    });
  if (!parsed.success)
    return { mutationId, error: parsed.error.issues[0]?.message ?? "Selecione uma unidade válida." };
  try {
    const context = await getRequiredTenantContext();
    await requireCargoCapability(context, "leads_route_to_unit");
    if ((await getSystemSetting("feature_lead_management_actions_enabled")) === "false") throw new Error("As ações de gestão de leads estão desativadas pelo Super-admin.");
    const result = await routeLeadToBranch(
      context,
      parsed.data.leadId,
      parsed.data.branchId,
      parsed.data.reason,
      true,
    );
    if (result.status === "campaign_conflict")
      return {
        mutationId,
        error: "Este lead pertence a uma campanha vinculada a outra fila.",
        campaignConflict: { campaignId: result.campaignId, queueName: result.queueName, leadId: parsed.data.leadId, branchId: parsed.data.branchId },
      };
    if (result.status !== "routed")
      return {
        mutationId,
        error:
          result.status === "conflict"
            ? result.code === "LEAD_ALREADY_IN_SERVICE" ? "Este lead já está em atendimento e não pode mudar de unidade." : "Este lead não está disponível para reatribuição."
            : "A unidade não pode receber leads agora.",
      };
    await enqueueLeadDistributionJob({ tenantId: context.tenantId, leadId: parsed.data.leadId });
    continueLeadDistributionAfterResponse({
      tenantId: context.tenantId,
      leadId: parsed.data.leadId,
      actorId: context.userId,
      branchId: parsed.data.branchId,
    });
    return {
      success: true,
      mutationId,
      message: "Lead enviado para a unidade. A distribuição seguirá em segundo plano.",
      entity: {
        leadId: parsed.data.leadId,
        branchId: parsed.data.branchId,
        corretorId: null,
        distributionStatus: result.queueId ? "queued" : "unassigned",
      },
    };
  } catch (error) {
    return {
      mutationId,
      error:
        error instanceof Error ? error.message : "Não foi possível enviar o lead para a unidade.",
    };
  }
}

export async function assignLeadToBrokerAction(
  _previous: DistributionActionState,
  formData: FormData,
): Promise<DistributionActionState> {
  const mutationId = randomUUID();
  const parsed = z
    .object({ leadId, brokerId, reason: z.string().trim().min(3).max(200).optional(), assignmentMode: z.enum(["direct", "offer"]).optional() })
    .safeParse({
      leadId: formData.get("leadId"),
      brokerId: formData.get("brokerId"),
      reason: String(formData.get("reason") ?? "") || undefined,
      assignmentMode: formData.get("assignmentMode") || undefined,
    });
  if (!parsed.success)
    return { mutationId, error: parsed.error.issues[0]?.message ?? "Selecione um corretor válido." };
  try {
    const context = await getRequiredTenantContext();
    await requireCargoCapability(context, "leads_assign");
    if ((await getSystemSetting("feature_lead_management_actions_enabled")) === "false") return { mutationId, error: "As ações de gestão de leads estão desativadas pelo Super-admin." };
    if (parsed.data.assignmentMode) {
      const enabled = (await getSystemSetting("feature_manual_lead_assignment_offer_choice_enabled")) !== "false";
      if (!enabled) return { mutationId, error: "A escolha de oferta foi desativada pelo Super-admin. Atualize a página e tente novamente." };

      if (parsed.data.assignmentMode === "offer") {
        const offered = await offerLeadToBrokerManually(context, parsed.data.leadId, parsed.data.brokerId);
        if (offered.status === "conflict") return { mutationId, error: offered.reason };
        if (offered.status === "fallback") {
          const fallback = await enqueueAndProcessLeadDistribution({
            tenantId: context.tenantId,
            leadId: parsed.data.leadId,
            source: "manual_offer_delivery_failed",
          });
          continueLeadDistributionAfterResponse({ tenantId: context.tenantId, leadId: parsed.data.leadId, actorId: context.userId });
          return {
            success: true,
            mutationId,
            message: `${offered.reason}${fallback?.offered ? " A distribuição normal já iniciou outra oferta." : ""}`,
            entity: { leadId: parsed.data.leadId, corretorId: null, distributionStatus: "queued" },
          };
        }
        await enqueueLeadDistributionJob({ tenantId: context.tenantId, leadId: parsed.data.leadId, runAfter: offered.expiresAt });
        void publishLeadInvalidation({ tenantId: context.tenantId, actorId: context.userId, branchIds: undefined }).catch(() => {});
        return {
          success: true,
          mutationId,
          message: "Oferta enviada ao corretor. O lead volta à distribuição normal se não houver aceite no prazo configurado.",
          entity: { leadId: parsed.data.leadId, corretorId: parsed.data.brokerId, distributionStatus: "assigned" },
        };
      }
    }
    const result = await assignLeadToBroker(
      context,
      parsed.data.leadId,
      parsed.data.brokerId,
      undefined,
      parsed.data.reason,
      undefined,
      undefined,
      parsed.data.assignmentMode === "direct" ? { skipBrokerWhatsApp: true, requireUnassigned: true } : undefined,
    );
    if (result.status !== "assigned") return { mutationId, error: result.reason };
    continueLeadDistributionAfterResponse({
      tenantId: context.tenantId,
      leadId: parsed.data.leadId,
      actorId: context.userId,
    });
    return {
      success: true,
      mutationId,
      message: "Lead atribuído ao corretor. O aviso seguirá em segundo plano.",
      entity: {
        leadId: parsed.data.leadId,
        corretorId: parsed.data.brokerId,
        distributionStatus: "assigned",
      },
    };
  } catch (error) {
    return { mutationId, error: error instanceof Error ? error.message : "Não foi possível atribuir o lead." };
  }
}

export async function routeAndAssignLeadAction(
  _previous: DistributionActionState,
  formData: FormData,
): Promise<DistributionActionState> {
  const mutationId = randomUUID();
  const parsed = z
    .object({ leadId, branchId, brokerId, reason: z.string().trim().min(3).max(200).optional() })
    .safeParse({
      leadId: formData.get("leadId"),
      branchId: formData.get("branchId"),
      brokerId: formData.get("brokerId"),
      reason: String(formData.get("reason") ?? "") || undefined,
    });
  if (!parsed.success) return { mutationId, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  try {
    const context = await getRequiredTenantContext();
    await requireCargoCapability(context, "leads_assign");
    if (context.role !== "director")
      return { mutationId, error: "Apenas Diretores podem rotear e atribuir em uma única operação." };
    if ((await getSystemSetting("feature_lead_management_actions_enabled")) === "false") return { mutationId, error: "As ações de gestão de leads estão desativadas pelo Super-admin." };
    const result = await routeLeadToBranchAndAssignBroker(
      context,
      parsed.data.leadId,
      parsed.data.branchId,
      parsed.data.brokerId,
      parsed.data.reason,
    );
    if (result.status !== "assigned") return { mutationId, error: result.reason };
    await enqueueLeadDistributionJob({ tenantId: context.tenantId, leadId: parsed.data.leadId });
    continueLeadDistributionAfterResponse({
      tenantId: context.tenantId,
      leadId: parsed.data.leadId,
      actorId: context.userId,
      branchId: parsed.data.branchId,
    });
    return {
      success: true,
      mutationId,
      message: "Lead roteado e atribuído. O aviso seguirá em segundo plano.",
      entity: {
        leadId: parsed.data.leadId,
        branchId: parsed.data.branchId,
        corretorId: parsed.data.brokerId,
        distributionStatus: "assigned",
      },
    };
  } catch (error) {
    return {
      mutationId,
      error: error instanceof Error ? error.message : "Não foi possível processar a operação.",
    };
  }
}export async function distributeLeadAutomaticallyAction(
  _previous: DistributionActionState,
  formData: FormData,
): Promise<DistributionActionState> {
  const mutationId = randomUUID();
  const parsed = leadId.safeParse(formData.get("leadId"));
  if (!parsed.success) return { mutationId, error: "Lead inválido." };
  try {
    const context = await getRequiredTenantContext();
    // Um job ativo com runAfter futuro (ex.: AWAITING_BROKER_ACCEPTANCE) faz o
    // insert com onConflictDoNothing ser ignorado; sem o wake, o "Auto" não
    // tem efeito nenhum. O processador roda logo após a resposta.
    await enqueueLeadDistributionJob({ tenantId: context.tenantId, leadId: parsed.data });
    await wakeLeadDistributionJob(context.tenantId, parsed.data);
    // Confirma o enfileiramento na UI imediatamente; a reconciliação de dados
    // revalida depois que o processador alterar o estado real do lead.
    void publishLeadInvalidation({
      tenantId: context.tenantId,
      actorId: context.userId,
    }).catch(() => {});
    scheduleAfterResponse("lead-distribution-auto", async () => {
      const result = await runLeadDistributionProcessor({
        tenantId: context.tenantId,
        leadId: parsed.data,
        limit: 1,
      });
      // Revalida com o estado PÓS-processamento (oferta criada, atribuído ou
      // motivo de fila), não com o estado do commit.
      void publishLeadInvalidation({
        tenantId: context.tenantId,
        actorId: context.userId,
      }).catch(() => {});
      console.info("[lead-distribution] auto_action_processed", {
        tenantId: context.tenantId,
        leadId: parsed.data,
        actorId: context.userId,
        assigned: result.assigned,
        offered: result.offered,
        deferred: result.deferred,
        failed: result.failed,
        skipped: result.skipped,
      });
    });
    return {
      success: true,
      mutationId,
      message: "Distribuição automática iniciada. A lista se atualiza ao concluir.",
      entity: {
        leadId: parsed.data,
        corretorId: null,
        distributionStatus: "queued",
      },
    };
  } catch (error) {
    return {
      mutationId,
      error: error instanceof Error ? error.message : "Não foi possível distribuir o lead.",
    };
  }
}

export async function distributeAllUnassignedLeadsAction(): Promise<DistributionActionState> {
  const mutationId = randomUUID();

  try {
    const context = await getRequiredTenantContext();
    await requireCargoCapability(context, "leads_assign");
    if (isOutsideManagerScope(context.role, context.jobTitle)) return { mutationId, error: MANAGER_DISTRIBUTION_REFUSAL };
    if (context.role !== "director" && context.role !== "manager") {
      return { mutationId, error: "Você não pode iniciar a distribuição de todos os leads." };
    }

    const db = getDatabase();
    const unassignedLeads = await db
      .select({
        id: schema.leads.id,
        status: schema.leads.status,
        distributionStatus: schema.leads.distributionStatus,
        qualificationState: schema.leads.qualificationState,
        qualificationStatus: schema.leads.qualificationStatus,
        queueHoldsColdLeads: queueHoldsColdLeadsSql(),
      })
      .from(schema.leads)
      .where(and(
        eq(schema.leads.tenantId, context.tenantId),
        isNull(schema.leads.corretorId),
        isNull(schema.leads.deletedAt),
        isNull(schema.leads.archivedAt),
        context.role === "manager" && context.branchId
          ? inContextUnit(schema.leads.branchId, context)
          : undefined,
      ));

    const candidateIds = selectBulkDistributionCandidateIds(unassignedLeads, await isHotLeadEarlyDistributionEnabled());
    if (!candidateIds.length) {
      return {
        success: true,
        mutationId,
        processed: 0,
        message: "Não há leads operacionais prontos para distribuição.",
      };
    }

    const now = new Date();
    await db.transaction(async (tx) => {
      await tx
        .update(schema.leads)
        .set({
          distributionStatus: "queued",
          assignmentSource: "system_recovery",
          distributionUpdatedAt: now,
          updatedAt: now,
        })
        .where(and(
          eq(schema.leads.tenantId, context.tenantId),
          inArray(schema.leads.id, candidateIds),
          isNull(schema.leads.corretorId),
          isNull(schema.leads.archivedAt),
        ));

      // A manual recovery starts a new generation of work. Supersede only
      // queued/retrying jobs for these leads; a live processing lease is left
      // untouched so two workers can never own the same lead concurrently.
      await tx
        .update(schema.leadDistributionJobs)
        .set({
          status: "superseded",
          completedAt: now,
          lockedAt: null,
          lockedBy: null,
          leaseExpiresAt: null,
          lastErrorCode: "SUPERSEDED_BY_RECOVERY",
          lastErrorMessage: "Processo antigo encerrado para iniciar uma recuperação idempotente.",
          updatedAt: now,
        })
        .where(and(
          eq(schema.leadDistributionJobs.tenantId, context.tenantId),
          inArray(schema.leadDistributionJobs.leadId, candidateIds),
          inArray(schema.leadDistributionJobs.status, ["pending", "retrying"]),
        ));

      await tx.insert(schema.auditLogs).values({
        id: randomUUID(),
        userId: context.userId,
        entidade: "lead_distribution",
        entidadeId: context.tenantId,
        acao: "lead.bulk_distribution_requested",
      });
    });

    // Bulk work: 2 at a time on the background DB sockets, so the pages keep theirs (24/10).
    await runInBackgroundPool(() => runWithConcurrency(candidateIds, 2, async (id) => {
      await enqueueLeadDistributionJob({ tenantId: context.tenantId, leadId: id });
    }));

    void publishLeadInvalidation({
      tenantId: context.tenantId,
      actorId: context.userId,
      branchIds: context.role === "manager" && context.branchId ? [context.branchId] : undefined,
    }).catch(() => {});

    // Ownership recovery is a 24/7 operation. The Meta outbox applies its own
    // policy/window; the lead must never remain unassigned because of a clock.
    const initialDistribution = await runLeadDistributionProcessor({
      tenantId: context.tenantId,
      limit: Math.min(candidateIds.length, 25),
    });
    const initialDelivery = { processed: 0, sent: 0, failed: 0, retried: 0 };
    if (initialDistribution?.outboundMessageIds.length) {
      await runInBackgroundPool(() => runWithConcurrency(initialDistribution.outboundMessageIds, 2, async (outboundMessageId) => {
        const delivery = await processMetaOutboundBatch(1, context.tenantId, outboundMessageId);
        initialDelivery.processed += delivery.processed;
        initialDelivery.sent += delivery.sent;
        initialDelivery.failed += delivery.failed;
        initialDelivery.retried += delivery.retried;
      }));
    }

    scheduleAfterResponse("lead-distribution-bulk-recovery", async () => {
      const maxPasses = Math.min(Math.ceil(candidateIds.length / 25), 8);
      for (let pass = 0; pass < maxPasses; pass += 1) {
        const result = await runLeadDistributionProcessor({
          tenantId: context.tenantId,
          limit: 100,
        });
        if (result.claimed === 0) break;
      }
    });

    return {
      success: true,
      mutationId,
      processed: candidateIds.length,
      processedLeadIds: candidateIds,
      message: initialDelivery?.sent
          ? `${initialDelivery.sent} oferta${initialDelivery.sent === 1 ? " foi enviada" : "s foram enviadas"} agora. Os demais leads continuam na fila automática.`
          : initialDistribution?.offered
            ? `${initialDistribution.offered} oferta${initialDistribution.offered === 1 ? " foi criada" : "s foram criadas"}, mas o canal ainda não confirmou o envio. O sistema continuará tentando.`
            : `Nenhuma oferta foi enviada agora. Os ${candidateIds.length} leads continuam na fila automática para nova tentativa.`,
    };
  } catch (error) {
    return {
      mutationId,
      error: error instanceof Error
        ? error.message
        : "Não foi possível iniciar a distribuição dos leads.",
    };
  }
}

/**
 * Removes stale operational items from the distribution surface without
 * deleting their customer data. The server re-queries the complete tenant
 * scope so a client cannot narrow or expand the operation with forged IDs.
 */
export async function archiveUnassignedLeadsAction(
  _previous: DistributionActionState,
  formData: FormData,
): Promise<DistributionActionState> {
  const mutationId = randomUUID();

  try {
    const context = await getRequiredTenantContext();
    await requireCargoCapability(context, "leads_bulk_assign");
    if (context.role !== "director") {
      return { mutationId, error: "Apenas o Diretor pode arquivar leads sem distribuição." };
    }

    const archiveScope = z.enum(["all", "period", "status"]).catch("all").parse(
      String(formData.get("archiveScope") ?? "all"),
    );
    const periodDays = z.coerce.number().int().min(1).max(3650).catch(30).parse(
      formData.get("archivePeriodDays") ?? 30,
    );
    const archiveStatus = z.enum(["all", "operational", "lost", "disqualified"]).catch("all").parse(
      String(formData.get("archiveStatus") ?? "all"),
    );
    const db = getDatabase();
    const archiveConditions = [
      eq(schema.leads.tenantId, context.tenantId),
      isNull(schema.leads.corretorId),
      isNull(schema.leads.deletedAt),
      isNull(schema.leads.archivedAt),
    ];
    if (archiveScope === "period") {
      archiveConditions.push(gte(schema.leads.createdAt, new Date(Date.now() - periodDays * 24 * 60 * 60 * 1000)));
    }
    if (archiveScope === "status" && archiveStatus === "operational") {
      archiveConditions.push(ne(schema.leads.status, "lost"));
      archiveConditions.push(or(isNull(schema.leads.qualificationStatus), ne(schema.leads.qualificationStatus, "disqualified"))!);
    } else if (archiveScope === "status" && archiveStatus === "lost") {
      archiveConditions.push(eq(schema.leads.status, "lost"));
    } else if (archiveScope === "status" && archiveStatus === "disqualified") {
      archiveConditions.push(eq(schema.leads.qualificationStatus, "disqualified"));
    }
    const candidates = await db
      .select({ id: schema.leads.id })
      .from(schema.leads)
      .where(and(...archiveConditions));

    if (!candidates.length) {
      return {
        success: true,
        mutationId,
        processed: 0,
        message: "Não há leads sem distribuição para arquivar.",
      };
    }

    const candidateIds = candidates.map((candidate) => candidate.id);
    const now = new Date();
    const archivedIds = await db.transaction(async (tx) => {
      const archived = await tx
        .update(schema.leads)
        .set({ archivedAt: now, archivedBy: context.userId, updatedAt: now })
        .where(and(
          eq(schema.leads.tenantId, context.tenantId),
          inArray(schema.leads.id, candidateIds),
          isNull(schema.leads.corretorId),
          isNull(schema.leads.deletedAt),
          isNull(schema.leads.archivedAt),
        )).returning({ id: schema.leads.id });

      const ids = archived.map((lead) => lead.id);
      if (!ids.length) return ids;

      await tx
        .update(schema.leadDistributionJobs)
        .set({
          status: "superseded",
          completedAt: now,
          lockedAt: null,
          lockedBy: null,
          leaseExpiresAt: null,
          lastErrorCode: "LEAD_ARCHIVED",
          lastErrorMessage: "Lead arquivado pelo Diretor; removido da distribuição.",
          updatedAt: now,
        })
        .where(and(
          eq(schema.leadDistributionJobs.tenantId, context.tenantId),
          inArray(schema.leadDistributionJobs.leadId, ids),
          inArray(schema.leadDistributionJobs.status, ["pending", "retrying"]),
        ));

      await tx.insert(schema.auditLogs).values({
        id: randomUUID(),
        userId: context.userId,
        entidade: "lead_distribution",
        entidadeId: context.tenantId,
        acao: `lead.bulk_archived:${ids.length}`,
      });
      return ids;
    });

    if (!archivedIds.length) {
      return {
        success: true,
        mutationId,
        processed: 0,
        message: "Os leads foram atualizados por outra operação; nada novo foi arquivado.",
      };
    }

    revalidatePath("/leads/distribuicao");
    void publishLeadInvalidation({ tenantId: context.tenantId, actorId: context.userId }).catch(() => {});

    return {
      success: true,
      mutationId,
      processed: archivedIds.length,
      processedLeadIds: archivedIds,
      message: `${archivedIds.length} lead${archivedIds.length === 1 ? " foi arquivado" : "s foram arquivados"} e removido${archivedIds.length === 1 ? "" : "s"} da distribuição.`,
    };
  } catch (error) {
    return {
      mutationId,
      error: error instanceof Error ? error.message : "Não foi possível arquivar os leads.",
    };
  }
}

export async function distributeLeadBatchAction(
  _previous: DistributionActionState,
  formData: FormData,
): Promise<DistributionActionState> {
  const mutationId = randomUUID();
  const ids = String(formData.get("leadIds") ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  const parsed = z.array(leadId).safeParse(ids);
  if (!parsed.success || !parsed.data.length)
    return { mutationId, error: "Selecione ao menos um lead válido." };
  const branch = branchId.safeParse(formData.get("branchId"));
  if (!branch.success) return { mutationId, error: "Selecione uma unidade." };
  try {
    const context = await getRequiredTenantContext();
    await requireCargoCapability(context, "leads_assign");
    if ((await getSystemSetting("feature_lead_management_actions_enabled")) === "false") return { mutationId, error: "As ações de gestão de leads estão desativadas pelo Super-admin." };
    let processed = 0;
    let conflicts = 0;
    const processedLeadIds: string[] = [];
    const enqueuePromises: Promise<unknown>[] = [];
    for (const id of parsed.data) {
      const result = await routeLeadToBranch(context, id, branch.data, "Distribuição em lote", true);
      if (result.status === "routed") {
        processed += 1;
        processedLeadIds.push(id);
        enqueuePromises.push(
          enqueueLeadDistributionJob({ tenantId: context.tenantId, leadId: id }).catch(() => {}),
        );
      } else {
        conflicts += 1;
      }
    }
    await Promise.allSettled(enqueuePromises);
    void publishLeadInvalidation({
      tenantId: context.tenantId,
      actorId: context.userId,
      branchIds: [branch.data],
    }).catch(() => {});
    scheduleAfterResponse("lead-distribution-batch", () =>
      runLeadDistributionProcessor({ tenantId: context.tenantId, limit: Math.min(parsed.data.length, 10) }),
    );
    return {
      success: conflicts === 0,
      mutationId,
      processed,
      processedLeadIds,
      conflicts,
      message: `${processed} lead${processed === 1 ? "" : "s"} enviado${processed === 1 ? "" : "s"} para a unidade.`,
    };
  } catch (error) {
    return { mutationId, error: error instanceof Error ? error.message : "Não foi possível processar o lote." };
  }
}

export async function assignLeadBatchToBrokerAction(
  _previous: DistributionActionState,
  formData: FormData,
): Promise<DistributionActionState> {
  const mutationId = randomUUID();
  const ids = String(formData.get("leadIds") ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  const parsed = z.array(leadId).safeParse(ids);
  if (!parsed.success || !parsed.data.length)
    return { mutationId, error: "Selecione ao menos um lead válido." };
  const broker = brokerId.safeParse(formData.get("brokerId"));
  if (!broker.success) return { mutationId, error: "Selecione um corretor." };
  const branch = branchId.safeParse(formData.get("branchId"));
  if (!branch.success) return { mutationId, error: "Selecione uma unidade." };
  try {
    const context = await getRequiredTenantContext();
    await requireCargoCapability(context, "leads_assign");
    if ((await getSystemSetting("feature_lead_management_actions_enabled")) === "false") return { mutationId, error: "As ações de gestão de leads estão desativadas pelo Super-admin." };
    const db = getDatabase();
    const leads = await db
      .select({ id: schema.leads.id, branchId: schema.leads.branchId })
      .from(schema.leads)
      .where(
        and(eq(schema.leads.tenantId, context.tenantId), inArray(schema.leads.id, parsed.data)),
      );
    const branchByLead = new Map(leads.map((lead) => [lead.id, lead.branchId]));
    let processed = 0;
    let conflicts = 0;
    const processedLeadIds: string[] = [];
    for (const id of parsed.data) {
      const result = branchByLead.get(id)
        ? await assignLeadToBroker(context, id, broker.data, undefined, "Transferência manual em lote", undefined, branch.data, { manualTransferOverride: true })
        : await routeLeadToBranchAndAssignBroker(
            context,
            id,
            branch.data,
            broker.data,
            "Atribuição em lote",
          );
      if (result.status === "assigned") {
        processed += 1;
        processedLeadIds.push(id);
      }
      else conflicts += 1;
    }
    void publishLeadInvalidation({
      tenantId: context.tenantId,
      actorId: context.userId,
      branchIds: [branch.data],
      brokerIds: [broker.data],
    }).catch(() => {});
    scheduleAfterResponse("lead-assignment-batch-effects", () =>
      runLeadEffectOutboxProcessor({ tenantId: context.tenantId, limit: Math.min(parsed.data.length, 10) }),
    );
    return {
      success: conflicts === 0,
      mutationId,
      processed,
      processedLeadIds,
      conflicts,
      message: `${processed} lead${processed === 1 ? "" : "s"} atribuído${processed === 1 ? "" : "s"} ao corretor.`,
    };
  } catch (error) {
    return { mutationId, error: error instanceof Error ? error.message : "Não foi possível processar o lote." };
  }
}

export type AssignmentHistoryItem = {
  id: string;
  createdAt: string;
  action: string;
  source: string;
  strategy: string | null;
  reason: string | null;
  previousOwnerName: string | null;
  newOwnerName: string | null;
  fromBranchName: string | null;
  toBranchName: string | null;
  actorName: string | null;
};

export async function getLeadAssignmentHistoryAction(inputLeadId: string): Promise<AssignmentHistoryItem[]> {
  const parsed = leadId.safeParse(inputLeadId);
  if (!parsed.success) return [];
  try {
    const context = await getRequiredTenantContext();
    await requireCargoCapability(context, "distribution_audit_view");
    const db = getDatabase();

    const [lead] = await db
      .select({
        id: schema.leads.id,
        tenantId: schema.leads.tenantId,
        branchId: schema.leads.branchId,
        corretorId: schema.leads.corretorId,
        status: schema.leads.status,
        firstContactAt: schema.leads.firstContactAt,
        serviceStartedAt: schema.leads.serviceStartedAt,
      })
      .from(schema.leads)
      .where(and(eq(schema.leads.id, parsed.data), eq(schema.leads.tenantId, context.tenantId)))
      .limit(1);
    if (!lead) return [];

    const accessContext = await resolveAccessContext(context);
    const resource = buildLeadResourceScope(lead);
    const legacyAllowed = context.role === "director"
      || (context.role === "broker" && lead.corretorId === context.userId)
      || (context.role === "manager" && Boolean(context.branchId) && isContextUnit(context, lead.branchId));
    await evaluateShadowAuthorization({
      operationKey: "lead.assignment_history.read",
      legacyAllowed,
      context: accessContext,
      capability: "acessar_leads",
      resource,
    });
    if (!AuthorizationService.can(accessContext, "acessar_leads", resource)) return [];

    const previousOwner = aliasedTable(schema.user, "previous_owner");
    const newOwner = aliasedTable(schema.user, "new_owner");
    const actor = aliasedTable(schema.user, "actor");
    const fromBranch = aliasedTable(schema.branches, "from_branch");
    const toBranch = aliasedTable(schema.branches, "to_branch");

    const events = await db
      .select({
        id: schema.leadDistributionEvents.id,
        createdAt: schema.leadDistributionEvents.createdAt,
        action: schema.leadDistributionEvents.action,
        newOwnerId: schema.leadDistributionEvents.newOwnerId,
        source: schema.leadDistributionEvents.source,
        strategy: schema.leadDistributionEvents.strategy,
        reason: schema.leadDistributionEvents.reason,
        previousOwnerName: previousOwner.name,
        newOwnerName: newOwner.name,
        fromBranchName: fromBranch.name,
        toBranchName: toBranch.name,
        actorName: actor.name,
      })
      .from(schema.leadDistributionEvents)
      .leftJoin(previousOwner, eq(schema.leadDistributionEvents.previousOwnerId, previousOwner.id))
      .leftJoin(newOwner, eq(schema.leadDistributionEvents.newOwnerId, newOwner.id))
      .leftJoin(fromBranch, eq(schema.leadDistributionEvents.fromBranchId, fromBranch.id))
      .leftJoin(toBranch, eq(schema.leadDistributionEvents.toBranchId, toBranch.id))
      .leftJoin(actor, eq(schema.leadDistributionEvents.actorId, actor.id))
      .where(
        and(
          eq(schema.leadDistributionEvents.tenantId, context.tenantId),
          eq(schema.leadDistributionEvents.leadId, parsed.data)
        )
      )
      .orderBy(desc(schema.leadDistributionEvents.createdAt))
      .limit(30);

    const offers = await db
      .select({
        id: schema.leadOffers.id,
        brokerId: schema.leadOffers.brokerId,
        brokerName: schema.user.name,
        status: schema.leadOffers.status,
        offeredAt: schema.leadOffers.offeredAt,
        expiresAt: schema.leadOffers.expiresAt,
        acceptedAt: schema.leadOffers.acceptedAt,
        declinedAt: schema.leadOffers.declinedAt,
      })
      .from(schema.leadOffers)
      .leftJoin(schema.user, eq(schema.leadOffers.brokerId, schema.user.id))
      .where(and(
        eq(schema.leadOffers.tenantId, context.tenantId),
        eq(schema.leadOffers.leadId, parsed.data),
      ))
      .orderBy(desc(schema.leadOffers.offeredAt))
      .limit(30);

    const offerHistory = buildOfferOutcomeHistory(offers, {
      corretorId: lead.corretorId,
      status: lead.status,
      firstContactAt: lead.firstContactAt,
      serviceStartedAt: lead.serviceStartedAt,
    });
    const existingEventKeys = new Set(events.map((event) =>
      `${event.action}:${event.newOwnerId ?? ""}:${event.createdAt.getTime()}`,
    ));
    const combined = [
      ...events.map((event) => ({
        id: event.id,
        createdAt: event.createdAt.toISOString(),
        action: event.action,
        source: event.source,
        strategy: event.strategy ?? null,
        reason: event.reason ?? null,
        previousOwnerName: event.previousOwnerName ?? null,
        newOwnerName: event.newOwnerName ?? null,
        fromBranchName: event.fromBranchName ?? null,
        toBranchName: event.toBranchName ?? null,
        actorName: event.actorName ?? null,
      })),
      ...offerHistory
        .filter((item) => !existingEventKeys.has(`${item.action}:${item.brokerId}:${Date.parse(item.createdAt)}`))
        .map(({ brokerId: _brokerId, ...item }) => item),
    ];

    return combined
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, 30);
  } catch (error) {
    console.error("[getLeadAssignmentHistoryAction] Error:", error);
    return [];
  }
}
