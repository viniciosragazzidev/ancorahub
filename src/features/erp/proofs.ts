import "server-only";
import { createHash } from "node:crypto";
import { and, desc, eq, gte, inArray, isNull, lt } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import { getDatabase, schema } from "@/shared/db";
import { auditActor, auditErp, erpScopeSql, hasAgencyScope, requireErpAccess } from "./access";
import { ErpError, FINANCIAL_KINDS, FINANCIAL_LABELS, type FinancialKind } from "./contracts";
import { scopedFinancialEntry } from "./records";
import { periodBounds, uuidSchema } from "./shared";

/**
 * Comprovante de pagamento (04/12/2026, pedido do diretor): cada pagamento confirmado (marcado como pago, conferido
 * ou baixa de repasse) tem um comprovante em PDF. Ele é montado a partir do fato gravado, que não muda depois de
 * confirmado; o código de verificação é o resumo desse fato. Não substitui o comprovante bancário.
 */
export type PaymentProof = {
  id: string;
  number: string;
  company: { name: string; cnpj: string | null };
  beneficiary: { name: string; cpf: string | null } | null;
  entry: { kind: FinancialKind; kindLabel: string; reference: string; description: string; competence: string; dueOn: string; amountCents: number };
  amountCents: number;
  paidOn: string;
  reason: string;
  registeredBy: string;
  confirmedBy: string | null;
  confirmedAt: string | null;
  payoutReceipt: string | null;
  reversedOn: string | null;
  issuedAt: string;
  verification: string;
};

export function proofNumber(settlement: { id: string; occurredOn: string }) {
  return `CP-${settlement.occurredOn.slice(0, 4)}-${settlement.id.slice(0, 8).toUpperCase()}`;
}

function digits(value: string | null | undefined) {
  return (value ?? "").replace(/\D/g, "");
}

export async function getPaymentProof(id: string): Promise<PaymentProof> {
  uuidSchema.parse(id);
  const auth = await requireErpAccess("finance", "erp_view_finance");
  const db = getDatabase();
  const tenantId = auth.context.tenantId;
  const [settlement] = await db.select().from(schema.erpSettlements)
    .where(and(eq(schema.erpSettlements.tenantId, tenantId), eq(schema.erpSettlements.id, id))).limit(1);
  if (!settlement || settlement.kind !== "payment" || settlement.status !== "confirmed") throw new ErpError("Comprovante não encontrado: o pagamento ainda não foi confirmado.");
  const entry = await scopedFinancialEntry(db, auth, settlement.entryId);
  if (!hasAgencyScope(auth) && entry.beneficiaryId !== auth.context.userId) throw new ErpError("Comprovante não encontrado no seu escopo.");
  const people = await db.select({ id: schema.user.id, name: schema.user.name }).from(schema.user)
    .where(inArray(schema.user.id, [settlement.createdBy, settlement.reviewedBy, entry.beneficiaryId].filter((value): value is string => Boolean(value))));
  const nameOf = (value: string | null) => (value ? people.find((person) => person.id === value)?.name ?? null : null);
  const [[tenant], [profile], [reversal], [payout]] = await Promise.all([
    db.select({ name: schema.tenants.name, legalName: schema.tenants.legalName, cnpj: schema.tenants.cnpj }).from(schema.tenants).where(eq(schema.tenants.id, tenantId)).limit(1),
    entry.beneficiaryId
      ? db.select({ cpf: schema.brokerProfiles.cpf, professionalName: schema.brokerProfiles.professionalName }).from(schema.brokerProfiles)
        .where(and(eq(schema.brokerProfiles.tenantId, tenantId), eq(schema.brokerProfiles.userId, entry.beneficiaryId))).limit(1)
      : Promise.resolve([] as Array<{ cpf: string | null; professionalName: string }>),
    db.select({ occurredOn: schema.erpSettlements.occurredOn }).from(schema.erpSettlements)
      .where(and(eq(schema.erpSettlements.tenantId, tenantId), eq(schema.erpSettlements.reversesId, settlement.id), eq(schema.erpSettlements.status, "confirmed"))).limit(1),
    settlement.payoutId
      ? db.select({ receiptNumber: schema.erpPayouts.receiptNumber }).from(schema.erpPayouts)
        .where(and(eq(schema.erpPayouts.tenantId, tenantId), eq(schema.erpPayouts.id, settlement.payoutId))).limit(1)
      : Promise.resolve([] as Array<{ receiptNumber: string | null }>),
  ]);
  const kind = z.enum(FINANCIAL_KINDS).parse(entry.kind);
  const fact = { id: settlement.id, entryId: entry.id, amountCents: settlement.amountCents, occurredOn: settlement.occurredOn, createdBy: settlement.createdBy, reviewedBy: settlement.reviewedBy, reviewedAt: settlement.reviewedAt?.toISOString() ?? null };
  await auditErp(db, { tenantId, actorId: auditActor(auth.context), action: "erp.payment_proof.viewed", entityType: "erp_settlement", entityId: settlement.id, metadata: { entryId: entry.id } });
  return {
    id: settlement.id,
    number: proofNumber(settlement),
    company: { name: tenant?.legalName || tenant?.name || "Corretora", cnpj: digits(tenant?.cnpj) || null },
    beneficiary: entry.beneficiaryId ? { name: profile?.professionalName || nameOf(entry.beneficiaryId) || "Beneficiário", cpf: digits(profile?.cpf) || null } : null,
    entry: { kind, kindLabel: FINANCIAL_LABELS[kind], reference: entry.reference, description: entry.description, competence: entry.competence, dueOn: entry.dueOn, amountCents: entry.amountCents },
    amountCents: settlement.amountCents,
    paidOn: settlement.occurredOn,
    reason: settlement.reason,
    registeredBy: nameOf(settlement.createdBy) ?? "Financeiro",
    confirmedBy: nameOf(settlement.reviewedBy),
    confirmedAt: settlement.reviewedAt?.toISOString() ?? null,
    payoutReceipt: payout?.receiptNumber ?? null,
    reversedOn: reversal?.occurredOn ?? null,
    issuedAt: new Date().toISOString(),
    verification: createHash("sha256").update(JSON.stringify(fact)).digest("hex").slice(0, 16).toUpperCase(),
  };
}

export type ProofRow = { id: string; number: string; paidOn: string; amountCents: number; kind: FinancialKind; kindLabel: string; reference: string; description: string; beneficiaryName: string | null; incoming: boolean };

/** Pagamentos confirmados do mês, com o comprovante de cada um (Caixa e Recibos). */
export async function listPaymentProofs(competence: string, options: { kinds?: readonly FinancialKind[]; directOnly?: boolean } = {}): Promise<ProofRow[]> {
  const bounds = periodBounds(competence);
  const auth = await requireErpAccess("finance", "erp_view_finance");
  const agency = hasAgencyScope(auth);
  const beneficiary = alias(schema.user, "proof_beneficiary");
  const kinds = options.kinds ?? ["agency_receivable", "broker_commission", "expense", "advance"];
  const rows = await getDatabase().select({
    id: schema.erpSettlements.id, occurredOn: schema.erpSettlements.occurredOn, amountCents: schema.erpSettlements.amountCents,
    kind: schema.erpFinancialEntries.kind, reference: schema.erpFinancialEntries.reference, description: schema.erpFinancialEntries.description, beneficiaryName: beneficiary.name,
  }).from(schema.erpSettlements)
    .innerJoin(schema.erpFinancialEntries, and(eq(schema.erpFinancialEntries.tenantId, auth.context.tenantId), eq(schema.erpFinancialEntries.id, schema.erpSettlements.entryId)))
    .leftJoin(beneficiary, eq(beneficiary.id, schema.erpFinancialEntries.beneficiaryId))
    .where(and(
      eq(schema.erpSettlements.tenantId, auth.context.tenantId), eq(schema.erpSettlements.kind, "payment"), eq(schema.erpSettlements.status, "confirmed"),
      gte(schema.erpSettlements.occurredOn, bounds.start), lt(schema.erpSettlements.occurredOn, bounds.end),
      inArray(schema.erpFinancialEntries.kind, [...kinds]),
      erpScopeSql(auth.scope, schema.erpFinancialEntries.branchId, schema.erpFinancialEntries.ownerId),
      agency ? undefined : eq(schema.erpFinancialEntries.beneficiaryId, auth.context.userId),
      options.directOnly ? isNull(schema.erpSettlements.payoutId) : undefined,
    ))
    .orderBy(desc(schema.erpSettlements.occurredOn), desc(schema.erpSettlements.createdAt))
    .limit(300);
  return rows.map((row) => {
    const kind = z.enum(FINANCIAL_KINDS).parse(row.kind);
    return { id: row.id, number: proofNumber(row), paidOn: row.occurredOn, amountCents: row.amountCents, kind, kindLabel: FINANCIAL_LABELS[kind], reference: row.reference, description: row.description, beneficiaryName: row.beneficiaryName ?? null, incoming: kind === "agency_receivable" };
  });
}

/** Recibo de repasse para o PDF: o recibo gravado, a empresa e o CPF de quem recebeu. */
export async function getReceiptForPdf(id: string) {
  const { getReceipt } = await import("./payouts");
  const data = await getReceipt(id);
  const auth = await requireErpAccess("finance", "erp_view_finance");
  const db = getDatabase();
  const [[tenant], [profile]] = await Promise.all([
    db.select({ name: schema.tenants.name, legalName: schema.tenants.legalName, cnpj: schema.tenants.cnpj }).from(schema.tenants).where(eq(schema.tenants.id, auth.context.tenantId)).limit(1),
    db.select({ cpf: schema.brokerProfiles.cpf }).from(schema.brokerProfiles)
      .where(and(eq(schema.brokerProfiles.tenantId, auth.context.tenantId), eq(schema.brokerProfiles.userId, data.receipt.beneficiary.id))).limit(1),
  ]);
  return { ...data, company: { name: tenant?.legalName || tenant?.name || "Corretora", cnpj: digits(tenant?.cnpj) || null }, beneficiaryCpf: digits(profile?.cpf) || null };
}
