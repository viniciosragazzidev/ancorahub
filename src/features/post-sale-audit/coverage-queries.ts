import "server-only";

import { and, eq, gte, inArray, isNotNull, isNull, lte, type SQL } from "drizzle-orm";
import type { TenantContext } from "@/shared/auth/types";
import { inContextUnit } from "@/shared/auth/unit-scope";
import { getDatabase, schema } from "@/shared/db";
import { summarizePostSaleCoverage, type CoverageLead, type PostSaleCoverage } from "./coverage";

const COVERAGE_LEAD_LIMIT = 3000;
const CHUNK = 500;

/**
 * Cobertura do período: leads aceitos por um corretor entre `from` e `to` e as confirmações (R1, C2) de cada um.
 * Gestor vê a unidade; `brokerId` limita a um corretor (aba Pós-venda do corretor).
 */
export async function loadPostSaleCoverage(context: TenantContext, window: { from: Date; to: Date }, options: { brokerId?: string; now?: Date } = {}): Promise<PostSaleCoverage & { truncated: boolean }> {
  const db = getDatabase();
  const now = options.now ?? new Date();
  const conditions: SQL[] = [
    eq(schema.leads.tenantId, context.tenantId),
    isNull(schema.leads.deletedAt),
    isNotNull(schema.leads.corretorId),
    isNotNull(schema.leads.assignedAt),
    gte(schema.leads.assignedAt, window.from),
    lte(schema.leads.assignedAt, window.to),
  ];
  if (options.brokerId) conditions.push(eq(schema.leads.corretorId, options.brokerId));
  if (context.role === "manager" && context.branchId) conditions.push(inContextUnit(schema.leads.branchId, context));
  const leads = await db.select({ leadId: schema.leads.id, name: schema.leads.nome, brokerName: schema.user.name, assignedAt: schema.leads.assignedAt, status: schema.leads.status })
    .from(schema.leads)
    .leftJoin(schema.user, eq(schema.user.id, schema.leads.corretorId))
    .where(and(...conditions))
    .orderBy(schema.leads.assignedAt)
    .limit(COVERAGE_LEAD_LIMIT + 1);
  const truncated = leads.length > COVERAGE_LEAD_LIMIT;
  const rows = leads.slice(0, COVERAGE_LEAD_LIMIT);
  const surveysByLead = new Map<string, CoverageLead["surveys"]>();
  for (let index = 0; index < rows.length; index += CHUNK) {
    const ids = rows.slice(index, index + CHUNK).map((row) => row.leadId);
    const surveys = await db.select({ leadId: schema.postSaleSurveys.leadId, ruleKey: schema.postSaleSurveys.ruleKey, status: schema.postSaleSurveys.status, skipReason: schema.postSaleSurveys.skipReason, lastReplyAt: schema.postSaleSurveys.lastReplyAt, createdAt: schema.postSaleSurveys.createdAt })
      .from(schema.postSaleSurveys)
      .where(and(eq(schema.postSaleSurveys.tenantId, context.tenantId), inArray(schema.postSaleSurveys.leadId, ids), inArray(schema.postSaleSurveys.ruleKey, ["R1", "C2"])));
    for (const survey of surveys) {
      const list = surveysByLead.get(survey.leadId) ?? [];
      list.push({ ruleKey: survey.ruleKey, status: survey.status, skipReason: survey.skipReason, lastReplyAt: survey.lastReplyAt, createdAt: survey.createdAt });
      surveysByLead.set(survey.leadId, list);
    }
  }
  const coverage = summarizePostSaleCoverage(rows.map((row) => ({
    leadId: row.leadId,
    name: row.name ?? "Lead sem nome",
    brokerName: row.brokerName ?? null,
    assignedAt: row.assignedAt!,
    status: row.status,
    surveys: surveysByLead.get(row.leadId) ?? [],
  })), now);
  return { ...coverage, pending: coverage.pending.slice(0, 50), truncated };
}
