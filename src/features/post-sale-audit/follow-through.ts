import { z } from "zod";
import type { PostSaleNudgeDecision } from "./conversation-rules";

/**
 * Ninguém sem retorno (10/12/2026, plano 2026-12-10, seção 5). Vale para a confirmação de contato (R1) e a de
 * fechamento (C2): um lembrete só, 48 h depois, e, se o cliente não responder, uma tarefa para o corretor confirmar
 * no CRM. Tudo configurável em Equipe > Pós-venda > Automações. Puro, sem I/O.
 */

export type FollowThroughSettings = {
  /** Um lembrete 48 h depois da mensagem sem resposta. */
  reminder: boolean;
  /** Sem resposta depois do lembrete: tarefa para o corretor confirmar no CRM. */
  brokerTask: boolean;
};

export const FOLLOW_THROUGH_DEFAULTS: FollowThroughSettings = { reminder: true, brokerTask: true };

export const followThroughInputSchema = z.object({ reminder: z.boolean(), brokerTask: z.boolean() });

export function followThroughSettingKey(tenantId: string) {
  return `post_sale.follow_through.${tenantId}`;
}

export function parseFollowThroughSettings(raw: string | null | undefined): FollowThroughSettings {
  if (!raw) return { ...FOLLOW_THROUGH_DEFAULTS };
  try {
    const parsed = followThroughInputSchema.partial().parse(JSON.parse(raw));
    return { ...FOLLOW_THROUGH_DEFAULTS, ...parsed };
  } catch {
    return { ...FOLLOW_THROUGH_DEFAULTS };
  }
}

export const FOLLOW_THROUGH_LIMITS = {
  /** Lembrete sai 48 h (corridas) depois da mensagem sem resposta. */
  reminderAfterMs: 48 * 3_600_000,
  /** Depois do lembrete (ou sem lembrete), a conversa fecha como sem resposta nesse tempo. */
  closeAfterMs: 24 * 3_600_000,
  /** Lead aceito há mais disso sem confirmação de contato aparece como falha da régua. */
  watcherAfterHours: 36,
} as const;

/** Conversa que segue estas regras: confirmação de contato ou de fechamento. */
export function isFollowThroughRule(ruleKey: string | null | undefined) {
  return ruleKey === "R1" || ruleKey === "C2";
}

/**
 * Lembrete e fechamento da confirmação de contato e de fechamento. Diferente das outras regras: espera 48 h, manda um
 * lembrete só (no número oficial, só com o modelo de lembrete aprovado) e nunca lembra no meio da conversa da C2.
 * `businessHours`: o lembrete só sai em horário comercial; fechar pode a qualquer hora.
 */
export function decideFollowThroughNudge(input: {
  sentAt: Date | null;
  lastReplyAt: Date | null;
  reminderSentAt: Date | null;
  channelType: string | null;
  closing: boolean;
  reminderEnabled: boolean;
  /** Número oficial: o modelo de lembrete está aprovado nele. */
  reminderTemplateApproved: boolean;
  businessHours: boolean;
  now: Date;
}): PostSaleNudgeDecision {
  const reference = input.lastReplyAt ?? input.sentAt;
  if (!reference) return { action: "none" };
  const now = input.now.getTime();
  if (input.reminderSentAt && input.reminderSentAt >= reference) {
    return now - input.reminderSentAt.getTime() >= FOLLOW_THROUGH_LIMITS.closeAfterMs ? { action: "close_no_reply" } : { action: "none" };
  }
  const waited = now - reference.getTime();
  const canRemind = input.reminderEnabled
    && !(input.closing && input.lastReplyAt)
    && (input.channelType !== "meta" || (input.lastReplyAt ? now - input.lastReplyAt.getTime() < 24 * 3_600_000 : input.reminderTemplateApproved));
  if (!canRemind) return waited >= FOLLOW_THROUGH_LIMITS.reminderAfterMs + FOLLOW_THROUGH_LIMITS.closeAfterMs ? { action: "close_no_reply" } : { action: "none" };
  // No meio da conversa a janela do número oficial é de 24 h: o lembrete da pergunta sai antes de ela fechar.
  const remindAfter = input.lastReplyAt && input.channelType === "meta" ? 20 * 3_600_000 : FOLLOW_THROUGH_LIMITS.reminderAfterMs;
  if (waited < remindAfter) return { action: "none" };
  if (!input.businessHours) return { action: "none" };
  return input.lastReplyAt ? { action: "remind_question" } : { action: "remind_opening" };
}

/** Tarefa do corretor quando o cliente não responde: o que confirmar no CRM, em uma frase. */
export function followThroughTask(input: { ruleKey: string; closing: boolean; leadName: string }) {
  if (input.closing) {
    return {
      title: `Confirme se a venda de ${input.leadName} saiu`,
      description: "O cliente não respondeu à confirmação de fechamento. Registre no lead: venda feita, perdida ou ainda em análise.",
    };
  }
  return {
    title: `Confirme o contato com ${input.leadName}`,
    description: "O cliente não respondeu à confirmação de contato. Registre no lead quando você falou com ele e em que etapa está.",
  };
}

export function followThroughTaskId(surveyId: string) {
  return `post-sale-task:${surveyId}`;
}
