import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createInternalChatGroup } from "@/features/internal-chat/server";
import { internalChatErrorResponse } from "@/features/internal-chat/http";

const bodySchema = z.object({
  name: z.string().trim().min(1).max(80),
  memberIds: z.array(z.string().trim().min(1).max(200)).min(2).max(39),
});
export async function POST(request: NextRequest) {
  try {
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Confira o nome e os participantes do grupo." }, { status: 400 });
    const conversationId = await createInternalChatGroup(parsed.data.name, parsed.data.memberIds);
    return NextResponse.json({ conversationId }, { status: 201 });
  } catch (error) { return internalChatErrorResponse(error); }
}