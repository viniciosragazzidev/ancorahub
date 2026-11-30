import { randomUUID, createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isR2StorageEnabled } from "@/features/storage/r2-storage-feature";
import { createInternalChatAttachment, requireConversationMember, InternalChatError } from "@/features/internal-chat/server";
import { internalChatErrorResponse } from "@/features/internal-chat/http";
import { R2StorageConfigurationError, deleteR2Object, uploadR2Object } from "@/shared/storage/r2-storage";

export const runtime = "nodejs";
export const maxDuration = 60;
const MAX_FILE_SIZE = 25 * 1024 * 1024;
const conversationIdSchema = z.string().uuid();
const allowedMime = new Set([
  "application/pdf", "text/plain", "text/csv", "application/zip", "application/octet-stream", "application/msword", "application/vnd.ms-excel", "application/vnd.ms-powerpoint",
  "image/jpeg", "image/png", "image/webp", "image/gif",
  "audio/mpeg", "audio/mp4", "audio/ogg", "audio/webm", "audio/wav", "audio/aac", "audio/3gpp",
  "video/mp4", "video/webm", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
]);
export async function POST(request: NextRequest) {
  let uploadedKey: string | null = null;
  try {
    if (!(await isR2StorageEnabled())) return NextResponse.json({ error: "O armazenamento de arquivos está desativado." }, { status: 503 });
    const form = await request.formData();
    const conversationId = conversationIdSchema.safeParse(form.get("conversationId"));
    const file = form.get("file");
    const caption = z.string().trim().max(1000).safeParse(form.get("caption") ?? "");
    if (!conversationId.success || !(file instanceof File) || !caption.success) {
      return NextResponse.json({ error: "Anexo inválido." }, { status: 400 });
    }
    await requireConversationMember(conversationId.data);
    if (file.size < 1 || file.size > MAX_FILE_SIZE) return NextResponse.json({ error: "O arquivo deve ter até 25 MB." }, { status: 400 });
    const mimeType = file.type.toLowerCase().split(";")[0] || "application/octet-stream";
    if (!allowedMime.has(mimeType)) return NextResponse.json({ error: "Formato de arquivo não permitido." }, { status: 415 });
    const { context } = await requireConversationMember(conversationId.data);
    const safeName = file.name.replace(/[\\/\r\n"]/g, "_").trim().slice(0, 180) || "arquivo";
    const bytes = Buffer.from(await file.arrayBuffer());
    const id = randomUUID();
    const storageKey = "internal-chat/" + context.tenantId + "/" + conversationId.data + "/" + id;
    uploadedKey = storageKey;
    const checksumSha256 = createHash("sha256").update(bytes).digest("hex");
    await uploadR2Object(storageKey, bytes, mimeType);
    const kind = mimeType.startsWith("audio/") ? "audio" as const : "file" as const;
    const result = await createInternalChatAttachment({
      conversationId: conversationId.data, body: caption.data || null, kind,
      file: { id, filename: safeName, mimeType, sizeBytes: file.size, checksumSha256, storageKey },
    });
    return NextResponse.json({ ...result, attachmentId: id }, { status: 201 });
  } catch (error) {
    if (uploadedKey) await deleteR2Object(uploadedKey).catch(() => undefined);
    if (error instanceof R2StorageConfigurationError) return NextResponse.json({ error: "O armazenamento de arquivos está temporariamente indisponível." }, { status: 503 });
    if (error instanceof InternalChatError && error.status === 503) return internalChatErrorResponse(error);
    return internalChatErrorResponse(error);
  }
}