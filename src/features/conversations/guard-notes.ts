/**
 * Notas de sistema na conversa (30/11, caso Rosângela): o que o vigia "Ninguém fica sem resposta" e a pergunta
 * automática sobre o corretor fizeram aparece na linha do tempo, como "Lead atribuído a ...". Vem de audit_logs,
 * sem tabela nova.
 */

export const CONVERSATION_NOTE_ACTIONS = [
  "lead.customer_waiting.stage",
  "lead.customer_waiting.after_hours_reply",
  "post_sale.r0.started",
] as const;

export type ConversationNoteAction = (typeof CONVERSATION_NOTE_ACTIONS)[number];

export function describeConversationNote(input: {
  action: string;
  metadata: Record<string, unknown> | null;
  brokerName: string | null;
}): string | null {
  const metadata = input.metadata ?? {};
  const broker = input.brokerName?.trim() || "o corretor";
  if (input.action === "lead.customer_waiting.stage") {
    switch (metadata.stage) {
      case "acknowledge":
        return `Avisamos ${broker}: cliente esperando resposta`;
      case "second_charge":
        return `Avisamos ${broker}, o supervisor e o gestor`;
      case "director":
        return "Avisamos a direção: cliente esperando resposta";
      case "reassign":
        return metadata.redistribute === true
          ? `Sem resposta de ${broker}: lead voltou para a fila`
          : `Avisamos ${broker}, o gestor e a direção`;
      default:
        return null;
    }
  }
  if (input.action === "lead.customer_waiting.after_hours_reply") {
    return metadata.sent === true ? "Respondemos fora do horário: o corretor fala a partir das 8h" : null;
  }
  if (input.action === "post_sale.r0.started") {
    return metadata.trigger === "inbound" || metadata.trigger === "manual"
      ? "Perguntamos ao cliente se o corretor entrou em contato"
      : "Perguntamos ao cliente como está o atendimento";
  }
  return null;
}
