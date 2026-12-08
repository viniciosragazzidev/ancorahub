import { randomUUID } from "node:crypto";

import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { VIEW_AS_COOKIE } from "@/features/super-admin/view-as-constants";
import { getRequiredSession } from "@/shared/auth/session";
import { getDatabase, schema } from "@/shared/db";

export const dynamic = "force-dynamic";

/** End "Ver como" and go back to the admin's own access. Always clears the cookie. */
export async function GET() {
  const store = await cookies();
  const target = store.get(VIEW_AS_COOKIE)?.value ?? null;
  store.delete(VIEW_AS_COOKIE);
  const session = await getRequiredSession().catch(() => null);
  if (session && target) {
    await getDatabase().insert(schema.platformAuditLogs).values({
      id: randomUUID(),
      actorUserId: session.user.id,
      action: "view_as.ended",
      targetType: "user",
      targetId: target,
      metadata: {},
      createdAt: new Date(),
    }).catch(() => undefined);
  }
  // Endereço relativo (08/12/2026): atrás do proxy do Coolify, request.url é o endereço interno (https://0.0.0.0:3000)
  // e "Voltar ao meu acesso" levava a uma página que não abre. O navegador resolve "/dashboard" no domínio certo.
  return new NextResponse(null, { status: 307, headers: { Location: "/dashboard" } });
}
