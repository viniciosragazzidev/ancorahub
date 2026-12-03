"use server";
/**
 * Ações das regras de adiantamento (30/11/2026): ler as regras e o catálogo de operadoras, salvar e apagar regra (só
 * diretor), a prévia do limite no formulário "Novo adiantamento" e o vínculo interno/externo do corretor.
 */
import { randomUUID } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { getDatabase, schema } from "@/shared/db";

import { auditActor, auditErp, erpScopeSql, requireErpAccess } from "../access";
import { ErpError } from "../contracts";
import {
  advanceRuleInputSchema,
  BROKER_BONDS,
  motivoDoBloqueio,
  upsertAdvanceRule,
  type AdvanceCheck,
  type AdvanceRule,
  type BrokerBond,
} from "./advance-rules";
import { evaluateAdvanceForSale, getAdvanceRules, getBrokerBond, getRuleCatalog, isBrokerBondReady, saveAdvanceRules, setBrokerBond } from "./advance-rules-server";
import { isContextUnit } from "@/shared/auth/unit-scope";

type Fail = { ok: false; message: string };
function fail(error: unknown, fallback: string): Fail {
  if (error instanceof ErpError) return { ok: false, message: error.message };
  if (error instanceof z.ZodError) return { ok: false, message: "Confira os campos da regra." };
  console.error("erp.rules.failed", { errorType: error instanceof Error ? error.name : "unknown" });
  return { ok: false, message: fallback };
}

export type AdvanceRulesData = {
  rules: AdvanceRule[];
  catalog: Awaited<ReturnType<typeof getRuleCatalog>>;
  /** Quem pode abrir a tela de cadastro de operadoras (Materiais das operadoras: só o diretor). */
  canOpenCatalog: boolean;
  canEdit: boolean;
  bondReady: boolean;
};

/** Quem vê o Financeiro vê as regras; editar é do diretor (fora do "ver como"). */
export async function loadAdvanceRulesAction(): Promise<{ ok: true; data: AdvanceRulesData } | Fail> {
  try {
    const auth = await requireErpAccess("finance", "erp_view_finance");
    const tenantId = auth.context.tenantId;
    const [rules, catalog, bondReady] = await Promise.all([getAdvanceRules(tenantId), getRuleCatalog(auth.context), isBrokerBondReady()]);
    return { ok: true, data: { rules, catalog, canEdit: auth.context.role === "director" && !auth.context.viewAs, bondReady, canOpenCatalog: auth.context.role === "director" } };
  } catch (error) {
    return fail(error, "Não deu para carregar as regras agora.");
  }
}

async function requireRuleEditor() {
  const auth = await requireErpAccess("finance", "erp_view_finance");
  if (auth.context.role !== "director" || auth.context.viewAs) throw new ErpError("Só o diretor cria, muda ou apaga regras.");
  return auth;
}

export async function saveAdvanceRuleAction(raw: unknown): Promise<{ ok: true; rules: AdvanceRule[]; message: string } | Fail> {
  try {
    const auth = await requireRuleEditor();
    const input = advanceRuleInputSchema.parse(raw);
    const tenantId = auth.context.tenantId;
    const catalog = await getRuleCatalog(auth.context);
    const carrier = catalog.find((item) => item.id === input.carrierId);
    if (!carrier) throw new ErpError("Operadora não encontrada nesta empresa.");
    const plan = input.planId ? carrier.plans.find((item) => item.id === input.planId) : null;
    if (input.planId && !plan) throw new ErpError("Plano não encontrado nesta operadora.");
    const rule: AdvanceRule = {
      id: input.id ?? randomUUID(),
      carrierId: carrier.id,
      carrierName: carrier.name,
      planId: plan?.id ?? null,
      planName: plan?.name ?? null,
      carrierSource: carrier.source,
      audience: input.audience,
      effect: input.effect,
      updatedAt: new Date().toISOString(),
      updatedBy: auth.context.userId,
    };
    const rules = upsertAdvanceRule(await getAdvanceRules(tenantId), rule);
    await saveAdvanceRules(tenantId, rules);
    await auditErp(getDatabase(), { tenantId, actorId: auditActor(auth.context), action: "erp.rules.advance_saved", entityType: "erp_rule", entityId: rule.id, metadata: { carrierId: rule.carrierId, planId: rule.planId, audience: rule.audience, effect: rule.effect } });
    revalidatePath("/financeiro/adiantamentos");
    return { ok: true, rules, message: "Regra salva. Vale para os próximos adiantamentos ligados a uma venda." };
  } catch (error) {
    return fail(error, "Não deu para salvar a regra agora.");
  }
}

export async function deleteAdvanceRuleAction(ruleId: string): Promise<{ ok: true; rules: AdvanceRule[]; message: string } | Fail> {
  try {
    const auth = await requireRuleEditor();
    const id = z.string().uuid().parse(ruleId);
    const tenantId = auth.context.tenantId;
    const current = await getAdvanceRules(tenantId);
    const rules = current.filter((rule) => rule.id !== id);
    if (rules.length === current.length) return { ok: true, rules, message: "Esta regra já não existia." };
    await saveAdvanceRules(tenantId, rules);
    await auditErp(getDatabase(), { tenantId, actorId: auditActor(auth.context), action: "erp.rules.advance_deleted", entityType: "erp_rule", entityId: id });
    revalidatePath("/financeiro/adiantamentos");
    return { ok: true, rules, message: "Regra apagada." };
  } catch (error) {
    return fail(error, "Não deu para apagar a regra agora.");
  }
}

export type AdvancePreview = {
  description: string;
  status: AdvanceCheck["status"];
  blockedReason: string | null;
  limitCents: number | null;
  canException: boolean;
  bondLabel: string | null;
  /** A venda não tem operadora em nenhum catálogo nem nas notas: as regras não se aplicam. */
  saleWithoutCarrier: boolean;
  /** "pelo plano do lead" / "pelas notas da venda": a operadora não veio da ligação direta da venda. */
  carrierSourceNote: string | null;
  saleId: string;
  /** O corretor cujo vínculo vale (quem recebe, ou o da venda) e se quem vê pode definir o vínculo dele. */
  bondUserId: string | null;
  canSetBond: boolean;
};

const previewSchema = z.object({
  saleId: z.string().trim().min(1).max(120),
  beneficiaryId: z.string().trim().min(1).max(120).nullable(),
  amountCents: z.number().int().nonnegative().nullable(),
}).strict();

/** O que o formulário mostra ao ligar a venda e digitar o valor. Só leitura; a decisão de verdade é do servidor ao preparar. */
export async function previewAdvanceForSaleAction(raw: unknown): Promise<{ ok: true; data: AdvancePreview } | Fail> {
  try {
    const input = previewSchema.parse(raw);
    const auth = await requireErpAccess("finance", "erp_prepare_finance");
    const tenantId = auth.context.tenantId;
    const db = getDatabase();
    const [sale] = await db.select({ id: schema.sales.id }).from(schema.sales)
      .innerJoin(schema.leads, and(eq(schema.leads.id, schema.sales.leadId), eq(schema.leads.tenantId, tenantId), isNull(schema.leads.deletedAt)))
      .where(and(eq(schema.sales.id, input.saleId), eq(schema.sales.tenantId, tenantId), erpScopeSql(auth.scope, schema.leads.branchId, schema.sales.brokerId))).limit(1);
    if (!sale) throw new ErpError("Venda não encontrada no seu escopo.");
    const evaluation = await evaluateAdvanceForSale(db, tenantId, input);
    if (!evaluation) throw new ErpError("Venda não encontrada.");
    const { check } = evaluation;
    return {
      ok: true,
      data: {
        description: evaluation.description,
        status: check.status,
        blockedReason: check.status === "bloqueado" ? motivoDoBloqueio(check) : null,
        limitCents: check.status === "livre" ? null : check.limitCents,
        canException: auth.context.role === "director" && !auth.context.viewAs,
        bondLabel: evaluation.bond ? (evaluation.bond === "interno" ? "interno" : "externo") : null,
        saleWithoutCarrier: evaluation.sale.carrierSource === null,
        carrierSourceNote: evaluation.sale.carrierSource === "lead" ? "Operadora pelo plano escolhido no lead." : evaluation.sale.carrierSource === "notas" ? "Operadora pelo nome registrado na venda." : null,
        saleId: input.saleId,
        bondUserId: input.beneficiaryId ?? evaluation.sale.brokerId,
        canSetBond: (auth.context.role === "director" || auth.context.role === "manager") && !auth.context.viewAs,
      },
    };
  } catch (error) {
    return fail(error, "Não deu para conferir a regra agora.");
  }
}

const bondSchema = z.object({ userId: z.string().trim().min(1).max(120), bond: z.enum(BROKER_BONDS).nullable() }).strict();

/** Vínculo interno/externo do corretor. Diretor em toda a empresa; gestão só na própria unidade. */
export async function setBrokerBondAction(raw: unknown): Promise<{ ok: true; bond: BrokerBond | null; message: string } | Fail> {
  try {
    const input = bondSchema.parse(raw);
    const context = await getRequiredTenantContext();
    if (context.viewAs) throw new ErpError("A visualização de suporte é somente leitura.");
    if (context.role !== "director" && context.role !== "manager") throw new ErpError("Só a direção e a gestão mudam o vínculo do corretor.");
    const [member] = await getDatabase().select({ branchId: schema.tenantMemberships.branchId, role: schema.tenantMemberships.role })
      .from(schema.tenantMemberships)
      .where(and(eq(schema.tenantMemberships.tenantId, context.tenantId), eq(schema.tenantMemberships.userId, input.userId))).limit(1);
    if (!member || member.role !== "broker") throw new ErpError("Corretor não encontrado nesta empresa.");
    if (context.role === "manager" && !isContextUnit(context, member.branchId)) throw new ErpError("Este corretor é de outra unidade.");
    const saved = await setBrokerBond(context.tenantId, input.userId, input.bond);
    if (!saved) throw new ErpError("O vínculo ainda não está disponível: falta rodar a atualização do banco (migração 0248).");
    await auditErp(getDatabase(), { tenantId: context.tenantId, actorId: auditActor(context), action: "team.broker_bond_updated", entityType: "broker_profile", entityId: input.userId, metadata: { bond: input.bond } });
    revalidatePath(`/equipe/${input.userId}`);
    revalidatePath("/equipe");
    return { ok: true, bond: input.bond, message: input.bond ? `Vínculo salvo: ${input.bond === "interno" ? "interno" : "externo"}.` : "Vínculo removido. Só valem as regras para todos os corretores." };
  } catch (error) {
    return fail(error, "Não deu para salvar o vínculo agora.");
  }
}

/** O vínculo para a gaveta do membro (a lista da equipe não o traz). Quem não edita só vê. */
export async function loadBrokerBondAction(userId: string): Promise<{ ok: true; value: BrokerBond | null; ready: boolean; canEdit: boolean } | Fail> {
  try {
    const id = z.string().trim().min(1).max(120).parse(userId);
    const context = await getRequiredTenantContext();
    if (context.role !== "director" && context.role !== "manager") throw new ErpError("Sem acesso ao vínculo deste corretor.");
    const db = getDatabase();
    const ready = await isBrokerBondReady(db);
    const value = ready ? await getBrokerBond(db, context.tenantId, id) : null;
    return { ok: true, value, ready, canEdit: !context.viewAs };
  } catch (error) {
    return fail(error, "Não deu para ler o vínculo agora.");
  }
}
