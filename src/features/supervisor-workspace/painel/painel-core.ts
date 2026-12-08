/**
 * Regras puras do Início do supervisor (artifact "Novo Início do supervisor" v2, aprovado em 08/12/2026).
 * Os alertas viram uma lista só, do mais urgente ao menos; o resto fica em contagens por tipo.
 */

export type PainelAlertKind = "waiting" | "offline" | "first_contact" | "offer" | "stalled" | "duty";
export type PainelAlertSeverity = "urgent" | "attention";
export type PainelAction = { label: string; href: string };

export type PainelAlert = {
  id: string;
  kind: PainelAlertKind;
  severity: PainelAlertSeverity;
  /** Título sem o tempo; quando há `since`, a tela junta o tempo correndo ao vivo. */
  title: string;
  /** Início da espera (ISO): a tela mostra o tempo correndo a partir daqui. */
  since: string | null;
  meta: string;
  quote: string | null;
  actions: PainelAction[];
  /** Minutos de espera, para ordenar dentro da mesma gravidade. */
  ageMinutes: number;
};

export const PAINEL_VISIBLE_ALERTS = 5;
export const STALLED_DAYS = 5;

export const ALERT_KIND_PLURAL: Record<PainelAlertKind, [string, string]> = {
  waiting: ["cliente esperando", "clientes esperando"],
  offline: ["corretor offline com leads", "corretores offline com leads"],
  first_contact: ["sem primeiro contato", "sem primeiro contato"],
  offer: ["oferta sem aceite", "ofertas sem aceite"],
  stalled: ["proposta parada", "propostas paradas"],
  duty: ["plantão sem presença", "plantões sem presença"],
};

/** Ordem: urgentes primeiro; dentro da gravidade, quem espera há mais tempo. */
export function sortAlerts(alerts: readonly PainelAlert[]): PainelAlert[] {
  return [...alerts].sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === "urgent" ? -1 : 1;
    return b.ageMinutes - a.ageMinutes;
  });
}

/** Os que ficam fora dos 5 visíveis, contados por tipo ("3 clientes esperando"). */
export function hiddenAlertChips(alerts: readonly PainelAlert[], extra: { label: string; count: number }[] = []): string[] {
  const counts = new Map<PainelAlertKind, number>();
  for (const alert of alerts.slice(PAINEL_VISIBLE_ALERTS)) counts.set(alert.kind, (counts.get(alert.kind) ?? 0) + 1);
  const chips = [...counts.entries()].map(([kind, count]) => `${count} ${ALERT_KIND_PLURAL[kind][count === 1 ? 0 : 1]}`);
  for (const item of extra) if (item.count > 0) chips.push(`${item.count} ${item.label}`);
  return chips;
}

export function formatMinutes(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  if (total < 60) return `${total} min`;
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  return rest ? `${hours}h${String(rest).padStart(2, "0")}` : `${hours}h`;
}

export const FUNNEL_STEPS = [
  { key: "received", label: "Recebidos", statuses: null },
  { key: "service", label: "Em atendimento", from: 2 },
  { key: "quote", label: "Cotação enviada", from: 3 },
  { key: "negotiation", label: "Negociação", from: 4 },
  { key: "documentation", label: "Documentação", from: 5 },
  { key: "analysis", label: "Em análise", from: 6 },
  { key: "sold", label: "Vendidos", from: 8 },
] as const;

const STATUS_RANK: Record<string, number> = {
  new: 0, distributed: 1, in_contact: 2, contacted: 2, quote_sent: 3, negotiation: 4,
  documentation_pending: 5, under_analysis: 6, awaiting_reply: 6, converted: 8,
};

export type FunnelStep = { key: string; label: string; count: number; /** % que seguiu desde a etapa anterior. */ kept: number | null };
export type FunnelView = { steps: FunnelStep[]; worstIndex: number | null };

/**
 * Funil do mês pelo status atual: cada lead conta em todas as etapas até a dele. Perdidos contam só em "Recebidos"
 * (não se sabe em que etapa pararam). A pior passagem (menor % que seguiu, depois de "Em atendimento") fica marcada.
 */
export function buildFunnel(rows: readonly { status: string; total: number }[]): FunnelView {
  const received = rows.reduce((sum, row) => sum + row.total, 0);
  const steps: FunnelStep[] = FUNNEL_STEPS.map((step, index) => {
    const count = index === 0 ? received : rows.reduce((sum, row) => sum + ((STATUS_RANK[row.status] ?? -1) >= ("from" in step ? step.from : 0) ? row.total : 0), 0);
    return { key: step.key, label: step.label, count, kept: null };
  });
  let worstIndex: number | null = null;
  for (let index = 1; index < steps.length; index += 1) {
    const previous = steps[index - 1]!.count;
    steps[index]!.kept = previous > 0 ? Math.round((steps[index]!.count / previous) * 100) : null;
    if (index >= 2 && previous >= 5 && steps[index]!.kept != null && (worstIndex == null || steps[index]!.kept! < steps[worstIndex]!.kept!)) worstIndex = index;
  }
  return { steps, worstIndex };
}

/** Título do funil que diz a conclusão ("Metade das cotações não vira negociação"). */
export function funnelHeadline(view: FunnelView): string {
  if (view.worstIndex == null) return "Funil do mês";
  const step = view.steps[view.worstIndex]!;
  const previous = view.steps[view.worstIndex - 1]!;
  const lost = 100 - (step.kept ?? 0);
  const from = FROM_NOUN[previous.key] ?? `dos leads em ${previous.label.toLowerCase()}`;
  const to = TO_NOUN[step.key] ?? step.label.toLowerCase();
  if (lost >= 45 && lost <= 55) return `Metade ${from} não vira ${to}`;
  return `${lost}% ${from} não viram ${to}`;
}

const FROM_NOUN: Record<string, string> = {
  service: "dos atendimentos",
  quote: "das cotações",
  negotiation: "das negociações",
  documentation: "das documentações",
  analysis: "das análises",
};
const TO_NOUN: Record<string, string> = {
  quote: "cotação",
  negotiation: "negociação",
  documentation: "documentação",
  analysis: "análise",
  sold: "venda",
};

/** Dias úteis (seg a sex) do mês de `now` em São Paulo: total e quantos já passaram, contando hoje. */
export function businessDaysOfMonth(now: Date): { total: number; elapsed: number } {
  const key = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(now);
  const [year, month, day] = key.split("-").map(Number) as [number, number, number];
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  let total = 0;
  let elapsed = 0;
  for (let d = 1; d <= lastDay; d += 1) {
    const weekday = new Date(Date.UTC(year, month - 1, d)).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    total += 1;
    if (d <= day) elapsed += 1;
  }
  return { total, elapsed: Math.max(1, elapsed) };
}

/** Quanto a equipe fecha no mês mantendo o ritmo de hoje. */
export function projectMonth(current: number, now: Date): { projected: number; remainingDays: number } {
  const { total, elapsed } = businessDaysOfMonth(now);
  return { projected: Math.round((current / elapsed) * total), remainingDays: Math.max(0, total - elapsed) };
}

/** Frase do cabeçalho: quantas coisas precisam do supervisor. */
export function headerSentence(alertCount: number): { strong: string; rest: string } {
  if (alertCount === 0) return { strong: "Nada precisa de você agora.", rest: "A equipe está em dia." };
  if (alertCount === 1) return { strong: "1 coisa precisa de você agora.", rest: "O resto da equipe está em dia." };
  return { strong: `${alertCount} coisas precisam de você agora.`, rest: "Comece pela primeira da lista." };
}

export function greeting(now: Date): string {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", hour12: false }).format(now));
  if (hour < 12) return "Bom dia";
  if (hour < 18) return "Boa tarde";
  return "Boa noite";
}
