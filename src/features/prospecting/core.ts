/**
 * Prospecção ativa de empresas para plano PME (10/12/2026). Puro: sem rede nem banco, usado no servidor e
 * na gaveta "Nova prospecção". A nota segue o piloto da fase 1 (scripts/prospeccao/piloto.mjs).
 */

export type CompanySize = "up_to_9" | "5_to_49" | "all";
export type ProspectingFilters = { ramos: string[]; bairros: string[]; size: CompanySize; onlyEligible: boolean };
export type CampaignStatus = "searching" | "ready" | "paused" | "failed" | "closed";
export type TargetStage = "to_approve" | "approved" | "in_conversation" | "interested" | "closed";
export type ClosedReason = "discarded" | "opt_out" | "ineligible" | "already_lead" | "remind_later" | "out_of_profile" | "no_reply" | "not_interested" | "no_mobile";

/** Celular do Rio/Brasil: DDD + 9 + 8 dígitos (com ou sem 55). Fixo não serve para a Sasá escrever. */
export function isMobile(phone: string | null | undefined) {
  const d = String(phone ?? "").replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
  return d.length === 11 && d[2] === "9" && /^[1-9]{2}/.test(d);
}

/**
 * Celular para a Sasá escrever (11/12/2026, "está trazendo empresas só com fixos"): o WhatsApp do site, senão o
 * celular do Google Maps, senão um celular escrito no site. Null: só fixo, a empresa não entra para aprovar.
 */
export function pickMobile(input: { whatsapp: string | null; phone: string | null; siteMobiles?: readonly string[] }) {
  if (input.whatsapp) return input.whatsapp;
  if (isMobile(input.phone)) return input.phone;
  return input.siteMobiles?.find(isMobile) ?? null;
}
export type Band = "abordar" | "revisar" | "descartar";
export type ProspectingTab = "to_approve" | "conversation" | "interested" | "closed";

/** Diretor e gestor (10/12/2026). O financeiro não; o corretor só recebe a empresa interessada como lead. */
export function canProspect(role: string, jobTitle?: string | null) {
  if (role === "director") return true;
  return role === "manager" && jobTitle !== "finance" && jobTitle !== "finance_manager";
}

export const MONTHLY_CREDITS_DEFAULT = 1000;
export const CREDIT_LIMIT_OPTIONS = [100, 200, 400, 800] as const;
/** Firecrawl: busca no mapa custa 10 créditos por página de até 20 lugares; cada site lido, 1. */
export const MAPS_QUERY_COST = 10;
export const SITE_COST = 1;

// ---------- ramos e bairros que a Sasá entende ----------
export const RAMOS: ReadonlyArray<{ label: string; busca: string; words: RegExp }> = [
  { label: "Odontologia", busca: "clínica odontológica", words: /odonto|dentist|dental/ },
  { label: "Fisioterapia", busca: "clínica de fisioterapia", words: /fisio|pilates|reabilita/ },
  { label: "Clínica médica", busca: "clínica médica", words: /clinica medica|clinicas medicas|consultorio medico|medic/ },
  { label: "Psicologia", busca: "clínica de psicologia", words: /psicolog|(?<!fisio)terapia/ },
  { label: "Laboratório", busca: "laboratório de análises clínicas", words: /laborat/ },
  { label: "Estética", busca: "clínica de estética", words: /estetic/ },
  { label: "Veterinária", busca: "clínica veterinária", words: /veterin|pet shop|petshop/ },
  { label: "Contabilidade", busca: "escritório de contabilidade", words: /contab|contador/ },
  { label: "Advocacia", busca: "escritório de advocacia", words: /advoc|advogad|juridic/ },
  { label: "Arquitetura", busca: "escritório de arquitetura", words: /arquitet/ },
  { label: "Engenharia", busca: "empresa de engenharia", words: /engenhar/ },
  { label: "Imobiliária", busca: "imobiliária", words: /imobili|corretora de imove/ },
  { label: "Academia", busca: "academia", words: /academia|crossfit|musculac/ },
  { label: "Restaurante", busca: "restaurante", words: /restaurant|bistro|pizzari|lanchonet/ },
  { label: "Escola", busca: "escola particular", words: /escola|colegio|curso/ },
  { label: "Salão de beleza", busca: "salão de beleza", words: /salao|cabelei|barbear/ },
  { label: "Ótica", busca: "ótica", words: /otica/ },
  { label: "Tecnologia", busca: "empresa de tecnologia", words: /tecnolog|software|startup|\bti\b/ },
];

export const BAIRROS: readonly string[] = [
  "Barra da Tijuca", "Recreio dos Bandeirantes", "Jacarepaguá", "Freguesia", "Taquara", "Botafogo", "Copacabana",
  "Ipanema", "Leblon", "Flamengo", "Laranjeiras", "Humaitá", "Lagoa", "Gávea", "Jardim Botânico", "Centro", "Tijuca",
  "Vila Isabel", "Grajaú", "Méier", "Madureira", "Campo Grande", "Bangu", "Ilha do Governador", "Penha", "Olaria",
  "São Cristóvão", "Catete", "Glória", "Urca", "Leme", "São Conrado", "Itanhangá", "Vargem Grande", "Vargem Pequena",
  "Camorim", "Pechincha", "Anil", "Curicica", "Cachambi", "Engenho de Dentro", "Todos os Santos", "Irajá", "Bonsucesso",
];

const BAIRRO_ALIASES: Record<string, string> = { barra: "Barra da Tijuca", recreio: "Recreio dos Bandeirantes", jpa: "Jacarepaguá" };

export function plain(value: unknown) {
  return String(value ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** "Clínicas odontológicas na Barra e no Recreio, de 5 a 30 funcionários" vira filtros. A pessoa ajusta depois. */
export function parseProspectingPrompt(prompt: string): ProspectingFilters {
  const text = plain(prompt);
  const ramos = RAMOS.filter((ramo) => ramo.words.test(text)).map((ramo) => ramo.label);
  const bairros: string[] = [];
  for (const bairro of BAIRROS) if (text.includes(plain(bairro)) && !bairros.includes(bairro)) bairros.push(bairro);
  for (const [alias, bairro] of Object.entries(BAIRRO_ALIASES)) {
    if (new RegExp(`\\b${alias}\\b`).test(text) && !bairros.includes(bairro)) bairros.push(bairro);
  }
  // "Barra da Tijuca" também contém "Tijuca": só conta Tijuca se aparecer sozinha.
  if (bairros.includes("Tijuca") && !text.replace(/barra da tijuca/g, "").includes("tijuca")) {
    bairros.splice(bairros.indexOf("Tijuca"), 1);
  }
  const numbers = [...text.matchAll(/\d+/g)].map((match) => Number(match[0]));
  const big = numbers.some((n) => n >= 50);
  const small = numbers.length > 0 && numbers.every((n) => n <= 9);
  const size: CompanySize = big ? "all" : small ? "up_to_9" : "5_to_49";
  return { ramos, bairros, size, onlyEligible: true };
}

export function campaignName(filters: ProspectingFilters) {
  const ramos = filters.ramos.length > 2 ? `${filters.ramos.length} ramos` : filters.ramos.join(" e ") || "Empresas";
  const onde = filters.bairros.length > 2 ? `${filters.bairros.length} bairros` : filters.bairros.join(" e ");
  return onde ? `${ramos} em ${onde}` : ramos;
}

export function mapsQueries(filters: ProspectingFilters) {
  const queries: { query: string; ramo: string; bairro: string }[] = [];
  for (const bairro of filters.bairros) {
    for (const label of filters.ramos) {
      const ramo = RAMOS.find((item) => item.label === label);
      const busca = ramo?.busca ?? label.toLowerCase();
      queries.push({ query: `${busca} em ${bairro}, Rio de Janeiro`, ramo: label, bairro });
    }
  }
  return queries;
}

/**
 * Previsão antes de buscar, pelo piloto de 10/12: cada busca no mapa trouxe cerca de 17 lugares novos e
 * 65% deles tinham site para ler. O limite de créditos corta a previsão.
 */
export function estimateCampaign(filters: ProspectingFilters, creditLimit: number) {
  const queries = filters.ramos.length * filters.bairros.length;
  const companies = queries * 17;
  const credits = queries * MAPS_QUERY_COST + Math.round(companies * 0.65) * SITE_COST;
  if (credits <= creditLimit || credits === 0) return { queries, companies, credits };
  const ratio = creditLimit / credits;
  return { queries, companies: Math.round(companies * ratio), credits: creditLimit };
}

// ---------- leitura do site ----------
const digits = (value: unknown) => String(value ?? "").replace(/\D/g, "");

export function isValidCnpj(value: unknown) {
  const d = digits(value);
  if (d.length !== 14 || /^(\d)\1+$/.test(d)) return false;
  const calc = (base: string) => {
    let sum = 0;
    let weight = base.length - 7;
    for (const n of base) {
      sum += Number(n) * weight;
      weight = weight === 2 ? 9 : weight - 1;
    }
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  return calc(d.slice(0, 12)) === Number(d[12]) && calc(d.slice(0, 13)) === Number(d[13]);
}

export function formatCnpjDigits(value: string) {
  const d = digits(value);
  return d.length === 14 ? `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}` : value;
}

export type SiteFacts = { cnpjs: string[]; whatsapp: string[]; emails: string[]; planBenefit: boolean; hiring: boolean; /** Celulares escritos no site (rodapé, contato). */ mobiles?: string[] };

export function readSite(markdown: string): SiteFacts {
  const text = String(markdown ?? "");
  const cnpjs = [...new Set((text.match(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g) ?? []).map(digits).filter(isValidCnpj))];
  const whatsapp = [...new Set([...text.matchAll(/(?:wa\.me\/|api\.whatsapp\.com\/send\/?\?phone=|whatsapp\.com\/send\?phone=)(\+?\d{10,13})/gi)].map((m) => digits(m[1])))];
  const emails = [...new Set((text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? [])
    .map((e) => e.toLowerCase())
    .filter((e) => !/\.(png|jpe?g|webp|gif|svg)$/.test(e) && !/sentry|wixpress|example|seudominio/.test(e)))];
  // "Aceitamos convênios" numa clínica fala dos pacientes, não da equipe: não conta.
  const planBenefit = /(benef[ií]cios?[^.\n]{0,80}(plano de sa[uú]de|assist[eê]ncia m[eé]dica))|((plano de sa[uú]de|assist[eê]ncia m[eé]dica)[^.\n]{0,40}(para (a )?equipe|colaboradores|funcion[aá]rios))/i.test(text);
  const hiring = /trabalhe conosco|vagas? abertas?|estamos contratando|envie seu curr[ií]culo|venha fazer parte/i.test(text);
  const mobiles = [...new Set([...text.matchAll(/(?:\+?55[\s.-]*)?\(?\b([1-9]{2})\)?[\s.-]*(9[\s.]?\d{4})[\s.-]?(\d{4})\b/g)].map((m) => `55${m[1]}${digits(m[2])}${m[3]}`))].filter(isMobile).slice(0, 5);
  return { cnpjs, whatsapp, emails, planBenefit, hiring, mobiles };
}

export const GENERIC_SITES = /(blogspot|wixsite|facebook|instagram|linktr\.ee|doctoralia|google|wa\.me|whatsapp|bit\.ly|negocio\.site|ueniweb|webnode)/i;

const EMPTY_WORDS = new Set(["de", "da", "do", "das", "dos", "ltda", "eireli", "clinica", "escritorio", "centro", "instituto", "barra", "tijuca", "recreio", "rio", "janeiro",
  "advogados", "advocacia", "associados", "contabilidade", "contabil", "assessoria", "consultoria", "servicos", "saude",
  "medica", "medico", "medicos", "odontologia", "odontologica", "odonto", "fisioterapia", "fisio", "arquitetura",
  "clinicas", "consultorio", "sociedade", "grupo", "unidade", "freguesia", "jacarepagua", "bandeirantes", "empresa",
  "restaurante", "restaurantes", "bar", "lanchonete", "bistro", "pizzaria", "cafe", "comercio", "alimentos"]);
const tokens = (value: unknown) => new Set(plain(value).replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((t) => t.length > 2 && !EMPTY_WORDS.has(t)));

/** CEP (8 dígitos) de um endereço do mapa, ou null. */
export function cepOf(address: unknown) {
  const match = String(address ?? "").match(/\b(\d{5})-?(\d{3})\b/);
  return match ? match[1] + match[2] : null;
}

/** Quanto dois nomes de empresa se parecem, de 0 a 1, sem as palavras do ramo. */
export function nameSimilarity(a: unknown, b: unknown) {
  const ta = tokens(a);
  const tb = tokens(b);
  if (!ta.size || !tb.size) return 0;
  let common = 0;
  for (const t of ta) if (tb.has(t)) common += 1;
  return common / Math.min(ta.size, tb.size);
}

// ---------- ficha da Receita e nota ----------
export type CompanyFacts = {
  legalName: string | null;
  tradeName: string | null;
  city: string | null;
  size: string | null;
  mei: boolean;
  openedAt: string | null;
  situation: string | null;
  partners: number;
  decisionMaker: { name: string; role: string | null } | null;
};

export function companyFromBrasilApi(raw: Record<string, unknown>): CompanyFacts {
  const qsa = Array.isArray(raw.qsa) ? (raw.qsa as Record<string, unknown>[]) : [];
  const admin = qsa.find((s) => /administrador/i.test(String(s.qualificacao_socio ?? ""))) ?? qsa[0];
  const str = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);
  return {
    legalName: str(raw.razao_social),
    tradeName: str(raw.nome_fantasia),
    city: str(raw.municipio),
    size: str(raw.porte) ?? str(raw.descricao_porte),
    mei: raw.opcao_pelo_mei === true,
    openedAt: str(raw.data_inicio_atividade),
    situation: str(raw.descricao_situacao_cadastral),
    partners: qsa.length,
    decisionMaker: admin ? { name: String(admin.nome_socio ?? ""), role: str(admin.qualificacao_socio) } : null,
  };
}

export type Lives = { holdersMin: number; holdersMax: number; livesMin: number; livesMax: number };

/**
 * Faixa de vidas. A Receita não dá número de funcionários: o porte dá a faixa (ME até 9, EPP de 10 a 49,
 * demais 50 ou mais), os sócios são vidas certas e cada titular leva 0,6 dependente na média de PME.
 */
export function estimateLives(company: CompanyFacts | null): Lives | null {
  if (!company) return null;
  const partners = Math.max(1, company.partners || 1);
  const size = plain(company.size);
  let [min, max] = company.mei ? [1, 2] : size.includes("micro") || size === "me" ? [2, 9] : size.includes("pequeno") || size === "epp" ? [10, 49] : size.includes("demais") ? [50, 199] : [partners, partners + 5];
  min = Math.max(min, partners);
  max = Math.max(max, partners);
  return { holdersMin: min, holdersMax: max, livesMin: Math.round(min * 1.6), livesMax: Math.round(max * 1.6) };
}

export type Eligibility = "eligible" | "mei" | "young" | "inactive" | "unknown";

export function eligibilityOf(company: CompanyFacts | null, now = new Date()): Eligibility {
  if (!company) return "unknown";
  if (!/ativa/i.test(company.situation ?? "")) return "inactive";
  const months = company.openedAt ? (now.getTime() - new Date(company.openedAt).getTime()) / 2_629_800_000 : 0;
  if (months < 6) return "young";
  if (company.mei) return "mei";
  return "eligible";
}

export type ScoreInput = { phone: string | null; reviewCount: number | null; site: SiteFacts | null; company: CompanyFacts | null };

export function scoreTarget(input: ScoreInput, now = new Date()) {
  const { company, site } = input;
  const reasons: string[] = [];
  let score = 0;
  const add = (points: number, reason: string) => {
    score += points;
    reasons.push(reason);
  };
  const eligibility = eligibilityOf(company, now);
  if (eligibility === "eligible") add(20, "pode contratar plano PME");
  else if (eligibility === "mei") add(10, "MEI, aceito por algumas operadoras");
  else if (eligibility === "young") add(5, "CNPJ com menos de 6 meses");

  const lives = estimateLives(company);
  if (lives && lives.holdersMin >= 10 && lives.holdersMax <= 49) add(25, "de 10 a 49 pessoas");
  else if (lives && lives.holdersMin >= 50) add(5, "empresa grande, a decisão costuma ficar na matriz");
  else if (lives && lives.holdersMin >= 2) add(15, `${lives.holdersMin} sócios ou mais`);
  else if (lives) add(8, "até 9 pessoas");

  if (company?.decisionMaker) add(10, "sócio que decide identificado");
  const whatsapp = site?.whatsapp.length ? site.whatsapp[0] : null;
  if (whatsapp) add(15, "WhatsApp no site");
  else if (/^\+?55\d{2}9\d{8}$/.test(input.phone ?? "")) add(10, "telefone é celular");
  else if (input.phone) add(5, "telefone confirmado");
  add(10, "bairro com boa rede das operadoras");
  if (site?.hiring) add(10, "está contratando");
  if (site?.planBenefit) add(5, "já oferece plano, chance de troca");
  if ((input.reviewCount ?? 0) >= 100) add(5, "muito movimento, mais de 100 avaliações");

  const outsideRio = Boolean(company?.city && plain(company.city) !== "rio de janeiro");
  const big = Boolean(lives && lives.holdersMin >= 50);
  const capped = !company || outsideRio || big;
  const byScore: Band = score >= 70 ? "abordar" : score >= 40 ? "revisar" : "descartar";
  const band: Band = byScore === "abordar" && capped ? "revisar" : byScore;
  return { score, band, reasons, lives, eligibility, outsideRio };
}

// ---------- textos da tela ----------
export const ELIGIBILITY_LABEL: Record<Eligibility, string> = {
  eligible: "Pode contratar",
  mei: "MEI, regras da operadora",
  young: "CNPJ com menos de 6 meses",
  inactive: "CNPJ não está ativo",
  unknown: "Sem CNPJ confirmado",
};

export const STATUS_LABEL: Record<CampaignStatus, string> = {
  searching: "Buscando",
  ready: "Pronta",
  paused: "Pausada por você",
  failed: "Falhou ao buscar",
  closed: "Encerrada",
};

export const SIZE_LABEL: Record<CompanySize, string> = { up_to_9: "Até 9", "5_to_49": "5 a 49", all: "Todas" };

export function tabOfStage(stage: TargetStage): ProspectingTab {
  if (stage === "to_approve") return "to_approve";
  if (stage === "approved" || stage === "in_conversation") return "conversation";
  if (stage === "interested") return "interested";
  return "closed";
}

export function livesText(lives: Lives | null) {
  if (!lives) return "Sem dado";
  return lives.holdersMin === lives.holdersMax ? `${lives.holdersMin}` : `${lives.holdersMin} a ${lives.holdersMax}`;
}

/** Mês de São Paulo ("2026-12"), para somar os créditos do mês. */
export function monthKey(date: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit" }).format(date).slice(0, 7);
}

export function formatBrPhone(value: string | null) {
  const d = digits(value).replace(/^55(?=\d{10,11}$)/, "");
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return value ?? "";
}

