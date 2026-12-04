"use server";
/**
 * Ações da Conferência obrigatória (03/12/2026): ler (quem vê o Financeiro), salvar e apagar (diretor e Gerente
 * Financeiro). Guardadas como as taxas: uma lista por empresa nas configurações. Toda mudança fica na auditoria.
 */
import { randomUUID } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getDatabase, schema } from "@/shared/db";

import { auditActor, auditErp, requireErpAccess } from "../access";
import { ErpError } from "../contracts";
import { getRuleCatalog } from "./advance-rules-server";
import { reviewRuleInputSchema, upsertReviewRule, type ReviewRule } from "./review-rules";
import { getReviewRules, saveReviewRules } from "./review-rules-server";

type Fail = { ok: false; message: string };
function fail(error: unknown, fallback: string): Fail {
  if (error instanceof ErpError) return { ok: false, message: error.message };
  if (error instanceof z.ZodError) return { ok: false, message: error.issues[0]?.message ?? "Confira os campos da regra." };
  console.error("erp.review_rules.failed", { errorType: error instanceof Error ? error.name : "unknown" });
  return { ok: false, message: fallback };
}

export type ReviewRulesData = {
  rules: ReviewRule[];
  carriers: Array<{ id: string; name: string }>;
  branches: Array<{ id: string; name: string }>;
  canEdit: boolean;
};

/** Diretor (fora do "ver como" e do Plantão) e Gerente Financeiro, que tem perfil de diretor, editam. */
function canEditRules(context: { role: string; jobTitle?: string | null; viewAs?: unknown }) {
  return context.role === "director" && context.jobTitle !== "plantao" && !context.viewAs;
}

async function branchesOf(tenantId: string) {
  return getDatabase().select({ id: schema.branches.id, name: schema.branches.name }).from(schema.branches)
    .where(and(eq(schema.branches.tenantId, tenantId), eq(schema.branches.status, "active")))
    .orderBy(asc(schema.branches.name));
}

export async function loadReviewRulesAction(): Promise<{ ok: true; data: ReviewRulesData } | Fail> {
  try {
    const auth = await requireErpAccess("finance", "erp_view_finance");
    const tenantId = auth.context.tenantId;
    const [rules, catalog, branches] = await Promise.all([getReviewRules(tenantId), getRuleCatalog(auth.context).catch(() => []), branchesOf(tenantId).catch(() => [])]);
    return { ok: true, data: { rules, carriers: catalog.map((item) => ({ id: item.id, name: item.name })), branches, canEdit: canEditRules(auth.context) } };
  } catch (error) {
    return fail(error, "Não deu para carregar as regras de conferência agora.");
  }
}

async function requireRuleEditor() {
  const auth = await requireErpAccess("finance", "erp_view_finance");
  if (!canEditRules(auth.context)) throw new ErpError("Só o diretor e o Gerente Financeiro mudam as regras de conferência.");
  return auth;
}

function done(rules: ReviewRule[], message: string) {
  revalidatePath("/financeiro/adiantamentos");
  revalidatePath("/financeiro/pagamentos");
  revalidatePath("/financeiro/solicitacoes");
  return { ok: true as const, rules, message };
}

export async function saveReviewRuleAction(raw: unknown): Promise<{ ok: true; rules: ReviewRule[]; message: string } | Fail> {
  try {
    const auth = await requireRuleEditor();
    const input = reviewRuleInputSchema.parse(raw);
    const tenantId = auth.context.tenantId;
    let carrierName: string | null = null;
    if (input.carrierId) {
      const carrier = (await getRuleCatalog(auth.context)).find((item) => item.id === input.carrierId);
      if (!carrier) throw new ErpError("Operadora não encontrada nesta empresa.");
      carrierName = carrier.name;
    }
    let branchName: string | null = null;
    if (input.branchId) {
      const branch = (await branchesOf(tenantId)).find((item) => item.id === input.branchId);
      if (!branch) throw new ErpError("Unidade não encontrada nesta empresa.");
      branchName = branch.name;
    }
    const current = await getReviewRules(tenantId);
    const previous = current.find((rule) => rule.id === input.id);
    const rule: ReviewRule = {
      id: input.id ?? randomUUID(),
      name: input.name,
      active: input.active,
      conditions: {
        // Campos sem tela ainda (corretor, sem venda ou lead, vencimento) ficam como estavam.
        brokerId: previous?.conditions.brokerId ?? null,
        brokerName: previous?.conditions.brokerName ?? null,
        withoutSaleOrLead: previous?.conditions.withoutSaleOrLead ?? false,
        dueAfterDays: previous?.conditions.dueAfterDays ?? null,
        minAmountCents: input.minAmountCents,
        kinds: input.kinds,
        carrierId: input.carrierId,
        carrierName,
        branchId: input.branchId,
        branchName,
        advanceException: input.advanceException,
      },
      updatedAt: new Date().toISOString(),
      updatedBy: auth.context.userId,
    };
    const rules = upsertReviewRule(current, rule);
    await saveReviewRules(tenantId, rules);
    await auditErp(getDatabase(), { tenantId, actorId: auditActor(auth.context), action: "erp.review_rules.saved", entityType: "erp_review_rule", entityId: rule.id, metadata: { name: rule.name, active: rule.active, conditions: rule.conditions } });
    return done(rules, rule.active ? "Regra salva. Vale já na próxima aprovação." : "Regra salva, desligada.");
  } catch (error) {
    return fail(error, "Não deu para salvar a regra agora.");
  }
}

export async function deleteReviewRuleAction(ruleId: string): Promise<{ ok: true; rules: ReviewRule[]; message: string } | Fail> {
  try {
    const auth = await requireRuleEditor();
    const id = z.string().min(1).parse(ruleId);
    const tenantId = auth.context.tenantId;
    const current = await getReviewRules(tenantId);
    const rules = current.filter((rule) => rule.id !== id);
    if (rules.length === current.length) return done(rules, "Esta regra já não existia.");
    await saveReviewRules(tenantId, rules);
    await auditErp(getDatabase(), { tenantId, actorId: auditActor(auth.context), action: "erp.review_rules.deleted", entityType: "erp_review_rule", entityId: id });
    return done(rules, "Regra apagada.");
  } catch (error) {
    return fail(error, "Não deu para apagar a regra agora.");
  }
}
