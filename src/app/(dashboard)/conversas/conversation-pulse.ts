/**
 * Números vivos do /conversas (Conversas vivo, 29/11/2026; artifact https://claude.ai/artifact/CQLuuYmKZkDPPMJ5Vo1scP).
 * Tudo sai do que a tela já carregou: a lista (última mensagem de cada conversa) e a conversa aberta (o histórico dela).
 * Não existe presença on-line de corretor no sistema: "em conversa agora" é quem tem conversa com mensagem recente.
 */

type PulseMessage = { direction: string; sentAt: string; transition?: string | null };

export const RECENT_CONVERSATION_MS = 15 * 60_000;

const isIncoming = (direction: string) => direction === "incoming" || direction === "inbound";
const isOutgoing = (direction: string) => direction === "outgoing" || direction === "outbound";

/** Corretores (nome) com conversa que teve mensagem nos últimos 15 minutos, do mais recente ao mais antigo. */
export function brokersInConversationNow(
  conversations: readonly { corretorNome: string | null; latestMessage: { sentAt: string } | null }[],
  now: number,
): string[] {
  const latestByBroker = new Map<string, number>();
  for (const conversation of conversations) {
    const name = conversation.corretorNome?.trim();
    const sentAt = conversation.latestMessage ? new Date(conversation.latestMessage.sentAt).getTime() : NaN;
    if (!name || !Number.isFinite(sentAt) || now - sentAt > RECENT_CONVERSATION_MS || sentAt - now > 60_000) continue;
    latestByBroker.set(name, Math.max(latestByBroker.get(name) ?? 0, sentAt));
  }
  return [...latestByBroker.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name);
}

/** Desde quando o cliente espera: a última mensagem (sem contar trocas de dono) é dele. */
export function waitingSince(messages: readonly PulseMessage[]): number | null {
  const sorted = messages.filter((message) => !message.transition).map((message) => ({ ...message, at: new Date(message.sentAt).getTime() }))
    .filter((message) => Number.isFinite(message.at)).sort((a, b) => a.at - b.at);
  const last = sorted[sorted.length - 1];
  if (!last || !isIncoming(last.direction)) return null;
  // Várias mensagens seguidas do cliente: a espera começa na primeira delas.
  let index = sorted.length - 1;
  while (index > 0 && isIncoming(sorted[index - 1]!.direction)) index -= 1;
  return sorted[index]!.at;
}

/** Mediana do tempo entre a primeira mensagem do cliente e a resposta seguinte (equipe ou Atendente Virtual). */
export function medianResponseMs(messages: readonly PulseMessage[]): number | null {
  const sorted = messages.filter((message) => !message.transition).map((message) => ({ direction: message.direction, at: new Date(message.sentAt).getTime() }))
    .filter((message) => Number.isFinite(message.at)).sort((a, b) => a.at - b.at);
  const gaps: number[] = [];
  let askedAt: number | null = null;
  for (const message of sorted) {
    if (isIncoming(message.direction)) {
      askedAt ??= message.at;
    } else if (isOutgoing(message.direction) && askedAt !== null) {
      gaps.push(message.at - askedAt);
      askedAt = null;
    }
  }
  if (!gaps.length) return null;
  gaps.sort((a, b) => a - b);
  const middle = Math.floor(gaps.length / 2);
  return gaps.length % 2 ? gaps[middle]! : Math.round((gaps[middle - 1]! + gaps[middle]!) / 2);
}

/** "12" + "min", "3" + "h", "2" + "dias": número e unidade separados para a faixa viva. */
export function splitDuration(ms: number): { value: string; unit: string } {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  if (minutes < 1) return { value: "<1", unit: "min" };
  if (minutes < 60) return { value: String(minutes), unit: "min" };
  const hours = Math.round(minutes / 60);
  if (hours < 24) return { value: String(hours), unit: "h" };
  const days = Math.round(hours / 24);
  return { value: String(days), unit: days === 1 ? "dia" : "dias" };
}
