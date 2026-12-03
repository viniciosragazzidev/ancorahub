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
  stageOf,
  statusAfterResubmit,
  statusAfterSubmit,
  transition,
  type RequestData,
  type RequestDecision,
  type RequestKind,
  type RequestStatus,
} from "./contracts";
import { getAdvanceRules, getBrokerBond } from "@/features/erp/rules/advance-rules-server";

import { readRequestDocuments, RequestReadError } from "./extract";
import { entriesForRequests, findRequestEntry, followDueDate, prepareRequestEntry, syncPaymentsFromErp, type RequestEntryStatus } from "./finance-entry";
import { checkRequestRules, type CommissionRuleFact, type RequestRulesCheck } from "./rules-check";
import { matchLead, type LeadCandidate } from "./lead-match";
import { loadPeople, notifyRequest } from "./notify";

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
    .where(and(eq(schema.tenantMemberships.tenantId, tenantId), eq(schema.tenantMemberships.userId, userId), eq(schema.tenantMemberships.status, "active")))
    .limit(1);
  return membership ?? { supervisorId: null, branchId: null };
}

async function addEvent(tx: Pick<ReturnType<typeof getDatabase>, "insert">, input: { tenantId: string; requestId: string; actorId: string; stage: string; action: string; category?: string | null; reason?: string | null; paymentDueDate?: string | null }) {
  await tx.insert(schema.commissionRequestEvents).values({ id: randomUUID(), category: null, reason: null, paymentDueDate: null, ...input });
}

/** Etapa 2 (telas 02 e 03): guarda os PDFs, a Sasá lê e procura o lead. Devolve o rascunho para revisão. */
export async function createDraft(viewer: Viewer, input: { kind: RequestKind; leadId: string | null; proposal: StoredPdf; proof: StoredPdf }) {
  if (!canCreateRequests(viewer)) throw new RequestError("Só corretores pedem comissão ou adiantamento.");
  const proposal = ownPdf(viewer, input.proposal, "a proposta");
  const proof = ownPdf(viewer, input.proof, "o comprovante de pagamento");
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
  return { id, readError };
}

/** Tela 04: o corretor confere e envia. Sem lead, cria o cliente como lead dele. */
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
  let leadId = row.leadId;
  let branchId = membership.branchId;
  await db.transaction(async (tx) => {
    if (leadId) {
      const [lead] = await tx.select({ id: schema.leads.id, branchId: schema.leads.branchId }).from(schema.leads)
        .where(and(eq(schema.leads.id, leadId), eq(schema.leads.tenantId, viewer.tenantId), eq(schema.leads.corretorId, viewer.userId))).limit(1);
      if (!lead) throw new RequestError("Esse lead não está mais com você.");
      branchId = lead.branchId ?? branchId;
    } else {
      leadId = randomUUID();
      const phone = data.phones[0] ?? "";
      await tx.insert(schema.leads).values({
        id: leadId,
        tenantId: viewer.tenantId,
        branchId,
        corretorId: viewer.userId,
        nome: name,
        telefone: phone,
        email: data.emails[0] ?? null,
        origem: "manual",
        tipo: data.planType === "pme" || data.planType === "empresarial" ? "PJ" : "PF",
        status: "under_analysis",
        distributionStatus: "assigned",
        assignmentSource: "automatic",
        distributionUpdatedAt: new Date(),
        assignedAt: new Date(),
        consentimentoLgpd: true,
        formData: { origem: "solicitacao_comissao" },
      });
      await tx.insert(schema.leadInteractions).values({ id: randomUUID(), leadId, userId: viewer.userId, tipo: "note", conteudo: "Cliente criado pela Nova Solicitação, com os dados da proposta." });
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

export type DecisionOutcome = { status: RequestStatus; saleRegistered: boolean; saleError: string | null; entryError: string | null; alreadyDecided?: { by: string; at: string } };

/** Telas 07 a 11: supervisor, financeiro e gerente decidem a etapa atual. Trava a linha: dois decidindo, vale o primeiro. */
export async function decideRequest(
  viewer: Viewer,
  input: { id: string; decision: RequestDecision },
  registerSale: (row: Row) => Promise<{ saleId: string | null; error: string | null }>,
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
      category: returning ? decision.category : null,
      reason: returning || decision.type === "request_authorization" ? decision.reason.trim() : null,
      paymentDueDate: next === "approved" ? due ?? null : null,
    });
  });
  const finalRow = row as Row | null;
  if (!finalRow || !next) throw new RequestError("Não consegui decidir agora.");
  let saleRegistered = false;
  let saleError: string | null = null;
  // Venda só na aprovação final (decisão de 03/12/2026).
  if (next === "approved" && !finalRow.saleId) {
    const sale = await registerSale(finalRow).catch((error) => ({ saleId: null, error: error instanceof Error ? error.message : "Não consegui registrar a venda." }));
    saleRegistered = Boolean(sale.saleId);
    saleError = sale.error;
    await db.update(schema.commissionRequests).set({ saleId: sale.saleId, saleError: sale.error, updatedAt: new Date() }).where(eq(schema.commissionRequests.id, finalRow.id));
    finalRow.saleId = sale.saleId;
  }
  // Aprovada: entra no livro do ERP como lançamento a conferir, com o comprovante como evidência.
  let entryError: string | null = null;
  if (next === "approved") entryError = (await prepareRequestEntry(entryRow(finalRow))).error;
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
  /** Onde a solicitação está no livro do ERP (só financeiro e pagamentos). */
  erp: { entryId: string; stage: "conferencia" | "aprovado" | "repasse" | "quitado" | "recusado" } | null;
  /** Venda ligada na aprovação final; sem ela, o motivo que o registro da venda devolveu. */
  saleLinked: boolean;
  saleError: string | null;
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
  return rows.map(({ row, brokerName, brokerCode, supervisorName }) => {
    const link = entries.get(row.id);
    const data = dataOf(row);
    const decisions = lastEvents.filter((event) => event.requestId === row.id && event.action !== "submitted" && event.action !== "resubmitted");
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
      erp: link ? { entryId: link.entryId, stage: erpStage(link) } : null,
      saleLinked: Boolean(row.saleId),
      saleError: row.saleError,
      lastDecisionBy: last?.name ?? null,
      lastDecisionAt: last?.at.toISOString() ?? null,
      lastReason: scope === "manager" ? authorization?.reason ?? null : last?.reason ?? null,
    };
  });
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
  returnedCategory: string | null;
  returnedReason: string | null;
  returnedStage: string | null;
  authorizerRole: string | null;
  saleId: string | null;
  saleError: string | null;
  version: number;
  canDecide: boolean;
  /** Lançamento no livro do ERP (só o financeiro vê); null quando não existe ou quem vê não é do financeiro. */
  erpEntry: RequestEntryStatus;
  /** Conferência com as regras de adiantamento e comissão do Comercial; null sem dados lidos. */
  rules: RequestRulesCheck | null;
  events: Array<{ action: string; stage: string; actorName: string; at: string; category: string | null; reason: string | null; paymentDueDate: string | null }>;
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
    returnedCategory: row.returnedCategory,
    returnedReason: row.returnedReason,
    returnedStage: row.returnedStage,
    authorizerRole: row.authorizerRole,
    saleId: row.saleId,
    saleError: row.saleError,
    version: row.version,
    canDecide: canDecide(viewer, scopeOf(row)),
    rules,
    erpEntry,
    events: events.map((event) => ({ ...event, at: event.at.toISOString() })),
  };
}

function entryRow(row: Row) {
  return { id: row.id, tenantId: row.tenantId, kind: row.kind, saleId: row.saleId, brokerId: row.brokerId, clientName: row.clientName, amountCents: Number(row.amountCents), paymentDueDate: row.paymentDueDate, proofKey: row.proofKey, proofName: row.proofName };
}

/**
 * Financeiro cria o lançamento que a aprovação não conseguiu criar. Sem venda ligada, tenta registrar a venda antes
 * (comissão precisa dela). Idempotente: o lançamento é único por solicitação, nada é pago duas vezes.
 */
export async function retryRequestEntry(viewer: Viewer, id: string, registerSale?: (row: Row) => Promise<{ saleId: string | null; error: string | null }>) {
  if (!isFinance(viewer)) throw new RequestError("Só o financeiro cria o lançamento.");
  const row = await loadRow(viewer, id);
  if (row.status !== "approved" && row.status !== "paid") throw new RequestError("A solicitação ainda não foi aprovada.");
  if (!row.saleId && registerSale) {
    const sale = await registerSale(row).catch((error) => ({ saleId: null, error: error instanceof Error ? error.message : "Não consegui registrar a venda." }));
    await getDatabase().update(schema.commissionRequests).set({ saleId: sale.saleId, saleError: sale.error, updatedAt: new Date() }).where(eq(schema.commissionRequests.id, row.id));
    row.saleId = sale.saleId;
    if (!sale.saleId && row.kind === "commission") throw new RequestError(`A venda não foi registrada: ${sale.error ?? "tente de novo."}`);
  }
  const result = await prepareRequestEntry(entryRow(row));
  if (!result.entryId) throw new RequestError(result.error ?? "Não consegui criar o lançamento agora.");
  return result;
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
export async function fileKeyFor(viewer: Viewer, id: string, which: "proposta" | "comprovante") {
  const row = await loadRow(viewer, id);
  const key = which === "proposta" ? row.proposalKey : row.proofKey;
  const name = which === "proposta" ? row.proposalName : row.proofName;
  if (!key) throw new RequestError("Arquivo não encontrado.");
  return { key, name: name ?? `${which}.pdf` };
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

