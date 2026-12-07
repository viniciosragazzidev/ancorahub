import "server-only";

import { decryptChannelSecret, encryptChannelSecret } from "@/features/communication-channels/secret-crypto";
import { getSystemSetting, setSystemSetting } from "@/features/system-settings/queries";

import {
  GMAIL_CONNECTION_KEY,
  GMAIL_OAUTH_CALLBACK_PATH,
  GMAIL_OAUTH_SCOPES,
  gmailConnectionView,
  parseGmailConnection,
  type GmailConnection,
} from "./gmail-connection-core";

/**
 * Conexão da caixa de adiantamentos com a conta Google (07/12/2026), no lugar da conta de serviço com delegação.
 * Variáveis no Coolify: `GOOGLE_OAUTH_CLIENT_ID` e `GOOGLE_OAUTH_CLIENT_SECRET` (cliente OAuth "Aplicativo da Web").
 * O refresh token é guardado criptografado com a mesma chave dos tokens dos canais (`META_WHATSAPP_TOKEN_ENCRYPTION_KEY`).
 */

const TOKEN_URI = "https://oauth2.googleapis.com/token";

export class GmailConnectionError extends Error {
  constructor(public code: string, message = code) {
    super(message);
    this.name = "GmailConnectionError";
  }
}

export function googleOAuthClient() {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

function encryptionKey() {
  const key = process.env.GMAIL_TOKEN_ENCRYPTION_KEY?.trim() || process.env.META_WHATSAPP_TOKEN_ENCRYPTION_KEY?.trim();
  if (!key) throw new GmailConnectionError("unconfigured", "Falta a chave de criptografia dos tokens no servidor.");
  return key;
}

/** Sempre o endereço público do CRM: o mesmo cadastrado no Google como URI de redirecionamento. */
export function gmailRedirectUri(requestOrigin: string) {
  const base = process.env.GOOGLE_OAUTH_REDIRECT_BASE_URL?.trim() || process.env.NEXT_PUBLIC_APP_URL?.trim() || process.env.APP_URL?.trim() || requestOrigin;
  return `${base.replace(/\/+$/, "")}${GMAIL_OAUTH_CALLBACK_PATH}`;
}

export async function readGmailConnection() {
  return parseGmailConnection(await getSystemSetting(GMAIL_CONNECTION_KEY));
}

export async function gmailConnectionViewFor(tenantId: string) {
  return gmailConnectionView({ configured: Boolean(googleOAuthClient()), connection: await readGmailConnection().catch(() => null), tenantId });
}

async function tokenRequest(body: Record<string, string>) {
  const response = await fetch(TOKEN_URI, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(body), cache: "no-store" });
  const data = (await response.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; error?: string };
  return { ok: response.ok, data };
}

/** Troca o código da volta do Google, confere as permissões e descobre qual conta foi conectada. */
export async function completeGmailConnection(input: { code: string; redirectUri: string; tenantId: string; userId: string }) {
  const client = googleOAuthClient();
  if (!client) throw new GmailConnectionError("unconfigured");
  const { ok, data } = await tokenRequest({ grant_type: "authorization_code", code: input.code, redirect_uri: input.redirectUri, client_id: client.clientId, client_secret: client.clientSecret });
  if (!ok || !data.access_token) throw new GmailConnectionError("exchange", `Google recusou a troca do código: ${data.error ?? "sem detalhe"}`);
  const granted = new Set((data.scope ?? "").split(/\s+/));
  if (GMAIL_OAUTH_SCOPES.some((scope) => !granted.has(scope))) throw new GmailConnectionError("scopes");
  if (!data.refresh_token) throw new GmailConnectionError("no_refresh");
  const profile = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", { headers: { authorization: `Bearer ${data.access_token}` }, cache: "no-store" });
  const { emailAddress } = (await profile.json().catch(() => ({}))) as { emailAddress?: string };
  if (!profile.ok || !emailAddress) throw new GmailConnectionError("exchange", "Não consegui ler o endereço da conta conectada.");

  const previous = await readGmailConnection().catch(() => null);
  const connection: GmailConnection = {
    email: emailAddress.toLowerCase(),
    refreshToken: encryptChannelSecret(data.refresh_token, encryptionKey()),
    tenantId: input.tenantId,
    connectedAt: new Date().toISOString(),
    connectedBy: input.userId,
    status: "active",
    revokedAt: null,
  };
  await setSystemSetting(GMAIL_CONNECTION_KEY, JSON.stringify(connection));
  accessTokens.clear();
  // A conta anterior, se era outra, perde o acesso no Google: não fica token esquecido.
  if (previous && previous.email !== connection.email) await revokeToken(previous).catch(() => undefined);
  return { email: connection.email };
}

async function revokeToken(connection: GmailConnection) {
  const token = decryptChannelSecret(connection.refreshToken, encryptionKey());
  await fetch("https://oauth2.googleapis.com/revoke", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token }), cache: "no-store" });
}

/** Desconecta: revoga no Google (melhor esforço) e apaga o token guardado. */
export async function disconnectGmail(tenantId: string) {
  const connection = await readGmailConnection();
  if (!connection || connection.tenantId !== tenantId) return;
  await revokeToken(connection).catch((error) => console.warn("[gmail-connection] revoke.failed", error instanceof Error ? error.message.slice(0, 120) : error));
  await setSystemSetting(GMAIL_CONNECTION_KEY, "");
  accessTokens.clear();
}

const accessTokens = new Map<string, { token: string; until: number }>();

/**
 * Token de acesso da conta conectada para `mailbox`, renovado pelo refresh token. Devolve null quando a caixa não
 * está conectada por aqui (aí vale a conta de serviço, se houver). Se o Google recusar o refresh token, marca a
 * conexão como cortada para a tela pedir "Reconectar".
 */
export async function connectedAccessToken(mailbox: string): Promise<(() => Promise<string>) | null> {
  const connection = await readGmailConnection().catch(() => null);
  const client = googleOAuthClient();
  if (!connection || connection.status !== "active" || !client || connection.email !== mailbox.toLowerCase()) return null;
  return async () => {
    const cached = accessTokens.get(connection.email);
    if (cached && cached.until > Date.now() + 60_000) return cached.token;
    const refreshToken = decryptChannelSecret(connection.refreshToken, encryptionKey());
    const { ok, data } = await tokenRequest({ grant_type: "refresh_token", refresh_token: refreshToken, client_id: client.clientId, client_secret: client.clientSecret });
    if (!ok || !data.access_token) {
      if (data.error === "invalid_grant") {
        await setSystemSetting(GMAIL_CONNECTION_KEY, JSON.stringify({ ...connection, status: "revoked", revokedAt: new Date().toISOString() } satisfies GmailConnection));
      }
      throw new GmailConnectionError("refresh", `Google recusou o acesso à caixa ${connection.email}: ${data.error ?? "sem detalhe"}`);
    }
    accessTokens.set(connection.email, { token: data.access_token, until: Date.now() + (data.expires_in ?? 3600) * 1000 });
    return data.access_token;
  };
}

/** Caixa lida pela tarefa: a conta conectada no CRM, se houver uma ativa para a empresa; senão a da configuração. */
export async function advanceMailbox(config: { tenantId: string; mailbox: string }) {
  const connection = await readGmailConnection().catch(() => null);
  return connection && connection.status === "active" && connection.tenantId === config.tenantId ? connection.email : config.mailbox;
}
