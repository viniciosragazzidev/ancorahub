/**
 * Quem quer trabalhar com a Âncora (vaga, ser corretor, parceria, vender os planos) não é cliente:
 * vai para a fila "Aquisição Corretores", sem a IA de qualificação.
 *
 * Começou com a mensagem pronta do anúncio de parceria ("Sou corretor(a) e quero conhecer a parceria
 * da Âncora.", 24/11). Desde 30/11 (caso Adriano: "Eu não sou corretor mas já trabalhei vendendo
 * planos de saúde. Você tem vaga para vendedor externo?") vale para qualquer jeito claro de pedir
 * trabalho ou parceria, em qualquer mensagem. Menção solta a "corretor" ou "comissão" não conta, para
 * não pegar cliente ("meu corretor sumiu", "o corretor me ligou", "vocês dão comissão?"). Pura.
 */

/** Sem acento, minúsculo, pontuação de fim de frase vira " . " (as janelas não atravessam frases). */
function normalize(text: string) {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[.!?;\n]+/g, " . ")
    .replace(/[^a-z0-9.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const ROLE = "(?:corretor|corretora|vendedor|vendedora|consultor|consultora|representante|promotor|promotora)";
const US = "(?:voces|vcs|vc|voce|a ancora|ancora|a empresa|essa empresa|a corretora|essa corretora|a equipe|o time)";

export type BrokerRecruitmentSignal =
  | "be_broker"
  | "work_with_us"
  | "job_opening"
  | "hiring"
  | "resume"
  | "accreditation"
  | "sell_plans"
  | "representative"
  | "partnership"
  | "broker_partnership"
  | "commission_to_sell";

/** Pedido claro: basta um. A ordem só decide o motivo registrado. */
const STRONG: Array<[BrokerRecruitmentSignal, RegExp]> = [
  ["be_broker", new RegExp(`\\b(?:quero|queria|gostaria de|desejo|pretendo|posso|tenho interesse em|interesse em|como faco (?:pra|para)|como (?:pra|para)) (?:ser|virar|me tornar|tornar me|trabalhar como|atuar como) (?:um |uma )?${ROLE}\\b`)],
  ["work_with_us", new RegExp(`\\b(?:trabalhar|atuar|vender|trabalho|emprego) (?:com|para|pra|na|no|junto com|junto a) ${US}\\b`)],
  ["job_opening", new RegExp(`\\bvagas?\\b[^.]{0,50}\\b(?:${ROLE.slice(3, -1)}|emprego|trabalho|comercial|externo|externa|interno|interna|vendas|home office)\\b`)],
  ["job_opening", new RegExp(`\\b(?:${ROLE.slice(3, -1)}|emprego|trabalho)\\b[^.]{0,40}\\b(?:tem|tem alguma|existe|ha|abriu|abriram|abertas?) vagas?\\b`)],
  ["hiring", /\b(?:voces|vcs|a empresa|a ancora|voce) (?:esta|estao|ta|tao) (?:contratando|recrutando|selecionando)\b/],
  ["resume", /\b(?:curriculo|curriculum|meu cv|o cv)\b/],
  ["accreditation", new RegExp(`\\b(?:me credenciar|credenciamento (?:de|para|pra) ${ROLE}|credenciar como ${ROLE}|me cadastrar como ${ROLE}|cadastro (?:de|para|pra) ${ROLE})\\b`)],
  ["sell_plans", /\b(?:quero|queria|gostaria de|posso|como faco (?:pra|para)|como (?:pra|para)|tenho interesse em) (?:vender|revender|comercializar) (?:os |seus |planos|plano|produtos|para voces|pra voces|pra vcs|com voces)/],
  ["representative", /\b(?:ser|quero ser|como) representante\b|\brepresentante (?:comercial|autonomo|autonoma)\b/],
];

/** Sinal que só vale junto de outro contexto de trabalho/corretor. */
const BROKER_SELF = /(?:^|[^a-z])(?<!nao )sou (?:corretor|corretora)\b/;
const PARTNERSHIP = /\bparceri(?:a|as)\b|\bparceiro\b|\bparceira\b/;
const WORK_CONTEXT = new RegExp(`\\b(?:${ROLE.slice(3, -1)}|vender|venda|vendas|comissao|trabalhar|trabalho|credenci|cadastr|representar|plataforma)`);
const COMMISSION = /\bcomiss(?:ao|oes)\b/;
const SELLING_CONTEXT = new RegExp(`\\b(?:vender|vendo|venda|vendas|revender|${ROLE.slice(3, -1)})\\b`);
/** Cliente falando do próprio corretor: não é pedido de trabalho. */
const CUSTOMER_BROKER = /\b(?:meu|minha|o seu|seu|sua|o|um|uma|com o|com um|falar com o|falar com um) (?:corretor|corretora)\b[^.]{0,30}\b(?:sumiu|nao|ja|me|ligou|falou|mandou|disse|ficou|respond|atend|chama|chamar|passar|passa)/;

export function detectBrokerRecruitment(text: string | null | undefined): { match: boolean; signal: BrokerRecruitmentSignal | null } {
  if (!text) return { match: false, signal: null };
  const value = normalize(text);
  if (!value || value.length > 600) return { match: false, signal: null };
  for (const [signal, pattern] of STRONG) if (pattern.test(value)) return { match: true, signal };
  // "Sou corretor(a)" com parceria, trabalho ou venda (a mensagem pronta do anúncio cai aqui).
  if (BROKER_SELF.test(value) && (PARTNERSHIP.test(value) || WORK_CONTEXT.test(value.replace(BROKER_SELF, " ")))) return { match: true, signal: "broker_partnership" };
  if (CUSTOMER_BROKER.test(value)) return { match: false, signal: null };
  // Parceria só com contexto de corretor, venda ou trabalho ("proposta de parceria de vendas").
  if (PARTNERSHIP.test(value) && WORK_CONTEXT.test(value)) return { match: true, signal: "partnership" };
  // Comissão só junto de vender/corretor ("qual a comissão pra vender?"); "vocês dão comissão?" sozinho não.
  if (COMMISSION.test(value) && SELLING_CONTEXT.test(value)) return { match: true, signal: "commission_to_sell" };
  return { match: false, signal: null };
}

export function isBrokerRecruitmentMessage(text: string | null | undefined): boolean {
  return detectBrokerRecruitment(text).match;
}

/** Nome antigo (24/11): a mensagem pronta do anúncio de parceria é um caso da detecção nova. */
export function isBrokerPartnershipMessage(text: string | null | undefined): boolean {
  return isBrokerRecruitmentMessage(text);
}
