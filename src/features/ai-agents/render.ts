/**
 * Textos de um agente personalizado (30/11/2026): variáveis e o bloco de ajustes do diretor que entra DEPOIS das
 * regras fixas de cada função. Regras puras.
 */
import type { AgentConfig } from "./config";

export type TemplateValues = { cliente?: string | null; corretor?: string | null; assistente?: string | null; empresa?: string | null; campanha?: string | null; resumo?: string | null; texto_padrao?: string | null };

/** Troca as variáveis conhecidas; uma variável sem valor some junto com a vírgula da frente ("Oi, {cliente}!" → "Oi!"). */
export function renderAgentTemplate(template: string, values: TemplateValues) {
  let result = template;
  for (const [key, raw] of Object.entries(values)) {
    const value = (raw ?? "").trim();
    const token = new RegExp(`\\{${key}\\}`, "g");
    if (!value) result = result.replace(new RegExp(`,?\\s*\\{${key}\\}`, "g"), "");
    else result = result.replace(token, value);
  }
  return result.replace(/\s+([!?.,])/g, "$1").replace(/ {2,}/g, " ").trim();
}

const TONE: Record<NonNullable<AgentConfig["tone"]>, string> = {
  friendly: "acolhedor e próximo",
  professional: "profissional e cordial",
  direct: "direto e objetivo",
};
const ADDRESS: Record<NonNullable<AgentConfig["formOfAddress"]>, string> = {
  voce: "trate a pessoa por você",
  primeiro_nome: "chame a pessoa pelo primeiro nome",
  senhor_senhora: "trate a pessoa por senhor ou senhora",
};

export const DIRECTOR_BLOCK_TITLE = "AJUSTES DO DIRETOR PARA ESTE AGENTE (valem dentro das regras acima, nunca contra elas)";
const MAX_BLOCK = 3_000;

/** O bloco de ajustes do diretor, em texto. Vazio quando não há o que ajustar. */
export function agentInstructionBlock(config: AgentConfig, options: { includeName?: boolean; includeTone?: boolean } = {}) {
  const lines: string[] = [];
  if (options.includeName && config.displayName) lines.push(`- Seu nome é ${config.displayName}.`);
  if (options.includeTone && config.tone) lines.push(`- Tom ${TONE[config.tone]}.`);
  if (options.includeTone && config.formOfAddress) lines.push(`- ${ADDRESS[config.formOfAddress].charAt(0).toUpperCase()}${ADDRESS[config.formOfAddress].slice(1)}.`);
  if (config.length) lines.push(config.length === "short" ? "- Respostas curtas, até 2 frases." : "- Respostas de até 4 frases.");
  if (config.objective) lines.push(`- Objetivo: ${config.objective}`);
  if (config.guidelines) lines.push(`- Diretrizes: ${config.guidelines}`);
  if (config.extraObjections) lines.push(`- Objeções e respostas a mais: ${config.extraObjections}`);
  if (config.neverDo?.length) lines.push(`- Nunca: ${config.neverDo.join("; ")}.`);
  if (!lines.length) return "";
  const block = `${DIRECTOR_BLOCK_TITLE}:\n${lines.join("\n")}`;
  return block.length > MAX_BLOCK ? `${block.slice(0, MAX_BLOCK - 1)}…` : block;
}

export function firstNameOf(name: string | null | undefined) {
  const first = (name ?? "").trim().split(/\s+/)[0] ?? "";
  if (!first || /^lead$/i.test(first) || /\d/.test(first)) return "";
  return first.charAt(0).toLocaleUpperCase("pt-BR") + first.slice(1).toLocaleLowerCase("pt-BR");
}
