/**
 * Conexão da caixa de adiantamentos pelo botão "Conectar conta Google" (07/12/2026): a pessoa autoriza na tela do
 * Google e o CRM guarda só o refresh token, criptografado. Aqui ficam as partes puras (testáveis); o resto em
 * `gmail-connection.ts`.
 */

export const GMAIL_CONNECTION_KEY = "advance_email_gmail_connection";
export const GMAIL_OAUTH_STATE_COOKIE = "gmail_oauth_state";
export const GMAIL_OAUTH_CALLBACK_PATH = "/api/integrations/google/gmail/callback";
export const GMAIL_OAUTH_RETURN_PATH = "/financeiro/solicitacoes";
export const GMAIL_OAUTH_SCOPES = ["https://www.googleapis.com/auth/gmail.readonly", "https://www.googleapis.com/auth/gmail.send"];

export type GmailConnection = {
  email: string;
  /** Refresh token criptografado (aes-256-gcm). */
  refreshToken: string;
  tenantId: string;
  connectedAt: string;
  connectedBy: string;
  /** "revoked": o Google recusou o token (senha trocada, acesso removido); a tela pede para reconectar. */
  status: "active" | "revoked";
  revokedAt?: string | null;
};

/** O que a tela mostra; nunca leva o token. */
export type GmailConnectionView =
  | { state: "unconfigured" }
  | { state: "disconnected" }
  | { state: "connected"; email: string; connectedAt: string }
  | { state: "revoked"; email: string; revokedAt: string | null };

export function parseGmailConnection(raw: string | null | undefined): GmailConnection | null {
  if (!raw?.trim()) return null;
  try {
    const value = JSON.parse(raw) as Partial<GmailConnection>;
    if (!value.email || !value.refreshToken || !value.tenantId) return null;
    return {
      email: value.email.toLowerCase(),
      refreshToken: value.refreshToken,
      tenantId: value.tenantId,
      connectedAt: value.connectedAt ?? new Date(0).toISOString(),
      connectedBy: value.connectedBy ?? "",
      status: value.status === "revoked" ? "revoked" : "active",
      revokedAt: value.revokedAt ?? null,
    };
  } catch {
    return null;
  }
}

export function gmailConnectionView(input: { configured: boolean; connection: GmailConnection | null; tenantId: string }): GmailConnectionView {
  const connection = input.connection && input.connection.tenantId === input.tenantId ? input.connection : null;
  if (connection?.status === "revoked") return { state: "revoked", email: connection.email, revokedAt: connection.revokedAt ?? null };
  if (connection) return { state: "connected", email: connection.email, connectedAt: connection.connectedAt };
  return input.configured ? { state: "disconnected" } : { state: "unconfigured" };
}

/** Endereço da tela de permissão do Google. `offline` + `consent` garantem o refresh token a cada conexão. */
export function gmailAuthUrl(input: { clientId: string; redirectUri: string; state: string; loginHint?: string | null }) {
  const params = new URLSearchParams({
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    response_type: "code",
    scope: GMAIL_OAUTH_SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state: input.state,
  });
  if (input.loginHint) params.set("login_hint", input.loginHint);
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

/** Motivo curto para a tela quando a conexão não fecha. */
export const GMAIL_CONNECT_ERRORS: Record<string, string> = {
  denied: "A permissão foi negada na tela do Google. Nada mudou.",
  state: "A conexão expirou. Clique em Conectar de novo.",
  scopes: "Marque as duas permissões (ler e enviar e-mails) na tela do Google.",
  no_refresh: "O Google não devolveu o acesso permanente. Clique em Conectar de novo.",
  exchange: "O Google não confirmou a conexão agora. Tente de novo.",
  forbidden: "Só o financeiro ou a diretoria conecta a caixa de e-mail.",
  tenant: "O adiantamento por e-mail está ligado para outra empresa.",
  unconfigured: "Falta configurar o acesso ao Google no servidor.",
};
