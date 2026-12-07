import { describe, expect, it } from "vitest";

import { GMAIL_OAUTH_SCOPES, gmailAuthUrl, gmailConnectionView, parseGmailConnection } from "./gmail-connection-core";

const stored = { email: "Adiantamentos@AncoraSaude.com.br", refreshToken: "iv.tag.payload", tenantId: "t1", connectedAt: "2026-12-07T12:00:00.000Z", connectedBy: "u1", status: "active" };

describe("conexão da caixa de adiantamentos com o Google", () => {
  it("lê a conexão guardada e normaliza o e-mail", () => {
    expect(parseGmailConnection(JSON.stringify(stored))?.email).toBe("adiantamentos@ancorasaude.com.br");
    expect(parseGmailConnection("")).toBeNull();
    expect(parseGmailConnection("{}")).toBeNull();
    expect(parseGmailConnection("não é json")).toBeNull();
  });

  it("mostra o estado certo para a tela, sem o token", () => {
    const connection = parseGmailConnection(JSON.stringify(stored));
    expect(gmailConnectionView({ configured: true, connection, tenantId: "t1" })).toEqual({ state: "connected", email: "adiantamentos@ancorasaude.com.br", connectedAt: stored.connectedAt });
    expect(gmailConnectionView({ configured: true, connection, tenantId: "outra" })).toEqual({ state: "disconnected" });
    expect(gmailConnectionView({ configured: false, connection: null, tenantId: "t1" })).toEqual({ state: "unconfigured" });
    const revoked = parseGmailConnection(JSON.stringify({ ...stored, status: "revoked", revokedAt: "2026-12-08T10:00:00.000Z" }));
    expect(gmailConnectionView({ configured: true, connection: revoked, tenantId: "t1" })).toMatchObject({ state: "revoked", revokedAt: "2026-12-08T10:00:00.000Z" });
  });

  it("pede acesso permanente, as duas permissões e sugere a caixa configurada", () => {
    const url = new URL(gmailAuthUrl({ clientId: "cid", redirectUri: "https://crm.ancorasaude.cloud/api/integrations/google/gmail/callback", state: "abc", loginHint: "adiantamentos@ancorasaude.com.br" }));
    expect(url.origin).toBe("https://accounts.google.com");
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("prompt")).toBe("consent");
    expect(url.searchParams.get("scope")).toBe(GMAIL_OAUTH_SCOPES.join(" "));
    expect(url.searchParams.get("state")).toBe("abc");
    expect(url.searchParams.get("login_hint")).toBe("adiantamentos@ancorasaude.com.br");
  });
});
