"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { motion, useReducedMotion } from "motion/react";
import { CalendarClock, Clock3, Hourglass, MessageCircle, UserRoundPlus, UsersRound, Zap, type LucideIcon } from "lucide-react";

import { Badge, type BadgeTone } from "@/components/arc/badge/badge";
import { Button } from "@/components/arc/button/button";
import { motionTokens } from "@/components/arc/motion-tokens";
import { useArrivedKeys } from "@/components/lite/motion/arrivals";
import { useInterfaceMotionEnabled } from "@/components/motion/interface-motion-provider";
import { PeopleEmpty, PeopleFilters, PeoplePage, PeopleRow, PeopleSection } from "@/components/light/people-list/people-list";
import SegmentedControl from "@/components/arc/segmented-control/segmented-control";
import { LiteDataTable, type LiteColumn } from "@/components/lite/data/data";
import { formatLeadPhone } from "@/features/leads/format-lead-phone";
import { LightAvailabilityBanner } from "@/features/broker-workspace/components/light-availability-banner";
import { BrokerWalletTabs } from "@/features/broker-workspace/components/broker-wallet-tabs";
import { AcceptLeadButton } from "@/features/broker-workspace/components/accept-lead-button";
import { formatBrokerArrival, groupByArrivalDay, isBrokerArrivalToday } from "@/features/broker-workspace/arrival";
import { LeadActiveFilters, LeadFiltersButton, type LeadFilterGroup } from "@/features/broker-workspace/components/light-leads-filters";
import styles from "./light-leads-list.module.css";
import { ContextualIllustration } from "@/components/illustrations/contextual-illustration";

export type LightLeadItem = {
  id: string;
  name: string;
  phone: string | null;
  status: string;
  qualificationStatus?: string | null;
  productName?: string | null;
  livesCount?: number | null;
  city?: string | null;
  summary?: string | null;
  createdAt: Date | string;
  /** When the lead reached the broker; the queue groups by its day and shows its time. */
  arrivedAt?: Date | string | null;
  updatedAt?: Date | string | null;
  dueAt?: Date | string | null;
  expiresAt?: Date | string | null;
  awaitingResponseAt?: Date | string | null;
  isOverdue?: boolean;
  isOverdueReturn?: boolean;
  isAwaitingResponse?: boolean;
  isAwaitingAcceptance?: boolean;
  /** First-contact SLA overdue or inside its last window (new or already accepted). */
  isSlaAtRisk?: boolean;
  isLost?: boolean;
  lostReason?: string | null;
  /** The plantão that handed the lead out ("PME", "PRESENCIAL TARDE"). */
  dutyName?: string | null;
  /** Lead da lista interna da equipe (importado e distribuído pela supervisão): aba própria. */
  isTeamList?: boolean;
};

type FilterTab = "all" | "new" | "active" | "returns" | "risk" | "team" | "closed" | "lost";

const ACTIVE_STATUSES = ["in_contact", "contacted", "quote_sent", "negotiation", "documentation_pending"];

const isLostLead = (lead: LightLeadItem) => lead.status === "lost" || Boolean(lead.isLost);
const isNewLead = (lead: LightLeadItem) =>
  (Boolean(lead.isAwaitingAcceptance) || lead.status === "distributed" || lead.status === "new") && !isLostLead(lead);
const isWonLead = (lead: LightLeadItem) => lead.status === "converted" && !isLostLead(lead);
const isActiveLead = (lead: LightLeadItem) => !isLostLead(lead) && ACTIVE_STATUSES.includes(lead.status);
const isReturnLead = (lead: LightLeadItem) =>
  !isLostLead(lead) && !isWonLead(lead) && !isNewLead(lead) && (Boolean(lead.isOverdue) || Boolean(lead.dueAt));
const isRiskLead = (lead: LightLeadItem) => !isLostLead(lead) && !isWonLead(lead) && Boolean(lead.isSlaAtRisk);
const needsYouNow = (lead: LightLeadItem) =>
  !isLostLead(lead) && !isWonLead(lead) && (isNewLead(lead) || Boolean(lead.isAwaitingResponse) || Boolean(lead.isOverdue) || Boolean(lead.isSlaAtRisk));

// 16/11: os leads da lista da supervisão ficam numa aba só deles, fora das etapas dos leads do corretor.
const own = (test: (lead: LightLeadItem) => boolean) => (lead: LightLeadItem) => !lead.isTeamList && test(lead);
const TAB_FILTERS: Record<FilterTab, (lead: LightLeadItem) => boolean> = {
  // "Todos" (26/11/2026): a carteira inteira do corretor, inclusive fechados e os da supervisão.
  all: () => true,
  new: own(isNewLead),
  active: own(isActiveLead),
  returns: own(isReturnLead),
  risk: own(isRiskLead),
  team: (lead) => Boolean(lead.isTeamList) && !isWonLead(lead) && !isLostLead(lead),
  // 01/12/2026: Fechados só com vendas; os perdidos ganham a aba própria.
  closed: isWonLead,
  lost: isLostLead,
};

const QUERY_FILTERS: Record<string, FilterTab> = { all: "all", todos: "all", equipe: "team", team: "team", awaiting: "new", new: "new", active: "active", returns: "returns", risk: "risk", closed: "closed", finished: "closed", fechados: "closed", lost: "lost", perdidos: "lost" };

const EMPTY_COPY: Record<FilterTab, { title: string; description: string }> = {
  all: { title: "Nenhum lead ainda", description: "Fique disponível no plantão para receber os próximos leads." },
  new: { title: "Nenhum lead novo", description: "Fique disponível no plantão para receber os próximos leads." },
  active: { title: "Nenhum atendimento em andamento", description: "Aceite um lead novo para começar um atendimento." },
  returns: { title: "Nenhum retorno pendente", description: "Leads sem atualização há mais de 3 dias aparecem aqui." },
  risk: { title: "Nenhum lead com prazo em risco", description: "Leads sem primeiro contato perto do limite aparecem aqui." },
  team: { title: "Nenhum lead da supervisão", description: "Quando sua supervisão distribuir a lista da equipe, os leads aparecem aqui." },
  closed: { title: "Nenhuma venda fechada ainda", description: "Vendas concluídas aparecem aqui." },
  lost: { title: "Nenhum lead perdido", description: "Leads marcados como perdidos aparecem aqui." },
};

/**
 * Cor de cada etapa (01/12/2026, aprovada pelo usuário): a paleta de categorias do Lite marca o tipo da etapa em
 * andamento; venda e perdido usam as cores de status. Uma cor por badge, sempre com o nome da etapa.
 */
type StageHue = "blue" | "teal" | "violet" | "amber" | "orange" | "pink";
type Stage = { label: string; hue?: StageHue; tone?: BadgeTone };

const STAGES: Record<string, Stage> = {
  new: { label: "Novo", hue: "blue" },
  in_contact: { label: "Em atendimento", hue: "teal" },
  contacted: { label: "Entrei em contato", hue: "violet" },
  quote_sent: { label: "Cotação enviada", hue: "amber" },
  negotiation: { label: "Em negociação", hue: "orange" },
  documentation_pending: { label: "Documentação pendente", hue: "pink" },
  under_analysis: { label: "Em análise", hue: "pink" },
  awaiting_reply: { label: "Aguardando retorno" },
  converted: { label: "Venda concluída", tone: "success" },
  lost: { label: "Perdido", tone: "danger" },
};

/** A etapa do lead na carteira: perdido e venda vencem o status; o aceite pendente é "Novo". */
function stageKeyOf(lead: LightLeadItem) {
  if (isLostLead(lead)) return "lost";
  if (isWonLead(lead)) return "converted";
  if (isNewLead(lead)) return "new";
  return lead.status;
}

const stageOf = (lead: LightLeadItem): Stage => STAGES[stageKeyOf(lead)] ?? { label: "Em andamento" };

type LeadState = { tone: BadgeTone; hue?: StageHue; chip: string; context: string };

/** "Aguardando seu aceite · PME": which plantão the lead came from. */
const withDuty = (context: string, lead: LightLeadItem) => (lead.dutyName ? `${context} · ${lead.dutyName}` : context);

function describeLead(lead: LightLeadItem): LeadState {
  const stage = stageOf(lead);
  const colored = { tone: stage.tone ?? "neutral", hue: stage.hue, chip: stage.label };
  if (isLostLead(lead)) return { ...colored, context: lead.lostReason || "Marcado como perdido" };
  if (isWonLead(lead)) return { ...colored, context: "Venda concluída" };
  if (isNewLead(lead)) return { ...colored, context: "Aguardando seu aceite" };
  if (lead.isAwaitingResponse) return { tone: "success", chip: "Respondeu", context: "O cliente respondeu e aguarda você" };
  if (lead.isSlaAtRisk) return { tone: "warning", chip: "Prazo em risco", context: "Primeiro contato pendente" };
  if (lead.isOverdue) return { tone: "warning", chip: "Atrasado", context: "Sem atualização há mais de 3 dias" };
  return { ...colored, context: lead.productName ? `${lead.productName}${lead.city ? ` em ${lead.city}` : ""}` : stage.label };
}

function StageBadge({ lead }: { lead: LightLeadItem }) {
  const state = describeLead(lead);
  return (
    <Badge tone={state.tone} size="sm" className={state.hue ? `${styles.stage} ${styles[state.hue]}` : undefined}>
      {state.chip}
    </Badge>
  );
}

/** Filtros da carteira (01/12/2026): entrada, etapa, plantão e fila (Leads Empresa x Leads Listagens). */
type LeadFilters = { period: string; stage: string; duty: string; queue: string };
const NO_FILTERS: LeadFilters = { period: "", stage: "", duty: "", queue: "" };
const PERIOD_DAYS: Record<string, number> = { today: 0, "7": 6, "30": 29 };
const PERIOD_OPTIONS = [
  { value: "today", label: "Hoje" },
  { value: "7", label: "Últimos 7 dias" },
  { value: "30", label: "Últimos 30 dias" },
];
const QUEUE_OPTIONS = [
  { value: "empresa", label: "Leads Empresa" },
  { value: "listagem", label: "Leads Listagens" },
];
const queueOf = (lead: LightLeadItem) => (lead.isTeamList ? "listagem" : "empresa");

function matchesFilters(lead: LightLeadItem, filters: LeadFilters, now: Date) {
  if (filters.period) {
    const days = arrivalDaysAgo(lead, now);
    if (days === null || days > (PERIOD_DAYS[filters.period] ?? Number.POSITIVE_INFINITY)) return false;
  }
  if (filters.stage && stageKeyOf(lead) !== filters.stage) return false;
  if (filters.duty && lead.dutyName !== filters.duty) return false;
  if (filters.queue && queueOf(lead) !== filters.queue) return false;
  return true;
}

/** O aceite tem o visual próprio (verde, raio, accept-lead-style): aqui não encolhe ao lado da linha. */
const acceptButton = "shrink-0";

export type LeadNowItem = { kind: "acceptance" | "response" | "return"; lead: LightLeadItem };

export function buildLeadNowItems(leads: LightLeadItem[], now = new Date()): LeadNowItem[] {
  const current = leads.filter((lead) => !isLostLead(lead) && !isWonLead(lead));
  const acceptance = current
    .filter((lead) => isNewLead(lead) && (!lead.expiresAt || new Date(lead.expiresAt).getTime() > now.getTime()))
    .sort((a, b) => {
      const left = a.expiresAt ? new Date(a.expiresAt).getTime() : Number.POSITIVE_INFINITY;
      const right = b.expiresAt ? new Date(b.expiresAt).getTime() : Number.POSITIVE_INFINITY;
      return left - right;
    })[0];
  const response = current
    .filter((lead) => isActiveLead(lead) && lead.isAwaitingResponse)
    .sort((a, b) => new Date(b.awaitingResponseAt ?? 0).getTime() - new Date(a.awaitingResponseAt ?? 0).getTime())[0];
  const overdueReturn = current
    .filter((lead) => lead.isOverdueReturn && lead.dueAt && new Date(lead.dueAt).getTime() <= now.getTime())
    .sort((a, b) => new Date(a.dueAt!).getTime() - new Date(b.dueAt!).getTime())[0];
  return [
    ...(acceptance ? [{ kind: "acceptance" as const, lead: acceptance }] : []),
    ...(response ? [{ kind: "response" as const, lead: response }] : []),
    ...(overdueReturn ? [{ kind: "return" as const, lead: overdueReturn }] : []),
  ];
}

function countdown(expiresAt: Date | string, now: number) {
  const seconds = Math.max(0, Math.ceil((new Date(expiresAt).getTime() - now) / 1000));
  if (seconds <= 0) return "Prazo encerrado";
  const minutes = Math.ceil(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return hours ? `Aceite em até ${hours} h ${minutes % 60} min` : `Aceite em até ${minutes} min`;
}

/** Follow-through do cartão que chega depois de a tela abrir: sobe 8px e assenta com a mola `snappy`. */
const arrivalInitial = { opacity: 0, y: motionTokens.distance.md, scale: motionTokens.scale.popIn };
const arrivalTransition = {
  opacity: { duration: motionTokens.duration.fast, ease: motionTokens.ease.enter },
  y: motionTokens.spring.snappy,
  scale: motionTokens.spring.snappy,
  // A lista que abre espaço continua sem balanço.
  layout: { duration: motionTokens.duration.fast, ease: motionTokens.ease.enter },
};

/** Cada passo do Agora com o seu ícone e o seu nome (o tipo nunca depende só da cor). */
const NOW_KIND: Record<LeadNowItem["kind"], { label: string; action: string; icon: LucideIcon }> = {
  acceptance: { label: "Aceite pendente", action: "Aceitar e chamar", icon: UserRoundPlus },
  response: { label: "Cliente respondeu", action: "Responder", icon: MessageCircle },
  return: { label: "Retorno vencido", action: "Ver retorno", icon: CalendarClock },
};

/**
 * Cartão "Agora" de /leads (14/11): o tipo do passo com ícone, o nome do lead em destaque e, embaixo,
 * cada informação com o seu ícone (quando chegou, fila/plantão, prazo do aceite). O aceite usa o botão
 * verde com o raio (accept-lead-style). Só visual: os itens continuam vindo de buildLeadNowItems.
 */
function NowBlock({ items }: { items: LeadNowItem[] }) {
  const reduce = useReducedMotion();
  const motionEnabled = useInterfaceMotionEnabled();
  const newcomers = useArrivedKeys(items.map(({ kind, lead }) => `${kind}-${lead.id}`));
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  if (!items.length) return null;
  return (
    <motion.section className={styles.now} aria-label="Agora" initial={reduce ? false : { opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: motionTokens.duration.standard, ease: motionTokens.ease.enter }}>
      <header className={styles.nowHeader}>
        <span className={styles.nowTitleIcon} aria-hidden="true"><Zap /></span>
        <h2 className={styles.nowTitle}>Agora</h2>
        <span className={styles.nowCount} aria-label={`${items.length} ${items.length === 1 ? "passo" : "passos"}`}>{items.length}</span>
      </header>
      <ul className={styles.nowList}>
        {items.map(({ kind, lead }, index) => {
          const { label, action: actionLabel, icon: KindIcon } = NOW_KIND[kind];
          const arrived = distributedAt(lead);
          const arrivedText = arrived ? formatBrokerArrival(arrived) : null;
          const arriving = motionEnabled && !reduce && newcomers.has(`${kind}-${lead.id}`);
          return (
            <motion.li key={`${kind}-${lead.id}`} className={styles.nowItem} data-kind={kind} layout={!reduce} initial={reduce ? false : arriving ? arrivalInitial : { opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={arriving ? arrivalTransition : { duration: motionTokens.duration.fast, delay: reduce ? 0 : index * motionTokens.stagger.item, ease: motionTokens.ease.enter }}>
              <span className={styles.nowKindIcon} aria-hidden="true"><KindIcon /></span>
              <div className={styles.nowCopy}>
                <span className={styles.nowKind}>{label}</span>
                <strong className={styles.nowName}>{lead.name}</strong>
                {kind === "acceptance" ? (
                  <span className={styles.nowMeta}>
                    {arrivedText ? <span className={styles.nowFact}><Clock3 aria-hidden="true" />Recebido {arrivedText}</span> : null}
                    {lead.dutyName ? <span className={styles.nowFact}><UsersRound aria-hidden="true" />Plantão {lead.dutyName}</span> : null}
                    {lead.expiresAt ? <span className={`${styles.nowFact} ${styles.nowCountdown}`}><Hourglass aria-hidden="true" />{countdown(lead.expiresAt, clock)}</span> : null}
                  </span>
                ) : (
                  <span className={styles.nowMeta}><span className={styles.nowFact}>{kind === "response" ? "O cliente aguarda sua mensagem." : "O prazo combinado para falar com o cliente venceu."}</span></span>
                )}
              </div>
              <div className={styles.nowActionSlot}>
                {kind === "acceptance"
                  ? <AcceptLeadButton leadId={lead.id} className={styles.nowAccept}>{actionLabel}</AcceptLeadButton>
                  : <Link className={styles.nowAction} href={`/leads/${lead.id}${kind === "return" ? "#tarefas" : ""}`}>{actionLabel}</Link>}
              </div>
            </motion.li>
          );
        })}
      </ul>
    </motion.section>
  );
}

const TIME_ZONE = "America/Sao_Paulo";
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
const timeOf = new Intl.DateTimeFormat("pt-BR", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit" });
const dayMonth = new Intl.DateTimeFormat("pt-BR", { timeZone: TIME_ZONE, day: "2-digit", month: "2-digit" });

/**
 * When the lead was handed to the broker (distribution). Never the moment the
 * lead entered the company (createdAt): that stays hidden (Vinicios, 17/10).
 */
function distributedAt(lead: LightLeadItem) {
  if (!lead.arrivedAt) return null;
  const date = lead.arrivedAt instanceof Date ? lead.arrivedAt : new Date(lead.arrivedAt);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Days between the distribution to the broker and today, on the São Paulo calendar (0 = today). */
export function arrivalDaysAgo(lead: LightLeadItem, now = new Date()) {
  const date = distributedAt(lead);
  if (!date) return null;
  const toUtcDay = (value: Date) => { const [y, m, d] = dayKey.format(value).split("-").map(Number); return Date.UTC(y!, m! - 1, d!); };
  return Math.round((toUtcDay(now) - toUtcDay(date)) / 86_400_000);
}

/**
 * When the lead was distributed to the broker, always visible (Vinicios, 17/10:
 * brokers opened a lead from days ago thinking it was today's). "Hoje 14:32",
 * "Ontem 09:10", "Há 3 dias (14/10)".
 */
export function arrivalLabel(lead: LightLeadItem, now = new Date()) {
  const date = distributedAt(lead);
  const days = arrivalDaysAgo(lead, now);
  if (!date || days === null) return null;
  if (days <= 0) return `Hoje ${timeOf.format(date)}`;
  if (days === 1) return `Ontem ${timeOf.format(date)}`;
  return `Há ${days} dias (${dayMonth.format(date)})`;
}

/** A lead in the phone-book list: who it is, where it stands and, when new, the accept button beside it. */
function LeadRow({ lead, index, dataTour }: { lead: LightLeadItem; index: number; dataTour?: string }) {
  const state = describeLead(lead);
  const urgent = needsYouNow(lead);
  const days = arrivalDaysAgo(lead);
  // Distribution to this broker only; when the lead entered the company stays hidden.
  const handedAt = distributedAt(lead);
  return (
    <PeopleRow
      index={index}
      dataTour={dataTour}
      href={leadHref(lead)}
      name={lead.name}
      chip={<StageBadge lead={lead} />}
      preview={withDuty(state.context === state.chip ? lead.summary || lead.city || "Toque para abrir o atendimento" : state.context, lead)}
      faded={days !== null && days > 0 && !lead.isAwaitingResponse && !isNewLead(lead)}
      previewTone={lead.isAwaitingResponse ? "waiting" : lead.isSlaAtRisk || lead.isOverdue ? "alert" : "muted"}
      meta={handedAt ? <time className={styles.arrival} data-old={!isBrokerArrivalToday(handedAt) ? "true" : "false"} dateTime={handedAt.toISOString()} suppressHydrationWarning>{(formatBrokerArrival(handedAt) ?? "").replace(/^./, (first) => first.toLocaleUpperCase("pt-BR"))}</time> : undefined}
      dot={urgent ? (lead.isSlaAtRisk || lead.isOverdue ? "alert" : "waiting") : null}
      dotLabel={urgent ? "Precisa de você agora" : undefined}
      action={isNewLead(lead) ? <AcceptLeadButton leadId={lead.id} className={acceptButton}>Aceitar e chamar no WhatsApp</AcceptLeadButton> : undefined}
    />
  );
}

/** Lista ou tabela. A carteira sempre abre em Lista (01/12/2026); a Tabela vale enquanto a tela estiver aberta. */
type ListView = "list" | "table";

function leadHref(lead: LightLeadItem) {
  return lead.isAwaitingResponse ? `/conversas/broker?leadId=${lead.id}` : `/leads/${lead.id}`;
}

const TABLE_COLUMNS: LiteColumn<LightLeadItem>[] = [
  { id: "name", label: "Nome", primary: true, nowrap: true, render: (lead) => lead.name },
  { id: "phone", label: "Telefone", nowrap: true, render: (lead) => (lead.phone ? <span className={styles.tableNumber}>{formatLeadPhone(lead.phone)}</span> : "Sem telefone") },
  {
    id: "arrival",
    label: "Entrada",
    nowrap: true,
    render: (lead) => {
      const handedAt = distributedAt(lead);
      return handedAt ? <time className={styles.tableNumber} dateTime={handedAt.toISOString()} suppressHydrationWarning>{arrivalLabel(lead) ?? ""}</time> : "Sem data";
    },
  },
  {
    id: "stage",
    label: "Etapa",
    render: (lead) => <StageBadge lead={lead} />,
  },
  { id: "product", label: "Produto", nowrap: true, render: (lead) => lead.productName || "–" },
  { id: "lives", label: "Vidas", numeric: true, render: (lead) => (lead.livesCount ? lead.livesCount : "–") },
  { id: "city", label: "Cidade", nowrap: true, render: (lead) => lead.city || "–" },
  // 01/12/2026: no lugar do plantão, de onde o lead veio (Empresa ou Listagem da supervisão).
  { id: "origin", label: "Origem", nowrap: true, render: (lead) => (lead.isTeamList ? "Listagem" : "Empresa") },
  {
    id: "actions",
    label: "Ação",
    render: (lead) => (isNewLead(lead) ? <AcceptLeadButton leadId={lead.id} className={acceptButton}>Aceitar e chamar no WhatsApp</AcceptLeadButton> : null),
  },
];

export function LightLeadsList({
  leads,
  initialFilter,
  availabilityStatus = "available",
  walletTabs = false,
}: {
  leads: LightLeadItem[];
  initialFilter?: FilterTab;
  availabilityStatus?: "available" | "paused" | "offline";
  /** Minha carteira ligada: a fila vira a aba Em atendimento, ao lado de Clientes. */
  walletTabs?: boolean;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requested = QUERY_FILTERS[searchParams.get("filter") ?? ""];
  // Abre em "Todos" (26/11/2026); ?filter= e o atalho do Início continuam abrindo a aba pedida.
  const [filter, setFilter] = useState<FilterTab>(() => requested ?? initialFilter ?? "all");
  const [view, setView] = useState<ListView>("list");
  const changeView = (next: string) => setView(next === "table" ? "table" : "list");
  const [searchQuery, setSearchQuery] = useState("");
  const [leadFilters, setLeadFilters] = useState<LeadFilters>(NO_FILTERS);
  const filtering = Object.values(leadFilters).some(Boolean);
  const nowItems = useMemo(() => buildLeadNowItems(leads), [leads]);

  // Entrada, etapa, plantão e fila valem para as abas e para as contagens delas.
  const filtered = useMemo(() => {
    if (!filtering) return leads;
    const now = new Date();
    return leads.filter((lead) => matchesFilters(lead, leadFilters, now));
  }, [leads, leadFilters, filtering]);

  const counts = useMemo(
    () => ({
      all: filtered.filter(TAB_FILTERS.all).length,
      new: filtered.filter(TAB_FILTERS.new).length,
      active: filtered.filter(TAB_FILTERS.active).length,
      returns: filtered.filter(TAB_FILTERS.returns).length,
      risk: filtered.filter(TAB_FILTERS.risk).length,
      team: filtered.filter(TAB_FILTERS.team).length,
      closed: filtered.filter(TAB_FILTERS.closed).length,
      lost: filtered.filter(TAB_FILTERS.lost).length,
    }),
    [filtered],
  );

  // Só aparecem as etapas e os plantões que existem na carteira, na ordem do funil.
  const filterGroups = useMemo<LeadFilterGroup[]>(() => {
    const set = (key: keyof LeadFilters) => (value: string) => setLeadFilters((current) => ({ ...current, [key]: value }));
    const stageCounts = new Map<string, number>();
    const dutyCounts = new Map<string, number>();
    for (const lead of leads) {
      const key = stageKeyOf(lead);
      stageCounts.set(key, (stageCounts.get(key) ?? 0) + 1);
      if (lead.dutyName) dutyCounts.set(lead.dutyName, (dutyCounts.get(lead.dutyName) ?? 0) + 1);
    }
    const stageOrder = Object.keys(STAGES);
    const stages = [...stageCounts.keys()].sort((a, b) => (stageOrder.indexOf(a) + 1 || 99) - (stageOrder.indexOf(b) + 1 || 99));
    return [
      { id: "period", label: "Entrada", value: leadFilters.period, options: PERIOD_OPTIONS, onChange: set("period") },
      { id: "stage", label: "Etapa", value: leadFilters.stage, options: stages.map((key) => ({ value: key, label: STAGES[key]?.label ?? "Em andamento", count: stageCounts.get(key) })), onChange: set("stage") },
      { id: "duty", label: "Plantão", value: leadFilters.duty, options: [...dutyCounts.keys()].sort((a, b) => a.localeCompare(b, "pt-BR")).map((name) => ({ value: name, label: name, count: dutyCounts.get(name) })), onChange: set("duty") },
      { id: "queue", label: "Fila", value: leadFilters.queue, options: QUEUE_OPTIONS, onChange: set("queue") },
    ];
  }, [leads, leadFilters]);
  const clearFilters = () => setLeadFilters(NO_FILTERS);

  const visible = useMemo(() => {
    const query = searchQuery.toLowerCase().trim();
    return filtered
      .filter(TAB_FILTERS[filter])
      .filter(
        (lead) =>
          !query ||
          lead.name.toLowerCase().includes(query) ||
          Boolean(lead.phone && lead.phone.includes(query)) ||
          Boolean(lead.productName && lead.productName.toLowerCase().includes(query)),
      );
  }, [filtered, filter, searchQuery]);

  const searching = searchQuery.trim().length > 0;
  // Order of arrival to the broker (newest first), split by day: no priority
  // section on top, the broker reads the list as the leads came (21/10).
  const dayGroups = useMemo(() => groupByArrivalDay(visible, (lead) => lead.arrivedAt, new Date(), (lead) => lead.name), [visible]);

  // "Em risco" only takes room in the bar while there is something at risk (or the broker came from the Inicio card).
  const tabs = (["all", "new", "active", "returns", "risk", "team", "closed", "lost"] as const).filter((value) => (value !== "risk" && value !== "team") || counts[value] > 0 || filter === value);
  const options = tabs.map((value) => ({
    id: value,
    label: { all: "Todos", new: "Novos", active: "Atendendo", returns: "Retornos", risk: "Em risco", team: "Da supervisão", closed: "Fechados", lost: "Perdidos" }[value],
    count: counts[value],
  }));

  return (
    <div className="flex min-h-full flex-col text-foreground">
      <LightAvailabilityBanner initialStatus={availabilityStatus} />

      <PeoplePage wide>
        {walletTabs ? <BrokerWalletTabs value="atendimento" /> : null}
        {filter !== "closed" && filter !== "lost" && !searching && !filtering && view === "list" ? <NowBlock items={nowItems} /> : null}
        <PeopleFilters
          label="Etapas da fila"
          options={options}
          value={filter}
          onChange={setFilter}
          search={searchQuery}
          onSearch={setSearchQuery}
          searchPlaceholder="Buscar por nome, telefone ou produto"
          searchLabel="Buscar lead"
          dataTourSegment="micro-queue-tabs"
          dataTourSearch="micro-queue-search"
          searchAside={<LeadFiltersButton groups={filterGroups} onClear={clearFilters} />}
          below={<LeadActiveFilters groups={filterGroups} />}
          aside={
            <SegmentedControl
            label="Ver leads em"
            options={[{ value: "list", label: "Lista" }, { value: "table", label: "Tabela" }]}
            value={view}
            onValueChange={changeView}
          />
          }
        />

        {visible.length === 0 ? (
          <PeopleEmpty
            illustration={searching ? undefined : <ContextualIllustration name={filter === "returns" ? "calendar" : filter === "active" ? "conversation" : "checklist"} size="lg" />}
            title={searching ? `Não encontramos nenhum lead com "${searchQuery.trim()}"` : filtering ? "Nenhum lead com esses filtros" : EMPTY_COPY[filter].title}
            description={searching ? "Confira o nome ou telefone, ou limpe a busca para ver sua lista." : filtering ? "Tire um filtro ou limpe todos para ver sua lista." : EMPTY_COPY[filter].description}
            action={
              searching ? (
                <Button variant="secondary" onClick={() => setSearchQuery("")}>
                  Limpar busca
                </Button>
              ) : filtering ? (
                <Button variant="secondary" onClick={clearFilters}>Limpar filtros</Button>
              ) : filter === "new" ? (
                <Button variant="secondary" onClick={() => router.push("/plantoes")}>Ver plantões</Button>
              ) : filter === "active" ? (
                <Button variant="secondary" onClick={() => router.push("/minha-fila?filter=new")}>Ver leads novos</Button>
              ) : undefined
            }
          />
        ) : view === "table" ? (
          <LiteDataTable
            caption="Seus leads"
            columns={TABLE_COLUMNS}
            rows={visible}
            rowKey={(lead) => lead.id}
            onRowOpen={(lead) => router.push(leadHref(lead))}
            empty={null}
          />
        ) : (
          <>
            {dayGroups.map((group, groupIndex) => {
              const offset = dayGroups.slice(0, groupIndex).reduce((total, previous) => total + previous.items.length, 0);
              return (
                <PeopleSection key={group.key} id={`dia-${group.key}`} title={group.label} count={group.items.length}>
                  {group.items.map((lead, index) => (
                    <LeadRow key={lead.id} lead={lead} index={offset + index} dataTour={offset + index === 0 ? "micro-queue-lead" : undefined} />
                  ))}
                </PeopleSection>
              );
            })}
          </>
        )}
      </PeoplePage>
    </div>
  );
}
