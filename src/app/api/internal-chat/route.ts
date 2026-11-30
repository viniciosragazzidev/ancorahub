import { NextResponse } from "next/server";
import { getInternalChatHome } from "@/features/internal-chat/server";
import { internalChatErrorResponse } from "@/features/internal-chat/http";

export const dynamic = "force-dynamic";
export async function GET() {
  try { return NextResponse.json(await getInternalChatHome()); }
  catch (error) { return internalChatErrorResponse(error); }
}