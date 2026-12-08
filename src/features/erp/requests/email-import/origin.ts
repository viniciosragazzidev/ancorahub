/** Origem "Por e-mail" mostrada na fila e no detalhe (04/12/2026). Sem banco: serve à tela e ao serviço. */
export type EmailOrigin = {
  /** Abre a mensagem no Gmail da caixa (para quem tem acesso a ela). */
  link: string;
  from: string | null;
  subject: string;
  /** Motivos de "Precisa revisar", um por linha; null quando entrou completa. */
  review: string | null;
  replied: boolean;
  /** Quando o e-mail chegou na caixa (ISO); a fila mostra a data ao lado do selo (08/12/2026). */
  receivedAt?: string | null;
};

type ImportLike = { mailbox: string; gmailMessageId: string; fromEmail: string | null; subject: string; reviewReason: string | null; repliedAt: Date | null; receivedAt?: Date | null };

export function gmailMessageLink(mailbox: string, messageId: string) {
  return `https://mail.google.com/mail/u/${encodeURIComponent(mailbox)}/#all/${encodeURIComponent(messageId)}`;
}

export function emailOriginOf(row: ImportLike | null | undefined): EmailOrigin | null {
  if (!row) return null;
  return { link: gmailMessageLink(row.mailbox, row.gmailMessageId), from: row.fromEmail, subject: row.subject, review: row.reviewReason?.trim() || null, replied: Boolean(row.repliedAt), receivedAt: row.receivedAt ? row.receivedAt.toISOString() : null };
}
