import { NextResponse } from "next/server";
import { getInternalChatFile } from "@/features/internal-chat/server";
import { internalChatErrorResponse } from "@/features/internal-chat/http";
import { isR2StorageEnabled } from "@/features/storage/r2-storage-feature";
import { downloadR2Object } from "@/shared/storage/r2-storage";
import { safeFileHeaders } from "@/shared/http/safe-file-headers";

export const runtime = "nodejs";
export async function GET(_request: Request, { params }: { params: Promise<{ fileId: string }> }) {
  try {
    if (!(await isR2StorageEnabled())) return NextResponse.json({ error: "O armazenamento de arquivos está desativado." }, { status: 503 });
    const { fileId } = await params;
    const file = await getInternalChatFile(fileId);
    const body = await downloadR2Object(file.storageKey);
    return new NextResponse(body, { headers: safeFileHeaders({ mimeType: file.mimeType, filename: file.filename }) });
  } catch (error) { return internalChatErrorResponse(error); }
}