import "server-only";

import { createSign } from "node:crypto";

/**
 * Gmail API sem biblioteca nova (04/12/2026): chamadas REST com fetch. Escopos: leitura e envio (a resposta na mesma
 * conversa). Acesso pela conta conectada no CRM ("Conectar conta Google", 07/12/2026) ou, como reserva, pela conta de
 * serviço com delegação no Google Workspace (JWT assinado com node:crypto).
 *
 * Reserva: `GMAIL_SERVICE_ACCOUNT_JSON`, o JSON da chave da conta de serviço (texto puro ou base64).
 * Passo a passo para a TI: docs/runbooks/adiantamento-por-email.md.
 */

const SCOPES = ["https://www.googleapis.com/auth/gmail.readonly", "https://www.googleapis.com/auth/gmail.send"];
const API = "https://gmail.googleapis.com/gmail/v1/users/me";

type ServiceAccount = { client_email: string; private_key: string; token_uri?: string };

export class GmailError extends Error {
  constructor(message: string, public status = 0) {
    super(message);
    this.name = "GmailError";
  }
}

export function readServiceAccount(raw = process.env.GMAIL_SERVICE_ACCOUNT_JSON): ServiceAccount | null {
  const text = raw?.trim();
  if (!text) return null;
  const json = text.startsWith("{") ? text : Buffer.from(text, "base64").toString("utf8");
  try {
    const parsed = JSON.parse(json) as Partial<ServiceAccount>;
    if (!parsed.client_email || !parsed.private_key) return null;
    return { client_email: parsed.client_email, private_key: parsed.private_key.replace(/\\n/g, "\n"), token_uri: parsed.token_uri };
  } catch {
    return null;
  }
}

const base64url = (value: Buffer | string) => Buffer.from(value).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");

const tokens = new Map<string, { token: string; until: number }>();

async function accessToken(account: ServiceAccount, mailbox: string) {
  const cached = tokens.get(mailbox);
  if (cached && cached.until > Date.now() + 60_000) return cached.token;
  const now = Math.floor(Date.now() / 1000);
  const tokenUri = account.token_uri ?? "https://oauth2.googleapis.com/token";
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64url(JSON.stringify({ iss: account.client_email, sub: mailbox, scope: SCOPES.join(" "), aud: tokenUri, iat: now, exp: now + 3600 }));
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claims}`);
  const assertion = `${header}.${claims}.${base64url(signer.sign(account.private_key))}`;
  const response = await fetch(tokenUri, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  const body = (await response.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
  // unauthorized_client: a delegação no Admin Console ainda não foi liberada para estes escopos.
  if (!response.ok || !body.access_token) throw new GmailError(`Google recusou o acesso: ${body.error ?? response.status} ${body.error_description ?? ""}`.trim(), response.status);
  tokens.set(mailbox, { token: body.access_token, until: Date.now() + (body.expires_in ?? 3600) * 1000 });
  return body.access_token;
}

export type GmailClient = {
  listMessageIds(query: string, max: number): Promise<{ id: string; threadId: string }[]>;
  getMessage(id: string): Promise<GmailMessage>;
  getAttachment(messageId: string, attachmentId: string): Promise<Uint8Array>;
  sendRaw(raw: string, threadId: string): Promise<{ id: string }>;
};

export type GmailPart = { partId?: string; mimeType?: string; filename?: string; headers?: { name: string; value: string }[]; body?: { size?: number; data?: string; attachmentId?: string }; parts?: GmailPart[] };
export type GmailMessage = { id: string; threadId: string; internalDate?: string; payload?: GmailPart };

/**
 * Cliente da caixa `mailbox`. Desde 07/12/2026 vale primeiro a conta conectada pelo botão "Conectar conta Google"
 * (gmail-connection.ts); a conta de serviço com delegação fica como reserva, para quem já tinha configurado.
 */
export async function openGmail(mailbox: string): Promise<GmailClient | null> {
  const { connectedAccessToken } = await import("./gmail-connection");
  const connected = await connectedAccessToken(mailbox);
  if (connected) return gmailClient(connected);
  const account = readServiceAccount();
  return account ? gmailClient(() => accessToken(account, mailbox)) : null;
}

function gmailClient(getToken: () => Promise<string>): GmailClient {
  const call = async <T>(path: string, init?: RequestInit): Promise<T> => {
    const token = await getToken();
    const response = await fetch(`${API}${path}`, { ...init, headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...(init?.headers ?? {}) } });
    if (!response.ok) throw new GmailError(`Gmail respondeu ${response.status} em ${path.split("?")[0]}`, response.status);
    return (await response.json()) as T;
  };
  return {
    async listMessageIds(query, max) {
      const body = await call<{ messages?: { id: string; threadId: string }[] }>(`/messages?${new URLSearchParams({ q: query, maxResults: String(max) })}`);
      return body.messages ?? [];
    },
    getMessage: (id) => call<GmailMessage>(`/messages/${encodeURIComponent(id)}?format=full`),
    async getAttachment(messageId, attachmentId) {
      const body = await call<{ data?: string }>(`/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`);
      return new Uint8Array(Buffer.from(body.data ?? "", "base64url"));
    },
    sendRaw: (raw, threadId) => call<{ id: string }>("/messages/send", { method: "POST", body: JSON.stringify({ raw, threadId }) }),
  };
}

export function headerOf(message: GmailMessage, name: string) {
  return message.payload?.headers?.find((header) => header.name.toLowerCase() === name.toLowerCase())?.value ?? null;
}

function walk(part: GmailPart | undefined, visit: (part: GmailPart) => void) {
  if (!part) return;
  visit(part);
  for (const child of part.parts ?? []) walk(child, visit);
}

/** Corpo em texto: o text/plain quando há; senão o HTML. */
export function bodyParts(message: GmailMessage) {
  let plain = "";
  let html = "";
  walk(message.payload, (part) => {
    if (part.filename || !part.body?.data) return;
    const text = Buffer.from(part.body.data, "base64url").toString("utf8");
    if (part.mimeType === "text/plain") plain += `${text}\n`;
    else if (part.mimeType === "text/html") html += `${text}\n`;
  });
  return { plain: plain.trim(), html: html.trim() };
}

export type GmailAttachment = { name: string; mimeType: string; size: number; attachmentId: string | null; inline: string | null };

export function attachmentsOf(message: GmailMessage): GmailAttachment[] {
  const list: GmailAttachment[] = [];
  walk(message.payload, (part) => {
    if (!part.filename) return;
    list.push({ name: part.filename, mimeType: (part.mimeType ?? "").toLowerCase(), size: part.body?.size ?? 0, attachmentId: part.body?.attachmentId ?? null, inline: part.body?.data ?? null });
  });
  return list;
}

const encodeHeader = (value: string) => (/^[\x20-\x7e]*$/.test(value) ? value : `=?UTF-8?B?${Buffer.from(value, "utf8").toString("base64")}?=`);

/** Resposta na mesma conversa: In-Reply-To e References apontam a mensagem original. */
export function replyMime(input: { from: string; to: string; cc?: string | null; subject: string; messageIdHeader: string | null; references: string | null; body: string }) {
  const subject = /^re:/i.test(input.subject.trim()) ? input.subject.trim() : `Re: ${input.subject.trim()}`;
  const lines = [
    `From: ${input.from}`,
    `To: ${input.to}`,
    ...(input.cc ? [`Cc: ${input.cc}`] : []),
    `Subject: ${encodeHeader(subject)}`,
    ...(input.messageIdHeader ? [`In-Reply-To: ${input.messageIdHeader}`, `References: ${[input.references, input.messageIdHeader].filter(Boolean).join(" ")}`] : []),
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(input.body, "utf8").toString("base64"),
  ];
  return Buffer.from(lines.join("\r\n"), "utf8").toString("base64url");
}
