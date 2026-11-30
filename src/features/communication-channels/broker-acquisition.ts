/**
 * Aquisição de corretores (Vinicios, 24/11): quem pede trabalho ou parceria (a mensagem pronta do
 * anúncio de parceria, "tem vaga?", "quero ser corretor") não é cliente. Vira lead na fila
 * "Aquisição Corretores", sem a IA de qualificação, mesmo quando a campanha está com a captura
 * desligada. Na primeira mensagem de um contato novo (entrada do número) e, desde 30/11, em qualquer
 * mensagem durante a qualificação da IA (moveLeadToBrokerAcquisition).
 */
import "server-only";

import { randomUUID } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";

import { getDatabase, schema } from "@/shared/db";
import { detectBrokerRecruitment, isBrokerPartnershipMessage, isBrokerRecruitmentMessage } from "./broker-acquisition-message";

export { detectBrokerRecruitment, isBrokerPartnershipMessage, isBrokerRecruitmentMessage };

export const BROKER_ACQUISITION_QUEUE_SLUG = "aquisicao-corretores";
export const BROKER_ACQUISITION_QUEUE_NAME = "Aquisição Corretores";

/** The queue, created once for the tenant (no unit, no AI); the director sets brokers and rules like any queue. */
export async function ensureBrokerAcquisitionQueue(tenantId: string) {
  const db = getDatabase();
  const find = async () => {
    const [existing] = await db.select({ id: schema.leadQueues.id })
      .from(schema.leadQueues)
      .where(and(eq(schema.leadQueues.tenantId, tenantId), eq(schema.leadQueues.slug, BROKER_ACQUISITION_QUEUE_SLUG), isNull(schema.leadQueues.deletedAt)))
      .limit(1);
    return existing?.id ?? null;
  };
  const existing = await find();
  if (existing) return existing;
  const now = new Date();
  await db.insert(schema.leadQueues).values({
    id: randomUUID(),
    tenantId,
    branchId: null,
    name: BROKER_ACQUISITION_QUEUE_NAME,
    slug: BROKER_ACQUISITION_QUEUE_SLUG,
    aiQualificationEnabled: false,
    // Manual until the director picks who handles partnership requests: the leads wait in the
    // queue instead of being offered to the customer brokers.
    assignmentMode: "manual",
    createdAt: now,
    updatedAt: now,
  }).onConflictDoNothing();
  const created = await find();
  if (!created) throw new Error("Fila Aquisição Corretores não pôde ser criada.");
  return created;
}

export const BROKER_RECRUITMENT_NOTE = "Pediu vaga ou parceria: movido para a fila Aquisição Corretores, sem a IA de qualificação.";

/**
 * Pedido de trabalho ou parceria no meio da qualificação da IA (30/11, caso Adriano): o lead sai da
 * fila de clientes para "Aquisição Corretores", com a IA desligada e aguardando a distribuição da fila
 * (manual até o diretor definir quem atende). Só lead sem corretor de cliente; com corretor, fica onde
 * está. Grava a nota e o evento de distribuição no histórico. Idempotente: já na fila, não faz nada.
 */
export async function moveLeadToBrokerAcquisition(input: { tenantId: string; leadId: string; actorUserId: string; now?: Date }): Promise<{ moved: boolean; queueId: string | null; reason?: "has_broker" | "already_there" | "not_found" }> {
  const db = getDatabase();
  const now = input.now ?? new Date();
  const queueId = await ensureBrokerAcquisitionQueue(input.tenantId);
  const [lead] = await db.select({ corretorId: schema.leads.corretorId, queueId: schema.leads.queueId, branchId: schema.leads.branchId })
    .from(schema.leads)
    .where(and(eq(schema.leads.id, input.leadId), eq(schema.leads.tenantId, input.tenantId)))
    .limit(1);
  if (!lead) return { moved: false, queueId, reason: "not_found" };
  if (lead.corretorId) return { moved: false, queueId, reason: "has_broker" };
  if (lead.queueId === queueId) return { moved: false, queueId, reason: "already_there" };
  const [updated] = await db.update(schema.leads).set({
    queueId,
    qualificationStatus: "ia_disabled",
    distributionStatus: "queued",
    distributionUpdatedAt: now,
    updatedAt: now,
  }).where(and(eq(schema.leads.id, input.leadId), eq(schema.leads.tenantId, input.tenantId), isNull(schema.leads.corretorId))).returning({ id: schema.leads.id });
  if (!updated) return { moved: false, queueId, reason: "has_broker" };
  await db.insert(schema.leadInteractions).values({ id: randomUUID(), leadId: input.leadId, userId: input.actorUserId, tipo: "note", conteudo: BROKER_RECRUITMENT_NOTE });
  await db.insert(schema.leadDistributionEvents).values({
    id: randomUUID(), tenantId: input.tenantId, leadId: input.leadId, fromBranchId: lead.branchId, toBranchId: lead.branchId, fromQueueId: lead.queueId, toQueueId: queueId,
    action: "queued", source: "broker_recruitment", strategy: "rule", reason: BROKER_RECRUITMENT_NOTE, actorId: input.actorUserId, createdAt: now,
  });
  return { moved: true, queueId };
}
