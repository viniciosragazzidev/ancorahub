import { NextRequest, NextResponse } from "next/server";

import { isFinance } from "@/features/erp/requests/access";
import { completeGmailConnection, GmailConnectionError, gmailRedirectUri } from "@/features/erp/requests/email-import/gmail-connection";
import { GMAIL_OAUTH_CALLBACK_PATH, GMAIL_OAUTH_RETURN_PATH, GMAIL_OAUTH_STATE_COOKIE } from "@/features/erp/requests/email-import/gmail-connection-core";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Volta da tela de permissão do Google: confere o state, guarda o acesso e devolve o financeiro para a fila. */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const finish = (query: string) => {
    const response = NextResponse.redirect(new URL(`${GMAIL_OAUTH_RETURN_PATH}?${query}`, request.nextUrl.origin));
    response.cookies.set(GMAIL_OAUTH_STATE_COOKIE, "", { path: GMAIL_OAUTH_CALLBACK_PATH, maxAge: 0 });
    return response;
  };
  if (params.get("error")) return finish("gmail=erro&motivo=denied");

  const [nonce, tenantId, userId] = (request.cookies.get(GMAIL_OAUTH_STATE_COOKIE)?.value ?? "").split(".");
  const context = await getRequiredTenantContext();
  const code = params.get("code");
  // O state precisa bater com o cookie desta pessoa, nesta empresa: callback forjado ou repetido não troca código.
  if (!code || !nonce || params.get("state") !== nonce || tenantId !== context.tenantId || userId !== context.userId) return finish("gmail=erro&motivo=state");
  if (!isFinance(context)) return finish("gmail=erro&motivo=forbidden");

  try {
    await completeGmailConnection({ code, redirectUri: gmailRedirectUri(request.nextUrl.origin), tenantId: context.tenantId, userId: context.userId });
    return finish("gmail=conectado");
  } catch (error) {
    const reason = error instanceof GmailConnectionError ? error.code : "exchange";
    console.error("[gmail-oauth-callback] failed", { reason, message: error instanceof Error ? error.message.slice(0, 180) : "unknown" });
    return finish(`gmail=erro&motivo=${reason}`);
  }
}
