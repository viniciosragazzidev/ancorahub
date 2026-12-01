/**
 * Qualificar os leads recuperados (1/12/2026): regras puras. A Meta só aceita mensagem livre até 24 h depois da
 * última mensagem do cliente; depois disso, só template aprovado. Uma margem de 15 min evita cair na borda.
 */

export const FREE_TEXT_WINDOW_MS = 24 * 60 * 60_000;
const SAFETY_MARGIN_MS = 15 * 60_000;

/**
 * Mensagem livre (a IA responde a última mensagem do cliente) ou template (janela fechada). Só abre a janela da API
 * a mensagem que chegou com o número conectado ao CRM (`liveSince`, a hora da conexão): o que veio pelo histórico do
 * aplicativo, de quando o número estava fora, a Meta não conta (1/12/2026, todas recusadas com 131047).
 */
export function recoveredFirstTouch(lastIncomingAt: Date | null, now: Date, liveSince: Date | null): "free" | "template" {
  if (!lastIncomingAt || !liveSince || lastIncomingAt.getTime() < liveSince.getTime()) return "template";
  return now.getTime() - lastIncomingAt.getTime() < FREE_TEXT_WINDOW_MS - SAFETY_MARGIN_MS ? "free" : "template";
}

/** Nome provisório de quem entrou sem perfil: "Lead WhatsApp anúncio (1234)". */
const PLACEHOLDER_NAME = /^Lead WhatsApp anúncio \(\d{0,4}\)$/u;

export function isPlaceholderLeadName(name: string | null | undefined) {
  return !name || !name.trim() || PLACEHOLDER_NAME.test(name.trim());
}

/** O nome do perfil do WhatsApp, quando serve para trocar o provisório; null quando não troca. */
export function profileNameToReplace(currentName: string | null | undefined, profileName: string | null | undefined) {
  if (!isPlaceholderLeadName(currentName)) return null;
  const name = profileName?.replace(/\s+/g, " ").trim().slice(0, 160) ?? "";
  return name.length >= 2 && /\p{L}/u.test(name) ? name : null;
}

/** Variável de nome do template: nunca o nome provisório. */
export function templateGreetingName(name: string | null | undefined) {
  return isPlaceholderLeadName(name) ? "Cliente" : name!.trim().split(/\s+/)[0];
}

export type RecoveredQualificationSummary = { free: number; template: number; failed: number; skipped: number };

/** "IA começou com 40 leads: 12 por mensagem livre, 28 por template. 3 ficaram com o corretor." */
export function recoveredQualificationText(summary: RecoveredQualificationSummary) {
  const started = summary.free + summary.template;
  const parts = [`A IA começou com ${started} ${started === 1 ? "lead" : "leads"}: ${summary.free} por mensagem livre, ${summary.template} por template.`];
  if (summary.failed) parts.push(`${summary.failed} não ${summary.failed === 1 ? "aceitou" : "aceitaram"} o envio e ${summary.failed === 1 ? "foi para" : "foram para"} distribuição.`);
  if (summary.skipped) parts.push(`${summary.skipped} já ${summary.skipped === 1 ? "estava" : "estavam"} em atendimento e ${summary.skipped === 1 ? "ficou" : "ficaram"} com o corretor.`);
  return parts.join(" ");
}
