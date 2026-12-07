import "server-only";

import { eq } from "drizzle-orm";

import { auditErp } from "@/features/erp/access";
import { getDatabase, schema } from "@/shared/db";

import { emailImportConfig } from "./config";
import { openGmail, replyMime } from "./gmail";
import { emailOf, replyBody, type ReplyDecision } from "./parse";
import { importForRequest, updateImport } from "./store";

type Decision =
  | { type: "approved"; paymentDueDate: string | null; clientName: string }
  | { type: "refused" | "returned"; reason: string; clientName: string };

/**
 * Responde, na mesma conversa do e-mail que originou a solicitação, a decisão do financeiro ou de quem autoriza
 * (04/12/2026): aprovação com a previsão de pagamento, recusa ou devolução com o motivo. Sem origem por e-mail, sem
 * credencial ou com a resposta desligada, não faz nada. Nunca derruba a decisão: quem chama ignora o erro.
 */
export async function replyToEmailOrigin(input: { tenantId: string; requestId: string; actorId: string; brokerId: string; decision: Decision }) {
  const origin = await importForRequest(input.tenantId, input.requestId);
  if (!origin?.fromEmail) return { sent: false as const, reason: "no_origin" };
  // A mesma aprovação não sai duas vezes (repetir a baixa, reabrir a tela).
  if (input.decision.type === "approved" && origin.replyStatus === "approved") return { sent: false as const, reason: "already_sent" };
  const config = await emailImportConfig();
  if (!config.reply) {
    await updateImport(origin.id, { replyStatus: "off" });
    return { sent: false as const, reason: "reply_off" };
  }
  const client = await openGmail(origin.mailbox);
  if (!client) {
    await updateImport(origin.id, { replyStatus: "no_credentials" });
    return { sent: false as const, reason: "no_credentials" };
  }
  const [broker] = await getDatabase().select({ name: schema.user.name }).from(schema.user).where(eq(schema.user.id, input.brokerId)).limit(1);
  const decision = { ...input.decision, brokerName: broker?.name ?? "" } as ReplyDecision;
  const mailbox = origin.mailbox.toLowerCase();
  const cc = (origin.cc ?? "").split(",").map((item) => item.trim()).filter((item) => item && emailOf(item) !== mailbox).join(", ") || null;
  const raw = replyMime({ from: origin.mailbox, to: origin.fromEmail, cc, subject: origin.subject || "Adiantamento", messageIdHeader: origin.messageIdHeader, references: origin.referencesHeader, body: replyBody(decision) });
  try {
    await client.sendRaw(raw, origin.threadId ?? "");
  } catch (error) {
    await updateImport(origin.id, { replyStatus: "failed", lastError: error instanceof Error ? error.message.slice(0, 500) : "reply_failed" });
    throw error;
  }
  await updateImport(origin.id, { repliedAt: new Date(), replyStatus: input.decision.type });
  await auditErp(getDatabase(), {
    tenantId: input.tenantId,
    actorId: input.actorId,
    action: "erp.request.email_replied",
    entityType: "commission_request",
    entityId: input.requestId,
    metadata: { importId: origin.id, decision: input.decision.type, to: origin.fromEmail, cc },
  }).catch((error) => console.error("[advance-email] auditoria da resposta falhou", error));
  return { sent: true as const };
}
