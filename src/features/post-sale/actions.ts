"use server";

import "server-only";

import { randomUUID } from "node:crypto";
import { and, eq, gte, isNull, lt, or, sql } from "drizzle-orm";
import { z } from "zod";

import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import type { TenantContext } from "@/shared/auth/types";
import { hasPermission } from "@/shared/auth/permissions";
import { getDatabase, schema } from "@/shared/db";
import { getSystemSetting } from "@/features/system-settings/queries";
import { FEATURE_FLAGS } from "@/shared/feature-flags/catalog";
import { recordStageChangeForLead, stageActorType } from "@/features/leads/stage-history";
import { generateCommissionSchedule } from "@/features/commissions/commission-rules-service";
import { publishNotification } from "@/features/notifications/send-push-helper";
import { publishDomainInvalidation } from "@/features/notifications/realtime-sync";
import { buildCustomerRenewalStatusScope } from "./customer-renewal-scope";
import { enqueueMetaConversionEvent } from "@/features/meta-ads/meta-conversion-service";
import { aiSaleRegistrationPending } from "@/features/conversation-intelligence/sale-detection-core";
import { isValidCpf } from "@/features/leads/sale-details-core";
import { deriveAgeFromBirthDate, leadIdentityFromSources, saleRegistrationBlockedReason } from "./sale-registration-v2-core";
import { resolveAccessContext } from "@/shared/auth/access-context";
import { buildLeadScopeWhere } from "@/features/leads/lead-authorization";
import { canEnsureLeadHolder } from "./register-sale-access";
import { hasEffectiveRouteAccess } from "@/features/custom-roles/service";
import { lockSaleEvidence, saleEvidenceIssue, saleEvidenceIssueMessage } from "./sale-document-validation";
import { lockLeadAndFindActiveSale } from "@/features/leads/lead-sale-lock";
import { requestLeadAwaitingSale } from "@/features/erp/requests/request-lead-sql";
import { isContextUnit, inContextUnit } from "@/shared/auth/unit-scope";

const registerSaleInput = z.object({
  leadId: z.string().min(1),
  policyNumber: z.string().trim().min(1, "Informe o número da apólice.").max(120),
  coverageStartDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe uma data de vigência válida."),
  contractTermMonths: z.coerce.number().int().min(1).max(120).default(12),
  expirationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a data de vencimento.").optional(),
  paymentMethod: z.enum(schema.paymentMethodValues).default("boleto"),
  renewalType: z.enum(schema.renewalTypeValues).default("reajuste_operadora"),
  renewalContactPreference: z.string().trim().max(100).default("whatsapp"),
  postSaleNotes: z.string().trim().max(2000).optional(),
  approvedValue: z.coerce.number().finite().positive("Informe o valor aprovado da venda."),
  confirmationDocumentId: z.string().min(1, "Anexe a confirmação da operadora."),
  carrierId: z.string().uuid("Operadora inválida.").optional(),
});

const beneficiaryInput = z.object({
  leadId: z.string().min(1),
  name: z.string().trim().min(2).max(160),
  birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe uma data de nascimento válida.").nullable().optional(),
  age: z.number().int().min(0).max(120).nullable().optional(),
  cpf: z.string().trim().max(20).nullable().optional(),
  relationship: z.enum(schema.beneficiaryRelationshipValues),
  isHolder: z.boolean().default(false),
});

const updateBeneficiaryInput = beneficiaryInput.omit({ isHolder: true }).extend({ beneficiaryId: z.string().min(1) });

function addYears(value: string, years: number) {
  const date = new Date(`${value}T12:00:00Z`);
  date.setUTCFullYear(date.getUTCFullYear() + years);
  return date.toISOString().slice(0, 10);
}

function addMonths(dateStr: string, months: number): string {
  const d = new Date(`${dateStr}T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

function subtractDays(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

async function loadLeadForSale(db: ReturnType<typeof getDatabase>, tenantId: string, leadId: string) {
  const [lead] = await db.select({ id: schema.leads.id, tenantId: schema.leads.tenantId, branchId: schema.leads.branchId, corretorId: schema.leads.corretorId, planId: schema.leads.planId, nome: schema.leads.nome, telefone: schema.leads.telefone, email: schema.leads.email, status: schema.leads.status, qualificationDetails: schema.leads.qualificationDetails, formData: schema.leads.formData }).from(schema.leads).where(and(eq(schema.leads.id, leadId), eq(schema.leads.tenantId, tenantId), isNull(schema.leads.deletedAt))).limit(1);
  return lead ?? null;
}

async function assertLeadScope(leadId: string) {
  const context = await getRequiredTenantContext();
  const db = getDatabase();
  const lead = await loadLeadForSale(db, context.tenantId, leadId);
  if (!lead) throw new Error("Lead não encontrado.");
  if (context.role === "broker" && lead.corretorId !== context.userId) throw new Error("Você só pode operar seus próprios leads.");
  if (context.role === "manager" && !isContextUnit(context, lead.branchId)) throw new Error("Este lead não pertence à sua unidade.");
  return { context, db, lead };
}

export async function addLeadBeneficiaryAction(rawInput: z.input<typeof beneficiaryInput>) {
  const input = beneficiaryInput.parse(rawInput);
  const { context, db } = await assertLeadScope(input.leadId);
  const cpf = input.cpf?.replace(/\D/g, "") || null;
  const age = input.birthDate ? deriveAgeFromBirthDate(input.birthDate) ?? input.age ?? null : input.age ?? null;
  if (cpf && !isValidCpf(cpf)) return { error: "Informe um CPF válido." };
  if (!input.birthDate && input.age == null) return { error: "Informe a data de nascimento ou a idade." };

  return db.transaction(async (tx) => {
    const [lockedLead] = await tx.select({ id: schema.leads.id, branchId: schema.leads.branchId, corretorId: schema.leads.corretorId }).from(schema.leads)
      .where(and(eq(schema.leads.id, input.leadId), eq(schema.leads.tenantId, context.tenantId), isNull(schema.leads.deletedAt))).limit(1).for("update");
    if (!lockedLead) return { error: "Lead não encontrado." };
    if (context.role === "broker" && lockedLead.corretorId !== context.userId) return { error: "Você só pode operar seus próprios leads." };
    if (context.role === "manager" && !isContextUnit(context, lockedLead.branchId)) return { error: "Este lead não pertence à sua unidade." };
    const [holder] = await tx.select({ id: schema.leadBeneficiaries.id }).from(schema.leadBeneficiaries).where(and(eq(schema.leadBeneficiaries.leadId, input.leadId), eq(schema.leadBeneficiaries.tenantId, context.tenantId), eq(schema.leadBeneficiaries.isHolder, true))).limit(1);
    if (!holder && !input.isHolder) return { error: "O primeiro beneficiário precisa ser o titular." };
    if (input.isHolder) await tx.update(schema.leadBeneficiaries).set({ isHolder: false, updatedAt: new Date() }).where(and(eq(schema.leadBeneficiaries.leadId, input.leadId), eq(schema.leadBeneficiaries.tenantId, context.tenantId)));
    const [created] = await tx.insert(schema.leadBeneficiaries).values({
      id: randomUUID(), tenantId: context.tenantId, leadId: input.leadId, name: input.name,
      birthDate: input.birthDate ?? null, age, cpf,
      relationship: input.isHolder ? "titular" : input.relationship, isHolder: input.isHolder,
    }).returning({ id: schema.leadBeneficiaries.id });
    await tx.insert(schema.auditLogs).values({ id: randomUUID(), userId: context.userId, entidade: "lead_beneficiary", entidadeId: created.id, acao: "criou" });
    return { success: true, id: created.id };
  });
}

/** Creates the titular once from the lead identity when the v2 registration flow opens. */
export async function ensureLeadHolderAction(leadId: string) {
  const context = await getRequiredTenantContext();
  const db = getDatabase();
  const access = await resolveAccessContext(context);
  const leadsRouteAllowed = await hasEffectiveRouteAccess({ tenantId: context.tenantId, role: context.role, jobTitle: context.jobTitle, customRoleId: context.customRoleId ?? null, routeKey: "leads" });
  if (!leadsRouteAllowed) return { error: "Seu perfil não pode acessar a área de leads." };
  if (context.role === "supervisor" && !access.scope.teamScoped) return { error: "Este supervisor não tem uma equipe ativa no escopo." };
  if (!access.permissions.has("acessar_leads")) return { error: "Seu perfil não pode acessar leads." };
  const scopeWhere = buildLeadScopeWhere(access);
  const [lead] = await db.select({ id: schema.leads.id, tenantId: schema.leads.tenantId, branchId: schema.leads.branchId, corretorId: schema.leads.corretorId, planId: schema.leads.planId, nome: schema.leads.nome, telefone: schema.leads.telefone, email: schema.leads.email, status: schema.leads.status, qualificationDetails: schema.leads.qualificationDetails, formData: schema.leads.formData }).from(schema.leads).where(and(eq(schema.leads.id, leadId), eq(schema.leads.tenantId, context.tenantId), isNull(schema.leads.deletedAt), scopeWhere)).limit(1);
  if (!lead) return { error: "Este lead não está no seu escopo." };
  if (!canEnsureLeadHolder({ role: context.role, userId: context.userId, lead, isInScope: true })) return { error: "Seu perfil não pode iniciar o registro deste lead." };
  const v2Enabled = (await getSystemSetting(FEATURE_FLAGS.BROKER_SALE_REGISTRATION_V2.key).catch(() => null)) === "true";
  if (!v2Enabled) return { error: "O novo registro de venda está desativado." };
  if (context.role !== "supervisor" && !access.permissions.has("alterar_status_lead")) return { error: "Seu perfil não pode iniciar o registro deste lead." };
  if (lead.status === "lost") return { error: "Este lead está perdido. Reabra o lead antes de registrar a venda." };
  if (lead.status === "converted" && !aiSaleRegistrationPending(lead.status, lead.qualificationDetails)) return { error: "A venda deste lead já foi registrada." };

  return db.transaction(async (tx) => {
    const [lockedLead] = await tx.select({ id: schema.leads.id, nome: schema.leads.nome, qualificationDetails: schema.leads.qualificationDetails, formData: schema.leads.formData }).from(schema.leads)
      .where(and(eq(schema.leads.id, lead.id), eq(schema.leads.tenantId, context.tenantId), isNull(schema.leads.deletedAt), scopeWhere)).limit(1).for("update");
    if (!lockedLead) return { error: "Lead não encontrado." };
    const [holder] = await tx.select({ id: schema.leadBeneficiaries.id, name: schema.leadBeneficiaries.name, birthDate: schema.leadBeneficiaries.birthDate, age: schema.leadBeneficiaries.age, cpf: schema.leadBeneficiaries.cpf }).from(schema.leadBeneficiaries).where(and(
      eq(schema.leadBeneficiaries.tenantId, context.tenantId), eq(schema.leadBeneficiaries.leadId, lead.id), eq(schema.leadBeneficiaries.isHolder, true),
    )).limit(1);
    const identity = leadIdentityFromSources({ qualificationDetails: lockedLead.qualificationDetails, formData: lockedLead.formData });
    const safeIdentity = { ...identity, cpf: identity.cpf && isValidCpf(identity.cpf) ? identity.cpf : null };
    if (holder) {
      const changes = {
        ...(holder.birthDate == null && identity.birthDate ? { birthDate: identity.birthDate } : {}),
        ...(holder.age == null && identity.age != null ? { age: identity.age } : {}),
        ...(holder.cpf == null && safeIdentity.cpf ? { cpf: safeIdentity.cpf } : {}),
        ...(!holder.name.trim() ? { name: lockedLead.nome } : {}),
      };
      if (!Object.keys(changes).length) return { success: true, created: false, updated: false };
      await tx.update(schema.leadBeneficiaries).set({ ...changes, updatedAt: new Date() }).where(and(
        eq(schema.leadBeneficiaries.id, holder.id), eq(schema.leadBeneficiaries.tenantId, context.tenantId),
      ));
      await tx.insert(schema.auditLogs).values({ id: randomUUID(), userId: context.userId, entidade: "lead_beneficiary", entidadeId: holder.id, acao: "completou_titular_do_lead" });
      return { success: true, created: false, updated: true };
    }
    const id = randomUUID();
    await tx.insert(schema.leadBeneficiaries).values({
      id, tenantId: context.tenantId, leadId: lead.id, name: lockedLead.nome,
      birthDate: safeIdentity.birthDate, age: safeIdentity.age, cpf: safeIdentity.cpf,
      relationship: "titular", isHolder: true,
    });
    await tx.insert(schema.auditLogs).values({ id: randomUUID(), userId: context.userId, entidade: "lead_beneficiary", entidadeId: id, acao: "criou_titular_do_lead" });
    return { success: true, created: true, updated: false };
  });
}

export async function updateLeadBeneficiaryAction(rawInput: z.input<typeof updateBeneficiaryInput>) {
  const parsed = updateBeneficiaryInput.safeParse(rawInput);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Confira os dados da pessoa." };
  const input = parsed.data;
  const { context, db } = await assertLeadScope(input.leadId);
  const cpf = input.cpf?.replace(/\D/g, "") || null;
  const age = input.birthDate ? deriveAgeFromBirthDate(input.birthDate) ?? input.age ?? null : input.age ?? null;
  if (cpf && !isValidCpf(cpf)) return { error: "Informe um CPF válido." };
  if (!input.birthDate && input.age == null) return { error: "Informe a data de nascimento ou a idade." };
  const updated = await db.transaction(async (tx) => {
    const [lockedLead] = await tx.select({ id: schema.leads.id, branchId: schema.leads.branchId, corretorId: schema.leads.corretorId }).from(schema.leads)
      .where(and(eq(schema.leads.id, input.leadId), eq(schema.leads.tenantId, context.tenantId), isNull(schema.leads.deletedAt))).limit(1).for("update");
    if (!lockedLead || (context.role === "broker" && lockedLead.corretorId !== context.userId) || (context.role === "manager" && !isContextUnit(context, lockedLead.branchId))) return null;
    const [existing] = await tx.select({ id: schema.leadBeneficiaries.id, isHolder: schema.leadBeneficiaries.isHolder }).from(schema.leadBeneficiaries).where(and(
      eq(schema.leadBeneficiaries.id, input.beneficiaryId), eq(schema.leadBeneficiaries.leadId, input.leadId), eq(schema.leadBeneficiaries.tenantId, context.tenantId),
    )).limit(1);
    if (!existing) return null;
    const [saved] = await tx.update(schema.leadBeneficiaries).set({
      name: input.name,
      birthDate: input.birthDate ?? null,
      age,
      ...(cpf ? { cpf } : {}),
      relationship: existing.isHolder ? "titular" : input.relationship,
      updatedAt: new Date(),
    }).where(and(
      eq(schema.leadBeneficiaries.id, input.beneficiaryId),
      eq(schema.leadBeneficiaries.leadId, input.leadId),
      eq(schema.leadBeneficiaries.tenantId, context.tenantId),
    )).returning({ id: schema.leadBeneficiaries.id });
    if (!saved) return null;
    await tx.insert(schema.auditLogs).values({ id: randomUUID(), userId: context.userId, entidade: "lead_beneficiary", entidadeId: saved.id, acao: "alterou" });
    return saved;
  });
  if (!updated) return { error: "Pessoa não encontrada neste lead." };
  return { success: true };
}

export async function removeLeadBeneficiaryAction(beneficiaryId: string) {
  if (!z.string().uuid().safeParse(beneficiaryId).success) return { error: "Beneficiário inválido." };
  const context = await getRequiredTenantContext();
  const db = getDatabase();
  try {
    return await db.transaction(async (tx) => {
      // Use the same aggregate lock as sale registration and beneficiary edits.
      const [lead] = await tx.select({ id: schema.leads.id, branchId: schema.leads.branchId, corretorId: schema.leads.corretorId })
        .from(schema.leads)
        .where(and(eq(schema.leads.id, sql`(select lead_id from lead_beneficiaries where id = ${beneficiaryId} and tenant_id = ${context.tenantId})`), eq(schema.leads.tenantId, context.tenantId), isNull(schema.leads.deletedAt)))
        .limit(1)
        .for("update");
      if (!lead) return { error: "Beneficiário não encontrado." };
      if ((context.role === "broker" && lead.corretorId !== context.userId) || (context.role === "manager" && !isContextUnit(context, lead.branchId))) {
        return { error: "Beneficiário não encontrado." };
      }
      const [beneficiary] = await tx.select({ id: schema.leadBeneficiaries.id, leadId: schema.leadBeneficiaries.leadId, isHolder: schema.leadBeneficiaries.isHolder })
        .from(schema.leadBeneficiaries)
        .where(and(eq(schema.leadBeneficiaries.id, beneficiaryId), eq(schema.leadBeneficiaries.tenantId, context.tenantId), eq(schema.leadBeneficiaries.leadId, lead.id)))
        .limit(1)
        .for("update");
      if (!beneficiary) return { error: "Beneficiário não encontrado." };
      if (beneficiary.isHolder) return { error: "O titular não pode ser removido. Substitua-o antes." };
      const [quotedLineItem] = await tx.select({ id: schema.quoteLineItems.id }).from(schema.quoteLineItems).where(and(eq(schema.quoteLineItems.tenantId, context.tenantId), eq(schema.quoteLineItems.beneficiaryId, beneficiary.id))).limit(1);
      if (quotedLineItem) return { error: "Este beneficiário já faz parte de uma cotação. Exclua ou substitua a cotação antes de removê-lo." };
      const [linkedDocument] = await tx.select({ id: schema.leadDocuments.id }).from(schema.leadDocuments).where(and(eq(schema.leadDocuments.tenantId, context.tenantId), eq(schema.leadDocuments.beneficiaryId, beneficiary.id))).limit(1);
      if (linkedDocument) return { error: "Este beneficiário possui documentos vinculados. Remova ou substitua os documentos antes de excluí-lo." };
      const [removed] = await tx.delete(schema.leadBeneficiaries).where(and(
        eq(schema.leadBeneficiaries.id, beneficiary.id),
        eq(schema.leadBeneficiaries.tenantId, context.tenantId),
        eq(schema.leadBeneficiaries.leadId, lead.id),
      )).returning({ id: schema.leadBeneficiaries.id });
      if (!removed) return { error: "Beneficiário removido por outra pessoa. Atualize a tela." };
      await tx.insert(schema.auditLogs).values({ id: randomUUID(), userId: context.userId, entidade: "lead_beneficiary", entidadeId: removed.id, acao: "removeu" });
      return { success: true };
    });
  } catch {
    return { error: "Não foi possível excluir este beneficiário porque ele passou a ter vínculos operacionais. Atualize a página e tente novamente." };
  }
}

const conversationPersonInput = z.object({
  name: z.string().trim().min(2).max(160).nullable(),
  age: z.number().int().min(0).max(120).nullable(),
  birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  cpf: z.string().regex(/^\d{11}$/).nullable(),
  relationship: z.enum(schema.beneficiaryRelationshipValues),
});
type ConversationPerson = z.output<typeof conversationPersonInput>;

/** O arquivo já guardado por /api/documents/upload (mesmas regras de confirmDocumentUploadAction). */
const contractFileInput = z.object({
  filename: z.string().trim().min(1).max(180),
  fileUrl: z.string().startsWith("/api/documents/download?key=").max(600),
  storageKey: z.string().max(400).optional(),
  mimeType: z.string().max(100).optional(),
  sizeBytes: z.number().int().min(1).max(10 * 1024 * 1024).optional(),
  checksumSha256: z.string().max(128).optional(),
});

const conversationSaleInput = z.object({
  leadId: z.string().min(1),
  planType: z.enum(schema.planType.enumValues),
  ages: z.array(z.number().int().min(0, "Idade inválida.").max(120, "Idade inválida.")).min(1, "Informe a idade do titular.").max(30, "Cabem até 30 vidas."),
  carrierId: z.string().min(1).nullable(),
  planId: z.string().min(1).nullable(),
  /** Plano escolhido em qualquer catálogo (vai para o lead); `planId` só existe quando é do catálogo antigo. */
  leadPlanId: z.string().min(1).max(200).nullable().optional(),
  carrierName: z.string().trim().max(160).nullable().optional(),
  planName: z.string().trim().max(200).nullable().optional(),
  approvedValue: z.coerce.number().finite().positive("Informe o valor mensal da venda.").max(1_000_000, "Confira o valor mensal."),
  coverageStartDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe uma data de vigência válida."),
  source: z.enum(["conversa", "contrato"]),
  /** Lido do contrato: titular primeiro, depois os dependentes. */
  people: z.array(conversationPersonInput).max(30).optional(),
  /** Titular confirmado na conversa (26/11/2026): nome, nascimento e CPF valem mesmo com titular já cadastrado. */
  holderConfirmed: z.boolean().optional(),
  /** CNPJ da empresa titular, só dígitos. Vai para os dados do lead. */
  holderCnpj: z.string().regex(/^\d{14}$/).nullable().optional(),
  policyNumber: z.string().trim().max(60).nullable().optional(),
  paymentMethod: z.enum(schema.paymentMethodValues).nullable().optional(),
  contractTermMonths: z.number().int().min(1).max(120).nullable().optional(),
  contract: contractFileInput.nullable().optional(),
});
export type ConversationSaleInput = z.input<typeof conversationSaleInput>;

const PLAN_TYPE_LABEL: Record<(typeof schema.planType.enumValues)[number], string> = { individual: "Individual", familiar: "Familiar", pme: "PME", empresarial: "Empresarial" };

/**
 * Registrar venda pela conversa (19/11): mesmo registro (cliente, comissões, renovação, avisos), sem exigir
 * documentos nesta fase. Valor e vidas vêm das respostas ou do contrato lido pela IA.
 */
export async function registerConversationSaleAction(rawInput: ConversationSaleInput): Promise<RegisterSaleResult> {
  const parsed = conversationSaleInput.safeParse(rawInput);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Confira os dados da venda." };
  const input = parsed.data;
  const [holderAge, ...dependents] = input.ages;
  // Pessoas só valem se baterem com as idades confirmadas; CPF que não confere fica de fora.
  const people = input.people?.length === input.ages.length
    ? input.people.map((person, index) => ({ ...person, age: input.ages[index] ?? person.age, cpf: person.cpf && isValidCpf(person.cpf) ? person.cpf : null, relationship: index === 0 ? "titular" as const : person.relationship === "titular" ? "outro" as const : person.relationship }))
    : [];
  const notes = [
    `Registrada pela conversa${input.source === "contrato" ? " com o contrato lido pela IA" : ""}.`,
    `Tipo: ${PLAN_TYPE_LABEL[input.planType]}.`,
    ...(input.carrierName ? [`Operadora: ${input.carrierName}${input.planName ? `, plano ${input.planName}` : ""}.`] : []),
    `Vidas: ${input.ages.length} (titular ${holderAge}${dependents.length ? `; dependentes ${dependents.join(", ")}` : ""}).`,
  ].join(" ");
  try {
    return await registerSale({
      leadId: input.leadId,
      policyNumber: input.policyNumber || null,
      coverageStartDate: input.coverageStartDate,
      contractTermMonths: input.contractTermMonths ?? 12,
      paymentMethod: input.paymentMethod ?? "boleto",
      renewalType: "nova_contratacao",
      renewalContactPreference: "whatsapp",
      approvedValue: input.approvedValue,
      confirmationDocumentId: null,
      ...(input.carrierId ? { carrierId: input.carrierId } : {}),
    }, { planId: input.planId, leadPlanId: input.leadPlanId ?? input.planId, ages: input.ages, notes, people, contract: input.contract ?? null, holderConfirmed: input.holderConfirmed ?? false, holderCnpj: input.holderCnpj ?? null });
  } catch (error) {
    if (error instanceof SaleAlreadyRegisteredError) return { error: error.message };
    console.error("[register-sale-conversation] failed", { leadId: input.leadId, error: error instanceof Error ? error.message.slice(0, 200) : "unknown" });
    const message = error instanceof Error ? error.message : "";
    const forUser = /^(Lead não encontrado|Você só pode|Este lead não pertence|Seu cargo)/.test(message);
    return { error: forUser ? message : "Não foi possível registrar a venda. Tente de novo; se continuar, avise a direção." };
  }
}

export type RequestSaleResult = { saleId: string | null; leadId: string | null; error: string | null };

/**
 * Venda da solicitação aprovada (decisão do diretor, 03/12/2026). Só na aprovação final, por quem aprova: o titular
 * vira cliente do corretor (lead já convertido, fora da fila) e a venda sai com os dados do contrato.
 * Idempotente: venda já guardada ou já registrada para esta solicitação é reaproveitada, nunca duplicada.
 */
export async function registerApprovedRequestSaleAction(requestId: string): Promise<RequestSaleResult> {
  const { requestViewer, requestFailure } = await import("@/features/erp/requests/errors");
  const { prepareRequestSale } = await import("@/features/erp/requests/service");
  let leadId: string | null = null;
  try {
    const viewer = await requestViewer();
    const plan = await prepareRequestSale(viewer, z.string().min(1).parse(requestId));
    leadId = plan.leadId;
    if (plan.kind === "done") return { saleId: plan.saleId, leadId, error: null };
    if (plan.kind === "missing") return { saleId: null, leadId, error: plan.error };
    const result = await registerSale({
      leadId: plan.leadId,
      policyNumber: plan.policyNumber,
      coverageStartDate: plan.coverageStartDate,
      contractTermMonths: 12,
      paymentMethod: "boleto",
      renewalType: "nova_contratacao",
      renewalContactPreference: "whatsapp",
      approvedValue: plan.monthlyValue,
      confirmationDocumentId: null,
    }, { planId: null, leadPlanId: null, ages: plan.ages, notes: plan.notes, people: plan.people, contract: null, holderConfirmed: false, holderCnpj: plan.cnpj }, { tenantId: viewer.tenantId, userId: viewer.userId, role: viewer.role });
    if ("saleId" in result && result.saleId) return { saleId: result.saleId, leadId, error: null };
    return { saleId: null, leadId, error: "error" in result && result.error ? result.error : "Não consegui registrar a venda." };
  } catch (error) {
    if (error instanceof SaleAlreadyRegisteredError) return { saleId: null, leadId, error: error.message };
    return { saleId: null, leadId, error: requestFailure(error, "Não consegui registrar a venda agora.") };
  }
}

type SaleTx = Parameters<Parameters<ReturnType<typeof getDatabase>["transaction"]>[0]>[0];

function sameName(a: string, b: string) {
  const norm = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  return norm(a) === norm(b);
}

/**
 * Plano, vidas e valor no lead. Titular: nome, nascimento, idade e CPF lidos do contrato (criado se faltar).
 * Dependentes lidos com nome entram como beneficiários (sem repetir quem já está). O contrato vira documento do
 * lead, em análise, e a venda aponta para ele. Devolve o id do documento (ou null sem contrato).
 */
async function applyConversationSaleToLead(tx: SaleTx, input: {
  tenantId: string; userId: string; leadId: string; leadName: string; planId: string | null; approvedValue: number; ages: number[];
  people: ConversationPerson[]; contract: z.output<typeof contractFileInput> | null; coverageStartDate: string; now: Date;
  holderConfirmed?: boolean; holderCnpj?: string | null;
}): Promise<string | null> {
  await tx.update(schema.leads).set({
    ...(input.holderCnpj ? { formData: sql`coalesce(${schema.leads.formData}, '{}'::jsonb) || ${JSON.stringify({ cnpj: input.holderCnpj })}::jsonb` } : {}),
    ...(input.planId ? { planId: input.planId } : {}),
    // PME sem as vidas na proposta (solicitação, 03/12/2026): o número de vidas fica para o corretor completar.
    ...(input.ages.length ? { livesCount: input.ages.length } : {}),
    monthlyValue: input.approvedValue.toFixed(2),
    updatedAt: input.now,
  }).where(and(eq(schema.leads.id, input.leadId), eq(schema.leads.tenantId, input.tenantId)));

  const existing = await tx.select({ id: schema.leadBeneficiaries.id, name: schema.leadBeneficiaries.name, isHolder: schema.leadBeneficiaries.isHolder, age: schema.leadBeneficiaries.age, birthDate: schema.leadBeneficiaries.birthDate, cpf: schema.leadBeneficiaries.cpf })
    .from(schema.leadBeneficiaries).where(and(eq(schema.leadBeneficiaries.tenantId, input.tenantId), eq(schema.leadBeneficiaries.leadId, input.leadId)));
  const holder = existing.find((person) => person.isHolder);
  const read = input.people[0];
  const holderAge = input.ages[0] ?? null;
  if (!holder) {
    await tx.insert(schema.leadBeneficiaries).values({ id: randomUUID(), tenantId: input.tenantId, leadId: input.leadId, name: read?.name ?? input.leadName, age: holderAge, birthDate: read?.birthDate ?? null, cpf: read?.cpf ?? null, relationship: "titular", isHolder: true });
  } else {
    const changes = {
      ...(read?.name ? { name: read.name } : {}),
      ...(holder.age == null && holderAge != null ? { age: holderAge } : {}),
      // Confirmado pelo corretor na conversa: o que ele informou vale sobre o que estava cadastrado.
      ...((holder.birthDate == null || input.holderConfirmed) && read?.birthDate ? { birthDate: read.birthDate } : {}),
      ...((holder.cpf == null || input.holderConfirmed) && read?.cpf ? { cpf: read.cpf } : {}),
      ...(input.holderConfirmed && holderAge != null ? { age: holderAge } : {}),
    };
    if (Object.keys(changes).length) {
      await tx.update(schema.leadBeneficiaries).set({ ...changes, updatedAt: input.now }).where(and(eq(schema.leadBeneficiaries.id, holder.id), eq(schema.leadBeneficiaries.tenantId, input.tenantId)));
    }
  }
  const dependents = input.people.slice(1).filter((person) => person.name && !existing.some((current) => !current.isHolder && sameName(current.name, person.name!)));
  if (dependents.length) {
    await tx.insert(schema.leadBeneficiaries).values(dependents.map((person) => ({
      id: randomUUID(), tenantId: input.tenantId, leadId: input.leadId, name: person.name!, age: person.age, birthDate: person.birthDate, cpf: person.cpf, relationship: person.relationship, isHolder: false,
    })));
  }

  if (!input.contract) return null;
  const documentId = randomUUID();
  await tx.insert(schema.leadDocuments).values({
    id: documentId,
    tenantId: input.tenantId,
    leadId: input.leadId,
    requirementId: null,
    beneficiaryId: null,
    filename: input.contract.filename,
    fileUrl: input.contract.fileUrl,
    storageKey: input.contract.storageKey || null,
    category: "contratacao",
    description: "Contrato da venda, lido pela IA no registro",
    coverageStartDate: input.coverageStartDate,
    mimeType: input.contract.mimeType || null,
    sizeBytes: input.contract.sizeBytes ?? null,
    checksumSha256: input.contract.checksumSha256 || null,
    scanStatus: "clean",
    status: "pending",
    uploadedBy: input.userId,
  });
  await tx.insert(schema.auditLogs).values({ id: randomUUID(), userId: input.userId, entidade: "lead_document", entidadeId: documentId, acao: "document.uploaded" });
  return documentId;
}

/** Already converted, or an active sale exists: a second registration would duplicate client, commissions and reminders. */
class SaleAlreadyRegisteredError extends Error {}
class SaleDocumentValidationError extends Error {}

type RegisterSaleResult = { success: true; saleId: string; activeCustomerId: string } | { success?: undefined; error: string };

/**
 * Registers the sale (04/11 review): every failure comes back as `{ error }` for the panel's toast, never as a
 * thrown error that would take the screen to the error page; the lead row is locked so a double click or two
 * tabs register one sale only.
 */
export async function registerSaleAction(rawInput: z.input<typeof registerSaleInput>): Promise<RegisterSaleResult> {
  const parsed = registerSaleInput.safeParse(rawInput);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Confira os dados da venda." };
  try {
    return await registerSale(parsed.data);
  } catch (error) {
    if (error instanceof SaleAlreadyRegisteredError) return { error: error.message };
    if (error instanceof SaleDocumentValidationError) return { error: error.message };
    console.error("[register-sale] failed", { leadId: parsed.data.leadId, error: error instanceof Error ? error.message.slice(0, 200) : "unknown" });
    const message = error instanceof Error ? error.message : "";
    // Scope and cargo messages are written for the user; anything else is generic.
    const forUser = /^(Lead não encontrado|Você só pode|Este lead não pertence|Seu cargo)/.test(message);
    return { error: forUser ? message : "Não foi possível registrar a venda. Tente de novo; se continuar, avise a direção." };
  }
}

type SaleCoreInput = Omit<z.output<typeof registerSaleInput>, "policyNumber" | "confirmationDocumentId"> & { policyNumber: string | null; confirmationDocumentId: string | null };

/**
 * Venda registrada pela conversa (19/11): sem documentos nesta fase. O que o corretor respondeu (ou o que a IA leu
 * do contrato) vai para o lead: plano, vidas e valor; a idade do titular vai para o titular, criado se faltar.
 */
type ConversationSale = { planId: string | null; leadPlanId: string | null; ages: number[]; notes: string; people: ConversationPerson[]; contract: z.output<typeof contractFileInput> | null; holderConfirmed?: boolean; holderCnpj?: string | null };

/**
 * Venda de uma solicitação aprovada (03/12/2026): quem aprova (financeiro, gerente) registra em nome do corretor.
 * A permissão já foi conferida na solicitação; o lead dela nasce convertido e a venda completa o registro.
 */
type RequestSaleActor = { tenantId: string; userId: string; role: TenantContext["role"] };

async function registerSale(input: SaleCoreInput, conversation: ConversationSale | null = null, fromRequest: RequestSaleActor | null = null): Promise<RegisterSaleResult> {
  const scoped = fromRequest
    ? { context: fromRequest, db: getDatabase(), lead: await loadLeadForSale(getDatabase(), fromRequest.tenantId, input.leadId) }
    : await assertLeadScope(input.leadId);
  const { context, db, lead } = scoped;
  if (!lead) return { error: "Lead não encontrado." };
  if (!fromRequest && !hasPermission(context.role, "alterar_status_lead")) return { error: "Você não pode registrar vendas." };
  if (!lead.corretorId && context.role === "broker") return { error: "O lead precisa ter um corretor responsável." };
  // Convertido pela IA (venda detectada, 10/11) e ainda sem venda registrada: o corretor completa o registro.
  const completingAiSale = aiSaleRegistrationPending(lead.status, lead.qualificationDetails);
  // Lead da solicitação já convertido e sem venda: a venda completa o registro sem mudar a etapa (pela aprovação ou
  // pelo corretor no lead, quando faltou dado da proposta).
  const requestLead = Boolean(fromRequest) || requestLeadAwaitingSale(lead.status, lead.formData);
  const completingRequest = requestLead && lead.status === "converted";
  const initialBlock = saleRegistrationBlockedReason({ status: lead.status, aiRegistrationPending: completingAiSale || completingRequest, hasActiveSale: false });
  if (initialBlock === "already_registered") return { error: "A venda deste lead já foi registrada." };
  if (initialBlock === "lost") return { error: "Este lead está perdido. Reabra o lead antes de registrar a venda." };
  if (input.expirationDate && input.expirationDate <= input.coverageStartDate) return { error: "O vencimento precisa ser depois do início da vigência." };

  // Pela conversa os documentos ficam para a segunda fase: titular, confirmação e requisitos não travam a venda.
  if (!conversation) {
  const beneficiaries = await db.select().from(schema.leadBeneficiaries).where(and(eq(schema.leadBeneficiaries.leadId, lead.id), eq(schema.leadBeneficiaries.tenantId, context.tenantId)));
  if (!beneficiaries.some((beneficiary) => beneficiary.isHolder)) return { error: "Cadastre o titular e os beneficiários antes de registrar a venda." };

  const [confirmation] = await db.select({ id: schema.leadDocuments.id, status: schema.leadDocuments.status }).from(schema.leadDocuments).where(and(eq(schema.leadDocuments.id, input.confirmationDocumentId ?? ""), eq(schema.leadDocuments.leadId, lead.id), eq(schema.leadDocuments.tenantId, context.tenantId), isNull(schema.leadDocuments.deletedAt))).limit(1);
  if (!confirmation || confirmation.status !== "approved") return { error: "A confirmação da operadora precisa estar anexada e aprovada." };

  const requirements = await db.select({ id: schema.documentRequirements.id, required: schema.documentRequirements.required, appliesPerBeneficiary: schema.documentRequirements.appliesPerBeneficiary }).from(schema.documentRequirements).where(and(eq(schema.documentRequirements.tenantId, context.tenantId), or(isNull(schema.documentRequirements.planId), eq(schema.documentRequirements.planId, lead.planId ?? ""))));
  const documents = await db.select({ requirementId: schema.leadDocuments.requirementId, beneficiaryId: schema.leadDocuments.beneficiaryId, status: schema.leadDocuments.status }).from(schema.leadDocuments).where(and(eq(schema.leadDocuments.leadId, lead.id), eq(schema.leadDocuments.tenantId, context.tenantId), isNull(schema.leadDocuments.deletedAt)));
  const missing = requirements.filter((requirement) => requirement.required && (requirement.appliesPerBeneficiary ? beneficiaries.some((beneficiary) => !documents.some((document) => document.requirementId === requirement.id && document.beneficiaryId === beneficiary.id && document.status === "approved")) : !documents.some((document) => document.requirementId === requirement.id && document.status === "approved")));
  if (missing.length) return { error: "Ainda existem documentos obrigatórios pendentes ou rejeitados." };
  }

  // Pela conversa só um plano do catálogo antigo liga a venda (o do lead pode ser do catálogo novo e não serve à FK).
  let resolvedPlanId = conversation ? null : lead.planId;
  if (conversation?.planId) {
    const [plan] = await db.select({ id: schema.carrierPlans.id }).from(schema.carrierPlans)
      .where(and(eq(schema.carrierPlans.id, conversation.planId), eq(schema.carrierPlans.tenantId, context.tenantId), ...(input.carrierId ? [eq(schema.carrierPlans.carrierId, input.carrierId)] : [])))
      .limit(1);
    if (!plan) return { error: "Esse plano não está no catálogo da corretora. Escolha outro." };
    resolvedPlanId = plan.id;
  }
  let carrierName: string | null = null;
  if (input.carrierId) {
    const [carrier] = await db
      .select({ id: schema.carriers.id, name: schema.carriers.name })
      .from(schema.carriers)
      .where(and(eq(schema.carriers.id, input.carrierId), eq(schema.carriers.tenantId, context.tenantId)))
      .limit(1);
    if (carrier) {
      carrierName = carrier.name;
      if (lead.planId && !conversation?.planId) {
        const [plan] = await db
          .select({ id: schema.carrierPlans.id })
          .from(schema.carrierPlans)
          .where(and(eq(schema.carrierPlans.id, lead.planId), eq(schema.carrierPlans.carrierId, input.carrierId), eq(schema.carrierPlans.tenantId, context.tenantId)))
          .limit(1);
        if (!plan) resolvedPlanId = null;
      }
      // Without a plan on the lead none is guessed: an arbitrary "first plan" could pick the wrong commission rule.
    }
  }

  // Calculate lifecycle dates
  const expirationDate = input.expirationDate || addMonths(input.coverageStartDate, input.contractTermMonths);
  const renewalWindowStartDate = subtractDays(expirationDate, 90);

  const now = new Date();
  const saleId = randomUUID();
  const clientId = randomUUID();
  const activeCustomerId = randomUUID();
  const schedule = await generateCommissionSchedule(context.tenantId, saleId, resolvedPlanId, input.approvedValue);

  // Etapa de onde a venda saiu (desfecho do fechamento, 09/11).
  let soldFrom: { status: string; stageEnteredAt: Date | null } | null = null;
  let conversationDocumentId: string | null = null;
  await db.transaction(async (tx) => {
    // All sale creation paths lock this same tenant-scoped lead row before checking active sales.
    const saleSlot = await lockLeadAndFindActiveSale(tx, { tenantId: context.tenantId, leadId: lead.id });
    const locked = saleSlot.lead;
    const lockedAiSale = Boolean(locked) && aiSaleRegistrationPending(locked!.status, locked!.qualificationDetails);
    const activeSale = saleSlot.activeSaleId ? { id: saleSlot.activeSaleId } : null;
    if (!locked) throw new SaleAlreadyRegisteredError("A venda deste lead já foi registrada.");
    const lockedRequest = requestLead && locked.status === "converted";
    const block = saleRegistrationBlockedReason({ status: locked.status, aiRegistrationPending: lockedAiSale || lockedRequest, hasActiveSale: Boolean(activeSale) });
    if (block === "lost") throw new SaleAlreadyRegisteredError("Este lead está perdido. Reabra o lead antes de registrar a venda.");
    if (block === "already_registered") throw new SaleAlreadyRegisteredError(activeSale ? "Este lead já tem uma venda ativa registrada." : "A venda deste lead já foi registrada.");
    if (!conversation) {
      const lockedEvidence = await lockSaleEvidence(tx, {
        tenantId: context.tenantId,
        leadId: lead.id,
        planId: locked.planId,
        confirmationDocumentId: input.confirmationDocumentId ?? "",
      });
      const evidenceIssue = saleEvidenceIssue(lockedEvidence);
      if (evidenceIssue) throw new SaleDocumentValidationError(saleEvidenceIssueMessage(evidenceIssue) ?? "Revise os documentos obrigatórios antes de registrar a venda.");
    } else {
      conversationDocumentId = await applyConversationSaleToLead(tx, { tenantId: context.tenantId, userId: context.userId, leadId: lead.id, leadName: lead.nome, planId: conversation.leadPlanId ?? resolvedPlanId, approvedValue: input.approvedValue, ages: conversation.ages, people: conversation.people, contract: conversation.contract, coverageStartDate: input.coverageStartDate, now, holderConfirmed: conversation.holderConfirmed, holderCnpj: conversation.holderCnpj });
    }
    // Já convertido pela IA: a etapa não muda de novo e o desfecho já foi avisado na conversão.
    soldFrom = lockedAiSale || lockedRequest ? null : { status: locked.status, stageEnteredAt: locked.stageEnteredAt ?? null };

    const [existingClient] = await tx.select({ id: schema.clients.id, branchId: schema.clients.branchId, corretorId: schema.clients.corretorId }).from(schema.clients)
      .where(and(eq(schema.clients.leadId, lead.id), eq(schema.clients.tenantId, context.tenantId))).limit(1);
    if (existingClient) {
      await tx.update(schema.clients).set({
        ...(existingClient.branchId == null && lead.branchId ? { branchId: lead.branchId } : {}),
        ...(existingClient.corretorId == null ? { corretorId: lead.corretorId ?? context.userId } : {}),
      }).where(and(eq(schema.clients.id, existingClient.id), eq(schema.clients.tenantId, context.tenantId)));
    } else {
      await tx.insert(schema.clients).values({ id: clientId, tenantId: context.tenantId, leadId: lead.id, branchId: lead.branchId, corretorId: lead.corretorId ?? context.userId, nome: lead.nome, telefone: lead.telefone, email: lead.email, convertedAt: now }).onConflictDoNothing({ target: schema.clients.leadId });
    }
    const [client] = await tx.select({ id: schema.clients.id }).from(schema.clients).where(and(eq(schema.clients.leadId, lead.id), eq(schema.clients.tenantId, context.tenantId))).limit(1);

    await tx.insert(schema.sales).values({
      id: saleId,
      tenantId: context.tenantId,
      leadId: lead.id,
      clientId: client?.id ?? clientId,
      brokerId: lead.corretorId ?? context.userId,
      carrierPlanId: resolvedPlanId,
      saleDate: now,
      saleValue: input.approvedValue.toFixed(2),
      approvedValue: input.approvedValue.toFixed(2),
      policyNumber: input.policyNumber,
      coverageStartDate: input.coverageStartDate,
      contractTermMonths: input.contractTermMonths,
      expirationDate,
      renewalWindowStartDate,
      paymentMethod: input.paymentMethod,
      renewalType: input.renewalType,
      renewalContactPreference: input.renewalContactPreference,
      postSaleNotes: input.postSaleNotes ?? null,
      confirmationDocumentId: conversationDocumentId ?? input.confirmationDocumentId,
      notes: conversation?.notes ?? null,
      status: "active",
      createdBy: context.userId,
    });

    if (schedule.length) await tx.insert(schema.commissionSchedule).values(schedule);

    await tx.insert(schema.activeCustomers).values({
      id: activeCustomerId,
      tenantId: context.tenantId,
      saleId,
      clientId: client?.id ?? clientId,
      leadId: lead.id,
      brokerId: lead.corretorId ?? context.userId,
      branchId: lead.branchId,
      coverageStartDate: input.coverageStartDate,
      contractAnniversary: addYears(input.coverageStartDate, 1),
      contractTermMonths: input.contractTermMonths,
      expirationDate,
      renewalWindowStartDate,
      renewalStatus: "pending_window",
      renewalNotes: input.postSaleNotes ?? null,
    });

    // Schedule renewal reminders (T-90, T-60, T-30, T-15)
    const reminderTriggers = [
      { type: "t_90", days: 90 },
      { type: "t_60", days: 60 },
      { type: "t_30", days: 30 },
      { type: "t_15", days: 15 },
    ];

    for (const trigger of reminderTriggers) {
      const scheduledFor = subtractDays(expirationDate, trigger.days);
      await tx.insert(schema.customerRenewalReminders).values({
        id: randomUUID(),
        tenantId: context.tenantId,
        activeCustomerId,
        saleId,
        clientId: client?.id ?? clientId,
        brokerId: lead.corretorId ?? context.userId,
        triggerType: trigger.type,
        scheduledFor,
        status: "pending",
      });
    }

    if (lockedAiSale) {
      // Registro concluído: o card "Complete o registro da venda" some.
      const details = (locked.qualificationDetails as Record<string, unknown> | null) ?? {};
      const marker = (details.aiSaleDetected as Record<string, unknown> | undefined) ?? {};
      await tx.update(schema.leads).set({
        qualificationDetails: { ...details, aiSaleDetected: { ...marker, registrationPending: false, registeredAt: now.toISOString(), registeredBy: context.userId } },
        updatedAt: now,
        version: sql`${schema.leads.version} + 1`,
      }).where(and(eq(schema.leads.id, lead.id), eq(schema.leads.tenantId, context.tenantId)));
    } else if (!lockedRequest) {
      await tx.update(schema.leads).set({ status: "converted", stageEnteredAt: now, updatedAt: now, version: sql`${schema.leads.version} + 1` }).where(and(eq(schema.leads.id, lead.id), eq(schema.leads.tenantId, context.tenantId)));
      // Histórico de etapas (05/11): a venda registrada fecha o funil do lead.
      await recordStageChangeForLead(tx, { tenantId: context.tenantId, leadId: lead.id, fromStatus: locked.status, toStatus: "converted", changedAt: now, actorType: stageActorType({ role: context.role }), actorUserId: context.userId, reason: "Venda registrada", previousStageEnteredAt: locked.stageEnteredAt ?? null });
    }
    const metadata: Record<string, unknown> = {
      saleId,
      policyNumber: input.policyNumber,
      expirationDate,
      renewalType: input.renewalType,
    };
    if (carrierName) {
      metadata.carrierId = input.carrierId;
      metadata.carrierName = carrierName;
    }
    await tx.insert(schema.leadInteractions).values({
      id: randomUUID(),
      leadId: lead.id,
      userId: context.userId,
      tipo: "status_change",
      conteudo: carrierName
        ? `Venda registrada com ${carrierName}. Contrato de ${input.contractTermMonths} meses com vencimento em ${expirationDate}.`
        : `Venda registrada. Contrato de ${input.contractTermMonths} meses com vencimento em ${expirationDate}.`,
      metadata,
    });
    await tx.insert(schema.auditLogs).values({ id: randomUUID(), userId: context.userId, entidade: "sale", entidadeId: saleId, acao: "registrou" });
    // With a broker the push below already writes the inbox row; one notice, not two.
    if (!lead.corretorId) await tx.insert(schema.notifications).values({ id: randomUUID(), tenantId: context.tenantId, recipientUserId: context.userId, leadId: lead.id, type: "sale_registered", title: "Venda registrada", message: `${lead.nome} foi convertido em cliente ativo. Vencimento: ${expirationDate}.`, createdAt: now });
  });

  // Desfecho do fechamento (09/11): a venda de um lead em Documentação ou Em análise avisa a direção.
  const closedFrom = soldFrom as { status: string; stageEnteredAt: Date | null } | null;
  if (closedFrom) {
    const { notifyDirectorsClosingOutcome } = await import("@/features/leads/closing-outcome-notice");
    void notifyDirectorsClosingOutcome({
      tenantId: context.tenantId,
      leadId: lead.id,
      previousStatus: closedFrom.status,
      newStatus: "converted",
      actorType: stageActorType({ role: context.role }),
      actorUserId: context.userId,
      changedAt: now,
      previousStageEnteredAt: closedFrom.stageEnteredAt,
      saleValue: input.approvedValue,
    });
  }

  // Venda para a direção no WhatsApp (DEC-179): registrar primeiro manda o aviso principal; registrar depois de a
  // IA já ter convertido (e avisado) manda só a mensagem curta "Venda registrada no CRM".
  const { notifyDirectorsLeadConverted } = await import("@/features/leads/lead-converted-director-alert");
  void notifyDirectorsLeadConverted({
    tenantId: context.tenantId,
    leadId: lead.id,
    previousStatus: closedFrom?.status ?? "converted",
    newStatus: "converted",
    registration: true,
    previousStageEnteredAt: closedFrom?.stageEnteredAt ?? null,
    convertedAt: now,
    origin: { kind: "person", actorUserId: context.userId },
  });

  // Sequência de pós-venda (26/11): só depois do commit e sem lançar; se a IA já converteu, nada se repete.
  void import("@/features/leads/post-sale-sequence")
    .then(({ startPostSaleSequence }) => startPostSaleSequence({ tenantId: context.tenantId, leadId: lead.id, convertedAt: now, actorUserId: context.userId }))
    .catch((error) => console.warn("[post-sale-sequence] import_failed", error instanceof Error ? error.message : error));

  // Only after the commit: a rolled-back sale never fires the "venda realizada" automation.
  const { triggerInstantAutomation } = await import("@/features/automations/engine");
  void triggerInstantAutomation(context.tenantId, lead.id, "venda_realizada").catch(console.error);

  // Lists and kanban of the direction, the unit manager and the broker update without F5 (best effort).
  void (async () => {
    const watcherScope = lead.branchId
      ? or(eq(schema.tenantMemberships.role, "director"), and(eq(schema.tenantMemberships.role, "manager"), eq(schema.tenantMemberships.branchId, lead.branchId)))
      : eq(schema.tenantMemberships.role, "director");
    const watchers = await db.select({ userId: schema.tenantMemberships.userId }).from(schema.tenantMemberships)
      .where(and(eq(schema.tenantMemberships.tenantId, context.tenantId), eq(schema.tenantMemberships.status, "active"), watcherScope))
      .groupBy(schema.tenantMemberships.userId).limit(20);
    const targets = new Set(watchers.map((watcher) => watcher.userId));
    if (lead.corretorId) targets.add(lead.corretorId);
    targets.delete(context.userId);
    await publishDomainInvalidation([...targets].map((userId) => ({ tenantId: context.tenantId, userId })), "leads");
  })().catch(() => { /* non-blocking */ });

  // A IA já publicou o evento principal ao converter. Registrar a venda não repete essa conversão.
  if (!completingAiSale) {
    await enqueueMetaConversionEvent({ tenantId: context.tenantId, leadId: lead.id, stage: "sale", at: now });
  }

  // A conversão feita pela IA já enviou a notificação principal ao corretor.
  if (!completingAiSale && lead.corretorId) {

    void publishNotification({
      capability: "lead_converted",
      tenantId: context.tenantId,
      recipientUserId: lead.corretorId,
      leadId: lead.id,
      type: "lead_converted",
      title: "Venda registrada com sucesso!",
      message: `${lead.nome} foi convertido em cliente ativo. Confira os detalhes.`,
      pushTitle: "Venda Registrada! 🎉",
      pushBody: `${lead.nome} foi convertido. Verifique a comissão.`,
      url: `/leads/${lead.id}`,
      tag: `sale-${saleId}`,
    }).catch(() => { /* non-blocking */ });
  }
  return { success: true, saleId, activeCustomerId };
}

export async function cancelActiveCustomerAction(rawInput: { activeCustomerId: string; cancellationDate: string; reason: string }) {
  const input = z.object({ activeCustomerId: z.string().min(1), cancellationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), reason: z.string().trim().min(3).max(500) }).parse(rawInput);
  const context = await getRequiredTenantContext();
  const db = getDatabase();
  if (context.role === "broker") return { error: "Apenas gestores e diretores podem registrar cancelamentos." };
  const [customer] = await db.select({ id: schema.activeCustomers.id, saleId: schema.activeCustomers.saleId, leadId: schema.activeCustomers.leadId, branchId: schema.activeCustomers.branchId, status: schema.activeCustomers.status }).from(schema.activeCustomers).where(and(eq(schema.activeCustomers.id, input.activeCustomerId), eq(schema.activeCustomers.tenantId, context.tenantId), context.role === "manager" ? inContextUnit(schema.activeCustomers.branchId, context) : undefined)).limit(1);
  if (!customer) return { error: "Cliente ativo não encontrado no seu escopo." };
  if (customer.status === "cancelled") return { error: "Este cliente já está cancelado." };
  const [settings] = await db.select({ days: schema.postSaleSettings.chargebackWindowDays }).from(schema.postSaleSettings).where(and(eq(schema.postSaleSettings.tenantId, context.tenantId), eq(schema.postSaleSettings.active, true))).limit(1);
  const windowDays = settings?.days ?? 90;
  const cutoff = new Date(`${input.cancellationDate}T00:00:00Z`); cutoff.setUTCDate(cutoff.getUTCDate() - windowDays);
  await db.transaction(async (tx) => {
    await tx.update(schema.activeCustomers).set({ status: "cancelled", cancellationDate: input.cancellationDate, cancellationReason: input.reason, updatedAt: new Date() }).where(eq(schema.activeCustomers.id, customer.id));
    await tx.update(schema.commissionSchedule).set({ status: "cancelled", notes: "Cancelado antes do pagamento." }).where(and(eq(schema.commissionSchedule.saleId, customer.saleId), eq(schema.commissionSchedule.status, "pending")));
    await tx.update(schema.commissionSchedule).set({ status: "chargeback_pending", notes: `Revisar chargeback dentro da janela configurada de ${windowDays} dias.` }).where(and(eq(schema.commissionSchedule.saleId, customer.saleId), eq(schema.commissionSchedule.status, "paid"), gte(schema.commissionSchedule.paidAt, cutoff), lt(schema.commissionSchedule.paidAt, new Date(`${input.cancellationDate}T23:59:59Z`))));
    await tx.insert(schema.auditLogs).values({ id: randomUUID(), userId: context.userId, entidade: "active_customer", entidadeId: customer.id, acao: "cancelou" });
    await tx.insert(schema.leadInteractions).values({ id: randomUUID(), leadId: customer.leadId, userId: context.userId, tipo: "system_alert", conteudo: `Cliente ativo cancelado. Motivo: ${input.reason}` });
  });
  return { success: true, chargebackWindowDays: windowDays };
}

export async function updatePostSaleSettingsAction(rawInput: { chargebackWindowDays: number; active: boolean }) {
  const input = z.object({ chargebackWindowDays: z.number().int().min(0).max(3650), active: z.boolean() }).parse(rawInput);
  const context = await getRequiredTenantContext();
  if (context.role !== "director") return { error: "Apenas o diretor pode alterar esta configuração." };
  const db = getDatabase();
  const [existing] = await db.select({ id: schema.postSaleSettings.id }).from(schema.postSaleSettings).where(eq(schema.postSaleSettings.tenantId, context.tenantId)).limit(1);
  if (existing) await db.update(schema.postSaleSettings).set({ chargebackWindowDays: input.chargebackWindowDays, active: input.active, updatedBy: context.userId, updatedAt: new Date() }).where(eq(schema.postSaleSettings.id, existing.id));
  else await db.insert(schema.postSaleSettings).values({ id: randomUUID(), tenantId: context.tenantId, chargebackWindowDays: input.chargebackWindowDays, active: input.active, updatedBy: context.userId });
  await db.insert(schema.auditLogs).values({ id: randomUUID(), userId: context.userId, entidade: "post_sale_settings", entidadeId: existing?.id ?? context.tenantId, acao: "alterou" });
  return { success: true };
}

export async function updateCustomerRenewalStatusAction(rawInput: {
  activeCustomerId: string;
  renewalStatus: "pending_window" | "in_renewal" | "renewed" | "churned";
  renewalNotes?: string;
}) {
  const input = z
    .object({
      activeCustomerId: z.string().min(1),
      renewalStatus: z.enum(schema.customerRenewalStatusValues),
      renewalNotes: z.string().trim().max(1000).optional(),
    })
    .parse(rawInput);

  const context = await getRequiredTenantContext();
  const db = getDatabase();
  const customerScope = buildCustomerRenewalStatusScope(context);

  const [customer] = await db
    .select({
      id: schema.activeCustomers.id,
      clientId: schema.activeCustomers.clientId,
      leadId: schema.activeCustomers.leadId,
      brokerId: schema.activeCustomers.brokerId,
      branchId: schema.activeCustomers.branchId,
      status: schema.activeCustomers.status,
    })
    .from(schema.activeCustomers)
    .where(
      and(
        eq(schema.activeCustomers.id, input.activeCustomerId),
        eq(schema.activeCustomers.tenantId, context.tenantId),
        customerScope,
      ),
    )
    .limit(1);

  if (!customer) return { error: "Cliente não encontrado ou fora do seu escopo." };

  if (!hasPermission(context.role, "alterar_status_lead")) return { error: "Você não pode atualizar a renovação." };
  if (customer.status === "cancelled") return { error: "Não é possível atualizar a renovação de um cliente cancelado." };

  const now = new Date();
  const [updated] = await db
    .update(schema.activeCustomers)
    .set({
      renewalStatus: input.renewalStatus,
      lastRenewalAttemptAt: now,
      renewalNotes: input.renewalNotes ?? null,
      updatedAt: now,
    })
    .where(and(eq(schema.activeCustomers.id, customer.id), customerScope))
    .returning({ id: schema.activeCustomers.id });

  if (!updated) return { error: "Cliente não encontrado ou fora do seu escopo." };

  await db.insert(schema.auditLogs).values({
    id: randomUUID(),
    userId: context.userId,
    entidade: "active_customer",
    entidadeId: customer.id,
    acao: "alterou_status_renovacao",
  });

  return { success: true };
}
