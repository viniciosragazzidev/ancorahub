"use server";

import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";

import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { getDatabase, schema } from "@/shared/db";

import type { BrokerAdContext } from "./broker-ad-context";
import { brokerAdKeys } from "./broker-ad-context";
import { loadBrokerAdContext } from "./broker-ad-context.server";
import { buildLeadScopeWhere } from "./lead-authorization";

export type LeadAdOrigin = { ad: BrokerAdContext | null; queueName: string | null; campaignName: string | null };

const MANAGEMENT_ROLES = new Set(["director", "manager", "supervisor"]);

/**
 * "De onde veio" para a gestão (02/12/2026): o mesmo cartão do corretor (plano anunciado, foto e texto do anúncio)
 * mais a fila e o nome da campanha, que a gestão pode ver. Só lê leads do escopo de quem pede (buildLeadScopeWhere).
 */
export async function getLeadAdOriginAction(leadIdInput: string): Promise<LeadAdOrigin | null> {
  const leadId = z.string().trim().min(1).max(128).safeParse(leadIdInput);
  if (!leadId.success) return null;
  const context = await getRequiredTenantContext();
  if (!MANAGEMENT_ROLES.has(context.role)) return null;
  const db = getDatabase();
  const [lead] = await db.select({
    sourceChannel: schema.leads.sourceChannel,
    sourceAd: schema.leads.sourceAd,
    sourceCampaign: schema.leads.sourceCampaign,
    metaAdId: schema.leads.metaAdId,
    metaCampaignId: schema.leads.metaCampaignId,
    sourceMetadata: schema.leads.sourceMetadata,
    queueName: schema.leadQueues.name,
  }).from(schema.leads)
    .leftJoin(schema.leadQueues, and(eq(schema.leadQueues.id, schema.leads.queueId), eq(schema.leadQueues.tenantId, schema.leads.tenantId)))
    .where(and(eq(schema.leads.id, leadId.data), isNull(schema.leads.deletedAt), buildLeadScopeWhere(context)))
    .limit(1);
  if (!lead) return null;
  const { campaignId } = brokerAdKeys(lead);
  const [ad, campaign] = await Promise.all([
    loadBrokerAdContext(context.tenantId, lead),
    campaignId
      ? db.select({ name: schema.metaCampaigns.name }).from(schema.metaCampaigns)
        .where(and(eq(schema.metaCampaigns.tenantId, context.tenantId), eq(schema.metaCampaigns.campaignId, campaignId))).limit(1)
        .then((rows) => rows[0]?.name ?? null).catch(() => null)
      : Promise.resolve(null),
  ]);
  const campaignName = campaign ?? (lead.sourceCampaign && !/^\d{6,}$/.test(lead.sourceCampaign) ? lead.sourceCampaign : null);
  return { ad, queueName: lead.queueName ?? null, campaignName };
}
