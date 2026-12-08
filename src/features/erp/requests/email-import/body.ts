import "server-only";

import { bodyParts, openGmail } from "./gmail";
import { htmlToText } from "./parse";

/** Teto do texto mostrado na gaveta: e-mail com histórico longo de respostas não trava a tela. */
const MAX_BODY = 12_000;

/**
 * Corpo do e-mail que virou a solicitação (08/12/2026), lido na hora do Gmail da caixa: nada novo guardado no banco.
 * Sem caixa conectada ou mensagem apagada, devolve null e a gaveta mostra só o link.
 */
export async function readEmailBody(row: { mailbox: string; gmailMessageId: string }): Promise<string | null> {
  const client = await openGmail(row.mailbox);
  if (!client) return null;
  const message = await client.getMessage(row.gmailMessageId);
  const { plain, html } = bodyParts(message);
  const text = (plain || htmlToText(html)).replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (!text) return null;
  return text.length > MAX_BODY ? `${text.slice(0, MAX_BODY)}\n…` : text;
}
