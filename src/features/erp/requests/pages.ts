/**
 * Páginas da proposta que valem a leitura da IA (03/12/2026). Propostas reais têm de 4 a 166 páginas; os dados
 * (contratante, titular, dependentes, plano, valores e vigência) ficam em poucas e o resto é contrato, LGPD,
 * carências e declarações. Mandar só as páginas com dado corta o custo da leitura em até 95%. Função pura, testada.
 */

const DATA_HINTS = [
  /\bcpf\b/i, /\bcnpj\b/i, /nome completo/i, /data de nascimento/i, /\btitular\b/i, /\bdependente/i, /benefici[aá]rio/i,
  /parentesco/i, /raz[aã]o social/i, /estipulante/i, /\bvig[eê]ncia\b/i, /in[ií]cio de vig/i, /\btotal\b/i, /mensal/i,
  /pr[eê]mio/i, /valor (do plano|total|por)/i, /faixa et[aá]ria/i, /\bvidas?\b/i, /proposta n[ºo°]/i, /n[uú]mero da proposta/i,
  /\bplano\b/i, /operadora/i, /acomoda[cç][aã]o/i, /coparticipa/i, /corretor/i, /\bsusep\b/i, /forma de pagamento/i,
  // Quadro "Dados do Produto Contratado" (08/12/2026): o plano vem escrito como produto, sem a palavra "plano".
  /produto contratado/i, /nome t[eé]cnico/i, /nome comercial/i, /n[uú]mero e nome ans/i, /registro (do produto |na )?ans/i, /segmenta[cç][aã]o/i, /abrang[eê]ncia/i,
];
const LEGAL_HINTS = [
  /lei n?[ºo°]?\s*13\.?709/i, /\blgpd\b/i, /consentimento/i, /cl[aá]usula/i, /condi[cç][oõ]es gerais/i, /car[eê]ncia/i,
  /declaro|declaramos|declara/i, /\bressarcimento\b/i, /guia de leitura/i, /\bmanual\b/i, /rol de procedimentos/i,
  /ouvidoria/i, /rescis[aã]o/i, /\breajuste\b/i, /dados pessoais/i, /doen[cç]as? (ou les[oõ]es )?preexistentes/i,
];

function score(text: string) {
  const data = DATA_HINTS.reduce((sum, hint) => sum + (hint.test(text) ? 1 : 0), 0);
  const legal = LEGAL_HINTS.reduce((sum, hint) => sum + (hint.test(text) ? 1 : 0), 0);
  const money = (text.match(/R\$\s?\d/g) ?? []).length;
  const dates = (text.match(/\b\d{2}\/\d{2}\/\d{4}\b/g) ?? []).length;
  return data * 2 + Math.min(money, 12) + Math.min(dates, 8) - legal * 2;
}

/** Escolhe as páginas com dado até o limite de caracteres, na ordem do documento. A primeira entra sempre. */
export function pickProposalPages(pages: readonly string[], budget = 16_000): { text: string; /** Números das páginas enviadas, contando de 1. */ used: number[] } {
  const clean = pages.map((page) => page.replace(/[ \t]+/g, " ").replace(/\n{2,}/g, "\n").trim());
  const ranked = clean
    .map((text, index) => ({ index, text, score: score(text) }))
    .filter((page) => (page.index === 0 ? page.text.length > 0 : page.text.length > 30 && page.score > 2))
    .sort((a, b) => (a.index === 0 ? -1 : b.index === 0 ? 1 : b.score - a.score || a.index - b.index));
  const block = (index: number, text: string) => `[página ${index + 1}]\n${text}`;
  const chosen = new Map<number, string>();
  let size = 0;
  for (const page of ranked) {
    // Rótulo e separador contam no limite.
    const cost = block(page.index, page.text).length + (chosen.size ? 2 : 0);
    if (size + cost <= budget) {
      chosen.set(page.index, page.text);
      size += cost;
    } else if (!chosen.size) {
      const cut = page.text.slice(0, Math.max(0, budget - block(page.index, "").length));
      chosen.set(page.index, cut);
      size += block(page.index, cut).length;
    }
  }
  const used = [...chosen.keys()].sort((a, b) => a - b);
  return { text: used.map((index) => block(index, chosen.get(index)!)).join("\n\n"), used: used.map((index) => index + 1) };
}
