import "server-only";

import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, gte, inArray, isNull, lt, ne, or, sql, type SQL } from "drizzle-orm";

import { getDatabase, schema } from "@/shared/db";
import { downloadR2Object, uploadR2Object } from "@/shared/storage/r2-storage";

import {
  authorizerRolesOf,
  canCreateRequests,
  canDecide,
  canViewRequest,
  isFinance,
  isSupervisor,
  type RequestViewer,
} from "./access";
import {
  AUTHORIZER_LABEL,
  clientDisplayName,
  KIND_LABEL,
  missingForSubmit,
  requestAmountCents,
  requestDataSchema,
  returnCategoryLabel,
  salePendingOf,
  stageOf,
  statusAfterResubmit,
  statusAfterSubmit,
  transition,
  advanceRangeCategory,
  advanceRangeError,
  parseAdvanceRange,
  type AdvancePlan,
  type AdvanceRange,
  type RequestData,
  type RequestDecision,
  type RequestKind,
  type RequestStatus,
} from "./contracts";
import { getAdvanceRules, getBrokerBond } from "@/features/erp/rules/advance-rules-server";

import { paidByCreditCard, readRequestDocuments, RequestReadError } from "./extract";
import { entriesForRequests, findRequestEntry, followDueDate, prepareRequestEntry, syncPaymentsFromErp, type RequestEntryStatus } from "./finance-entry";
import { dbCauseOf, entryFailureText } from "./entry-failure";
import { approveOwnRequestEntry, type OwnApproval } from "@/features/erp/finance";
import { checkRequestRules, commissionInstallments, matchCommissionRule, type CommissionRuleFact, type RequestRulesCheck, type RulesVerdict } from "./rules-check";
import { firstReviewRule, type ReviewFacts, type ReviewRule } from "@/features/erp/rules/review-rules";
import { getReviewRules } from "@/features/erp/rules/review-rules-server";
import { matchLead, type LeadCandidate } from "./lead-match";
import { REQUEST_LEAD_SOURCE } from "./request-lead-sql";
import { companyNet as computeCompanyNet, type CompanyNet } from "@/features/erp/rules/company-fees";
import { getCompanyFees } from "@/features/erp/rules/company-fees-server";
import { loadPeople, notifyRequest } from "./notify";
import { readRequestBoleto, saveRequestBoleto } from "./boleto";
import { replyToEmailOrigin } from "./email-import/reply";
import { importForRequest, importsForRequests } from "./email-import/store";
import { emailOriginOf, type EmailOrigin } from "./email-import/origin";

// O proxy guarda só 10 MB do corpo por pedido (proxyClientMaxBodySize): cada PDF sobe num pedido próprio, até 9 MB.
const MAX_FILE_BYTES = 9 * 1024 * 1024;

export class RequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RequestError";
  }
}

/** Sem a migração 0252 as telas avisam em vez de quebrar. */
export function isMissingTable(error: unknown) {
  const text = error instanceof Error ? `${error.message} ${(error as { cause?: { code?: string } }).cause?.code ?? ""}` : String(error);
  return /42P01|commission_request(s|_events)?" does not exist/.test(text);
}

type Viewer = RequestViewer & { tenantId: string };

type Row = typeof schema.commissionRequests.$inferSelect;

function scopeOf(row: Row) {
  return { brokerId: row.brokerId, supervisorId: row.supervisorId, branchId: row.branchId, status: row.status, authorizerRole: row.authorizerRole };
}

async function loadRow(viewer: Viewer, id: string) {
  const [row] = await getDatabase()
    .select()
    .from(schema.commissionRequests)
    .where(and(eq(schema.commissionRequests.id, id), eq(schema.commissionRequests.tenantId, viewer.tenantId)))
    .limit(1);
  if (!row || !canViewRequest(viewer, scopeOf(row))) throw new RequestError("Solicitação não encontrada.");
  return row;
}

function checkPdf(file: File, label: string) {
  if (!file || file.size === 0) throw new RequestError(`Falta ${label}.`);
  if (file.size > MAX_FILE_BYTES) throw new RequestError(`${label[0]!.toUpperCase()}${label.slice(1)} passa de 9 MB.`);
  if (file.type !== "application/pdf") throw new RequestError(`Envie ${label} em PDF.`);
}

/** PDF já guardado pela rota de arquivo: a chave e o nome original. */
export type StoredPdf = { key: string; name: string };

function uploadPrefix(viewer: Viewer) {
  return `solicitacoes/${viewer.tenantId}/${viewer.userId}/`;
}

/** Sobe um PDF por pedido (rota /api/solicitacoes/arquivo), na pasta de quem pede. */
export async function uploadRequestPdf(viewer: Viewer, file: File, label: string): Promise<StoredPdf> {
  if (!canCreateRequests(viewer)) throw new RequestError("Só corretores pedem comissão ou adiantamento.");
  checkPdf(file, label);
  const buffer = Buffer.from(await file.arrayBuffer());
  if (buffer.subarray(0, 5).toString("latin1") !== "%PDF-") throw new RequestError(`Envie ${label} em PDF.`);
  const safe = file.name.replace(/[^a-zA-Z0-9.\-_]/g, "_").slice(-120);
  const key = `${uploadPrefix(viewer)}${randomUUID()}-${safe}`;
  await uploadR2Object(key, buffer, "application/pdf");
  return { key, name: file.name.slice(0, 180) };
}

/** Só aceita chave que o próprio corretor subiu. */
function ownPdf(viewer: Viewer, pdf: StoredPdf | null, label: string): StoredPdf {
  if (!pdf?.key || !pdf.key.startsWith(uploadPrefix(viewer)) || pdf.key.includes("..")) throw new RequestError(`Suba ${label} de novo.`);
  return { key: pdf.key, name: (pdf.name || "documento.pdf").slice(0, 180) };
}

async function pdfBytes(key: string) {
  return new Uint8Array(await (await downloadR2Object(key)).arrayBuffer());
}

async function brokerLeads(tenantId: string, brokerId: string): Promise<LeadCandidate[]> {
  const db = getDatabase();
  const leads = await db
    .select({ id: schema.leads.id, nome: schema.leads.nome, telefone: schema.leads.telefone, email: schema.leads.email })
    .from(schema.leads)
    .where(and(eq(schema.leads.tenantId, tenantId), eq(schema.leads.corretorId, brokerId), ne(schema.leads.status, "lost"), isNull(schema.leads.deletedAt)));
  if (!leads.length) return [];
  const holders = await db
    .select({ leadId: schema.leadBeneficiaries.leadId, cpf: schema.leadBeneficiaries.cpf })
    .from(schema.leadBeneficiaries)
    .where(and(eq(schema.leadBeneficiaries.tenantId, tenantId), inArray(schema.leadBeneficiaries.leadId, leads.map((lead) => lead.id))));
  return leads.map((lead) => ({ ...lead, cpfs: holders.filter((holder) => holder.leadId === lead.id && holder.cpf).map((holder) => holder.cpf!.replace(/\D/g, "")) }));
}

async function membershipOf(tenantId: string, userId: string) {
  const [membership] = await getDatabase()
    .select({ supervisorId: schema.tenantMemberships.supervisorId, branchId: schema.tenantMemberships.branchId })
    .from(schema.tenantMemberships)
    .where(and(eq(schema.tenantMemberships.tenantId, tenantId), eq(schema.tenantMemberships.userId, userId)))
    // O ativo primeiro; o cadastro inicial do corretor (vínculo inativo, 08/12/2026) também traz supervisor e unidade.
    .orderBy(sql`case when ${schema.tenantMemberships.status} = 'active' then 0 else 1 end`)
    .limit(1);
  return membership ?? { supervisorId: null, branchId: null };
}

async function addEvent(tx: Pick<ReturnType<typeof getDatabase>, "insert">, input: { tenantId: string; requestId: string; actorId: string; stage: string; action: string; category?: string | null; reason?: string | null; paymentDueDate?: string | null }) {
  await tx.insert(schema.commissionRequestEvents).values({ id: randomUUID(), category: null, reason: null, paymentDueDate: null, ...input });
}

/** Etapa 2 (telas 02 e 03): guarda os PDFs, a Sasá lê e procura o lead. Devolve o rascunho para revisão. */
export async function createDraft(viewer: Viewer, input: { kind: RequestKind; leadId: string | null; proposal: StoredPdf; proof: StoredPdf; boleto?: StoredPdf | null }) {
  if (!canCreateRequests(viewer)) throw new RequestError("Só corretores pedem comissão ou adiantamento.");
  const proposal = ownPdf(viewer, input.proposal, "a proposta");
  const proof = ownPdf(viewer, input.proof, "o comprovante de pagamento");
  const boleto = input.boleto ? ownPdf(viewer, input.boleto, "o boleto") : null;
  const db = getDatabase();
  const leads = await brokerLeads(viewer.tenantId, viewer.userId);
  if (input.leadId && !leads.some((lead) => lead.id === input.leadId)) throw new RequestError("Esse lead não está com você.");
  let data: RequestData | null = null;
  let readError: string | null = null;
  try {
    const [proposalBytes, proofBytes] = await Promise.all([pdfBytes(proposal.key), pdfBytes(proof.key)]);
    data = await readRequestDocuments({ proposal: proposalBytes, proof: proofBytes }, { tenantId: viewer.tenantId, userId: viewer.userId });
  } catch (error) {
    readError = error instanceof RequestReadError ? error.message : "Não consegui ler os documentos agora.";
    if (error instanceof RequestReadError && error.partial) data = error.partial;
  }
  const match = input.leadId ? { leadId: input.leadId, reason: "broker" as const } : data ? matchLead(data, leads) : null;
  const leadLink = input.leadId ? "broker_marked" : match ? "ai_matched" : "new_client";
  const id = randomUUID();
  await db.insert(schema.commissionRequests).values({
    id,
    tenantId: viewer.tenantId,
    brokerId: viewer.userId,
    kind: input.kind,
    status: "draft",
    leadId: match?.leadId ?? null,
    leadLink,
    clientName: data ? clientDisplayName(data) : "",
    proposalKey: proposal.key,
    proposalName: proposal.name,
    proofKey: proof.key,
    proofName: proof.name,
    extracted: data,
    amountCents: data ? requestAmountCents(data) : 0,
  });
  // O boleto é opcional; antes da migração 0253 ele fica de fora e o resto segue.
  if (boleto) await saveRequestBoleto(viewer.tenantId, id, boleto).catch((error) => console.error("[erp-requests] boleto não foi guardado", error));
  return { id, readError };
}

/** Faixa pedida no e-mail ("total", "1ª parcela", "1 a 3") traduzida para a escolha do supervisor. */
export type EmailAdvanceRange = { type: "total" } | { type: "first" } | { type: "installments"; from: number; to: number };

export type EmailRequestInput = {
  tenantId: string;
  brokerId: string;
  /** Quem mandou o e-mail, se for da empresa; senão o supervisor do corretor; senão o usuário do sistema. */
  approverId: string;
  approverLabel: string;
  proposal: StoredPdf | null;
  proof: StoredPdf | null;
  boleto: StoredPdf | null;
  range: EmailAdvanceRange | null;
  /** O que o importador já viu faltar (anexo ausente, ilegível). */
  review: string[];
};

/**
 * Adiantamento por e-mail (04/12/2026): o mesmo caminho do corretor (leitura dos PDFs, lead, boleto, eventos e
 * avisos), sem a tela. O e-mail do supervisor ou da Adm vale como aprovação do supervisor (decisão do usuário,
 * 04/12/2026): com a faixa de parcelas no texto, entra direto em "Com o financeiro". Sem a faixa, vai ao supervisor
 * no sistema. O que faltar volta em `review` ("Precisa revisar"), nunca é descartado.
 */
export async function createRequestFromEmail(input: EmailRequestInput): Promise<{ id: string; status: RequestStatus; review: string[] }> {
  const db = getDatabase();
  const review = [...input.review];
  const leads = await brokerLeads(input.tenantId, input.brokerId);
  let data: RequestData | null = null;
  // Só com a proposta o nome, o plano e a mensalidade já saem dela; o comprovante só soma o valor pago.
  if (input.proposal) {
    try {
      const [proposalBytes, proofBytes] = await Promise.all([pdfBytes(input.proposal.key), input.proof ? pdfBytes(input.proof.key) : Promise.resolve(null)]);
      data = await readRequestDocuments({ proposal: proposalBytes, proof: proofBytes }, { tenantId: input.tenantId, userId: input.brokerId });
    } catch (error) {
      review.push(error instanceof RequestReadError ? error.message : "Não consegui ler os documentos agora.");
      if (error instanceof RequestReadError && error.partial) data = error.partial;
    }
  }
  if (data) {
    const missing = missingForSubmit(data);
    if (missing.length) review.push(`Faltou ler ${missing.join(", ")}.`);
    // Proposta paga no cartão de crédito não tem comprovante nem boleto: somem os dois avisos de falta (09/12/2026).
    if (paidByCreditCard(data.paymentMethod)) for (let index = review.length - 1; index >= 0; index -= 1) if (/^Faltou (o comprovante|o boleto)/.test(review[index]!)) review.splice(index, 1);
  }
  const match = data ? matchLead(data, leads) : null;
  const membership = await membershipOf(input.tenantId, input.brokerId);
  const supervisorId = membership.supervisorId && membership.supervisorId !== input.brokerId ? membership.supervisorId : null;
  let branchId = membership.branchId;
  if (match?.leadId) {
    const [lead] = await db.select({ branchId: schema.leads.branchId }).from(schema.leads).where(and(eq(schema.leads.id, match.leadId), eq(schema.leads.tenantId, input.tenantId))).limit(1);
    branchId = lead?.branchId ?? branchId;
  }
  const id = randomUUID();
  const now = new Date();
  const base = {
    id,
    tenantId: input.tenantId,
    brokerId: input.brokerId,
    kind: "advance" as const,
    supervisorId,
    branchId,
    leadId: match?.leadId ?? null,
    leadLink: match ? "ai_matched" : "new_client",
    clientName: data ? clientDisplayName(data) : "",
    proposalKey: input.proposal?.key ?? null,
    proposalName: input.proposal?.name ?? null,
    proofKey: input.proof?.key ?? null,
    proofName: input.proof?.name ?? null,
    extracted: data,
    reviewed: data,
    amountCents: data ? requestAmountCents(data) : 0,
    submittedAt: now,
  };
  // Faixa: a partir da próxima parcela livre do cliente, como na tela do supervisor.
  const plan = await advancePlanFor({ ...base, status: "draft" } as Row);
  const range: AdvanceRange | null = !input.range ? null
    : input.range.type === "first" ? { from: plan.next, to: plan.next }
      : input.range.type === "total" ? { from: plan.next, to: plan.total ?? 99 }
        : { from: input.range.from, to: input.range.to };
  const rangeProblem = range ? advanceRangeError(plan, range, "advance") : null;
  if (!input.range) review.push("O e-mail não diz quais parcelas adiantar: o supervisor escolhe no sistema.");
  else if (rangeProblem) review.push(rangeProblem);
  const approved = Boolean(range && !rangeProblem);
  // Sem a faixa, a aprovação do supervisor não está completa: ele decide no sistema (ou o financeiro, sem supervisor).
  const status: RequestStatus = approved ? "finance_review" : statusAfterSubmit(Boolean(supervisorId));
  await db.transaction(async (tx) => {
    await tx.insert(schema.commissionRequests).values({ ...base, status });
    await addEvent(tx, { tenantId: input.tenantId, requestId: id, actorId: input.approverId, stage: "broker", action: "submitted", reason: `Por e-mail de ${input.approverLabel}` });
    if (approved) await addEvent(tx, { tenantId: input.tenantId, requestId: id, actorId: input.approverId, stage: "supervisor", action: "approved", category: advanceRangeCategory(range!), reason: `Aprovado por e-mail (${input.approverLabel})` });
  });
  if (input.boleto) await saveRequestBoleto(input.tenantId, id, input.boleto).catch((error) => console.error("[erp-requests] boleto do e-mail não foi guardado", error));
  await notifyRequest({ event: approved ? "supervisor_approved" : "submitted", tenantId: input.tenantId, requestId: id, status, kind: "advance", clientName: base.clientName, brokerId: input.brokerId, supervisorId, branchId, leadId: base.leadId })
    .catch((error) => console.error("[erp-requests] aviso falhou", error));
  return { id, status, review };
}

/** Tela 04: o corretor confere e envia. Sem lead, nada é criado agora: o cliente nasce na aprovação final (03/12/2026). */
export async function submitRequest(viewer: Viewer, input: { id: string; kind: RequestKind; data: RequestData }) {
  const data = requestDataSchema.parse(input.data);
  const missing = missingForSubmit(data);
  if (missing.length) throw new RequestError(`Falta ${missing.join(", ")}.`);
  const row = await loadRow(viewer, input.id);
  if (row.brokerId !== viewer.userId) throw new RequestError("Só quem pediu pode enviar.");
  if (row.status !== "draft") throw new RequestError("Esta solicitação já foi enviada.");
  const db = getDatabase();
  const membership = await membershipOf(viewer.tenantId, viewer.userId);
  const supervisorId = membership.supervisorId && membership.supervisorId !== viewer.userId ? membership.supervisorId : null;
  const status = statusAfterSubmit(Boolean(supervisorId));
  const name = clientDisplayName(data);
  const leadId = row.leadId;
  let branchId = membership.branchId;
  await db.transaction(async (tx) => {
    if (leadId) {
      const [lead] = await tx.select({ id: schema.leads.id, branchId: schema.leads.branchId }).from(schema.leads)
        .where(and(eq(schema.leads.id, leadId), eq(schema.leads.tenantId, viewer.tenantId), eq(schema.leads.corretorId, viewer.userId))).limit(1);
      if (!lead) throw new RequestError("Esse lead não está mais com você.");
      branchId = lead.branchId ?? branchId;
    }
    const updated = await tx.update(schema.commissionRequests).set({
      kind: input.kind,
      status,
      supervisorId,
      branchId,
      leadId,
      clientName: name,
      reviewed: data,
      amountCents: requestAmountCents(data),
      submittedAt: new Date(),
      updatedAt: new Date(),
      version: sql`${schema.commissionRequests.version} + 1`,
    }).where(and(eq(schema.commissionRequests.id, row.id), eq(schema.commissionRequests.status, "draft"))).returning({ id: schema.commissionRequests.id });
    if (!updated.length) throw new RequestError("Esta solicitação já foi enviada.");
    await addEvent(tx, { tenantId: viewer.tenantId, requestId: row.id, actorId: viewer.userId, stage: "broker", action: "submitted" });
  });
  await notifyRequest({ event: "submitted", tenantId: viewer.tenantId, requestId: row.id, status, kind: input.kind, clientName: name, brokerId: viewer.userId, supervisorId, branchId, leadId }).catch((error) => console.error("[erp-requests] aviso falhou", error));
  return { status, supervisorId };
}

/** Tela 06: troca o comprovante (ou a proposta) e reenvia para quem devolveu. */
export async function resubmitRequest(viewer: Viewer, input: { id: string; proof: StoredPdf | null; proposal: StoredPdf | null }) {
  const row = await loadRow(viewer, input.id);
  if (row.brokerId !== viewer.userId) throw new RequestError("Só quem pediu pode reenviar.");
  if (row.status !== "returned") throw new RequestError("Esta solicitação não está devolvida.");
  const proof = input.proof ? ownPdf(viewer, input.proof, "o comprovante de pagamento") : null;
  const proposal = input.proposal ? ownPdf(viewer, input.proposal, "a proposta") : null;
  if (!proof && !proposal) throw new RequestError("Suba o comprovante novo.");
  const status = statusAfterResubmit(row.returnedStage, Boolean(row.supervisorId));
  await getDatabase().transaction(async (tx) => {
    const updated = await tx.update(schema.commissionRequests).set({
      status,
      ...(proof ? { proofKey: proof.key, proofName: proof.name } : {}),
      ...(proposal ? { proposalKey: proposal.key, proposalName: proposal.name } : {}),
      updatedAt: new Date(),
      version: sql`${schema.commissionRequests.version} + 1`,
    }).where(and(eq(schema.commissionRequests.id, row.id), eq(schema.commissionRequests.status, "returned"))).returning({ id: schema.commissionRequests.id });
    if (!updated.length) throw new RequestError("Esta solicitação já foi reenviada.");
    await addEvent(tx, { tenantId: viewer.tenantId, requestId: row.id, actorId: viewer.userId, stage: "broker", action: "resubmitted" });
  });
  await notifyRequest({ event: "resubmitted", tenantId: viewer.tenantId, requestId: row.id, status, kind: row.kind, clientName: row.clientName, brokerId: row.brokerId, supervisorId: row.supervisorId, branchId: row.branchId, leadId: row.leadId }).catch((error) => console.error("[erp-requests] aviso falhou", error));
  return { status };
}

const ACTION_OF: Record<RequestDecision["type"], string> = { approve: "approved", return: "returned", request_authorization: "authorization_requested", refuse: "refused" };

/** Registra a venda da solicitação aprovada; devolve a venda, o lead (criado ou reaproveitado) e o que faltou. */
export type RequestSaleRegistrar = (row: Row) => Promise<{ saleId: string | null; leadId?: string | null; error: string | null }>;

export type DecisionOutcome = { status: RequestStatus; saleRegistered: boolean; saleError: string | null; entryError: string | null; alreadyDecided?: { by: string; at: string } };

/** Telas 07 a 11: supervisor, financeiro e gerente decidem a etapa atual. Trava a linha: dois decidindo, vale o primeiro. */
export async function decideRequest(
  viewer: Viewer,
  input: { id: string; decision: RequestDecision },
  registerSale: RequestSaleRegistrar,
): Promise<DecisionOutcome> {
  const db = getDatabase();
  const decision = input.decision;
  let next: RequestStatus | null = null;
  let stage: ReturnType<typeof stageOf> = null;
  let row: Row | null = null;
  await db.transaction(async (tx) => {
    const [locked] = await tx.select().from(schema.commissionRequests)
      .where(and(eq(schema.commissionRequests.id, input.id), eq(schema.commissionRequests.tenantId, viewer.tenantId)))
      .for("update").limit(1);
    if (!locked || !canViewRequest(viewer, scopeOf(locked))) throw new RequestError("Solicitação não encontrada.");
    stage = stageOf(locked.status);
    if (!stage) {
      const [last] = await tx.select({ actorId: schema.commissionRequestEvents.actorId, at: schema.commissionRequestEvents.createdAt, name: schema.user.name })
        .from(schema.commissionRequestEvents).leftJoin(schema.user, eq(schema.user.id, schema.commissionRequestEvents.actorId))
        .where(eq(schema.commissionRequestEvents.requestId, locked.id)).orderBy(desc(schema.commissionRequestEvents.createdAt)).limit(1);
      throw new AlreadyDecidedError(last?.name ?? "Outra pessoa", last?.at ?? new Date());
    }
    if (!canDecide(viewer, scopeOf(locked))) throw new RequestError("Esta solicitação não está com você.");
    const result = transition(locked.status, stage, decision);
    if (!result.ok) throw new RequestError(result.error);
    // Adiantamento e comissão: o supervisor diz quais parcelas cobre (04/12/2026), a partir da próxima ainda não pedida.
    let advanceScope: string | null = null;
    if (decision.type === "approve" && stage === "supervisor") {
      const plan = await advancePlanFor(locked);
      const problem = advanceRangeError(plan, decision.advanceRange, locked.kind);
      if (problem) throw new RequestError(problem);
      advanceScope = advanceRangeCategory(decision.advanceRange!);
    }
    next = result.status;
    const due = decision.type === "approve" ? decision.paymentDueDate ?? locked.paymentDueDate : decision.type === "request_authorization" ? decision.paymentDueDate ?? locked.paymentDueDate : locked.paymentDueDate;
    const returning = decision.type === "return" || decision.type === "refuse";
    const [updated] = await tx.update(schema.commissionRequests).set({
      status: next,
      paymentDueDate: due ?? null,
      authorizerRole: decision.type === "request_authorization" ? decision.authorizer : locked.authorizerRole,
      ...(returning ? { returnedCategory: decision.category, returnedReason: decision.reason.trim(), returnedStage: stage } : {}),
      updatedAt: new Date(),
      version: sql`${schema.commissionRequests.version} + 1`,
    }).where(eq(schema.commissionRequests.id, locked.id)).returning();
    row = updated ?? locked;
    await addEvent(tx, {
      tenantId: viewer.tenantId,
      requestId: locked.id,
      actorId: viewer.userId,
      stage: stage!,
      action: ACTION_OF[decision.type],
      category: returning ? decision.category : advanceScope,
      reason: returning || decision.type === "request_authorization" ? decision.reason.trim() : null,
      paymentDueDate: next === "approved" ? due ?? null : null,
    });
  });
  const finalRow = row as Row | null;
  if (!finalRow || !next) throw new RequestError("Não consegui decidir agora.");
  let saleRegistered = false;
  let saleError: string | null = null;
  // Venda só na aprovação final (decisão de 03/12/2026): sem lead, o titular vira cliente do corretor agora.
  if (next === "approved" && !finalRow.saleId) {
    const sale = await applyRequestSale(finalRow, registerSale);
    saleRegistered = Boolean(sale.saleId);
    saleError = sale.error;
  }
  // Aprovada: entra no livro do ERP como lançamento a conferir, com o comprovante como evidência.
  let entryError: string | null = null;
  if (next === "approved") entryError = (await settleRequestEntry(viewer, finalRow, { mode: "approve" })).error;
  await notifyRequest({
    event: decision.type === "approve" && next === "finance_review" ? "supervisor_approved" : next === "approved" ? "approved" : next === "manager_review" ? "authorization_requested" : "returned",
    tenantId: viewer.tenantId,
    requestId: finalRow.id,
    status: next,
    kind: finalRow.kind,
    clientName: finalRow.clientName,
    brokerId: finalRow.brokerId,
    supervisorId: finalRow.supervisorId,
    branchId: finalRow.branchId,
    leadId: finalRow.leadId,
    paymentDueDate: finalRow.paymentDueDate,
    authorizerRole: finalRow.authorizerRole,
    category: finalRow.returnedCategory,
    reason: finalRow.returnedReason,
  }).catch((error) => console.error("[erp-requests] aviso falhou", error));
  // Pedido que veio por e-mail: a resposta sai na mesma conversa (aprovação com a previsão, recusa ou devolução com o motivo).
  if (next === "approved" || decision.type === "refuse" || decision.type === "return") {
    await replyToEmailOrigin({
      tenantId: viewer.tenantId,
      requestId: finalRow.id,
      actorId: viewer.userId,
      brokerId: finalRow.brokerId,
      decision: next === "approved"
        ? { type: "approved", paymentDueDate: finalRow.paymentDueDate, clientName: finalRow.clientName }
        : { type: decision.type === "refuse" ? "refused" : "returned", reason: finalRow.returnedReason ?? "", clientName: finalRow.clientName },
    }).catch((error) => console.error("[erp-requests] resposta do e-mail falhou", error));
  }
  return { status: next, saleRegistered, saleError, entryError };
}

export class AlreadyDecidedError extends RequestError {
  constructor(public by: string, public at: Date) {
    super(`${by} já decidiu esta solicitação.`);
    this.name = "AlreadyDecidedError";
  }
}

/** Tela 12: marcar como pago ou mudar a data prevista (financeiro). */
export async function updatePayment(viewer: Viewer, input: { id: string; action: "paid" | "reschedule"; paymentDueDate?: string }) {
  if (!isFinance(viewer)) throw new RequestError("Só o financeiro mexe nos pagamentos.");
  const row = await loadRow(viewer, input.id);
  if (row.status !== "approved") throw new RequestError(row.status === "paid" ? "Este pagamento já foi marcado como pago." : "Esta solicitação ainda não foi aprovada.");
  if (input.action === "reschedule" && !input.paymentDueDate) throw new RequestError("Informe a nova data.");
  // CRM e ERP num livro só: a baixa é sempre no ERP (repasse ou baixa do lançamento) e volta para cá sozinha.
  if (input.action === "paid") throw new RequestError("A baixa é feita no ERP: abra o lançamento. Quando ela for confirmada, a solicitação fica paga sozinha.");
  const entry = await findRequestEntry(viewer.tenantId, row.id).catch(() => null);
  if (entry && (entry.status !== "submitted" || entry.payoutId)) throw new RequestError("O lançamento já foi aprovado no ERP. A data é mudada no lançamento.");
  await getDatabase().transaction(async (tx) => {
    const updated = await tx.update(schema.commissionRequests).set(
      { paymentDueDate: input.paymentDueDate!, updatedAt: new Date(), version: sql`${schema.commissionRequests.version} + 1` },
    ).where(and(eq(schema.commissionRequests.id, row.id), eq(schema.commissionRequests.status, "approved"))).returning({ id: schema.commissionRequests.id });
    if (!updated.length) throw new RequestError("Este pagamento mudou. Atualize a tela.");
    await addEvent(tx, { tenantId: viewer.tenantId, requestId: row.id, actorId: viewer.userId, stage: "finance", action: "due_date_changed", paymentDueDate: input.paymentDueDate ?? null });
  });
  await followDueDate(viewer.tenantId, row.id, input.paymentDueDate!).catch((error) => console.error("[erp-requests] data no ERP falhou", error));
  await notifyRequest({ event: "rescheduled", tenantId: viewer.tenantId, requestId: row.id, status: "approved", kind: row.kind, clientName: row.clientName, brokerId: row.brokerId, supervisorId: row.supervisorId, branchId: row.branchId, leadId: row.leadId, paymentDueDate: input.paymentDueDate ?? row.paymentDueDate }).catch((error) => console.error("[erp-requests] aviso falhou", error));
}

// ─── Leitura ────────────────────────────────────────────────────────────────

export type RequestListItem = {
  id: string;
  kind: RequestKind;
  status: RequestStatus;
  clientName: string;
  clientDetail: string;
  brokerId: string;
  brokerName: string;
  brokerCode: string | null;
  supervisorName: string | null;
  carrierPlan: string;
  amountCents: number;
  submittedAt: string | null;
  paymentDueDate: string | null;
  paidAt: string | null;
  authorizerRole: string | null;
  returnedCategory: string | null;
  returnedReason: string | null;
  returnedStage: string | null;
  approvedBy: string | null;
  /** Veio por e-mail (04/12/2026): link da mensagem e o que precisa revisar. Null quando o corretor pediu pelo app. */
  emailOrigin: EmailOrigin | null;
  /** Onde a solicitação está no livro do ERP (só financeiro e pagamentos). */
  erp: { entryId: string; stage: "conferencia" | "aprovado" | "repasse" | "quitado" | "recusado" } | null;
  /** Venda ligada na aprovação final; sem ela, o motivo que o registro da venda devolveu. */
  saleLinked: boolean;
  saleError: string | null;
  /** O que falta na venda (registro ou idades), com quem resolve. Null quando nada falta. */
  salePending: string | null;
  /** Lead do cliente, para a pendência abrir direto nele. */
  leadId: string | null;
  /** Por que o lançamento espera a conferência da Adm: regra que bateu ou pedido do Financeiro. */
  erpReview: string | null;
  /** Regra de conferência obrigatória que deve bater ao aprovar (o servidor confere de novo na hora). */
  erpReviewRule: string | null;
  lastDecisionBy: string | null;
  lastDecisionAt: string | null;
  lastReason: string | null;
};

export type ListScope = "broker" | "supervisor" | "finance" | "manager" | "payments";

function lives(data: RequestData | null) {
  const count = data?.people.length ?? 0;
  const pme = data?.planType === "pme" || data?.planType === "empresarial";
  if (!count) return pme ? "PME" : "";
  return `${pme ? "PME · " : ""}${count} ${count === 1 ? "vida" : "vidas"}`;
}

function dataOf(row: Pick<Row, "reviewed" | "extracted">): RequestData | null {
  const parsed = requestDataSchema.safeParse(row.reviewed ?? row.extracted);
  return parsed.success ? parsed.data : null;
}

/** Antes de mostrar, traz a baixa do ERP para cá (pago e estorno). Falha não impede a tela. */
async function syncFromErp(tenantId: string) {
  await syncPaymentsFromErp(tenantId).catch((error) => console.error("[erp-requests] sincronia com o ERP falhou", error));
}

function erpStage(link: { status: string; inPayout: boolean; settledCents: number; amountCents: number }): NonNullable<RequestListItem["erp"]>["stage"] {
  if (link.settledCents >= link.amountCents) return "quitado";
  if (link.status === "rejected") return "recusado";
  if (link.inPayout) return "repasse";
  return link.status === "approved" ? "aprovado" : "conferencia";
}

export async function listRequests(viewer: Viewer, scope: ListScope, filter: { statuses?: RequestStatus[]; month?: string; kind?: RequestKind | null } = {}): Promise<RequestListItem[]> {
  await syncFromErp(viewer.tenantId);
  const db = getDatabase();
  const table = schema.commissionRequests;
  const where: SQL[] = [eq(table.tenantId, viewer.tenantId), ne(table.status, "draft")];
  if (scope === "broker") where.push(eq(table.brokerId, viewer.userId));
  else if (scope === "supervisor") {
    if (!isSupervisor(viewer)) return [];
    where.push(eq(table.supervisorId, viewer.userId));
  } else if (scope === "finance" || scope === "payments") {
    if (!isFinance(viewer)) return [];
  } else if (scope === "manager") {
    const roles = authorizerRolesOf(viewer);
    if (!roles.length) return [];
    const events = sql`exists (select 1 from "commission_request_events" e where e."request_id" = ${table.id} and e."action" = 'authorization_requested')`;
    where.push(and(inArray(table.authorizerRole, roles), events)!);
    if (viewer.role === "manager" && !roles.includes("admin_manager")) {
      const units = viewer.branchIds?.length ? [...viewer.branchIds] : viewer.branchId ? [viewer.branchId] : [];
      if (units.length) where.push(or(isNull(table.branchId), inArray(table.branchId, units))!);
    }
  }
  if (filter.statuses?.length) where.push(inArray(table.status, filter.statuses));
  if (filter.kind) where.push(eq(table.kind, filter.kind));
  if (filter.month) {
    const start = `${filter.month}-01`;
    const [y, m] = filter.month.split("-").map(Number) as [number, number];
    const end = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
    where.push(gte(table.paymentDueDate, start), lt(table.paymentDueDate, end));
  }
  const broker = schema.user;
  const rows = await db
    .select({
      row: table,
      brokerName: broker.name,
      brokerCode: schema.brokerProfiles.internalCode,
      supervisorName: sql<string | null>`(select u."name" from "user" u where u."id" = ${table.supervisorId})`,
    })
    .from(table)
    .innerJoin(broker, eq(broker.id, table.brokerId))
    .leftJoin(schema.brokerProfiles, and(eq(schema.brokerProfiles.userId, table.brokerId), eq(schema.brokerProfiles.tenantId, table.tenantId)))
    .where(and(...where))
    .orderBy(scope === "payments" ? asc(table.paymentDueDate) : desc(table.submittedAt))
    .limit(500);
  if (!rows.length) return [];
  const lastEvents = await db
    .select({ requestId: schema.commissionRequestEvents.requestId, action: schema.commissionRequestEvents.action, reason: schema.commissionRequestEvents.reason, at: schema.commissionRequestEvents.createdAt, name: schema.user.name })
    .from(schema.commissionRequestEvents)
    .innerJoin(schema.user, eq(schema.user.id, schema.commissionRequestEvents.actorId))
    .where(inArray(schema.commissionRequestEvents.requestId, rows.map((item) => item.row.id)))
    .orderBy(desc(schema.commissionRequestEvents.createdAt));
  const entries = scope === "finance" || scope === "payments"
    ? await entriesForRequests(viewer.tenantId, rows.map((item) => item.row.id)).catch(() => new Map<string, never>())
    : new Map();
  const reviewRules = scope === "finance" || scope === "payments" ? await getReviewRules(viewer.tenantId).catch(() => [] as ReviewRule[]) : [];
  const fromEmail = await importsForRequests(viewer.tenantId, rows.map((item) => item.row.id)).catch(() => new Map());
  return rows.map(({ row, brokerName, brokerCode, supervisorName }) => {
    const link = entries.get(row.id);
    const data = dataOf(row);
    const decisions = lastEvents.filter((event) => event.requestId === row.id && event.action !== "submitted" && event.action !== "resubmitted" && !isEntryEvent(event.action));
    const review = lastEvents.find((event) => event.requestId === row.id && isEntryEvent(event.action));
    const last = decisions[0];
    const authorization = lastEvents.find((event) => event.requestId === row.id && event.action === "authorization_requested");
    const approval = lastEvents.find((event) => event.requestId === row.id && event.action === "approved");
    return {
      id: row.id,
      kind: row.kind,
      status: row.status,
      clientName: row.clientName || "Cliente sem nome",
      clientDetail: lives(data),
      brokerId: row.brokerId,
      brokerName,
      brokerCode: brokerCode ?? null,
      supervisorName,
      carrierPlan: [data?.carrierName, data?.planName].filter(Boolean).join(" · "),
      amountCents: Number(row.amountCents),
      submittedAt: row.submittedAt?.toISOString() ?? null,
      paymentDueDate: row.paymentDueDate,
      paidAt: row.paidAt?.toISOString() ?? null,
      authorizerRole: row.authorizerRole,
      returnedCategory: row.returnedCategory,
      returnedReason: row.returnedReason,
      returnedStage: row.returnedStage,
      approvedBy: row.status === "approved" || row.status === "paid" ? approval?.name ?? null : null,
      emailOrigin: emailOriginOf(fromEmail.get(row.id)),
      erp: link ? { entryId: link.entryId, stage: erpStage(link) } : null,
      saleLinked: Boolean(row.saleId),
      saleError: row.saleError,
      salePending: salePendingOf(row),
      leadId: row.leadId,
      erpReview: link?.status === "submitted" && review && review.action !== ENTRY_APPROVED ? review.reason : null,
      erpReviewRule: reviewRules.length && (!link || link.status === "submitted") ? firstReviewRule(reviewRules, reviewFactsOf(row, data, null))?.name ?? null : null,
      lastDecisionBy: last?.name ?? null,
      lastDecisionAt: last?.at.toISOString() ?? null,
      lastReason: scope === "manager" ? authorization?.reason ?? null : last?.reason ?? null,
    };
  });
}

/**
 * Autorizações esperando quem vê (04/12/2026): o número no item Comissões e Adiantamentos do menu e na aba
 * "Autorização" dessas telas. Mesmo recorte da fila do gerente (papel de quem autoriza e, para o gestor, a unidade).
 */
export async function pendingAuthorizations(viewer: Viewer): Promise<{ commission: number; advance: number }> {
  const roles = authorizerRolesOf(viewer);
  if (!roles.length) return { commission: 0, advance: 0 };
  const table = schema.commissionRequests;
  const where: SQL[] = [eq(table.tenantId, viewer.tenantId), eq(table.status, "manager_review"), inArray(table.authorizerRole, roles)];
  if (viewer.role === "manager" && !roles.includes("admin_manager")) {
    const units = viewer.branchIds?.length ? [...viewer.branchIds] : viewer.branchId ? [viewer.branchId] : [];
    if (units.length) where.push(or(isNull(table.branchId), inArray(table.branchId, units))!);
  }
  const rows = await getDatabase().select({ kind: table.kind, total: sql<number>`count(*)::int` }).from(table).where(and(...where)).groupBy(table.kind);
  return {
    commission: Number(rows.find((row) => row.kind === "commission")?.total ?? 0),
    advance: Number(rows.find((row) => row.kind === "advance")?.total ?? 0),
  };
}

/** Tipo de uma solicitação da empresa (para levar o link antigo de Autorizações à aba certa). */
export async function requestKindOf(tenantId: string, id: string): Promise<RequestKind | null> {
  const [row] = await getDatabase().select({ kind: schema.commissionRequests.kind }).from(schema.commissionRequests)
    .where(and(eq(schema.commissionRequests.tenantId, tenantId), eq(schema.commissionRequests.id, id))).limit(1);
  return row?.kind ?? null;
}

export type RequestDetail = {
  id: string;
  kind: RequestKind;
  status: RequestStatus;
  data: RequestData | null;
  extractedOnly: boolean;
  clientName: string;
  leadId: string | null;
  leadName: string | null;
  leadLink: string | null;
  brokerId: string;
  branchId: string | null;
  brokerName: string;
  brokerCode: string | null;
  brokerBond: string | null;
  supervisorName: string | null;
  amountCents: number;
  paymentDueDate: string | null;
  submittedAt: string | null;
  proposalName: string | null;
  proofName: string | null;
  /** Adiantamento: próxima parcela livre e total de parcelas, para o supervisor escolher (04/12/2026). */
  advancePlan?: AdvancePlan | null;
  /** Só o diretor apaga de vez (04/12/2026). */
  canPurge?: boolean;
  /** Boleto que o corretor mandou junto (opcional); null sem boleto ou antes da migração 0253. */
  boletoName?: string | null;
  returnedCategory: string | null;
  returnedReason: string | null;
  returnedStage: string | null;
  authorizerRole: string | null;
  saleId: string | null;
  saleError: string | null;
  salePending: string | null;
  version: number;
  canDecide: boolean;
  /** Lançamento no livro do ERP (só o financeiro vê); null quando não existe ou quem vê não é do financeiro. */
  erpEntry: RequestEntryStatus;
  /** Quanto fica com a empresa depois das taxas e do corretor (só para quem decide pagamento). */
  companyNet: CompanyNet | null;
  /** Conferência com as regras de adiantamento e comissão do Comercial; null sem dados lidos. */
  rules: RequestRulesCheck | null;
  /** Por que o lançamento espera a Adm (regra que bateu ou pedido), e a regra que deve bater ao aprovar. */
  erpReview: string | null;
  erpReviewRule: string | null;
  events: Array<{ action: string; stage: string; actorName: string; at: string; category: string | null; reason: string | null; paymentDueDate: string | null }>;
  /** Veio por e-mail (04/12/2026). */
  emailOrigin: EmailOrigin | null;
};

export async function getRequestDetail(viewer: Viewer, id: string): Promise<RequestDetail> {
  await syncFromErp(viewer.tenantId);
  const row = await loadRow(viewer, id);
  const db = getDatabase();
  // No rascunho o supervisor ainda não foi gravado: a tela 04 diz para quem vai.
  const draftSupervisor = row.status === "draft" ? (await membershipOf(viewer.tenantId, row.brokerId)).supervisorId : null;
  const supervisorId = row.supervisorId ?? (draftSupervisor && draftSupervisor !== row.brokerId ? draftSupervisor : null);
  const [[broker], [supervisor], events] = await Promise.all([
    db.select({ name: schema.user.name, code: schema.brokerProfiles.internalCode })
      .from(schema.user)
      .leftJoin(schema.brokerProfiles, and(eq(schema.brokerProfiles.userId, schema.user.id), eq(schema.brokerProfiles.tenantId, viewer.tenantId)))
      .where(eq(schema.user.id, row.brokerId)).limit(1),
    supervisorId ? db.select({ name: schema.user.name }).from(schema.user).where(eq(schema.user.id, supervisorId)).limit(1) : Promise.resolve([] as Array<{ name: string }>),
    db.select({ action: schema.commissionRequestEvents.action, stage: schema.commissionRequestEvents.stage, actorName: schema.user.name, at: schema.commissionRequestEvents.createdAt, category: schema.commissionRequestEvents.category, reason: schema.commissionRequestEvents.reason, paymentDueDate: schema.commissionRequestEvents.paymentDueDate })
      .from(schema.commissionRequestEvents).innerJoin(schema.user, eq(schema.user.id, schema.commissionRequestEvents.actorId))
      .where(eq(schema.commissionRequestEvents.requestId, row.id)).orderBy(desc(schema.commissionRequestEvents.createdAt)),
  ]);
  const bond = await getBrokerBond(db, viewer.tenantId, row.brokerId).catch(() => null);
  const data = dataOf(row);
  const rules = data ? await rulesCheckFor(viewer.tenantId, row.kind, data, bond).catch((error) => {
    console.error("[erp-requests] conferência das regras falhou", error);
    return null;
  }) : null;
  const erpEntry = isFinance(viewer) && (row.status === "approved" || row.status === "paid") ? await findRequestEntry(viewer.tenantId, row.id).catch(() => null) : null;
  const companyNet = isFinance(viewer) || authorizerRolesOf(viewer).length ? await companyNetFor(row, data).catch((error) => {
    console.error("[erp-requests] cálculo do líquido falhou", error);
    return null;
  }) : null;
  const boleto = await readRequestBoleto(viewer.tenantId, row.id).catch(() => null);
  const [lead] = row.leadId ? await db.select({ nome: schema.leads.nome }).from(schema.leads).where(and(eq(schema.leads.id, row.leadId), eq(schema.leads.tenantId, viewer.tenantId))).limit(1) : [];
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    data,
    extractedOnly: !row.reviewed,
    clientName: row.clientName,
    leadId: row.leadId,
    leadName: lead?.nome ?? null,
    leadLink: row.leadLink,
    brokerId: row.brokerId,
    branchId: row.branchId,
    brokerName: broker?.name ?? "Corretor",
    brokerCode: broker?.code ?? null,
    brokerBond: bond === "interno" ? "Interno" : bond === "externo" ? "Externo" : null,
    supervisorName: supervisor?.name ?? null,
    amountCents: Number(row.amountCents),
    paymentDueDate: row.paymentDueDate,
    submittedAt: row.submittedAt?.toISOString() ?? null,
    proposalName: row.proposalName,
    proofName: row.proofName,
    boletoName: boleto?.name ?? null,
    advancePlan: await advancePlanFor(row).catch(() => null),
    canPurge: viewer.role === "director" && viewer.jobTitle !== "plantao",
    returnedCategory: row.returnedCategory,
    returnedReason: row.returnedReason,
    returnedStage: row.returnedStage,
    authorizerRole: row.authorizerRole,
    saleId: row.saleId,
    saleError: row.saleError,
    salePending: salePendingOf(row),
    version: row.version,
    canDecide: canDecide(viewer, scopeOf(row)),
    rules,
    erpEntry,
    companyNet,
    erpReview: erpEntry?.status === "submitted" ? events.find((event) => isEntryEvent(event.action) && event.action !== ENTRY_APPROVED)?.reason ?? null : null,
    erpReviewRule: isFinance(viewer) && (row.status === "approved" || row.status === "paid") && (!erpEntry || erpEntry.status === "submitted")
      ? firstReviewRule(await getReviewRules(viewer.tenantId).catch(() => [] as ReviewRule[]), reviewFactsOf(row, data, rules?.verdict ?? null))?.name ?? null
      : null,
    events: events.filter((event) => isFinance(viewer) || authorizerRolesOf(viewer).length > 0 || !isEntryEvent(event.action)).map((event) => ({ ...event, at: event.at.toISOString() })),
    emailOrigin: emailOriginOf(await importForRequest(viewer.tenantId, row.id).catch(() => null)),
  };
}

/**
 * Taxas e impostos (03/12/2026): bruto = comissão que a operadora paga pela venda (cronograma da venda), menos as taxas
 * da empresa e o pagamento ao corretor. Sem venda ou sem cronograma, o bruto fica em aberto e o que falta é dito.
 */
async function companyNetFor(row: Row, data: RequestData | null): Promise<CompanyNet> {
  const db = getDatabase();
  const [fees, schedule] = await Promise.all([
    getCompanyFees(row.tenantId),
    row.saleId
      ? db.select({ total: sql<string | null>`sum(${schema.commissionSchedule.amount})`, count: sql<number>`count(*)::int` }).from(schema.commissionSchedule)
        .where(and(eq(schema.commissionSchedule.tenantId, row.tenantId), eq(schema.commissionSchedule.saleId, row.saleId)))
      : Promise.resolve([] as Array<{ total: string | null; count: number }>),
  ]);
  const scheduled = schedule[0];
  const gross = scheduled && Number(scheduled.count) > 0 && scheduled.total != null ? Math.round(Number(scheduled.total) * 100) : null;
  const net = computeCompanyNet({
    carrierCommissionCents: gross,
    saleValueCents: data?.monthlyValue ? Math.round(data.monthlyValue * 100) : null,
    brokerPaymentCents: Number(row.amountCents),
    carrier: { id: null, name: data?.carrierName ?? null },
  }, fees);
  if (gross == null && !row.saleId) net.missing[0] = "Comissão da operadora em aberto: a venda ainda não foi registrada.";
  return net;
}

function entryRow(row: Row) {
  return { id: row.id, tenantId: row.tenantId, kind: row.kind, saleId: row.saleId, brokerId: row.brokerId, clientName: row.clientName, amountCents: Number(row.amountCents), paymentDueDate: row.paymentDueDate, proofKey: row.proofKey, proofName: row.proofName };
}

/** Roda o registro da venda e guarda na solicitação a venda, o lead e o que faltou. Nunca lança: a venda não trava o pagamento. */
async function applyRequestSale(row: Row, registerSale: RequestSaleRegistrar) {
  const sale = await registerSale(row).catch((error) => ({ saleId: null, leadId: null, error: error instanceof Error ? error.message : "Não consegui registrar a venda." }));
  const leadId = sale.leadId ?? row.leadId;
  await getDatabase().update(schema.commissionRequests)
    .set({ saleId: sale.saleId, saleError: sale.saleId ? null : sale.error, leadId, updatedAt: new Date() })
    .where(eq(schema.commissionRequests.id, row.id));
  row.saleId = sale.saleId;
  row.leadId = leadId;
  return sale;
}

/**
 * "Tentar de novo" do financeiro: registra a venda que faltou (cria o cliente se a solicitação não tinha lead) e o
 * lançamento que a aprovação não conseguiu criar. Venda e lançamento são independentes: um não trava o outro.
 * Idempotente: venda e lançamento são únicos por solicitação, nada é registrado nem pago duas vezes.
 */
export async function retryRequestEntry(viewer: Viewer, id: string, registerSale?: RequestSaleRegistrar, plan: EntryPlan = { mode: "approve" }) {
  if (!isFinance(viewer)) throw new RequestError("Só o financeiro cria o lançamento.");
  const row = await loadRow(viewer, id);
  if (row.status !== "approved" && row.status !== "paid") throw new RequestError("A solicitação ainda não foi aprovada.");
  let saleError: string | null = null;
  if (!row.saleId && registerSale) saleError = (await applyRequestSale(row, registerSale)).error;
  const result = await settleRequestEntry(viewer, row, plan);
  if (!result.entryId) throw new RequestError(result.error ?? "Não consegui criar o lançamento agora.");
  return { ...result, saleError: row.saleId ? null : saleError };
}

/**
 * Marcar como pago (04/12/2026): um ou vários pagamentos de uma vez, sem conferência. Sem lançamento aprovado, cria e
 * aprova antes (as regras de conferência obrigatória continuam valendo). Cada um segue sozinho: um que falha não
 * derruba os outros, e o motivo volta para a linha.
 */
export async function markRequestsPaid(viewer: Viewer, input: { ids: readonly string[]; paidOn: string }, registerSale?: RequestSaleRegistrar) {
  if (!isFinance(viewer)) throw new RequestError("Só o financeiro marca como pago.");
  const { financialTransaction, markEntryPaidInTransaction } = await import("@/features/erp/finance");
  const paid: string[] = [];
  const failed: Array<{ id: string; error: string }> = [];
  for (const id of new Set(input.ids)) {
    try {
      const row = await loadRow(viewer, id);
      if (row.status === "paid") throw new RequestError("Já está pago.");
      if (row.status !== "approved") throw new RequestError("Ainda não foi aprovada pelo financeiro.");
      let entry = await findRequestEntry(viewer.tenantId, row.id);
      if (!entry || entry.status === "submitted") {
        const created = await retryRequestEntry(viewer, row.id, registerSale);
        if (!created.approved) throw new RequestError(created.review ? `O lançamento foi para a conferência da Adm: ${created.review}` : created.error ?? "O lançamento não foi aprovado.");
        entry = await findRequestEntry(viewer.tenantId, row.id);
      }
      if (!entry) throw new RequestError("Não achei o lançamento desta solicitação.");
      await financialTransaction("erp_approve_finance", (tx, auth) => markEntryPaidInTransaction(tx, auth, { entryId: entry!.entryId, paidOn: input.paidOn }));
      paid.push(id);
    } catch (error) {
      failed.push({ id, error: error instanceof Error && error.message ? error.message : "Não consegui marcar como pago." });
    }
  }
  if (paid.length) await syncPaymentsFromErp(viewer.tenantId).catch((error) => console.error("[erp-requests] baixa não voltou para a solicitação", error));
  return { paid, failed };
}

/** Eventos do lançamento no histórico da solicitação (o corretor não vê). */
const ENTRY_APPROVED = "entry_approved";
const ENTRY_REVIEW_REQUIRED = "entry_review_required";
const ENTRY_REVIEW_REQUESTED = "entry_review_requested";
function isEntryEvent(action: string) {
  return action === ENTRY_APPROVED || action === ENTRY_REVIEW_REQUIRED || action === ENTRY_REVIEW_REQUESTED;
}

/** Fatos para prever a regra na tela. A aprovação usa os do lançamento (valor, tipo, unidade, corretor). */
function reviewFactsOf(row: Row, data: RequestData | null, verdict: RulesVerdict | null): ReviewFacts {
  return {
    amountCents: Number(row.amountCents),
    kind: row.kind === "advance" ? "advance" : "broker_commission",
    carrierName: data?.carrierName ?? null,
    branchId: row.branchId,
    advanceException: row.kind === "advance" && (Boolean(row.authorizerRole) || (verdict !== null && verdict !== "pode")),
    brokerId: row.brokerId,
    hasSale: Boolean(row.saleId),
    hasLead: Boolean(row.leadId),
    dueInDays: row.paymentDueDate ? Math.round((Date.parse(`${row.paymentDueDate}T12:00:00Z`) - Date.now()) / 86_400_000) : null,
  };
}

export type EntryPlan = { mode: "approve" } | { mode: "review"; reason: string };
export type EntrySettlement = { entryId: string | null; error: string | null; approved: boolean; review: string | null };

/**
 * Financeiro cria e aprova sozinho (03/12/2026): prepara o lançamento, anexa o comprovante e aprova, a menos que uma
 * regra de conferência obrigatória bata ou alguém tenha pedido a conferência da Adm. "Pedir conferência da Adm" só
 * prepara e registra o motivo. Idempotente: lançamento único por solicitação, aprovar de novo não muda nada.
 */
async function settleRequestEntry(viewer: Viewer, row: Row, plan: EntryPlan): Promise<EntrySettlement> {
  const prepared = await prepareRequestEntry(entryRow(row));
  if (!prepared.entryId) return { ...prepared, approved: false, review: null };
  const db = getDatabase();
  const event = (action: string, reason: string) => addEvent(db, { tenantId: row.tenantId, requestId: row.id, actorId: viewer.userId, stage: "payments", action, reason: reason.slice(0, 300) });
  if (plan.mode === "review") {
    const reason = plan.reason.trim();
    if (reason.length < 5) throw new RequestError("Diga em poucas palavras o que a Adm deve conferir.");
    const current = await findRequestEntry(row.tenantId, row.id);
    if (current?.status === "approved") throw new RequestError("Este lançamento já foi aprovado. Para mudar, estorne pelo ERP.");
    await event(ENTRY_REVIEW_REQUESTED, `Conferência pedida: ${reason}`);
    return { ...prepared, approved: false, review: `Conferência pedida: ${reason}` };
  }
  const current = await findRequestEntry(row.tenantId, row.id);
  if (current?.status === "approved") return { ...prepared, approved: true, review: null };
  const entryEvents = await db.select({ action: schema.commissionRequestEvents.action, reason: schema.commissionRequestEvents.reason }).from(schema.commissionRequestEvents)
    .where(and(eq(schema.commissionRequestEvents.requestId, row.id), inArray(schema.commissionRequestEvents.action, [ENTRY_REVIEW_REQUESTED, ENTRY_REVIEW_REQUIRED])));
  const requested = entryEvents.find((item) => item.action === ENTRY_REVIEW_REQUESTED);
  const data = dataOf(row);
  const bond = row.kind === "advance" ? await getBrokerBond(db, row.tenantId, row.brokerId).catch(() => null) : null;
  const verdict = row.kind === "advance" && data ? (await rulesCheckFor(row.tenantId, row.kind, data, bond).catch(() => null))?.verdict ?? null : null;
  const due = row.paymentDueDate ? Math.round((Date.parse(`${row.paymentDueDate}T12:00:00Z`) - Date.now()) / 86_400_000) : null;
  let outcome: OwnApproval;
  try {
    outcome = await approveOwnRequestEntry({
      entryId: prepared.entryId,
      requestId: row.id,
      reviewRequested: Boolean(requested),
      facts: {
        carrierName: data?.carrierName ?? null,
        // Fora da regra (ou sem conseguir conferir) ou com exceção autorizada pelo gerente.
        advanceException: row.kind === "advance" && (Boolean(row.authorizerRole) || verdict !== "pode"),
        hasLead: Boolean(row.leadId),
        dueInDays: due,
      },
    });
  } catch (error) {
    console.error("[erp-requests] aprovação do lançamento falhou", { cause: dbCauseOf(error), error });
    return { ...prepared, approved: false, review: null, error: prepared.error ?? entryFailureText(error).replace("Lançamento não criado", "Lançamento criado, mas não aprovado") };
  }
  if (outcome.approved) {
    await event(ENTRY_APPROVED, "Lançamento criado e aprovado pelo Financeiro").catch(() => undefined);
    return { ...prepared, approved: true, review: null };
  }
  if (outcome.rule && !entryEvents.some((item) => item.action === ENTRY_REVIEW_REQUIRED && item.reason === outcome.reason)) {
    await event(ENTRY_REVIEW_REQUIRED, outcome.reason).catch(() => undefined);
  }
  return { ...prepared, approved: false, review: outcome.reason };
}

export type RequestSalePlan =
  | { kind: "done"; leadId: string; saleId: string }
  | { kind: "missing"; leadId: string; error: string }
  | {
    kind: "register";
    leadId: string;
    monthlyValue: number;
    coverageStartDate: string;
    policyNumber: string | null;
    cnpj: string | null;
    ages: number[];
    people: { name: string | null; age: number | null; birthDate: string | null; cpf: string | null; relationship: "titular" | "outro" }[];
    notes: string;
  };

/** Quem aprova a etapa final registra a venda: financeiro, gerente financeiro, gerente comercial ou diretor. */
function canRegisterRequestSale(viewer: Viewer) {
  return isFinance(viewer) || authorizerRolesOf(viewer).length > 0;
}

/**
 * Prepara a venda da solicitação aprovada (03/12/2026). Garante o cliente: o lead marcado, ou um do corretor com o
 * mesmo CPF ou telefone, ou um novo já convertido, com origem "solicitação" e fora da fila. Dado que falta para a
 * venda (mensalidade, vigência) vira pendência com quem resolve; idades que faltam não travam.
 */
export async function prepareRequestSale(viewer: Viewer, id: string): Promise<RequestSalePlan> {
  if (!canRegisterRequestSale(viewer)) throw new RequestError("Só quem aprova a solicitação registra a venda.");
  const row = await loadRow(viewer, id);
  if (row.status !== "approved" && row.status !== "paid") throw new RequestError("A venda sai só na aprovação final.");
  const parsed = requestDataSchema.safeParse(row.reviewed ?? row.extracted);
  if (!parsed.success) throw new RequestError("Os dados da proposta estão incompletos.");
  const data = parsed.data;
  const leadId = await ensureRequestLead(row, data);
  if (row.saleId) return { kind: "done", leadId, saleId: row.saleId };
  // Venda que já saiu desta solicitação (ex.: caiu antes de guardar o id): reaproveita, nunca duplica.
  const [sale] = await getDatabase().select({ id: schema.sales.id }).from(schema.sales)
    .where(and(eq(schema.sales.tenantId, row.tenantId), eq(schema.sales.leadId, leadId), eq(schema.sales.status, "active"), gte(schema.sales.createdAt, row.submittedAt ?? row.createdAt)))
    .limit(1);
  if (sale) return { kind: "done", leadId, saleId: sale.id };
  const missing = [!data.monthlyValue ? "a mensalidade" : null, !data.coverageStartDate ? "a vigência" : null].filter(Boolean) as string[];
  if (missing.length) return { kind: "missing", leadId, error: `Venda não registrada: falta ${missing.join(" e ")} na proposta. O corretor completa no lead.` };
  const ordered = [...data.people.filter((person) => person.holder), ...data.people.filter((person) => !person.holder)].filter((person) => person.age != null);
  const ages = ordered.map((person) => person.age!);
  return {
    kind: "register",
    leadId,
    monthlyValue: data.monthlyValue!,
    coverageStartDate: data.coverageStartDate!,
    policyNumber: data.proposalNumber,
    cnpj: data.cnpj,
    ages,
    people: ordered.map((person, index) => ({ name: person.name.trim().length >= 2 ? person.name.trim() : null, age: person.age, birthDate: person.birthDate, cpf: null, relationship: index === 0 ? "titular" : "outro" })),
    notes: [
      "Registrada na aprovação da solicitação, com a proposta lida pela Sasá.",
      ...(data.carrierName ? [`Operadora: ${data.carrierName}${data.planName ? `, plano ${data.planName}` : ""}.`] : []),
      ages.length ? `Vidas: ${ages.length}.` : "Vidas: a proposta não trouxe as idades.",
    ].join(" "),
  };
}

/**
 * O cliente da solicitação, criado só aqui (aprovação final). Trava a solicitação: duas aprovações ao mesmo tempo
 * não criam dois leads. Reaproveita lead do corretor com o mesmo CPF ou telefone.
 */
async function ensureRequestLead(row: Row, data: RequestData): Promise<string> {
  const candidates = await brokerLeads(row.tenantId, row.brokerId);
  return getDatabase().transaction(async (tx) => {
    const [locked] = await tx.select({ leadId: schema.commissionRequests.leadId }).from(schema.commissionRequests)
      .where(eq(schema.commissionRequests.id, row.id)).for("update").limit(1);
    if (locked?.leadId) {
      // Lead criado no envio, antes de 03/12/2026: passa a ser da solicitação, fora das métricas de entrada.
      await tx.update(schema.leads).set({ sourceChannel: REQUEST_LEAD_SOURCE })
        .where(and(eq(schema.leads.id, locked.leadId), eq(schema.leads.tenantId, row.tenantId), sql`${schema.leads.formData}->>'origem' = 'solicitacao_comissao'`));
      row.leadId = locked.leadId;
      return locked.leadId;
    }
    const match = matchLead({ cpfs: data.cpfs, phones: data.phones, emails: [], holderName: "", companyName: null }, candidates);
    let leadId = match?.leadId ?? null;
    if (!leadId) {
      leadId = randomUUID();
      const now = new Date();
      await tx.insert(schema.leads).values({
        id: leadId,
        tenantId: row.tenantId,
        branchId: row.branchId,
        corretorId: row.brokerId,
        nome: clientDisplayName(data),
        telefone: data.phones[0] ?? "",
        email: data.emails[0] ?? null,
        origem: "manual",
        tipo: data.planType === "pme" || data.planType === "empresarial" ? "PJ" : "PF",
        // Já convertido e já com o corretor: não entra em fila, distribuição, plantão, cadência nem qualificação.
        status: "converted",
        stageEnteredAt: now,
        qualificationStatus: "ia_disabled",
        distributionStatus: "assigned",
        assignmentSource: REQUEST_LEAD_SOURCE,
        distributionUpdatedAt: now,
        assignedAt: now,
        sourceChannel: REQUEST_LEAD_SOURCE,
        consentimentoLgpd: true,
        formData: { origem: REQUEST_LEAD_SOURCE, requestId: row.id },
      });
      await tx.insert(schema.leadInteractions).values({ id: randomUUID(), leadId, userId: row.brokerId, tipo: "note", conteudo: "Cliente criado na aprovação da solicitação, com os dados da proposta." });
    }
    await tx.update(schema.commissionRequests).set({ leadId, updatedAt: new Date() }).where(eq(schema.commissionRequests.id, row.id));
    row.leadId = leadId;
    return leadId;
  });
}

/** Lançamento do ERP que nasceu de uma solicitação: o caminho de volta para ela (null quando não veio de solicitação). */
export async function requestHrefForEntry(viewer: Viewer, requestId: string) {
  const [row] = await getDatabase().select({ id: schema.commissionRequests.id }).from(schema.commissionRequests)
    .where(and(eq(schema.commissionRequests.id, requestId), eq(schema.commissionRequests.tenantId, viewer.tenantId))).limit(1);
  if (!row) return null;
  return isFinance(viewer) ? `/financeiro/solicitacoes?aba=aprovadas&id=${row.id}` : `/solicitacoes/${row.id}`;
}

/** Regras de comissão ativas com os nomes da operadora e do plano (as propostas só trazem nomes). */
async function commissionRuleFacts(tenantId: string): Promise<CommissionRuleFact[]> {
  const rows = await getDatabase()
    .select({
      id: schema.commissionRules.id,
      name: schema.commissionRules.name,
      type: schema.commissionRules.type,
      percentages: schema.commissionRules.percentages,
      appliesToAll: schema.commissionRules.appliesToAll,
      carrierName: schema.carriers.name,
      planName: schema.carrierPlans.name,
    })
    .from(schema.commissionRules)
    .leftJoin(schema.carrierPlans, eq(schema.carrierPlans.id, schema.commissionRules.planId))
    .leftJoin(schema.carriers, eq(schema.carriers.id, sql`coalesce(${schema.commissionRules.carrierId}, ${schema.carrierPlans.carrierId})`))
    .where(and(eq(schema.commissionRules.tenantId, tenantId), eq(schema.commissionRules.active, true)))
    .orderBy(asc(schema.commissionRules.createdAt));
  return rows.map((row) => ({
    ...row,
    percentages: Array.isArray(row.percentages) ? (row.percentages as unknown[]).map(Number).filter(Number.isFinite) : [100],
  }));
}

/**
 * Parcelas do adiantamento (04/12/2026): o total vem da regra de comissão da operadora ou plano; a próxima parcela
 * livre olha os adiantamentos anteriores do mesmo corretor para o mesmo cliente que o supervisor já aprovou.
 */
async function advancePlanFor(row: Row): Promise<AdvancePlan> {
  const data = dataOf(row);
  const rule = data ? matchCommissionRule(await commissionRuleFacts(row.tenantId), data.carrierName, data.planName) : null;
  const installments = rule ? commissionInstallments(rule, data?.monthlyValue ?? null) : [];
  const total = rule ? (installments.length || rule.percentages.filter((pct) => pct > 0).length || null) : null;
  if (!row.leadId && !row.clientName.trim()) return { next: 1, total, installmentsCents: installments };
  const table = schema.commissionRequests;
  const events = schema.commissionRequestEvents;
  const prior = await getDatabase().select({ category: events.category }).from(events)
    .innerJoin(table, eq(table.id, events.requestId))
    .where(and(eq(table.tenantId, row.tenantId), eq(table.brokerId, row.brokerId), eq(table.kind, row.kind), ne(table.id, row.id),
      inArray(table.status, ["finance_review", "manager_review", "approved", "paid"]),
      row.leadId ? eq(table.leadId, row.leadId) : and(isNull(table.leadId), eq(table.clientName, row.clientName)),
      eq(events.stage, "supervisor"), eq(events.action, "approved")));
  const covered = prior.reduce((max, item) => Math.max(max, parseAdvanceRange(item.category, total)?.to ?? 0), 0);
  return { next: covered + 1, total, installmentsCents: installments };
}

async function rulesCheckFor(tenantId: string, kind: RequestKind, data: RequestData, bond: "interno" | "externo" | null) {
  const [advanceRules, commissionRules] = await Promise.all([getAdvanceRules(tenantId), commissionRuleFacts(tenantId)]);
  return checkRequestRules({ kind, data, bond, advanceRules, commissionRules });
}

/** Rascunho para a tela 04 (só o dono). */
export async function getDraft(viewer: Viewer, id: string) {
  const detail = await getRequestDetail(viewer, id);
  if (detail.status !== "draft") throw new RequestError("Esta solicitação já foi enviada.");
  return detail;
}

/** Chave do arquivo para o download (rota de arquivos checa o acesso aqui). */
export async function fileKeyFor(viewer: Viewer, id: string, which: "proposta" | "comprovante" | "boleto") {
  const row = await loadRow(viewer, id);
  if (which === "boleto") {
    const boleto = await readRequestBoleto(viewer.tenantId, row.id);
    if (!boleto) throw new RequestError("Arquivo não encontrado.");
    return boleto;
  }
  const key = which === "proposta" ? row.proposalKey : row.proofKey;
  const name = which === "proposta" ? row.proposalName : row.proofName;
  if (!key) throw new RequestError("Arquivo não encontrado.");
  return { key, name: name ?? `${which}.pdf` };
}

/** Corpo do e-mail de origem, para a gaveta de detalhes (08/12/2026). Quem abre o pedido pode ler o e-mail dele. */
export async function emailBodyFor(viewer: Viewer, id: string): Promise<string | null> {
  const row = await loadRow(viewer, id);
  const origin = await importForRequest(viewer.tenantId, row.id).catch(() => null);
  if (!origin) return null;
  const { readEmailBody } = await import("./email-import/body");
  return readEmailBody(origin);
}

export { AUTHORIZER_LABEL, KIND_LABEL, returnCategoryLabel };

/** Linhas do relatório do dia (aprovadas ou pagas com a data prevista no dia). */
export async function paymentsForDay(viewer: Viewer, day: string) {
  if (!isFinance(viewer)) throw new RequestError("Só o financeiro gera o relatório de pagamentos.");
  const table = schema.commissionRequests;
  const rows = await getDatabase()
    .select({ row: table, brokerName: schema.user.name, brokerCode: schema.brokerProfiles.internalCode, brokerCpf: schema.brokerProfiles.cpf })
    .from(table)
    .innerJoin(schema.user, eq(schema.user.id, table.brokerId))
    .leftJoin(schema.brokerProfiles, and(eq(schema.brokerProfiles.userId, table.brokerId), eq(schema.brokerProfiles.tenantId, table.tenantId)))
    .where(and(eq(table.tenantId, viewer.tenantId), inArray(table.status, ["approved", "paid"]), eq(table.paymentDueDate, day)))
    .orderBy(asc(schema.user.name));
  const [tenant] = await getDatabase().select({ name: schema.tenants.name }).from(schema.tenants).where(eq(schema.tenants.id, viewer.tenantId)).limit(1);
  return {
    companyName: tenant?.name ?? "Corretora",
    rows: rows.map(({ row, brokerName, brokerCode, brokerCpf }) => {
      const data = dataOf(row);
      return { brokerName, brokerCode: brokerCode ?? null, brokerCpf: brokerCpf ?? null, clientName: row.clientName, kind: row.kind, carrier: data?.carrierName ?? "", amountCents: Number(row.amountCents), paymentDueDate: day };
    }),
  };
}

/** Tela 10: quem autoriza em cada função (nomes para o financeiro escolher). */
export async function authorizerOptions(viewer: Viewer, branchId: string | null) {
  if (!isFinance(viewer)) return [];
  const people = await loadPeople(viewer.tenantId, branchId);
  const ids = [...new Set([...people.financeManagers, ...people.commercialManagers, ...people.adminManagers])];
  const names = ids.length ? await getDatabase().select({ id: schema.user.id, name: schema.user.name }).from(schema.user).where(inArray(schema.user.id, ids)) : [];
  const label = (list: string[]) => {
    const found = list.map((id) => names.find((row) => row.id === id)?.name).filter((name): name is string => Boolean(name));
    if (!found.length) return null;
    return found.length === 1 ? found[0]! : `${found[0]} e mais ${found.length - 1}`;
  };
  return [
    { role: "finance_manager" as const, name: label(people.financeManagers), label: AUTHORIZER_LABEL.finance_manager },
    { role: "commercial_manager" as const, name: label(people.commercialManagers), label: AUTHORIZER_LABEL.commercial_manager },
    { role: "admin_manager" as const, name: label(people.adminManagers), label: AUTHORIZER_LABEL.admin_manager },
  ];
}

