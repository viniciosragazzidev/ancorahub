import { NextResponse } from "next/server";
import { markInternalChatRead } from "@/features/internal-chat/server";
import { internalChatErrorResponse } from "@/features/internal-chat/http";

export async function POST(_request: Request, { params }: { params: Promise<{ conversationId: string }> }) {
  try {
    const { conversationId } = await params;
    return NextResponse.json(await markInternalChatRead(conversationId));
  } catch (error) { return internalChatErrorResponse(error); }
}