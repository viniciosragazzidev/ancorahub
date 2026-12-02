import { NextResponse } from "next/server";

import { getAppVersion } from "@/shared/app-version/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Versão do build no ar, para a tela não recarregar sozinha no meio de um deploy (ver `shared/app-version/client`). */
export function GET() {
  return NextResponse.json({ version: getAppVersion() }, { headers: { "Cache-Control": "no-store" } });
}
