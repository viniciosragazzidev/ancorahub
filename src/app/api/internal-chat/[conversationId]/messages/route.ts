import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { listConversationMessages, sendInternalChatText } from "@/features/internal-chat/server";
import { internalChatErrorResponse } from "@/features/internal-chat/http";

const bodySchema = z.object({ body: z.string().trim().min(1).max(10000) });
export async function GET(_request: Request, { params }: { params: Promise<{ conversationId: string }> }) {
  try {
    const { conversationId } = await params;
    return NextResponse.json({ messages: await listConversationMessages(conversationId) });
  } catch (error) { return internalChatErrorResponse(error); }
}
export async function POST(request: NextRequest, { params }: { params: Promise<{ conversationId: string }> }) {
  try {
    const { conversationId } = await params;
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Escreva uma mensagem de até 10.000 caracteres." }, { status: 400 });
    return NextResponse.json(await sendInternalChatText(conversationId, parsed.data.body), { status: 201 });
  } catch (error) { return internalChatErrorResponse(error); }
}