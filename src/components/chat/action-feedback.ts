/**
 * Nível de feedback de cada ação do chat (docs/design-system/FEEDBACK.md §3, plano fase 2).
 * Ação de centenas de vezes por dia fica em silêncio; as de dezenas vibram de leve na confirmação;
 * só as ocasionais tocam som. Falha sempre usa `error`, com a mesma regra para todas.
 */
import type { FeedbackOptions } from "@/lib/feedback/core";
import type { FeedbackKind } from "@/lib/feedback/tokens";

import type { ChatServerActionName } from "./types";

export type ChatActionFeedback = { kind: FeedbackKind; options?: FeedbackOptions } | null;

const SILENT = null;
const CONFIRM: ChatActionFeedback = { kind: "confirm" };
const CONFIRM_WITH_SOUND: ChatActionFeedback = { kind: "confirm", options: { sound: true } };

export const CHAT_ACTION_FEEDBACK: Record<ChatServerActionName, ChatActionFeedback> = {
  // Nível 0: centenas de vezes por dia ou sem efeito para o corretor.
  "lead.addNote": SILENT,
  "notifications.markRead": SILENT,
  "relationship.ack": SILENT,
  "team.addBroker": SILENT,
  // Nível 1, dezenas por dia: vibração curta, sem som.
  "lead.accept": CONFIRM,
  "lead.registerContact": CONFIRM,
  "lead.changeStep": CONFIRM,
  "lead.scheduleReturn": CONFIRM,
  "lead.completeReturn": CONFIRM,
  "lead.cancelReturn": CONFIRM,
  "lead.reopenReturn": CONFIRM,
  "lead.decline": CONFIRM,
  "lead.markLost": CONFIRM,
  // Nível 1, ocasional: vibração e o som de confirmação.
  "duty.pause": CONFIRM_WITH_SOUND,
  "duty.resume": CONFIRM_WITH_SOUND,
};

/** Feedback do resultado: sucesso pelo mapa, sucesso parcial como aviso, falha como erro. */
export function chatActionFeedback(name: string, result: { ok: boolean; warning?: boolean }): ChatActionFeedback {
  if (!result.ok) return { kind: "error" };
  if (result.warning) return { kind: "warning" };
  return CHAT_ACTION_FEEDBACK[name as ChatServerActionName] ?? SILENT;
}
