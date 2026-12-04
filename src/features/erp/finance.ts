import "server-only";
import { and, count, desc, eq, ilike, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import { getDatabase, schema } from "@/shared/db";
import { auditActor, auditErp, erpScopeSql, hasAgencyScope, getErpEffectiveAccess, requireErpAccess, type ErpDatabase, type ErpTransaction } from "./access";
import { ErpError, FINANCIAL_KINDS, assertIndependentReview, commissionSourceConflict, assertNotBeneficiary, canActAlone, financialInputSchema, settlementInputSchema } from "./contracts";
import { firstReviewRule, type ReviewFacts, type ReviewRule } from "./rules/review-rules";
import { getReviewRules } from "./rules/review-rules-server";
import { assertOccurredByToday, assertPaymentCapacity, checkedCents, requireSameRequest, settledCents } from "./ledger";
import { scopedEvidence, scopedFinancialEntry, type ErpAccess } from "./records";
import { scopeIncludes } from "./scope";
import { getEntryOffsets } from "./offset-balances";
import { syncLegacyInstallment } from "./legacy-sync";
import { confirmedSettledSql, openBalanceSql } from "./balances";
import { PAGE_SIZE, pageSchema, periodSchema, uuidSchema } from "./shared";
import { recurringEntryIds } from "./recurring-flags";
import { canPurgeErp } from "./purge";
import { decidirPreparoAdiantamento } from "./rules/advance-rules";
import { ADVANCE_EXCEPTION_ACTION, evaluateAdvanceForSale, getAdvanceExceptions } from "./rules/advance-rules-server";

export async function activePayoutFor(db: ErpDatabase, tenantId: string, entryId: string) {
  const [row] = await db.select({ id: schema.erpPayouts.id }).from(schema.erpPayoutItems).innerJoin(schema.erpPayouts, and(eq(schema.erpPayouts.tenantId, tenantId), eq(schema.erpPayouts.id, schema.erpPayoutItems.payoutId)))
    .where(and(eq(schema.erpPayoutItems.tenantId, tenantId), eq(schema.erpPayoutItems.entryId, entryId), inArray(schema.erpPayouts.status, ["prepared", "approved", "paying"]))).limit(1);
  return row?.id ?? null;
}

const uuid = uuidSchema;
const period = periodSchema;
const reviewSchema = z.object({ id: uuid, expectedVersion: z.number().int().positive(), decision: z.enum(["approve", "reject"]), reason: z.string().trim().min(5).max(300) }).strict();

export async function lockErpTenant(tx: ErpTransaction, tenantId: string) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`erp:${tenantId}`}, 0))`);
}
export async function financialTransaction<T>(capability: "erp_prepare_finance" | "erp_approve_finance", work: (tx: ErpTransaction, auth: ErpAccess) => Promise<T>) {
  // Resolve the authenticated session before reserving a pooled transaction socket.
  const initial = await requireErpAccess("finance", capability);
  return getDatabase().transaction(async (tx) => {
    await lockErpTenant(tx, initial.context.tenantId);
    const auth = await requireErpAccess("finance", capability, tx);
    return work(tx, auth);
  });
}
export async function assertOpenPeriods(db: ErpDatabase, tenantId: string, values: readonly string[]) {
  const periods = [...new Set(values.map((value) => period.parse(value.slice(0, 7))))];
  const [closed] = await db.select({ competence: schema.erpClosings.competence }).from(schema.erpClosings)
    .where(and(eq(schema.erpClosings.tenantId, tenantId), eq(schema.erpClosings.status, "closed"), inArray(schema.erpClosings.competence, periods))).limit(1);
  if (closed) throw new ErpError(`O período ${closed.competence} está fechado. Solicite uma reabertura justificada.`);
}
export async function resolveEntryParties(db: ErpDatabase, auth: ErpAccess, input: z.infer<typeof financialInputSchema>) {
  let branchId = input.branchId; let ownerId = input.beneficiaryId ?? auth.context.userId;
  if (input.saleId) {
    const [sale] = await db.select({ id: schema.sales.id, brokerId: schema.sales.brokerId, branchId: schema.leads.branchId, status: schema.sales.status }).from(schema.sales)
      .innerJoin(schema.leads, and(eq(schema.leads.id, schema.sales.leadId), eq(schema.leads.tenantId, auth.context.tenantId), isNull(schema.leads.deletedAt)))
      .where(and(eq(schema.sales.id, input.saleId), eq(schema.sales.tenantId, auth.context.tenantId), erpScopeSql(auth.scope, schema.leads.branchId, schema.sales.brokerId))).limit(1);
    if (!sale || sale.status !== "active") throw new ErpError("Venda ativa não encontrada no seu escopo.");
    if (input.branchId && input.branchId !== sale.branchId) throw new ErpError("A unidade deve ser a mesma do negócio vinculado.");
    if (input.kind === "broker_commission" && input.beneficiaryId !== sale.brokerId) throw new ErpError("A comissão deve pertencer ao corretor da venda. Repasses diferentes exigem regra validada.");
    branchId = sale.branchId; ownerId = input.kind === "broker_commission" ? sale.brokerId : input.beneficiaryId ?? sale.brokerId;
  }
  if (branchId) {
    const [branch] = await db.select({ id: schema.branches.id }).from(schema.branches).where(and(eq(schema.branches.id, branchId), eq(schema.branches.tenantId, auth.context.tenantId), eq(schema.branches.status, "active"))).limit(1);
    if (!branch) throw new ErpError("Unidade inválida para esta empresa.");
  }
  if (input.beneficiaryId) {
    const [member] = await db.select({ id: schema.tenantMemberships.userId, branchId: schema.tenantMemberships.branchId }).from(schema.tenantMemberships)
      .where(and(eq(schema.tenantMemberships.tenantId, auth.context.tenantId), eq(schema.tenantMemberships.userId, input.beneficiaryId), eq(schema.tenantMemberships.status, "active"))).limit(1);
    if (!member || !scopeIncludes(auth.scope, { branchId: member.branchId, ownerId: member.id })) throw new ErpError("Beneficiário não encontrado no seu escopo.");
    if (!input.saleId) {
      if (branchId && branchId !== member.branchId) throw new ErpError("Confira a unidade do beneficiário.");
      branchId = member.branchId;
    }
  }
  if (!scopeIncludes(auth.scope, { branchId, ownerId })) throw new ErpError("Lançamento fora do seu escopo.");
  return { branchId, ownerId };
}

/** Exceção às regras de adiantamento (30/11/2026): só o diretor, com motivo. */
export type PrepareEntryOptions = { advanceException?: unknown };

/** `preparedBy` is the person who authored the values (e.g. the import author), kept apart from the approver. */
export async function prepareFinancialEntryInTransaction(tx: ErpTransaction, auth: ErpAccess, raw: unknown, originCommissionId: string | null = null, preparedBy: string = auth.context.userId, options: PrepareEntryOptions = {}) {
  const input = financialInputSchema.parse(raw);
  const [existing] = await tx.select({ id: schema.erpFinancialEntries.id, requestId: schema.erpFinancialEntries.requestId }).from(schema.erpFinancialEntries)
    .where(and(eq(schema.erpFinancialEntries.tenantId, auth.context.tenantId), or(eq(schema.erpFinancialEntries.requestId, input.requestId), and(eq(schema.erpFinancialEntries.reference, input.reference), eq(schema.erpFinancialEntries.kind, input.kind))))).limit(1);
  if (existing) { requireSameRequest(existing, input.requestId); await scopedFinancialEntry(tx, auth, existing.id); return existing.id; }
  if (input.kind === "broker_commission" && input.saleId) {
    const others = await tx.select({ reference: schema.erpFinancialEntries.reference, originCommissionId: schema.erpFinancialEntries.originCommissionId }).from(schema.erpFinancialEntries)
      .where(and(eq(schema.erpFinancialEntries.tenantId, auth.context.tenantId), eq(schema.erpFinancialEntries.saleId, input.saleId), eq(schema.erpFinancialEntries.kind, "broker_commission"), ne(schema.erpFinancialEntries.status, "rejected")));
    const conflict = commissionSourceConflict({ reference: input.reference, fromSchedule: Boolean(originCommissionId) }, others.map((row) => ({ reference: row.reference, fromSchedule: Boolean(row.originCommissionId) })));
    if (conflict) throw new ErpError(conflict);
  }
  await assertOpenPeriods(tx, auth.context.tenantId, [input.competence]);
  const parties = await resolveEntryParties(tx, auth, input); const id = crypto.randomUUID();
  // Regras de adiantamento: com a venda ligada, o valor respeita a regra da operadora/plano e do vínculo do corretor.
  let exception: { reason: string; metadata: Record<string, unknown> } | null = null;
  if (input.kind === "advance" && input.saleId) {
    const evaluation = await evaluateAdvanceForSale(tx, auth.context.tenantId, { saleId: input.saleId, beneficiaryId: input.beneficiaryId, amountCents: input.amountCents });
    if (evaluation) {
      const decision = decidirPreparoAdiantamento({ check: evaluation.check, director: auth.context.role === "director" && !auth.context.viewAs, exception: options.advanceException });
      if (!decision.ok) throw new ErpError(decision.message);
      if (decision.exception && evaluation.check.status === "bloqueado") {
        exception = { reason: decision.exception, metadata: { reason: decision.exception, ruleId: evaluation.rule?.id ?? null, effect: evaluation.rule?.effect ?? null, limitCents: evaluation.check.limitCents, amountCents: input.amountCents, blockedBy: evaluation.check.motivo, saleId: input.saleId } };
      }
    }
  }
  // Evidence is uploaded against the newly created entry, then checked at approval.
  if (input.evidenceDocumentId) throw new ErpError("Prepare o lançamento e envie a evidência na ficha financeira.");
  await tx.insert(schema.erpFinancialEntries).values({ id, tenantId: auth.context.tenantId, ...input, ...parties, originCommissionId, createdBy: preparedBy });
  await auditErp(tx, { tenantId: auth.context.tenantId, actorId: auth.context.userId, action: "erp.finance.prepared", entityType: "erp_financial_entry", entityId: id, metadata: { kind: input.kind, amountCents: input.amountCents, competence: input.competence, source: originCommissionId ? "legacy_schedule_conferred" : "conferred" } });
  if (exception) await auditErp(tx, { tenantId: auth.context.tenantId, actorId: auth.context.userId, action: ADVANCE_EXCEPTION_ACTION, entityType: "erp_financial_entry", entityId: id, metadata: exception.metadata });
  return id;
}
export async function prepareFinancialEntry(raw: unknown) { return financialTransaction("erp_prepare_finance", (tx, auth) => prepareFinancialEntryInTransaction(tx, auth, raw)); }

export async function reviewFinancialEntry(raw: unknown) {
  const input = reviewSchema.parse(raw);
  return financialTransaction("erp_approve_finance", async (tx, auth) => {
    const entry = await scopedFinancialEntry(tx, auth, input.id, true);
    if (entry.version !== input.expectedVersion) throw new ErpError("O lançamento mudou. Atualize e confira novamente.");
    if (entry.status !== "submitted") throw new ErpError("Este lançamento já foi revisado.");
    assertIndependentReview(auth.context.userId, entry.createdBy, auth.context);
    if (input.decision === "approve") assertNotBeneficiary(auth.context.userId, entry.beneficiaryId);
    await assertOpenPeriods(tx, auth.context.tenantId, [entry.competence]);
    let reviewRule: ReviewRule | null = null;
    if (input.decision === "approve") {
      // Comprovante só na baixa (04/12/2026): aprovar não exige; se houver, continua conferido.
      if (entry.evidenceDocumentId) await scopedEvidence(tx, auth, entry.evidenceDocumentId, { entryId: entry.id });
      // Regra de conferência obrigatória: o Financeiro não aprova; a Adm, o Gerente Financeiro ou o diretor sim.
      reviewRule = firstReviewRule(await getReviewRules(auth.context.tenantId), await entryReviewFacts(tx, auth.context.tenantId, entry));
      if (reviewRule && auth.context.jobTitle === "finance") throw new ErpError(`Conferência obrigatória pela regra "${reviewRule.name}": a Adm ou o diretor aprova.`);
      // Resolve the authoritative sale and beneficiary again after the preparation.
      await resolveEntryParties(tx, auth, financialInputSchema.parse({ requestId: entry.requestId, reference: entry.reference, kind: entry.kind, saleId: entry.saleId, branchId: entry.branchId, beneficiaryId: entry.beneficiaryId, amountCents: entry.amountCents, dueOn: entry.dueOn, competence: entry.competence, description: entry.description, evidenceDocumentId: entry.evidenceDocumentId }));
    }
    await tx.update(schema.erpFinancialEntries).set({ status: input.decision === "approve" ? "approved" : "rejected", approvedBy: auth.context.userId, approvedAt: new Date(), version: entry.version + 1 })
      .where(and(eq(schema.erpFinancialEntries.id, entry.id), eq(schema.erpFinancialEntries.tenantId, auth.context.tenantId)));
    await auditErp(tx, { tenantId: auth.context.tenantId, actorId: auth.context.userId, action: `erp.finance.${input.decision}`, entityType: "erp_financial_entry", entityId: entry.id, metadata: { reason: input.reason, version: entry.version + 1, selfApproved: entry.createdBy === auth.context.userId, preparedBy: entry.createdBy, reviewRule: reviewRule ? { id: reviewRule.id, name: reviewRule.name } : null } });
    return entry.id;
  });
}
/** Fatos de um lançamento qualquer para as regras de conferência: operadora pela venda, exceção pela solicitação ou pela auditoria. */
async function entryReviewFacts(db: ErpDatabase, tenantId: string, entry: { id: string; requestId: string; amountCents: number | string; kind: string; branchId: string | null; beneficiaryId: string | null; saleId: string | null; dueOn: string | null }): Promise<ReviewFacts> {
  const [sale] = entry.saleId ? await db.select({ carrierName: schema.carriers.name, leadId: schema.sales.leadId }).from(schema.sales)
    .leftJoin(schema.carrierPlans, eq(schema.carrierPlans.id, schema.sales.carrierPlanId))
    .leftJoin(schema.carriers, eq(schema.carriers.id, schema.carrierPlans.carrierId))
    .where(and(eq(schema.sales.id, entry.saleId), eq(schema.sales.tenantId, tenantId))).limit(1) : [];
  const [request] = await db.select({ authorizerRole: schema.commissionRequests.authorizerRole, leadId: schema.commissionRequests.leadId, reviewed: schema.commissionRequests.reviewed, extracted: schema.commissionRequests.extracted })
    .from(schema.commissionRequests).where(and(eq(schema.commissionRequests.id, entry.requestId), eq(schema.commissionRequests.tenantId, tenantId))).limit(1);
  const [exception] = entry.kind === "advance" ? await db.select({ id: schema.erpEvents.id }).from(schema.erpEvents)
    .where(and(eq(schema.erpEvents.tenantId, tenantId), eq(schema.erpEvents.entityId, entry.id), eq(schema.erpEvents.action, ADVANCE_EXCEPTION_ACTION))).limit(1) : [];
  const data = (request?.reviewed ?? request?.extracted) as { carrierName?: string | null } | null | undefined;
  return {
    amountCents: Number(entry.amountCents),
    kind: entry.kind === "advance" ? "advance" : "broker_commission",
    carrierName: sale?.carrierName ?? data?.carrierName ?? null,
    branchId: entry.branchId,
    advanceException: entry.kind === "advance" && (Boolean(request?.authorizerRole) || Boolean(exception)),
    brokerId: entry.beneficiaryId ?? "",
    hasSale: Boolean(entry.saleId),
    hasLead: Boolean(sale?.leadId ?? request?.leadId),
    dueInDays: entry.dueOn ? Math.round((Date.parse(`${entry.dueOn}T12:00:00Z`) - Date.now()) / 86_400_000) : null,
  };
}

/** Resultado da aprovação direta: aprovado, ou por que ficou para a conferência da Adm. */
export type OwnApproval = { approved: true } | { approved: false; rule: ReviewRule | null; reason: string };

/**
 * Financeiro cria e aprova sozinho (03/12/2026): só lançamento de solicitação, só quem canActAlone, e
 * nunca quando uma regra de conferência obrigatória bate ou a conferência da Adm foi pedida. As demais travas são as
 * mesmas da conferência: período aberto, quem recebe não aprova, evidência obrigatória, partes resolvidas de novo.
 * Os fatos de valor, tipo, unidade e corretor vêm do lançamento; operadora e exceção vêm da solicitação.
 */
export async function approveOwnRequestEntry(input: { entryId: string; requestId: string; facts: Omit<ReviewFacts, "amountCents" | "kind" | "branchId" | "brokerId" | "hasSale">; reviewRequested: boolean }): Promise<OwnApproval> {
  return financialTransaction("erp_approve_finance", async (tx, auth) => {
    const entry = await scopedFinancialEntry(tx, auth, input.entryId, true);
    if (entry.requestId !== input.requestId) throw new ErpError("Este lançamento não é desta solicitação.");
    if (entry.status === "approved") return { approved: true } as const;
    if (entry.status !== "submitted") return { approved: false, rule: null, reason: "Este lançamento já foi revisado." } as const;
    if (!canActAlone(auth.context)) return { approved: false, rule: null, reason: "Seu cargo não aprova sozinho: o lançamento foi para a conferência da Adm." } as const;
    if (input.reviewRequested) return { approved: false, rule: null, reason: "A conferência da Adm foi pedida para este lançamento." } as const;
    const facts: ReviewFacts = {
      ...input.facts,
      amountCents: Number(entry.amountCents),
      kind: entry.kind === "advance" ? "advance" : "broker_commission",
      branchId: entry.branchId,
      brokerId: entry.beneficiaryId ?? "",
      hasSale: Boolean(entry.saleId),
    };
    const rule = firstReviewRule(await getReviewRules(auth.context.tenantId), facts);
    if (rule) {
      await auditErp(tx, { tenantId: auth.context.tenantId, actorId: auditActor(auth.context), action: "erp.finance.review_required", entityType: "erp_financial_entry", entityId: entry.id, metadata: { ruleId: rule.id, ruleName: rule.name } });
      return { approved: false, rule, reason: `Conferência obrigatória pela regra "${rule.name}".` } as const;
    }
    assertNotBeneficiary(auth.context.userId, entry.beneficiaryId);
    await assertOpenPeriods(tx, auth.context.tenantId, [entry.competence]);
    if (entry.evidenceDocumentId) await scopedEvidence(tx, auth, entry.evidenceDocumentId, { entryId: entry.id });
    await resolveEntryParties(tx, auth, financialInputSchema.parse({ requestId: entry.requestId, reference: entry.reference, kind: entry.kind, saleId: entry.saleId, branchId: entry.branchId, beneficiaryId: entry.beneficiaryId, amountCents: entry.amountCents, dueOn: entry.dueOn, competence: entry.competence, description: entry.description, evidenceDocumentId: entry.evidenceDocumentId }));
    const updated = await tx.update(schema.erpFinancialEntries).set({ status: "approved", approvedBy: auth.context.userId, approvedAt: new Date(), version: entry.version + 1 })
      .where(and(eq(schema.erpFinancialEntries.id, entry.id), eq(schema.erpFinancialEntries.tenantId, auth.context.tenantId), eq(schema.erpFinancialEntries.status, "submitted")))
      .returning({ id: schema.erpFinancialEntries.id });
    if (!updated.length) throw new ErpError("O lançamento mudou. Atualize e confira novamente.");
    await auditErp(tx, { tenantId: auth.context.tenantId, actorId: auditActor(auth.context), action: "erp.finance.approve", entityType: "erp_financial_entry", entityId: entry.id, metadata: { reason: "Criado e aprovado pelo Financeiro (sem conferência da Adm)", selfApproved: true, preparedBy: entry.createdBy, version: entry.version + 1, reviewRule: null } });
    return { approved: true } as const;
  });
}

export async function entryMovements(db: ErpDatabase, tenantId: string, entryId: string) {
  return db.select().from(schema.erpSettlements).where(and(eq(schema.erpSettlements.tenantId, tenantId), eq(schema.erpSettlements.entryId, entryId)));
}
export async function prepareSettlement(raw: unknown) {
  const input = settlementInputSchema.parse(raw);
  assertOccurredByToday(input.occurredOn);
  return financialTransaction("erp_prepare_finance", async (tx, auth) => {
    const entry = await scopedFinancialEntry(tx, auth, input.entryId, true);
    const [existing] = await tx.select({ id: schema.erpSettlements.id, entryId: schema.erpSettlements.entryId }).from(schema.erpSettlements)
      .where(and(eq(schema.erpSettlements.tenantId, auth.context.tenantId), eq(schema.erpSettlements.requestId, input.requestId))).limit(1);
    if (existing) { if (existing.entryId !== entry.id) throw new ErpError("A identificação desta operação já foi usada."); return existing.id; }
    if (entry.status !== "approved") throw new ErpError("A liquidação exige um lançamento aprovado.");
    if (await activePayoutFor(tx, auth.context.tenantId, entry.id)) throw new ErpError("Este lançamento está em um repasse em andamento. Registre a liquidação pelo repasse.");
    await assertOpenPeriods(tx, auth.context.tenantId, [entry.competence, input.occurredOn]);
    await scopedEvidence(tx, auth, input.evidenceDocumentId, { entryId: entry.id });
    const movements = await entryMovements(tx, auth.context.tenantId, entry.id);
    const offsets = await getEntryOffsets(tx, auth.context.tenantId, entry.id);
    const reserved = checkedCents(movements.filter((row) => row.status === "pending" && row.kind === "payment").reduce((total, row) => total + BigInt(row.amountCents), BigInt(0)));
    assertPaymentCapacity(entry.amountCents, settledCents(movements) + (entry.kind === "broker_commission" ? offsets.confirmed : 0), reserved + (entry.kind === "broker_commission" ? offsets.reserved : 0), input.amountCents);
    const id = crypto.randomUUID(); await tx.insert(schema.erpSettlements).values({ id, tenantId: auth.context.tenantId, ...input, createdBy: auth.context.userId });
    await auditErp(tx, { tenantId: auth.context.tenantId, actorId: auth.context.userId, action: "erp.settlement.prepared", entityType: "erp_settlement", entityId: id, metadata: { entryId: entry.id, amountCents: input.amountCents, occurredOn: input.occurredOn } });
    return id;
  });
}
export async function prepareSettlementReversal(raw: unknown) {
  const input = z.object({ settlementId: uuid, requestId: uuid, occurredOn: z.iso.date(), evidenceDocumentId: uuid, reason: z.string().trim().min(5).max(300) }).strict().parse(raw);
  assertOccurredByToday(input.occurredOn);
  return financialTransaction("erp_prepare_finance", async (tx, auth) => {
    const [original] = await tx.select().from(schema.erpSettlements).where(and(eq(schema.erpSettlements.id, input.settlementId), eq(schema.erpSettlements.tenantId, auth.context.tenantId))).limit(1).for("update");
    if (!original) throw new ErpError("Liquidação não encontrada.");
    const entry = await scopedFinancialEntry(tx, auth, original.entryId, true);
    const [prior] = await tx.select().from(schema.erpSettlements).where(and(eq(schema.erpSettlements.tenantId, auth.context.tenantId), eq(schema.erpSettlements.reversesId, original.id), ne(schema.erpSettlements.status, "rejected"))).limit(1);
    if (prior) { requireSameRequest(prior, input.requestId); return prior.id; }
    if (original.status !== "confirmed" || original.kind !== "payment") throw new ErpError("Somente uma liquidação confirmada pode ser estornada.");
    // A payout reversal keeps the link: the receipt stays as issued and shows the reversed amount; the commission becomes payable again.
    if (input.occurredOn < original.occurredOn) throw new ErpError("O estorno não pode anteceder a liquidação.");
    await assertOpenPeriods(tx, auth.context.tenantId, [entry.competence, original.occurredOn, input.occurredOn]);
    await scopedEvidence(tx, auth, input.evidenceDocumentId, { entryId: entry.id });
    if (entry.kind === "advance") {
      const offsets = await getEntryOffsets(tx, auth.context.tenantId, entry.id);
      const cash = settledCents(await entryMovements(tx, auth.context.tenantId, entry.id));
      if (cash - original.amountCents < offsets.confirmed + offsets.reserved) throw new ErpError("Reverta as compensações vinculadas antes de estornar o adiantamento.");
    }
    const id = crypto.randomUUID(); await tx.insert(schema.erpSettlements).values({ id, tenantId: auth.context.tenantId, entryId: entry.id, requestId: input.requestId, payoutId: original.payoutId, kind: "reversal", reversesId: original.id, amountCents: original.amountCents, occurredOn: input.occurredOn, evidenceDocumentId: input.evidenceDocumentId, reason: input.reason, createdBy: auth.context.userId });
    await auditErp(tx, { tenantId: auth.context.tenantId, actorId: auth.context.userId, action: "erp.settlement.reversal_prepared", entityType: "erp_settlement", entityId: id, metadata: { reversesId: original.id, amountCents: original.amountCents } });
    return id;
  });
}
export async function reviewSettlement(raw: unknown) {
  const input = z.object({ id: uuid, decision: z.enum(["confirm", "reject"]), reason: z.string().trim().min(5).max(300) }).strict().parse(raw);
  return financialTransaction("erp_approve_finance", async (tx, auth) => {
    const [movement] = await tx.select().from(schema.erpSettlements).where(and(eq(schema.erpSettlements.id, input.id), eq(schema.erpSettlements.tenantId, auth.context.tenantId))).limit(1).for("update");
    if (!movement) throw new ErpError("Liquidação não encontrada.");
    const entry = await scopedFinancialEntry(tx, auth, movement.entryId, true);
    if (movement.status !== "pending") throw new ErpError("Esta liquidação já foi revisada.");
    if (movement.payoutId && movement.kind === "payment") throw new ErpError("Esta liquidação pertence a um repasse. Confira-a pela tela do repasse.");
    if (input.decision === "confirm") assertNotBeneficiary(auth.context.userId, entry.beneficiaryId);
    assertIndependentReview(auth.context.userId, movement.createdBy, auth.context);
    await assertOpenPeriods(tx, auth.context.tenantId, [entry.competence, movement.occurredOn]);
    if (input.decision === "confirm") {
      if (entry.status !== "approved") throw new ErpError("O lançamento não está aprovado.");
      await scopedEvidence(tx, auth, movement.evidenceDocumentId, { entryId: entry.id });
      const movements = await entryMovements(tx, auth.context.tenantId, entry.id);
      const offsets = await getEntryOffsets(tx, auth.context.tenantId, entry.id);
      if (movement.kind === "payment") assertPaymentCapacity(entry.amountCents, settledCents(movements) + (entry.kind === "broker_commission" ? offsets.confirmed : 0), 0, movement.amountCents);
      else {
        const original = movements.find((row) => row.id === movement.reversesId && row.kind === "payment" && row.status === "confirmed");
        if (!original || original.amountCents !== movement.amountCents || settledCents(movements) < movement.amountCents) throw new ErpError("O estorno não corresponde a uma liquidação confirmada disponível.");
        await assertOpenPeriods(tx, auth.context.tenantId, [original.occurredOn]);
        if (entry.kind === "advance" && settledCents(movements) - movement.amountCents < offsets.confirmed + offsets.reserved) throw new ErpError("O adiantamento possui compensações vinculadas. Confira os estornos antes de prosseguir.");
      }
    }
    await tx.update(schema.erpSettlements).set({ status: input.decision === "confirm" ? "confirmed" : "rejected", reviewedBy: auth.context.userId, reviewedAt: new Date() })
      .where(and(eq(schema.erpSettlements.id, movement.id), eq(schema.erpSettlements.tenantId, auth.context.tenantId)));
    await auditErp(tx, { tenantId: auth.context.tenantId, actorId: auth.context.userId, action: `erp.settlement.${input.decision}`, entityType: "erp_settlement", entityId: movement.id, metadata: { entryId: entry.id, reason: input.reason, kind: movement.kind } });
    if (input.decision === "confirm" && entry.kind === "broker_commission") {
      const offsets = await getEntryOffsets(tx, auth.context.tenantId, entry.id);
      await syncLegacyInstallment(tx, auth.context.tenantId, auth.context.userId, entry, settledCents(await entryMovements(tx, auth.context.tenantId, entry.id)) + offsets.confirmed);
    }
    return entry.id;
  });
}

/**
 * Marcar como pago (04/12/2026, pedido do diretor): um passo só, sem a conferência da liquidação. Vale para quem age
 * sozinho (Financeiro, Gerente Financeiro, diretor). As regras continuam: lançamento aprovado, fora de repasse,
 * período aberto, quem recebe não se paga, saldo e compensações, e um comprovante do lançamento como evidência.
 */
export async function markEntryPaidInTransaction(tx: ErpTransaction, auth: ErpAccess, input: { entryId: string; paidOn: string; evidenceDocumentId?: string | null }) {
  assertOccurredByToday(input.paidOn);
  if (!canActAlone(auth.context)) throw new ErpError("Seu cargo não marca como pago sozinho. Peça ao Financeiro.");
  const entry = await scopedFinancialEntry(tx, auth, input.entryId, true);
  if (entry.status !== "approved") throw new ErpError(entry.status === "submitted" ? "Aprove o lançamento antes de marcar como pago." : "Este lançamento foi recusado.");
  if (await activePayoutFor(tx, auth.context.tenantId, entry.id)) throw new ErpError("Está em um repasse em andamento: a baixa é pelo repasse.");
  assertNotBeneficiary(auth.context.userId, entry.beneficiaryId);
  await assertOpenPeriods(tx, auth.context.tenantId, [entry.competence, input.paidOn]);
  let movements = await entryMovements(tx, auth.context.tenantId, entry.id);
  if (movements.some((row) => row.status === "pending" && row.kind !== "payment")) throw new ErpError("Há um estorno aguardando conferência neste lançamento. Confira ou rejeite antes.");
  // Liquidação já preparada pelo caminho antigo: entra como confirmada, sem pedir a conferência.
  const offsets = await getEntryOffsets(tx, auth.context.tenantId, entry.id);
  const extra = entry.kind === "broker_commission" ? offsets.confirmed + offsets.reserved : 0;
  const pendingRows = movements.filter((row) => row.status === "pending" && row.kind === "payment" && !row.payoutId);
  if (pendingRows.length) {
    assertPaymentCapacity(entry.amountCents, settledCents(movements) + extra, 0, pendingRows.reduce((total, row) => total + row.amountCents, 0));
    for (const row of pendingRows) {
      await tx.update(schema.erpSettlements).set({ status: "confirmed", reviewedBy: auth.context.userId, reviewedAt: new Date() })
        .where(and(eq(schema.erpSettlements.id, row.id), eq(schema.erpSettlements.tenantId, auth.context.tenantId)));
      await auditErp(tx, { tenantId: auth.context.tenantId, actorId: auth.context.userId, action: "erp.settlement.confirm", entityType: "erp_settlement", entityId: row.id, metadata: { entryId: entry.id, reason: "Marcado como pago", direct: true, kind: row.kind } });
    }
    movements = await entryMovements(tx, auth.context.tenantId, entry.id);
  }
  const covered = settledCents(movements) + extra;
  const amountCents = entry.amountCents - covered;
  if (amountCents <= 0) {
    if (!pendingRows.length) throw new ErpError("Este lançamento já está pago.");
    await syncPaidCommission(tx, auth, entry);
    return { entryId: entry.id, amountCents: 0 };
  }
  assertPaymentCapacity(entry.amountCents, covered, 0, amountCents);
  let evidenceId = input.evidenceDocumentId ?? entry.evidenceDocumentId ?? null;
  if (!evidenceId) {
    const [doc] = await tx.select({ id: schema.erpDocuments.id }).from(schema.erpDocuments)
      .where(and(eq(schema.erpDocuments.tenantId, auth.context.tenantId), eq(schema.erpDocuments.financialEntryId, entry.id), eq(schema.erpDocuments.state, "ready")))
      .orderBy(desc(schema.erpDocuments.createdAt)).limit(1);
    evidenceId = doc?.id ?? null;
  }
  if (!evidenceId) throw new ErpError("O lançamento está sem comprovante. Anexe um no lançamento e marque de novo.");
  await scopedEvidence(tx, auth, evidenceId, { entryId: entry.id });
  const id = crypto.randomUUID();
  await tx.insert(schema.erpSettlements).values({ id, tenantId: auth.context.tenantId, entryId: entry.id, requestId: crypto.randomUUID(), kind: "payment", amountCents, occurredOn: input.paidOn,
    evidenceDocumentId: evidenceId, reason: "Marcado como pago", status: "confirmed", createdBy: auth.context.userId, reviewedBy: auth.context.userId, reviewedAt: new Date() });
  await auditErp(tx, { tenantId: auth.context.tenantId, actorId: auth.context.userId, action: "erp.settlement.confirm", entityType: "erp_settlement", entityId: id, metadata: { entryId: entry.id, amountCents, occurredOn: input.paidOn, direct: true, reason: "Marcado como pago" } });
  await syncPaidCommission(tx, auth, entry);
  return { entryId: entry.id, amountCents };
}
async function syncPaidCommission(tx: ErpTransaction, auth: ErpAccess, entry: { id: string; kind: string; originCommissionId: string | null; amountCents: number }) {
  if (entry.kind !== "broker_commission") return;
  const after = await getEntryOffsets(tx, auth.context.tenantId, entry.id);
  await syncLegacyInstallment(tx, auth.context.tenantId, auth.context.userId, entry, settledCents(await entryMovements(tx, auth.context.tenantId, entry.id)) + after.confirmed);
}
export async function markEntryPaid(raw: unknown) {
  const input = z.object({ entryId: uuid, paidOn: z.iso.date() }).strict().parse(raw);
  return financialTransaction("erp_approve_finance", (tx, auth) => markEntryPaidInTransaction(tx, auth, input));
}

const ENTRY_FILTER_STATUSES = ["all", "submitted", "approved", "rejected"] as const;
const filtersSchema = z.object({
  kind: z.enum(["all", ...FINANCIAL_KINDS]).default("all"),
  status: z.enum(ENTRY_FILTER_STATUSES).default("all"),
  competence: periodSchema.optional(),
  q: z.string().trim().max(100).optional().default(""),
  page: pageSchema,
});

/** `%term%` for ILIKE with the user's wildcards escaped. */
export function likePattern(term: string) {
  return `%${term.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}

const OUTGOING_KINDS = ["broker_commission", "expense", "advance"] as const;

export async function getFinancialEntries(raw: unknown) {
  const filters = filtersSchema.parse(raw);
  const auth = await requireErpAccess("finance", "erp_view_finance");
  const db = getDatabase();
  const agency = hasAgencyScope(auth);
  const entries = schema.erpFinancialEntries;
  const tenantId = auth.context.tenantId;
  // Scope of the screen (who sees what, type and month): the numbers on top follow it; the list adds state and search.
  const scoped = and(
    eq(entries.tenantId, tenantId),
    erpScopeSql(auth.scope, entries.branchId, entries.ownerId),
    agency ? undefined : inArray(entries.kind, ["broker_commission", "advance"]),
    !agency && auth.scope.mode !== "owners" ? eq(entries.status, "approved") : undefined,
    filters.kind === "all" ? undefined : eq(entries.kind, filters.kind),
    filters.competence ? eq(entries.competence, filters.competence) : undefined,
  );
  const pattern = likePattern(filters.q);
  const search = filters.q ? or(ilike(entries.reference, pattern), ilike(entries.description, pattern), ilike(schema.user.name, pattern)) : undefined;
  const conditions = and(scoped, filters.status === "all" ? undefined : eq(entries.status, filters.status), search);
  const approvedOpen = (kinds: readonly string[]) => sql<number>`coalesce(sum(CASE WHEN ${entries.status} = 'approved' AND ${inArray(entries.kind, [...kinds])} THEN greatest(${openBalanceSql(tenantId)}, 0) ELSE 0 END), 0)::bigint`.mapWith(Number);
  const [rows, total, access, [summary]] = await Promise.all([
    // The join also makes Drizzle qualify the outer columns, which the correlated subquery of confirmedSettledSql needs.
    db.select({ entry: entries, beneficiaryName: schema.user.name, settledCents: confirmedSettledSql(tenantId) }).from(entries)
      .leftJoin(schema.user, eq(schema.user.id, entries.beneficiaryId)).where(conditions)
      .orderBy(desc(entries.createdAt), entries.id).limit(PAGE_SIZE).offset((filters.page - 1) * PAGE_SIZE),
    db.select({ value: count() }).from(entries).leftJoin(schema.user, eq(schema.user.id, entries.beneficiaryId)).where(conditions),
    getErpEffectiveAccess(auth.context),
    db.select({
      toReview: sql<number>`count(*) FILTER (WHERE ${entries.status} = 'submitted')::int`.mapWith(Number),
      receivable: approvedOpen(["agency_receivable"]),
      payable: approvedOpen(OUTGOING_KINDS),
      settled: sql<number>`coalesce(sum(CASE WHEN ${entries.status} = 'approved' THEN ${confirmedSettledSql(tenantId)} ELSE 0 END), 0)::bigint`.mapWith(Number),
      approved: sql<number>`coalesce(sum(CASE WHEN ${entries.status} = 'approved' THEN ${entries.amountCents} ELSE 0 END), 0)::bigint`.mapWith(Number),
    }).from(entries).leftJoin(schema.user, eq(schema.user.id, entries.beneficiaryId)).where(scoped),
  ]);
  // O selo "Todo mês" só existe nos livros da corretora; sem a migração 0242 nenhuma linha se repete.
  const recurring = agency ? await recurringEntryIds(db, tenantId, rows.filter(({ entry }) => entry.kind === "expense").map(({ entry }) => entry.id)) : new Set<string>();
  // Exceções às regras de adiantamento (30/11/2026): o selo e o motivo aparecem na lista.
  const exceptions = await getAdvanceExceptions(db, tenantId, rows.filter(({ entry }) => entry.kind === "advance").map(({ entry }) => entry.id)).catch(() => new Map<string, string>());
  await auditErp(db, {
    tenantId: auth.context.tenantId, actorId: auditActor(auth.context), action: "erp.finance.viewed", entityType: "erp_access",
    entityId: "financial_entries", metadata: { count: rows.length, page: filters.page },
  });
  return {
    filters, pageSize: PAGE_SIZE, total: Number(total[0]?.value ?? 0), agency,
    summary: { toReview: summary?.toReview ?? 0, receivableCents: summary?.receivable ?? 0, payableCents: summary?.payable ?? 0, settledCents: summary?.settled ?? 0, approvedCents: summary?.approved ?? 0 },
    canPrepare: agency && !auth.context.viewAs && access.capabilities.has("erp_prepare_finance"),
    rows: rows.map(({ entry, beneficiaryName, settledCents: settled }) => ({
      id: entry.id, kind: z.enum(FINANCIAL_KINDS).parse(entry.kind), reference: entry.reference, description: entry.description, beneficiaryName,
      amountCents: entry.amountCents, dueOn: entry.dueOn, competence: entry.competence, status: entry.status, version: entry.version,
      settledCents: checkedCents(settled), recurring: recurring.has(entry.id), ruleException: exceptions.get(entry.id) ?? null,
    })),
  };
}

export async function getFinancialEntry(id: string) {
  uuidSchema.parse(id);
  const auth = await requireErpAccess("finance", "erp_view_finance");
  const db = getDatabase();
  const entry = await scopedFinancialEntry(db, auth, id);
  const agency = hasAgencyScope(auth);
  const [access, movements, offsets] = await Promise.all([
    getErpEffectiveAccess(auth.context), entryMovements(db, auth.context.tenantId, id), getEntryOffsets(db, auth.context.tenantId, id),
  ]);
  const documents = agency
    ? await db.select({ id: schema.erpDocuments.id, fileName: schema.erpDocuments.fileName }).from(schema.erpDocuments)
      .where(and(eq(schema.erpDocuments.tenantId, auth.context.tenantId), eq(schema.erpDocuments.financialEntryId, id), eq(schema.erpDocuments.state, "ready")))
    : [];
  await auditErp(db, {
    tenantId: auth.context.tenantId, actorId: auditActor(auth.context), action: "erp.finance.entry_viewed", entityType: "erp_financial_entry", entityId: id,
  });
  const operator = agency && !auth.context.viewAs;
  const canApproveFinance = operator && access.capabilities.has("erp_approve_finance");
  return {
    entry: {
      id: entry.id, requestId: entry.requestId, kind: z.enum(FINANCIAL_KINDS).parse(entry.kind), reference: entry.reference, description: entry.description,
      amountCents: entry.amountCents, dueOn: entry.dueOn, competence: entry.competence, status: entry.status, version: entry.version,
      evidenceDocumentId: agency ? entry.evidenceDocumentId : null,
    },
    documents,
    settledCents: settledCents(movements) + (entry.kind === "broker_commission" ? offsets.confirmed : 0),
    cashCents: settledCents(movements), offsetCents: offsets.confirmed, agency,
    canPrepare: operator && access.capabilities.has("erp_prepare_finance"),
    canApprove: canApproveFinance && (canActAlone(auth.context) || entry.createdBy !== auth.context.userId),
    // Só o diretor apaga (04/12/2026).
    canPurge: operator && canApproveFinance && canPurgeErp(auth.context),
    // Marcar como pago num passo (04/12/2026): quem age sozinho, lançamento aprovado com saldo.
    canMarkPaid: canApproveFinance && canActAlone(auth.context) && entry.status === "approved" && entry.amountCents > settledCents(movements) + (entry.kind === "broker_commission" ? offsets.confirmed : 0),
    movements: movements.map((row) => ({
      id: row.id, kind: row.kind, amountCents: row.amountCents, occurredOn: row.occurredOn, status: row.status,
      evidenceDocumentId: agency ? row.evidenceDocumentId : null, reason: agency ? row.reason : null,
      canReview: canApproveFinance && (canActAlone(auth.context) || row.createdBy !== auth.context.userId) && row.status === "pending",
    })),
  };
}

/** Branches for the preparation form. Sales and beneficiaries are searched on demand (search functions below). */
export async function getFinanceSelectors() {
  const auth = await requireErpAccess("finance", "erp_prepare_finance");
  const branches = await getDatabase().select({ id: schema.branches.id, name: schema.branches.name }).from(schema.branches)
    .where(and(
      eq(schema.branches.tenantId, auth.context.tenantId), eq(schema.branches.status, "active"),
      erpScopeSql(auth.scope, schema.branches.id, schema.branches.id),
    ))
    .orderBy(schema.branches.name).limit(200);
  return { branches };
}

const SEARCH_LIMIT = 20;
const searchQuerySchema = z.string().trim().min(2, "Digite pelo menos 2 letras.").max(80, "Use até 80 caracteres.");
/** `%term%` for ILIKE, with the user's own wildcards escaped. */
function containsPattern(term: string) {
  return `%${term.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;
}

/** Active sales in the preparer's scope whose lead name matches (same tenant and scope rules as the preparation). */
export async function searchFinanceSales(query: string) {
  const term = searchQuerySchema.parse(query);
  const auth = await requireErpAccess("finance", "erp_prepare_finance");
  const broker = alias(schema.user, "sale_broker");
  return getDatabase().select({
    id: schema.sales.id, name: schema.leads.nome, brokerId: schema.sales.brokerId, brokerName: broker.name, branchId: schema.leads.branchId,
  }).from(schema.sales)
    .innerJoin(schema.leads, and(eq(schema.leads.id, schema.sales.leadId), eq(schema.leads.tenantId, auth.context.tenantId), isNull(schema.leads.deletedAt)))
    .leftJoin(broker, eq(broker.id, schema.sales.brokerId))
    .where(and(
      eq(schema.sales.tenantId, auth.context.tenantId), eq(schema.sales.status, "active"),
      erpScopeSql(auth.scope, schema.leads.branchId, schema.sales.brokerId), ilike(schema.leads.nome, containsPattern(term)),
    ))
    .orderBy(desc(schema.sales.createdAt)).limit(SEARCH_LIMIT);
}

/** Active members in the preparer's scope whose name matches. */
export async function searchFinanceBeneficiaries(query: string) {
  const term = searchQuerySchema.parse(query);
  const auth = await requireErpAccess("finance", "erp_prepare_finance");
  return getDatabase().select({ id: schema.user.id, name: schema.user.name, branchId: schema.tenantMemberships.branchId })
    .from(schema.tenantMemberships)
    .innerJoin(schema.user, eq(schema.user.id, schema.tenantMemberships.userId))
    .where(and(
      eq(schema.tenantMemberships.tenantId, auth.context.tenantId), eq(schema.tenantMemberships.status, "active"),
      erpScopeSql(auth.scope, schema.tenantMemberships.branchId, schema.tenantMemberships.userId), ilike(schema.user.name, containsPattern(term)),
    ))
    .orderBy(schema.user.name).limit(SEARCH_LIMIT);
}
