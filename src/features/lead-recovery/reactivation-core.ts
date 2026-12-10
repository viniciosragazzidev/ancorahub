import { z } from "zod";
import { isAutoRuleLossReasonExcluded } from "@/features/post-sale-audit/auto-rules";
import { brokerLossCategories, isLossReasonCategory } from "@/features/post-sale-audit/loss-reason-check";

/**
 * Reativação de frios (10/12/2026, plano 2026-12-10-pos-venda-todos-os-leads.md, seção 10). Lead que saiu de todas as
 * cadências recebe, no máximo uma vez por mês e três no total, uma mensagem com um motivo concreto e uma pergunta só.
 * Configurada em Qualificação > Recuperação. Nasce desligada. Puro, sem I/O.
 */

export const REACTIVATION_GROUPS = ["coldQualification", "stalledWithBroker", "lostRecoverable", "postSaleNoReply"] as const;
export type ReactivationGroup = (typeof REACTIVATION_GROUPS)[number];

export const REACTIVATION_GROUP_LABELS: Record<ReactivationGroup, { label: string; hint: string }> = {
  coldQualification: { label: "Frios da qualificação", hint: "Nunca responderam ou pararam no meio, e a cadência de 7 dias já terminou." },
  stalledWithBroker: { label: "Parados com corretor", hint: "Abertos, sem mensagem do cliente nem do corretor há 30 dias ou mais." },
  lostRecoverable: { label: "Perdidos com motivo que tem solução", hint: "Preço, rede, coparticipação, ainda pesquisando ou ninguém ligou. Nunca número errado ou pediu para não contatar." },
  postSaleNoReply: { label: "Pós-venda sem retorno", hint: "Não responderam à confirmação de contato ou de fechamento há 30 dias ou mais." },
};

export type ReactivationSettings = {
  enabled: boolean;
  groups: Record<ReactivationGroup, boolean>;
  /** Dias entre um toque e outro no mesmo lead. */
  intervalDays: number;
  /** Toques no total por lead, sem resposta. */
  maxTouches: number;
  /** Mensagens por dia na empresa. */
  dailyLimit: number;
  /** "Agora não": pausa o lead por esses dias. */
  notNowPauseDays: number;
  /** "Quero ver opções": volta ao mesmo corretor se estiver ativo e o cliente não reclamou dele. */
  sameBroker: boolean;
  /** Grupo de controle fixo por lead (0 a 50%): não recebe, para medir o efeito. */
  controlPct: number;
};

export const REACTIVATION_DEFAULTS: ReactivationSettings = {
  enabled: false,
  groups: { coldQualification: true, stalledWithBroker: true, lostRecoverable: true, postSaleNoReply: true },
  intervalDays: 30,
  maxTouches: 3,
  dailyLimit: 100,
  notNowPauseDays: 90,
  sameBroker: true,
  controlPct: 10,
};

export const REACTIVATION_LIMITS = { intervalDaysMin: 30, intervalDaysMax: 90, maxTouchesMax: 3, dailyLimitMax: 500, controlPctMax: 50 } as const;

export const reactivationSettingsSchema = z.object({
  enabled: z.boolean(),
  groups: z.object({ coldQualification: z.boolean(), stalledWithBroker: z.boolean(), lostRecoverable: z.boolean(), postSaleNoReply: z.boolean() }),
  intervalDays: z.number().int().min(REACTIVATION_LIMITS.intervalDaysMin, "O intervalo mínimo é de 30 dias, para não incomodar o cliente.").max(REACTIVATION_LIMITS.intervalDaysMax, "O intervalo pode ser de até 90 dias."),
  maxTouches: z.number().int().min(1, "Pelo menos 1 toque.").max(REACTIVATION_LIMITS.maxTouchesMax, "No máximo 3 toques por lead."),
  dailyLimit: z.number().int().min(1, "Pelo menos 1 por dia.").max(REACTIVATION_LIMITS.dailyLimitMax, "No máximo 500 por dia."),
  notNowPauseDays: z.number().int().min(30).max(365),
  sameBroker: z.boolean(),
  controlPct: z.number().int().min(0).max(REACTIVATION_LIMITS.controlPctMax, "O grupo de controle pode ser de até 50%."),
});

export function reactivationSettingKey(tenantId: string) {
  return `lead_reactivation.${tenantId}`;
}

export function parseReactivationSettings(raw: string | null | undefined): ReactivationSettings {
  if (!raw) return structuredClone(REACTIVATION_DEFAULTS);
  try {
    const value = JSON.parse(raw) as Partial<ReactivationSettings>;
    const merged = { ...REACTIVATION_DEFAULTS, ...value, groups: { ...REACTIVATION_DEFAULTS.groups, ...(value.groups ?? {}) } };
    const parsed = reactivationSettingsSchema.safeParse(merged);
    return parsed.success ? parsed.data : structuredClone(REACTIVATION_DEFAULTS);
  } catch {
    return structuredClone(REACTIVATION_DEFAULTS);
  }
}

/** Grupo de controle fixo por lead: o mesmo lead fica sempre do mesmo lado. */
export function isReactivationControl(leadId: string, controlPct: number) {
  if (controlPct <= 0) return false;
  // FNV-1a: estável, sem dependência de Node (a tela importa este arquivo).
  let hash = 0x811c9dc5;
  for (const char of `reactivation:${leadId}`) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  const bucket = hash % 100;
  return bucket < controlPct;
}

/** Motivo da perda que um corretor resolve com outra opção (a mensagem diz qual). */
export type ReactivationReason = "price" | "coverage" | "copart" | "still_researching" | "no_contact";

/**
 * Motivo da perda que tem solução com outra opção: categoria gravada (lossCategory) ou texto do motivo.
 * Número errado, pediu para não contatar, já tem plano ou fechou com outra corretora nunca entram.
 */
export function recoverableLossReason(category: string | null | undefined, text: string | null | undefined): ReactivationReason | null {
  if (isAutoRuleLossReasonExcluded([category, text])) return null;
  const plain = (text ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (category === "has_plan" || /(fechou|contratou) com outr|ja tem plano|ja possui plano/.test(plain)) return null;
  if (/coparticip|copart/.test(plain)) return "copart";
  if (/pesquisand|so cotando|comparando|ainda vendo/.test(plain)) return "still_researching";
  const categories = isLossReasonCategory(category) ? [category] : brokerLossCategories([category, text]);
  if (categories.includes("has_plan") || categories.includes("gave_up")) return null;
  if (categories.includes("price")) return "price";
  if (categories.includes("coverage")) return "coverage";
  if (categories.includes("not_attended")) return "no_contact";
  return null;
}

export type ReactivationCandidate = {
  leadId: string;
  group: ReactivationGroup;
  /** Toques de reativação já recebidos (sem resposta). */
  touches: number;
  lastTouchAt: Date | null;
  /** "Agora não" registrado. */
  notNowAt: Date | null;
  optedOut: boolean;
  wrongNumber: boolean;
  /** Conversa de pós-venda ou de reativação aberta agora. */
  openConversation: boolean;
  /** Está na nutrição mensal da recuperação (ela já cuida dele). */
  inNurture: boolean;
  /** Recebeu outra mensagem automática (recuperação, pós-venda) nos últimos 30 dias. */
  recentCadence: boolean;
  /** Respondeu "Já resolvi" a uma reativação: não recebe mais. */
  resolved?: boolean;
};

export type ReactivationExclusion = "group_off" | "opted_out" | "wrong_number" | "control" | "max_touches" | "interval" | "not_now" | "open_conversation" | "in_nurture" | "recent_cadence" | "resolved";

export const REACTIVATION_EXCLUSION_LABELS: Record<ReactivationExclusion, string> = {
  group_off: "grupo desligado",
  opted_out: "pediu para não receber",
  wrong_number: "número errado",
  control: "grupo de controle",
  max_touches: "já recebeu o máximo de toques",
  interval: "recebeu reativação há pouco",
  not_now: "disse \"agora não\" há pouco",
  open_conversation: "conversa em andamento",
  in_nurture: "já está na nutrição mensal",
  recent_cadence: "recebeu outra mensagem automática há menos de 30 dias",
  resolved: "disse que já resolveu",
};

export function decideReactivation(candidate: ReactivationCandidate, settings: ReactivationSettings, now: Date): { ok: true } | { ok: false; reason: ReactivationExclusion } {
  const no = (reason: ReactivationExclusion) => ({ ok: false as const, reason });
  if (!settings.groups[candidate.group]) return no("group_off");
  if (candidate.optedOut) return no("opted_out");
  if (candidate.wrongNumber) return no("wrong_number");
  if (candidate.resolved) return no("resolved");
  if (isReactivationControl(candidate.leadId, settings.controlPct)) return no("control");
  if (candidate.touches >= settings.maxTouches) return no("max_touches");
  const day = 86_400_000;
  if (candidate.notNowAt && now.getTime() - candidate.notNowAt.getTime() < settings.notNowPauseDays * day) return no("not_now");
  if (candidate.lastTouchAt && now.getTime() - candidate.lastTouchAt.getTime() < settings.intervalDays * day) return no("interval");
  if (candidate.openConversation) return no("open_conversation");
  if (candidate.inNurture) return no("in_nurture");
  if (candidate.recentCadence) return no("recent_cadence");
  return { ok: true };
}

export type ReactivationPreview = {
  enabled: boolean;
  byGroup: Record<ReactivationGroup, { candidates: number; eligible: number }>;
  excluded: Array<{ reason: ReactivationExclusion; label: string; count: number }>;
  eligible: number;
  /** Quantos sairiam no próximo dia útil, com o limite diário. */
  wouldSend: number;
};

export function summarizeReactivation(candidates: readonly ReactivationCandidate[], settings: ReactivationSettings, now: Date): ReactivationPreview {
  const byGroup = Object.fromEntries(REACTIVATION_GROUPS.map((group) => [group, { candidates: 0, eligible: 0 }])) as ReactivationPreview["byGroup"];
  const excluded = new Map<ReactivationExclusion, number>();
  let eligible = 0;
  for (const candidate of candidates) {
    byGroup[candidate.group].candidates += 1;
    const decision = decideReactivation(candidate, settings, now);
    if (decision.ok) {
      byGroup[candidate.group].eligible += 1;
      eligible += 1;
    } else {
      excluded.set(decision.reason, (excluded.get(decision.reason) ?? 0) + 1);
    }
  }
  return {
    enabled: settings.enabled,
    byGroup,
    excluded: [...excluded.entries()].map(([reason, count]) => ({ reason, label: REACTIVATION_EXCLUSION_LABELS[reason], count })).sort((a, b) => b.count - a.count),
    eligible,
    wouldSend: Math.min(eligible, settings.dailyLimit),
  };
}

/**
 * Os 4 modelos da reativação (Marketing, Meta oficial). Diretos, um motivo concreto e uma pergunta só, com a saída
 * em toda mensagem. Textos aprovados pelo usuário em 10/12/2026; entram na exceção da DEC-190 (DEC-197).
 */
export const REACTIVATION_TEMPLATES: Record<ReactivationGroup, { name: string; body: string; buttons: string[]; variables: string[] }> = {
  coldQualification: {
    name: "anc_r_frio_v1",
    body: "Oi, {{nome}}! Aqui é da Âncora Saúde. Você pediu uma cotação de plano de saúde e a conversa parou. Ainda quer ver opções?\n\nSe não quiser mais receber, responda SAIR.",
    buttons: ["Quero ver opções", "Agora não"],
    variables: ["primeiro nome"],
  },
  stalledWithBroker: {
    name: "anc_r_parado_v1",
    body: "Oi, {{nome}}! Aqui é da Âncora Saúde. Seu atendimento com {{corretor}} ficou parado. Ainda procura um plano de saúde?\n\nSe não quiser mais receber, responda SAIR.",
    buttons: ["Quero ver opções", "Agora não"],
    variables: ["primeiro nome", "nome do corretor"],
  },
  lostRecoverable: {
    name: "anc_r_perdido_v1",
    body: "Oi, {{nome}}! Aqui é da Âncora Saúde. Da última vez, {{motivo}} pesou na sua decisão. Temos opções que podem resolver isso. Quer ver?\n\nSe não quiser mais receber, responda SAIR.",
    buttons: ["Quero ver opções", "Agora não"],
    variables: ["primeiro nome", "motivo (o valor, a rede de atendimento, a coparticipação...)"],
  },
  postSaleNoReply: {
    name: "anc_r_posvenda_v1",
    body: "Oi, {{nome}}! Aqui é da Âncora Saúde. Você conseguiu o plano de saúde que procurava ou ainda quer ajuda?\n\nSe não quiser mais receber, responda SAIR.",
    buttons: ["Já resolvi", "Quero ajuda", "Agora não"],
    variables: ["primeiro nome"],
  },
};

/** Como o motivo da perda entra no modelo de perdidos ({{2}}). */
export const REACTIVATION_REASON_PHRASES: Record<ReactivationReason, string> = {
  price: "o valor",
  coverage: "a rede de atendimento",
  copart: "a coparticipação",
  still_researching: "a comparação entre planos",
  no_contact: "a demora no nosso retorno",
};

export const REACTIVATION_TEMPLATE_NAMES: readonly string[] = REACTIVATION_GROUPS.map((group) => REACTIVATION_TEMPLATES[group].name);

/** Texto que fica na conversa (o mesmo que a Meta entrega). */
export function renderReactivationText(group: ReactivationGroup, values: { nome: string; corretor?: string | null; motivo?: string | null }) {
  return REACTIVATION_TEMPLATES[group].body
    .replace("{{nome}}", values.nome)
    .replace("{{corretor}}", values.corretor || "seu corretor")
    .replace("{{motivo}}", values.motivo || "o valor");
}

/** Segundo valor do modelo: o corretor (parados) ou o motivo (perdidos). Vai na posição 2 da mensagem. */
export function reactivationSecondValue(group: ReactivationGroup, input: { brokerName: string | null; reason: ReactivationReason | null }) {
  if (group === "stalledWithBroker") return input.brokerName?.trim().split(/\s+/)[0] || "seu corretor";
  if (group === "lostRecoverable") return REACTIVATION_REASON_PHRASES[input.reason ?? "price"];
  return "";
}

export type ReactivationReply = "opt_out" | "not_now" | "resolved" | "wants_help";

/** Lê a resposta do cliente: botões primeiro, depois texto livre. Qualquer outra resposta é tratada como interesse. */
export function classifyReactivationReply(raw: string | null | undefined): ReactivationReply {
  const text = (raw ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  if (/^sair\b|\b(parar|pare|nao (quero|me) (mais )?(receber|mande|mandar|chamar)|descadastr)/.test(text)) return "opt_out";
  if (/\bagora nao\b|\bdepois\b|mais (pra|para) frente|outro momento|sem tempo/.test(text)) return "not_now";
  if (/\bja resolvi\b|\bja (contratei|fechei|tenho)\b|nao preciso|\bresolvido\b/.test(text)) return "resolved";
  return "wants_help";
}

export const REACTIVATION_REPLY_LABELS: Record<ReactivationReply, string> = {
  opt_out: "pediu para sair",
  not_now: "agora não",
  resolved: "já resolveu",
  wants_help: "quer ver opções",
};
