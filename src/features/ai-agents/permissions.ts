/**
 * Quem mexe nos Agentes da IA (30/11/2026): só o diretor cria, edita, publica, troca e liga ou desliga. Quem abre a
 * área da IA vê. "Ver como" nunca grava. Regras puras.
 */
export function canEditAiAgents(context: { role: string; viewAs?: unknown }) {
  return context.role === "director" && !context.viewAs;
}
