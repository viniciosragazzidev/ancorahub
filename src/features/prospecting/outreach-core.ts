/**
 * Abordagem da Sasá (11/12/2026): regras puras de horário, limite, horários livres para reunião e textos.
 * Sem banco e sem rede, para testar.
 */

export type SendWindowId = "weekdays_9_18" | "weekdays_10_17" | "mon_sat_9_18";
export type SlotPresetId = "10-12,14-17" | "10-12" | "14-17" | "9-18";
export type Weekday = "1" | "2" | "3" | "4" | "5";

export type OutreachSettings = {
  enabled: boolean;
  wahaNumberId: string;
  window: SendWindowId;
  dailyLimit: number;
  /** Intervalo entre mensagens frias (primeira e lembrete). Ausente nas abordagens ligadas antes de 11/12/2026: vale o padrão. */
  gap?: GapId;
  /** Nome que assina as mensagens. Ausente: DEFAULT_SIGNER. */
  signer?: string;
  /** Voz do ElevenLabs dos áudios para a empresa (11/12/2026). Ausente: a primeira voz feminina em português da conta. */
  voiceId?: string | null;
  voiceName?: string | null;
  /** Horários livres para reunião, por dia útil (1 = segunda). Null = sem reunião no dia. */
  slots: Record<Weekday, SlotPresetId | null>;
  enabledAt: string | null;
  enabledBy: string | null;
};

export type MeetingFacts = {
  at: string;
  mode: "call" | "video";
  contactName: string | null;
  contactRole: string | null;
  summary: string;
  livesHint: string | null;
  bookedAt: string;
};

export const SEND_WINDOWS: Record<SendWindowId, { days: number[]; start: number; end: number; label: string }> = {
  weekdays_9_18: { days: [1, 2, 3, 4, 5], start: 9, end: 18, label: "Dia útil, 9h às 18h" },
  weekdays_10_17: { days: [1, 2, 3, 4, 5], start: 10, end: 17, label: "Dia útil, 10h às 17h" },
  mon_sat_9_18: { days: [1, 2, 3, 4, 5, 6], start: 9, end: 18, label: "Segunda a sábado, 9h às 18h" },
};

export const DAILY_LIMIT_OPTIONS = [10, 20, 30, 40] as const;

/** Intervalo entre mensagens frias, sorteado dentro da faixa para não ter ritmo de robô (evita bloqueio do número). */
export type GapId = "3_6" | "5_10" | "10_20";
export const GAP_OPTIONS: Record<GapId, { label: string; min: number; max: number }> = {
  "3_6": { label: "3 a 6 min", min: 3, max: 6 },
  "5_10": { label: "5 a 10 min", min: 5, max: 10 },
  "10_20": { label: "10 a 20 min", min: 10, max: 20 },
};
export const DEFAULT_GAP: GapId = "5_10";

/** Quanto esperar depois do último envio do número. Sorteio fixo por envio (sai do horário dele), então o mesmo envio dá sempre a mesma espera. */
export function coldGapMs(gap: GapId | undefined, lastSentAt: Date | null) {
  const range = GAP_OPTIONS[gap ?? DEFAULT_GAP] ?? GAP_OPTIONS[DEFAULT_GAP];
  if (!lastSentAt) return range.min * 60_000;
  const seed = Math.abs(Math.sin(lastSentAt.getTime() / 1000) * 10_000) % 1;
  return Math.round((range.min + seed * (range.max - range.min)) * 60_000);
}

export const SLOT_PRESETS: Record<SlotPresetId, { label: string; ranges: Array<[number, number]> }> = {
  "10-12,14-17": { label: "10h às 12h e 14h às 17h", ranges: [[10, 12], [14, 17]] },
  "10-12": { label: "10h às 12h", ranges: [[10, 12]] },
  "14-17": { label: "14h às 17h", ranges: [[14, 17]] },
  "9-18": { label: "9h às 18h", ranges: [[9, 18]] },
};

export const WEEKDAYS: Array<{ id: Weekday; label: string }> = [
  { id: "1", label: "Segunda" },
  { id: "2", label: "Terça" },
  { id: "3", label: "Quarta" },
  { id: "4", label: "Quinta" },
  { id: "5", label: "Sexta" },
];

export function defaultOutreach(wahaNumberId: string): OutreachSettings {
  return {
    enabled: false,
    wahaNumberId,
    window: "weekdays_9_18",
    dailyLimit: 20,
    gap: DEFAULT_GAP,
    signer: DEFAULT_SIGNER,
    slots: { "1": "10-12,14-17", "2": "10-12,14-17", "3": "10-12,14-17", "4": "10-12,14-17", "5": "10-12,14-17" },
    enabledAt: null,
    enabledBy: null,
  };
}

/** São Paulo não tem horário de verão desde 2019: UTC-3 fixo. */
const SP_OFFSET_MS = 3 * 3_600_000;

export function spClock(now: Date) {
  const local = new Date(now.getTime() - SP_OFFSET_MS);
  return {
    day: local.getUTCDay(),
    hour: local.getUTCHours(),
    minute: local.getUTCMinutes(),
    dateKey: local.toISOString().slice(0, 10),
  };
}

function spDate(dateKey: string, hour: number) {
  return new Date(`${dateKey}T${String(hour).padStart(2, "0")}:00:00-03:00`);
}

function addDays(dateKey: string, days: number) {
  const d = new Date(`${dateKey}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function inSendWindow(window: SendWindowId, now: Date) {
  const rule = SEND_WINDOWS[window];
  const clock = spClock(now);
  return rule.days.includes(clock.day) && clock.hour >= rule.start && clock.hour < rule.end;
}

/** Quando a próxima mensagem pode sair: "hoje até 18h" ou "amanhã a partir das 9h". */
export function nextSendText(window: SendWindowId, now: Date) {
  const rule = SEND_WINDOWS[window];
  if (inSendWindow(window, now)) return `Sai hoje até ${rule.end}h`;
  const clock = spClock(now);
  for (let offset = 0; offset < 8; offset += 1) {
    const key = addDays(clock.dateKey, offset);
    const day = new Date(`${key}T12:00:00Z`).getUTCDay();
    if (!rule.days.includes(day)) continue;
    if (offset === 0 && clock.hour >= rule.start) continue;
    const when = offset === 0 ? "hoje" : offset === 1 ? "amanhã" : WEEKDAY_NAME[day];
    return `Sai ${when} a partir das ${rule.start}h`;
  }
  return "Sai no próximo dia útil";
}

const WEEKDAY_NAME = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const WEEKDAY_SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const MONTH_SHORT = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

/**
 * Horários livres para reunião: de hora em hora dentro das faixas do dia, a partir de 3 h depois de agora,
 * nos próximos 10 dias, sem repetir horário já marcado (uma reunião por hora).
 */
export function freeSlots(slots: OutreachSettings["slots"], booked: Date[], now: Date, count = 8) {
  const result: Date[] = [];
  const earliest = now.getTime() + 3 * 3_600_000;
  const taken = new Set(booked.map((d) => Math.floor(d.getTime() / 3_600_000)));
  const today = spClock(now).dateKey;
  for (let offset = 0; offset < 14 && result.length < count; offset += 1) {
    const key = addDays(today, offset);
    const day = String(new Date(`${key}T12:00:00Z`).getUTCDay()) as Weekday;
    const preset = slots[day];
    if (!preset) continue;
    for (const [start, end] of SLOT_PRESETS[preset].ranges) {
      for (let hour = start; hour < end && result.length < count; hour += 1) {
        const at = spDate(key, hour);
        if (at.getTime() < earliest || taken.has(Math.floor(at.getTime() / 3_600_000))) continue;
        result.push(at);
      }
    }
  }
  return result;
}

/** "quinta, 11 dez, 14h" */
export function slotLong(at: Date | string) {
  const d = new Date(new Date(at).getTime() - SP_OFFSET_MS);
  const minutes = d.getUTCMinutes();
  return `${WEEKDAY_NAME[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTH_SHORT[d.getUTCMonth()]}, ${d.getUTCHours()}h${minutes ? String(minutes).padStart(2, "0") : ""}`;
}

/** "Qui 11 dez, 14h" */
export function slotShort(at: Date | string) {
  const d = new Date(new Date(at).getTime() - SP_OFFSET_MS);
  return `${WEEKDAY_SHORT[d.getUTCDay()]} ${d.getUTCDate()} ${MONTH_SHORT[d.getUTCMonth()]}, ${d.getUTCHours()}h`;
}

/** "quinta às 14h" (para a mensagem à empresa) */
export function slotSpoken(at: Date | string) {
  const d = new Date(new Date(at).getTime() - SP_OFFSET_MS);
  return `${WEEKDAY_NAME[d.getUTCDay()]} às ${d.getUTCHours()}h`;
}

/** Nome que assina as mensagens frias (a empresa lê este nome; na tela ela continua sendo a Sasá). */
export const DEFAULT_SIGNER = "Camila";
export const FIRST_VARIANTS = 4;
export const REMINDER_VARIANTS = 2;

/** Variação fixa por empresa: sai do id, então a prévia e o envio mostram o mesmo texto. */
export function variantOf(id: string, count: number) {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return hash % count;
}

export function greetingFor(now = new Date()) {
  const hour = spClock(now).hour;
  return hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite";
}

type MessageOptions = { signer?: string | null; variant?: number; now?: Date };

/** Primeira mensagem: representante da Corretora Âncora Saúde, parágrafos curtos, sem artigo antes do nome da empresa. */
export function firstOutreachMessage(companyName: string, options: MessageOptions = {}) {
  const name = options.signer?.trim() || DEFAULT_SIGNER;
  const hello = greetingFor(options.now);
  const variants = [
    [
      `${hello}, tudo bem? 😊 É ${ofCompany(companyName)}?`,
      `Meu nome é ${name}, sou representante da Corretora Âncora Saúde, aqui no Rio.`,
      "Ajudo pequenas e médias empresas a cuidar da saúde da equipe com plano empresarial, que na maioria dos casos sai bem mais em conta que o individual 💙",
      "Vocês já oferecem plano de saúde para os funcionários?",
      "Se fizer sentido, preparo uma simulação sem compromisso, comparando as principais operadoras, e te apresento em 15 minutos, por ligação ou vídeo.",
      "Se preferir não receber mensagens, é só me avisar, tá bom?",
    ],
    [
      `${hello}! 👋 Falo com alguém ${ofCompany(companyName)}?`,
      `Aqui é ${name}, representante da Corretora Âncora Saúde. Espero que o dia esteja sendo bom por aí!`,
      "Estou ajudando empresas do Rio a oferecer plano de saúde para a equipe com condições de plano empresarial, que costumam ser bem melhores que as do individual.",
      "Hoje vocês já têm algum plano para os colaboradores?",
      "Se quiser, preparo uma cotação sem compromisso e te mostro numa conversa rápida de 15 minutos, por ligação ou vídeo 😊",
      "Se não quiser receber mensagens, me avise que eu não envio mais.",
    ],
    [
      `${hello}, tudo bem? É ${ofCompany(companyName)}? 😊`,
      `Sou ${name}, da Corretora Âncora Saúde. A gente ajuda empresas aqui do Rio a cuidar de quem faz o negócio acontecer, com planos de saúde empresariais das principais operadoras.`,
      "Mesmo com equipe pequena, muitas empresas já conseguem plano empresarial com valor bem abaixo do individual 💙",
      "Faz sentido conversarmos 15 minutos, por ligação ou vídeo, para eu te mostrar uma simulação sem compromisso?",
      "Se preferir não receber mensagens, é só responder por aqui.",
    ],
    [
      `${hello}! 👋 É ${ofCompany(companyName)}?`,
      `Me chamo ${name} e sou representante da Corretora Âncora Saúde.`,
      "Uma pergunta rápida: vocês já oferecem plano de saúde para a equipe? Pergunto porque hoje o plano empresarial costuma sair bem mais barato que o individual, e muita empresa ainda não sabe disso.",
      "Se tiver interesse, faço com calma uma simulação sem compromisso com as principais operadoras e te explico tudo em 15 minutos, por ligação ou vídeo 😊",
      "Caso não queira receber mensagens, é só me avisar.",
    ],
  ];
  return variants[(options.variant ?? 0) % variants.length].join("\n\n");
}

export function reminderMessage(options: MessageOptions = {}) {
  const name = options.signer?.trim() || DEFAULT_SIGNER;
  const hello = greetingFor(options.now);
  const variants = [
    [
      `${hello}, tudo bem? 😊 Aqui é ${name}, da Corretora Âncora Saúde.`,
      "Passando com carinho para retomar minha mensagem sobre o plano de saúde empresarial para a equipe de vocês.",
      "Posso preparar a simulação sem compromisso? São só 15 minutos, por ligação ou vídeo.",
    ],
    [
      `${hello}! 👋 ${name} da Corretora Âncora Saúde de novo.`,
      "Só para não deixar passar: consigo comparar as principais operadoras e montar uma simulação de plano empresarial para vocês, sem compromisso 💙",
      "Qual o melhor dia para uma conversa rápida de 15 minutos?",
    ],
  ];
  return variants[(options.variant ?? 0) % variants.length].join("\n\n");
}

export const OPT_OUT_REPLY = "Combinado, não te mando mais mensagens. Obrigada pela atenção e bom trabalho! 😊";
export const WANTS_PERSON_REPLY = "Claro! Vou pedir para um colega aqui da Âncora falar com você em seguida, tá bom? 😊";

/** "SAIR", "parar", "não quero receber"... sai na hora, sem IA. */
export function isOptOut(body: string) {
  const text = body.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
  return /^(sair|parar|pare|stop|remover|descadastrar|cancelar)\b[.!]*$/.test(text)
    || /(nao|n) (quero|desejo) (mais )?receber/.test(text)
    || /(tira|remov[ea]|exclu[ia]) (meu|o meu|esse|este) (numero|contato)/.test(text);
}

/** Últimos 11 dígitos do telefone, para casar a resposta com a empresa. */
export function phoneTail(phone: string | null | undefined) {
  const digits = String(phone ?? "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-11) : null;
}

/** Destino do WhatsApp: o do site, senão o celular do mapa. Fixo não (11/12/2026: só empresa com celular). */
export function outreachDestination(target: { whatsapp: string | null; phone: string | null }) {
  const phoneDigits = String(target.phone ?? "").replace(/\D/g, "").replace(/^55/, "");
  const raw = target.whatsapp ?? (phoneDigits.length === 11 && phoneDigits[2] === "9" ? target.phone : null);
  const digits = String(raw ?? "").replace(/\D/g, "").replace(/^55/, "");
  if (digits.length !== 10 && digits.length !== 11) return null;
  return `55${digits}`;
}

// ---------- áudio para a empresa (quadros 13 e 14, 11/12/2026) ----------

/** Texto máximo de um áudio: cerca de 35 s na voz da Sasá. */
export const AUDIO_MAX_CHARS = 600;

const FEMININE_START = /^(cl[ií]nicas?|academia|escola|farm[aá]cia|drogaria|loja|padaria|pizzaria|lanchonete|hamburgueria|confeitaria|sorveteria|cervejaria|cantina|pastelaria|churrascaria|petiscaria|galeteria|cafeteria|tabacaria|rotisseria|creperia|esfiharia|doceria|quitanda|mercearia|peixaria|salgaderia|trattoria|osteria|taberna|adega|cozinha|brasserie|boulangerie|choperia|barbearia|[oó]tica|oficina|construtora|incorporadora|imobili[aá]ria|ag[eê]ncia|empresa|distribuidora|transportadora|consultoria|casa|associa[cç][aã]o|cooperativa|papelaria|livraria|lavanderia|gr[aá]fica|f[aá]brica|creche|faculdade)(\s|$)/i;
const LEGAL_SUFFIX = /[\s,.-]+(ltda|me|epp|eireli|s\/a|s\.a)\.?$/i;

/** Nome falado da empresa, sem a forma jurídica (Ltda., ME, EIRELI, S/A) e com o artigo: "da Clínica X", "do Restaurante Y". */
export function ofCompany(companyName: string) {
  let name = companyName.trim();
  while (LEGAL_SUFFIX.test(name)) name = name.replace(LEGAL_SUFFIX, "").trim();
  return `${FEMININE_START.test(name) ? "da" : "do"} ${name}`;
}

/** Roteiro sugerido do áudio, já com o nome da empresa. Quem manda edita o que quiser. */
export function audioScript(companyName: string, signer?: string | null) {
  const who = signer?.trim() || DEFAULT_SIGNER;
  // Escrito para ser falado: frases curtas, "pra" e pausas, para a voz soar como uma pessoa ao telefone.
  return `Oi, tudo bem? Aqui é a ${who}, da Corretora Âncora Saúde! Te mandei uma mensagem agora há pouco, sobre plano de saúde pra equipe ${ofCompany(companyName)}. Hoje o plano empresarial costuma sair bem mais em conta que o individual, sabia? E eu comparo as principais operadoras pra vocês, sem compromisso nenhum. Se fizer sentido, me responde aqui, que eu te explico tudo rapidinho, em uns quinze minutos. Um abraço, até mais!`;
}

/** Segundos estimados de fala (a voz fala cerca de 16 caracteres por segundo). */
export function audioSeconds(chars: number) {
  return Math.max(1, Math.round(chars / 16));
}

export function clockOf(seconds: number) {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** O WhatsApp só toca como mensagem de voz um OGG com Opus: confere a assinatura do arquivo. */
export function isOggOpus(bytes: Uint8Array) {
  if (bytes.length < 64) return false;
  const ascii = (from: number, text: string) => [...text].every((ch, i) => bytes[from + i] === ch.charCodeAt(0));
  if (!ascii(0, "OggS")) return false;
  for (let i = 0; i < Math.min(bytes.length - 8, 200); i += 1) if (ascii(i, "OpusHead")) return true;
  return false;
}

/** Vozes que servem para a Prospecção: femininas, em português primeiro. */
export function prospectingVoices<T extends { gender?: string | null; language: string | null; name: string }>(voices: readonly T[]): T[] {
  const female = voices.filter((v) => (v.gender ?? "").toLowerCase() === "female");
  const pt = female.filter((v) => /^pt|portugu|brazil/i.test(v.language ?? ""));
  // Com voz em português na conta, só elas; sem nenhuma, as femininas (o modelo multilíngue fala português com qualquer uma).
  return [...(pt.length ? pt : female)].sort((x, y) => x.name.localeCompare(y.name, "pt-BR"));
}
