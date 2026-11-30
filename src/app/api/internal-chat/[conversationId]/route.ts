import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { manageInternalChatGroup } from "@/features/internal-chat/server";
import { internalChatErrorResponse } from "@/features/internal-chat/http";

const bodySchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  addUserIds: z.array(z.string().trim().min(1).max(200)).max(39).optional(),
  removeUserIds: z.array(z.string().trim().min(1).max(200)).max(39).optional(),
}).refine((data) => data.name !== undefined || data.addUserIds !== undefined || data.removeUserIds !== undefined);
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ conversationId: string }> }) {
  try {
    const { conversationId } = await params;
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Alteração de grupo inválida." }, { status: 400 });
    await manageInternalChatGroup(conversationId, parsed.data);
    return NextResponse.json({ ok: true });
  } catch (error) { return internalChatErrorResponse(error); }
}