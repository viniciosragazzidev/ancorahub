import "server-only";

import { randomUUID } from "node:crypto";
import { and, eq, inArray, like, ne, or, sql } from "drizzle-orm";
import { PDFDocument } from "pdf-lib";
import { extractText, getDocumentProxy } from "unpdf";

import { auditErp } from "@/features/erp/access";
import { companyBrokerCode, matchProductionByCode } from "@/features/erp/production-import";
import { getDatabase, schema } from "@/shared/db";
import { uploadR2Object } from "@/shared/storage/r2-storage";
import { resolveSystemUserId } from "@/shared/tenant/system-user";

import { createRequestFromEmail, RequestError, type StoredPdf } from "../service";
import { emailImportConfig, gmailQueryFor, type EmailImportConfig } from "./config";
import { attachmentsOf, bodyParts, headerOf, openGmail, type GmailClient, type GmailMessage } from "./gmail";
import { PRE_REGISTRATION_DOMAIN, preRegisterBroker } from "@/features/team/pre-registration";
import { brokerFromSender, emailOf, findBroker, htmlToText, parseEmailRequest, pickDocuments, type AttachmentKind, type ReadAttachment } from "./parse";
import { advanceMailbox } from "./gmail-connection";
import { gmailMessageLink } from "./origin";

import { advanceEmailImports, claimMessage, findImport, isEmailImportReady, pendingImports, updateImport, type EmailImportRow } from "./store";

const MAX_FILE_BYTES = 9 * 1024 * 1024;
const KIND_TEXT: Record<AttachmentKind, string> = { proposta: "a proposta", comprovante: "o comprovante de pagamento", boleto: "o boleto" };

export type ImportRunSummary = {
  skipped?: "disabled" | "table_missing" | "no_credentials";
  seen: number;
  imported: number;
  needsReview: number;
  ignored: number;
  failed: number;
};

/** Texto do PDF sem IA (só para saber qual anexo é qual); escaneado volta vazio e decide pelo nome. */
async function cheapText(bytes: Uint8Array) {
  try {
    const pdf = await getDocumentProxy(new Uint8Array(bytes));
    const { text, totalPages } = await extractText(pdf, { mergePages: true });
    return { text: Array.isArray(text) ? text.join("\n") : text, pages: totalPages };
  } catch {
    return { text: "", pages: 0 };
  }
}

/** Foto do documento (JPG, PNG; outros formatos passam pelo sharp) vira PDF de uma página. */
async function imageToPdf(bytes: Uint8Array, mimeType: string) {
  let image = bytes;
  let type = mimeType;
  if (type !== "image/jpeg" && type !== "image/png") {
    const sharp = (await import("sharp")).default;
    image = new Uint8Array(await sharp(Buffer.from(bytes)).rotate().png().toBuffer());
    type = "image/png";
  }
  const pdf = await PDFDocument.create();
  const embedded = type === "image/png" ? await pdf.embedPng(image) : await pdf.embedJpg(image);
  const page = pdf.addPage([embedded.width, embedded.height]);
  page.drawImage(embedded, { x: 0, y: 0, width: embedded.width, height: embedded.height });
  return new Uint8Array(await pdf.save());
}

type Downloaded = ReadAttachment & { bytes: Uint8Array };

async function downloadAttachments(client: GmailClient, message: GmailMessage, problems: string[]) {
  const files: Downloaded[] = [];
  for (const [index, attachment] of attachmentsOf(message).entries()) {
    const isPdf = attachment.mimeType === "application/pdf" || /\.pdf$/i.test(attachment.name);
    const isImage = attachment.mimeType.startsWith("image/");
    if (!isPdf && !isImage) continue;
    // Logo e assinatura em imagem pequena não são documento.
    if (isImage && attachment.size > 0 && attachment.size < 15_000) continue;
    if (attachment.size > MAX_FILE_BYTES) {
      problems.push(`O anexo "${attachment.name}" passa de 9 MB.`);
      continue;
    }
    try {
      const raw = attachment.inline ? new Uint8Array(Buffer.from(attachment.inline, "base64url")) : attachment.attachmentId ? await client.getAttachment(message.id, attachment.attachmentId) : null;
      if (!raw?.length) continue;
      const bytes = isPdf ? raw : await imageToPdf(raw, attachment.mimeType);
      if (Buffer.from(bytes.subarray(0, 5)).toString("latin1") !== "%PDF-") {
        problems.push(`O anexo "${attachment.name}" não abriu como PDF.`);
        continue;
      }
      const read = await cheapText(bytes);
      files.push({ index, name: isPdf ? attachment.name : attachment.name.replace(/\.[a-z0-9]+$/i, "") + ".pdf", text: read.text, pages: read.pages, bytes });
    } catch (error) {
      console.error("[advance-email] anexo ilegível", attachment.name, error);
      problems.push(`Não consegui abrir o anexo "${attachment.name}".`);
    }
  }
  return files;
}

async function activePeople(tenantId: string) {
  const db = getDatabase();
  const rows = await db
    .select({ id: schema.user.id, name: schema.user.name, email: schema.user.email, role: schema.tenantMemberships.role, supervisorId: schema.tenantMemberships.supervisorId, branchId: schema.tenantMemberships.branchId, code: schema.brokerProfiles.internalCode })
    .from(schema.tenantMemberships)
    .innerJoin(schema.user, eq(schema.user.id, schema.tenantMemberships.userId))
    .leftJoin(schema.brokerProfiles, and(eq(schema.brokerProfiles.userId, schema.tenantMemberships.userId), eq(schema.brokerProfiles.tenantId, schema.tenantMemberships.tenantId)))
    // Cadastro inicial (vínculo inativo, 08/12/2026) também conta: os próximos e-mails com o código caem nele.
    .where(and(eq(schema.tenantMemberships.tenantId, tenantId), or(eq(schema.tenantMemberships.status, "active"), like(schema.user.email, `%@${PRE_REGISTRATION_DOMAIN}`))));
  const saved = await db.select({ code: schema.brokerExternalCodes.code, brokerId: schema.brokerExternalCodes.brokerId })
    .from(schema.brokerExternalCodes).where(eq(schema.brokerExternalCodes.tenantId, tenantId));
  return { people: rows.filter((row) => row.name?.trim()), savedCodes: new Map(saved.map((row) => [row.code, row.brokerId])) };
}

/** Código de empresa: só números, até 5 dígitos (regra de 07/12/2026). */
const BROKER_CODE = /^[0-9]{1,5}$/;

/**
 * Pré-cadastra o código do e-mail no corretor achado (07/12/2026): o próximo e-mail com esse código já acha o corretor.
 * Nunca duplica: se o código já é de alguém (cadastro lembrado, perfil ou número no nome), não grava.
 */
export async function rememberEmailCode(input: { tenantId: string; code: string | null; brokerId: string; actorId: string; brokers: ReadonlyArray<{ id: string; name: string; code: string | null }>; savedCodes: ReadonlyMap<string, string> }): Promise<boolean> {
  const code = input.code?.trim() ?? "";
  if (!BROKER_CODE.test(code) || input.savedCodes.has(code) || matchProductionByCode(code, input.brokers, input.savedCodes)) return false;
  const inserted = await getDatabase().insert(schema.brokerExternalCodes)
    .values({ tenantId: input.tenantId, code, brokerId: input.brokerId, updatedBy: input.actorId, updatedAt: new Date() })
    .onConflictDoNothing().returning({ code: schema.brokerExternalCodes.code });
  return inserted.length > 0;
}

async function storePdf(tenantId: string, importId: string, file: Downloaded): Promise<StoredPdf> {
  const safe = file.name.replace(/[^a-zA-Z0-9.\-_]/g, "_").slice(-120);
  const key = `solicitacoes/${tenantId}/email/${importId}/${randomUUID()}-${safe}`;
  await uploadR2Object(key, Buffer.from(file.bytes), "application/pdf");
  return { key, name: file.name.slice(0, 180) };
}

/** Anexo que pode ser proposta, comprovante ou boleto: PDF ou foto. */
function hasDocumentAttachment(message: GmailMessage) {
  return attachmentsOf(message).some((file) => file.mimeType === "application/pdf" || file.mimeType.startsWith("image/") || /\.(pdf|jpe?g|png|heic|webp)$/i.test(file.name));
}

/**
 * Uma mensagem: lê o texto e os anexos, acha o corretor e cria a solicitação pelo serviço de sempre. Sem corretor,
 * a linha fica "Precisa revisar" sem solicitação, e o financeiro escolhe o corretor (`forcedBrokerId`).
 */
async function processMessage(config: EmailImportConfig, client: GmailClient, row: EmailImportRow, forcedBrokerId: string | null = null): Promise<"imported" | "needs_review" | "ignored"> {
  const tenantId = config.tenantId;
  const message = await client.getMessage(row.gmailMessageId);
  const subject = (headerOf(message, "Subject") ?? "").slice(0, 300);
  const from = emailOf(headerOf(message, "From"));
  const headers = {
    threadId: message.threadId,
    messageIdHeader: headerOf(message, "Message-ID") ?? headerOf(message, "Message-Id"),
    referencesHeader: headerOf(message, "References"),
    subject,
    fromEmail: from,
    cc: [headerOf(message, "To"), headerOf(message, "Cc")].filter(Boolean).join(", ").slice(0, 1000) || null,
    receivedAt: message.internalDate ? new Date(Number(message.internalDate)) : null,
  };
  await updateImport(row.id, headers);
  // Resposta numa conversa que já virou solicitação ("ok, obrigado"): não é pedido novo. Com PDF ou foto anexa é
  // pedido novo (07/12/2026): o Gmail junta na mesma conversa os e-mails com o mesmo assunto e o mesmo remetente.
  if (!forcedBrokerId && message.threadId && !hasDocumentAttachment(message)) {
    const [other] = await getDatabase().select({ id: advanceEmailImports.id }).from(advanceEmailImports)
      .where(and(eq(advanceEmailImports.tenantId, tenantId), eq(advanceEmailImports.threadId, message.threadId), ne(advanceEmailImports.id, row.id), sql`${advanceEmailImports.requestId} is not null`)).limit(1);
    if (other) {
      await updateImport(row.id, { status: "ignored", reviewReason: "Resposta numa conversa já importada." });
      return "ignored";
    }
  }
  const { plain, html } = bodyParts(message);
  const read = parseEmailRequest(subject, plain || htmlToText(html));
  const problems: string[] = [];
  const files = await downloadAttachments(client, message, problems);
  const picked = pickDocuments(files);
  for (const kind of ["proposta", "comprovante", "boleto"] as const) if (picked[kind] === undefined) problems.push(`Faltou ${KIND_TEXT[kind]}.`);

  const { people, savedCodes } = await activePeople(tenantId);
  const brokers = people.filter((person) => person.role === "broker" || person.role === "supervisor" || person.role === "manager").map((person) => ({ id: person.id, name: person.name!, code: person.code }));
  let found = forcedBrokerId ? { brokerId: forcedBrokerId, code: read.brokerCodes[0] ?? null } : findBroker(read, brokers, savedCodes);
  // Sem corretor pelo código nem pelo nome: o remetente corretor é o dono. Supervisor só é dono quando o e-mail não
  // traz código; com código, vira supervisor do cadastro inicial abaixo (07/12 e 08/12/2026).
  const senderPerson = !found.brokerId ? brokerFromSender(from, people) : null;
  const senderBroker = senderPerson && (senderPerson.role === "broker" || !found.code || !BROKER_CODE.test(found.code)) ? senderPerson : null;
  if (senderBroker) found = { brokerId: senderBroker.id, code: found.code };
  // Código que ninguém tem: cadastro inicial do corretor, e o pedido já entra no nome dele (08/12/2026).
  if (!found.brokerId && found.code && BROKER_CODE.test(found.code)) {
    const supervisor = senderPerson?.role === "supervisor" ? senderPerson : null;
    const preId = await preRegisterBroker({
      tenantId, code: found.code, name: read.brokerName, supervisorId: supervisor?.id ?? null, branchId: supervisor?.branchId ?? null,
      actorId: supervisor?.id ?? (await resolveSystemUserId(tenantId)),
    }).catch((error) => { console.error("[advance-email] cadastro inicial falhou", error); return null; });
    if (preId) found = { brokerId: preId, code: found.code };
  }
  if (!found.brokerId) {
    const why = found.code ? `Nenhum corretor com o código ${found.code}.` : read.brokerName ? `Não achei o corretor "${read.brokerName}".` : "O e-mail não diz o código do corretor.";
    await updateImport(row.id, { status: "needs_review", brokerCode: found.code, reviewReason: [why, ...problems].join("\n") });
    return "needs_review";
  }
  const sender = from ? people.find((person) => person.email?.toLowerCase() === from) : null;
  const broker = people.find((person) => person.id === found.brokerId);
  const approverId = sender?.id ?? broker?.supervisorId ?? (await resolveSystemUserId(tenantId));
  // O código só fica no dono quando é corretor: supervisor mandando por alguém não herda o código do outro.
  if (!senderBroker || senderBroker.role === "broker") {
    await rememberEmailCode({ tenantId, code: found.code, brokerId: found.brokerId, actorId: approverId, brokers, savedCodes })
      .catch((error) => console.error("[advance-email] código não foi lembrado", error));
  }
  const approverLabel = sender?.name?.trim() || from || "e-mail";
  const byIndex = new Map(files.map((file) => [file.index, file]));
  const store = async (kind: AttachmentKind) => {
    const file = picked[kind] !== undefined ? byIndex.get(picked[kind]!) : undefined;
    return file ? storePdf(tenantId, row.id, file) : null;
  };
  const [proposal, proof, boleto] = await Promise.all([store("proposta"), store("comprovante"), store("boleto")]);
  const created = await createRequestFromEmail({ tenantId, brokerId: found.brokerId, approverId, approverLabel, proposal, proof, boleto, range: read.range, review: problems });
  const status = created.review.length ? "needs_review" : "imported";
  await updateImport(row.id, { status, requestId: created.id, brokerCode: found.code, reviewReason: created.review.join("\n") || null, lastError: null });
  await auditErp(getDatabase(), {
    tenantId,
    actorId: approverId,
    action: "erp.request.email_imported",
    entityType: "commission_request",
    entityId: created.id,
    metadata: { importId: row.id, gmailMessageId: row.gmailMessageId, from, status: created.status, review: created.review, forcedBroker: Boolean(forcedBrokerId) },
  }).catch((error) => console.error("[advance-email] auditoria falhou", error));
  return status;
}

/** Rodada da tarefa agendada: até `max` mensagens, dentro do orçamento de tempo. Idempotente. */
export async function runAdvanceEmailImport(options: { max?: number; budgetMs?: number } = {}): Promise<ImportRunSummary> {
  const summary: ImportRunSummary = { seen: 0, imported: 0, needsReview: 0, ignored: 0, failed: 0 };
  const config = await emailImportConfig();
  if (!config.enabled || !config.tenantId) return { ...summary, skipped: "disabled" };
  if (!(await isEmailImportReady())) return { ...summary, skipped: "table_missing" };
  const mailbox = await advanceMailbox(config);
  const client = await openGmail(mailbox);
  if (!client) return { ...summary, skipped: "no_credentials" };
  const started = Date.now();
  // Limite de leitura (08/12/2026): poucas mensagens e 150 s por rodada, para a rodada caber nos 280 s do Coolify.
  const budget = options.budgetMs ?? 150_000;
  const list = await client.listMessageIds(gmailQueryFor(config), 50);
  // Mais antigas primeiro: a fila do financeiro fica na ordem em que os pedidos chegaram.
  const known = list.length
    ? new Set((await getDatabase().select({ id: advanceEmailImports.gmailMessageId, status: advanceEmailImports.status }).from(advanceEmailImports)
      .where(and(eq(advanceEmailImports.tenantId, config.tenantId), inArray(advanceEmailImports.gmailMessageId, list.map((item) => item.id)), inArray(advanceEmailImports.status, ["imported", "needs_review", "ignored"]))))
      .map((item) => item.id))
    : new Set<string>();
  const pending = list.filter((item) => !known.has(item.id)).reverse().slice(0, options.max ?? config.maxPerRun);
  // E-mails que ficaram em Para analisar sem corretor, mas o remetente é corretor ou supervisor: viram pedido (08/12/2026).
  const waiting = await pendingImports(config.tenantId).catch(() => []);
  if (waiting.length) {
    const { people } = await activePeople(config.tenantId);
    // Quem foi tentado há mais tempo vai primeiro: um e-mail que não resolve não trava a fila (08/12/2026).
    const stuck = waiting
      .filter((item) => item.status === "needs_review" && (brokerFromSender(item.fromEmail, people) || (item.brokerCode && BROKER_CODE.test(item.brokerCode)) || item.reviewReason?.startsWith("Não achei o corretor")))
      .sort((a, b) => a.updatedAt.getTime() - b.updatedAt.getTime());
    for (const row of stuck.slice(0, options.max ?? config.maxPerRun)) {
      if (Date.now() - started > budget) break;
      summary.seen += 1;
      try {
        await updateImport(row.id, { status: "processing" });
        const result = await processMessage(config, client, row);
        if (result === "imported") summary.imported += 1;
        else if (result === "needs_review") summary.needsReview += 1;
        else summary.ignored += 1;
      } catch (error) {
        summary.failed += 1;
        console.error("[advance-email] e-mail parado falhou", row.id, error);
        await updateImport(row.id, { status: "needs_review", lastError: error instanceof Error ? error.message.slice(0, 500) : "failed" }).catch(() => undefined);
      }
    }
  }
  for (const item of pending) {
    if (Date.now() - started > budget) break;
    const row = await claimMessage({ tenantId: config.tenantId, gmailMessageId: item.id, mailbox });
    if (!row) continue;
    summary.seen += 1;
    try {
      const result = await processMessage(config, client, row);
      if (result === "imported") summary.imported += 1;
      else if (result === "needs_review") summary.needsReview += 1;
      else summary.ignored += 1;
    } catch (error) {
      summary.failed += 1;
      console.error("[advance-email] mensagem falhou", item.id, error);
      await updateImport(row.id, { status: "failed", lastError: error instanceof Error ? error.message.slice(0, 500) : "failed" }).catch(() => undefined);
    }
  }
  return summary;
}

/** O financeiro escolhe o corretor de um e-mail que ficou sem corretor; a mensagem é lida de novo do Gmail. */
export async function importEmailWithBroker(input: { tenantId: string; importId: string; brokerId: string; actorId: string }) {
  const config = await emailImportConfig();
  if (config.tenantId !== input.tenantId) throw new RequestError("O adiantamento por e-mail não está ligado para esta empresa.");
  const row = await findImport(input.tenantId, input.importId);
  if (!row || row.requestId) throw new RequestError("Este e-mail já virou solicitação.");
  const client = await openGmail(row.mailbox);
  if (!client) throw new RequestError("A leitura da caixa não está configurada.");
  const [member] = await getDatabase().select({ id: schema.tenantMemberships.userId }).from(schema.tenantMemberships)
    .where(and(eq(schema.tenantMemberships.tenantId, input.tenantId), eq(schema.tenantMemberships.userId, input.brokerId), eq(schema.tenantMemberships.status, "active"))).limit(1);
  if (!member) throw new RequestError("Corretor não encontrado.");
  await updateImport(row.id, { status: "processing" });
  try {
    return await processMessage(config, client, row, input.brokerId);
  } catch (error) {
    await updateImport(row.id, { status: "needs_review", lastError: error instanceof Error ? error.message.slice(0, 500) : "failed" });
    throw error;
  }
}

/** Para a fila do financeiro: os e-mails sem corretor e os corretores para escolher. */
export async function emailInboxFor(tenantId: string) {
  const rows = await pendingImports(tenantId).catch(() => []);
  if (!rows.length) return { items: [], brokers: [] };
  const { people } = await activePeople(tenantId);
  return {
    items: rows.map((row) => ({ id: row.id, from: row.fromEmail, subject: row.subject, link: gmailMessageLink(row.mailbox, row.gmailMessageId), reason: row.reviewReason ?? (row.lastError ? "Não consegui ler este e-mail depois de 3 tentativas." : null), code: row.brokerCode, receivedAt: (row.receivedAt ?? row.createdAt).toISOString() })),
    brokers: people.filter((person) => person.role === "broker" || person.role === "supervisor").map((person) => ({ id: person.id, name: person.name!.trim(), code: companyBrokerCode(person.name, person.code) })).sort((a, b) => a.name.localeCompare(b.name)),
  };
}
