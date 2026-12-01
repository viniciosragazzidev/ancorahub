/**
 * Recuperar contatos de um número da Meta (1/12/2026): quando o número fica sem sinal, quem escreveu nesse
 * tempo não vira lead. Ao reconectar o número do aplicativo (coexistência), a Meta manda o histórico dos chats
 * e o CRM guarda só como histórico. Aqui ficam as regras puras de quem vira lead na recuperação.
 */

/** Um contato do número, resumido a partir das mensagens guardadas. */
export type RecoveryContactRow = {
  phone: string;
  /** Primeira mensagem do chat neste número, de qualquer lado. */
  firstAt: Date;
  /** Primeira mensagem do cliente; null quando só a empresa escreveu. */
  firstIncomingAt: Date | null;
  firstIncomingMessageId: string | null;
  hasLead: boolean;
  hasClient: boolean;
};

/** Teto de uma recuperação: o resto fica para a próxima rodada. */
export const RECOVERY_MAX_CONTACTS = 300;
/** A Meta compartilha até 6 meses de conversas: mais que isso não tem o que recuperar. */
export const RECOVERY_MAX_DAYS = 180;

/**
 * Vira lead quem começou a conversa (o cliente escreveu primeiro) a partir de `since`, ainda não tem lead nem é
 * cliente. Conversa que a empresa começou ou que já existia antes da queda fica de fora.
 */
export function selectRecoveryCandidates(rows: readonly RecoveryContactRow[], since: Date) {
  return rows
    .filter((row) => !row.hasLead && !row.hasClient)
    .filter((row) => row.firstIncomingAt !== null && row.firstIncomingMessageId !== null)
    .filter((row) => row.firstAt.getTime() >= since.getTime())
    .filter((row) => row.firstIncomingAt!.getTime() === row.firstAt.getTime())
    .sort((left, right) => left.firstAt.getTime() - right.firstAt.getTime());
}

/** Valida o início escolhido na tela: não no futuro e no máximo 6 meses atrás. */
export function recoverySinceError(since: Date, now: Date) {
  if (Number.isNaN(since.getTime())) return "Escolha a data e a hora de início.";
  if (since.getTime() > now.getTime()) return "O início não pode ser no futuro.";
  if (now.getTime() - since.getTime() > RECOVERY_MAX_DAYS * 24 * 60 * 60_000) return "A Meta só compartilha até 6 meses de conversas.";
  return null;
}

export type RecoveryResult = { created: number; existing: number; skipped: number; remaining: number };

/** "12 leads criados na FILA TATIANA. 3 já existiam." */
export function recoveryResultText(result: RecoveryResult, queueName: string | null) {
  const fila = queueName ? ` na ${queueName}` : "";
  const parts = [`${result.created} ${result.created === 1 ? "lead criado" : "leads criados"}${fila}.`];
  if (result.existing) parts.push(`${result.existing} já ${result.existing === 1 ? "existia" : "existiam"}.`);
  if (result.skipped) parts.push(`${result.skipped} ${result.skipped === 1 ? "contato ficou" : "contatos ficaram"} de fora (equipe ou recusado).`);
  if (result.remaining) parts.push(`Faltam ${result.remaining}: rode de novo.`);
  return parts.join(" ");
}
