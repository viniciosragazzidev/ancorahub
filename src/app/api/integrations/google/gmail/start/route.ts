import { randomBytes } from "node:crypto";

import { NextRequest, NextResponse } from "next/server";

import { isFinance } from "@/features/erp/requests/access";
import { emailImportConfig } from "@/features/erp/requests/email-import/config";
import { googleOAuthClient, gmailRedirectUri } from "@/features/erp/requests/email-import/gmail-connection";
import { GMAIL_OAUTH_CALLBACK_PATH, GMAIL_OAUTH_RETURN_PATH, GMAIL_OAUTH_STATE_COOKIE, gmailAuthUrl } from "@/features/erp/requests/email-import/gmail-connection-core";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function back(request: NextRequest, error: string) {
  return NextResponse.redirect(new URL(`${GMAIL_OAUTH_RETURN_PATH}?gmail=erro&motivo=${error}`, request.nextUrl.origin));
}

/** "Conectar conta Google" (07/12/2026): leva o financeiro à tela de permissão do Google para a caixa de adiantamentos. */
export async function GET(request: NextRequest) {
  const context = await getRequiredTenantContext();
  if (!isFinance(context)) return back(request, "forbidden");
  const client = googleOAuthClient();
  if (!client) return back(request, "unconfigured");
  const config = await emailImportConfig();
  if (config.tenantId && config.tenantId !== context.tenantId) return back(request, "tenant");

  const nonce = randomBytes(24).toString("base64url");
  const state = `${nonce}.${context.tenantId}.${context.userId}`;
  const response = NextResponse.redirect(gmailAuthUrl({ clientId: client.clientId, redirectUri: gmailRedirectUri(request.nextUrl.origin), state: nonce, loginHint: config.mailbox }));
  response.cookies.set(GMAIL_OAUTH_STATE_COOKIE, state, { httpOnly: true, secure: request.nextUrl.protocol === "https:", sameSite: "lax", path: GMAIL_OAUTH_CALLBACK_PATH, maxAge: 600 });
  return response;
}
