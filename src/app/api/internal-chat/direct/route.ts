import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createOrGetDirectConversation } from "@/features/internal-chat/server";
import { internalChatErrorResponse } from "@/features/internal-chat/http";

const bodySchema = z.object({ userId: z.string().trim().min(1).max(200) });
export async function POST(request: NextRequest) {
  try {
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Pessoa inválida." }, { status: 400 });
    const conversationId = await createOrGetDirectConversation(parsed.data.userId);
    return NextResponse.json({ conversationId });
  } catch (error) { return internalChatErrorResponse(error); }
}