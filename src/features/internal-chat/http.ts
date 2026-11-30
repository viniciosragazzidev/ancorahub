import { NextResponse } from "next/server";
import { AuthenticationError, AuthorizationError } from "@/shared/auth/errors";
import { InternalChatError } from "./server";

export function internalChatErrorResponse(error: unknown) {
  if (error instanceof AuthenticationError) return NextResponse.json({ error: "Sessão expirada." }, { status: 401 });
  if (error instanceof AuthorizationError) return NextResponse.json({ error: "Acesso negado." }, { status: 403 });
  if (error instanceof InternalChatError) return NextResponse.json({ error: error.message }, { status: error.status });
  console.error("[internal-chat] Falha ao processar solicitação.");
  return NextResponse.json({ error: "Não foi possível concluir a solicitação." }, { status: 500 });
}