import { NextResponse } from "next/server";
import { listConversationFiles } from "@/features/internal-chat/server";
import { internalChatErrorResponse } from "@/features/internal-chat/http";

export const dynamic = "force-dynamic";
export async function GET(_request: Request, { params }: { params: Promise<{ conversationId: string }> }) {
  try {
    const { conversationId } = await params;
    return NextResponse.json({ files: await listConversationFiles(conversationId) });
  } catch (error) { return internalChatErrorResponse(error); }
}