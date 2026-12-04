"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { Skeleton } from "@/components/arc/skeleton/skeleton";
import { LiteSelect } from "@/components/lite/controls";
import { LitePagination, useLitePages } from "@/components/lite/data/pagination";
import { LiteSidePanel } from "@/components/lite/data/side-panel";
import { formatLiteDate } from "@/components/lite/format/date";
import { LiteSkeletonToContent } from "@/components/lite/motion";
import litePage from "@/components/lite/page/lite-page.module.css";
import { LEAD_STATUS_LABELS } from "@/features/leads/lead-status-constants";
import type { ClosingOutcomesSummary } from "@/features/leads/closing-outcome-core";
import type { NegotiationLevel } from "./negotiation-model";
import { getNegotiationTimelineAction } from "./actions";
import { LEVEL_LABELS, NegotiationStatsView } from "./negotiations-data-views";
import type { NegotiationLead, NegotiationTimelineEvent, NegotiationsDashboardData } from "./queries";
import { NegotiationWaitingPanel } from "./negotiation-waiting-panel";
import { NegotiationLeadAi, NegotiationLeadSituation, NegotiationLeadTrail } from "./negotiation-lead-signals";
import { NegotiationClosingOutcomes } from "./negotiation-closing-outcomes";
import { NegotiationClosingHistory } from "./negotiation-closing-history";
import type { NegotiationSnapshotHistoryRow } from "./negotiation-snapshot-model";
import { NegotiationsFrame } from "./negotiations-frame";
import styles from "./negotiations.module.css";
import s from "./closing-report.module.css";

type Filter = "all" | NegotiationLevel | "customers_waiting" | "no_reply";
type PageTab = "negotiations" | "statistics";
/** "team": supervisor e gestor do app Light leem a conversa da equipe; "inbox": a conversa abre na caixa de Conversas. */
export type NegotiationConversationMode = "team" | "inbox";

/** Ordem da tabela: quem está mais perto de fechar vem primeiro. */
const GROUP_ORDER: NegotiationLevel[] = ["closing", "advanced", "in_conversation", "cooling", "no_crm_conversation"];
/** Rótulos curtos dos filtros (artifact "Negociações redesenhada"). */
const CHIP_LABELS: Record<NegotiationLevel, string> = {
  closing: "Fechando",
  advanced: "Avançado",
  in_conversation: "Em conversa",
  cooling: "Esfriando",
  no_crm_conversation: "Sem conversa no CRM",
};

export function negotiationConversationHref(leadId: string, mode: NegotiationConversationMode) {
  return mode === "team" ? `/mensagens/${leadId}` : `/conversas?leadId=${encodeURIComponent(leadId)}`;
}

function statusLabel(status: string) {
  return LEAD_STATUS_LABELS[status] ?? status;
}

function relativeTime(value: string | null, now: Date) {
  if (!value) return "sem troca";
  const minutes = Math.max(0, Math.round((now.getTime() - new Date(value).getTime()) / 60_000));
  if (minutes < 60) return minutes <= 1 ? "agora" : `há ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `há ${hours} h`;
  const days = Math.round(hours / 24);
  return days === 1 ? "ontem" : `há ${days} dias`;
}

function leadSubline(lead: NegotiationLead) {
  const days = lead.daysAtStage;
  return days === null ? lead.branchName ?? "Sem unidade" : `${days} ${days === 1 ? "dia" : "dias"} na etapa`;
}

export function NegotiationsDashboard({ data, activeTab, generatedAt, conversationMode = "inbox", closingOutcomes = null, closingHistory = null }: { data: NegotiationsDashboardData; activeTab: PageTab; generatedAt: Date; conversationMode?: NegotiationConversationMode; /** Só para o diretor (09/11). */ closingOutcomes?: ClosingOutcomesSummary | null; /** Fotos diárias do Fechamento, só para o diretor (09/11). */ closingHistory?: readonly NegotiationSnapshotHistoryRow[] | null }) {
  const router = useRouter();
  const [activeFilter, setActiveFilter] = useState<Filter>("all");
  const [brokerFilter, setBrokerFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [selectedLead, setSelectedLead] = useState<NegotiationLead | null>(null);
  const [timeline, setTimeline] = useState<NegotiationTimelineEvent[]>([]);
  const [timelineLoading, setTimelineLoading] = useState(false);
  const [timelineError, setTimelineError] = useState<string | null>(null);
  const timelineRequest = useRef(0);

  async function loadTimeline(leadId: string) {
    const requestId = ++timelineRequest.current;
    setTimelineLoading(true);
    setTimeline([]);
    setTimelineError(null);
    try {
      const result = await getNegotiationTimelineAction(leadId);
      if (requestId !== timelineRequest.current) return;
      if (result.success) setTimeline(result.events);
      else setTimelineError(result.error);
    } catch {
      if (requestId === timelineRequest.current) setTimelineError("Não foi possível carregar a linha do tempo.");
    } finally {
      if (requestId === timelineRequest.current) setTimelineLoading(false);
    }
  }

  function openLead(lead: NegotiationLead) {
    setSelectedLead(lead);
    void loadTimeline(lead.id);
  }

  function closeLead() {
    timelineRequest.current += 1;
    setSelectedLead(null);
    setTimelineLoading(false);
  }

  const filteredLeads = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("pt-BR");
    return data.leads
      .filter((lead) => {
        if (activeFilter === "customers_waiting" && !lead.customerWaiting) return false;
        if (activeFilter === "no_reply" && !lead.waiting) return false;
        if (activeFilter !== "all" && activeFilter !== "customers_waiting" && activeFilter !== "no_reply" && lead.level !== activeFilter) return false;
        if (brokerFilter !== "all" && lead.brokerId !== brokerFilter) return false;
        if (needle && ![lead.name, lead.brokerName, lead.branchName, lead.ai.summary, directorReading(lead.ai)].some((value) => value?.toLocaleLowerCase("pt-BR").includes(needle))) return false;
        return true;
      })
      .sort((left, right) => GROUP_ORDER.indexOf(left.level) - GROUP_ORDER.indexOf(right.level));
  }, [activeFilter, brokerFilter, data.leads, query]);

  const { pageRows, pagination, reset } = useLitePages(filteredLeads, 20);
  const pageFilterKey = `${activeFilter}\u0000${brokerFilter}\u0000${query}`;
  const previousPageFilter = useRef(pageFilterKey);
  useEffect(() => {
    if (previousPageFilter.current === pageFilterKey) return;
    previousPageFilter.current = pageFilterKey;
    reset();
  }, [pageFilterKey, reset]);

  const brokerOptions = useMemo(() => [{ value: "all", label: "Todos os corretores" }, ...data.brokers.map((broker) => ({ value: broker.id, label: broker.name }))], [data.brokers]);
  const chips = useMemo(() => {
    const items: Array<{ value: Filter; label: string; count: number }> = [{ value: "all", label: "Todos", count: data.leads.length }];
    for (const level of GROUP_ORDER) if (data.counts[level] || level !== "no_crm_conversation") items.push({ value: level, label: CHIP_LABELS[level], count: data.counts[level] });
    items.push({ value: "customers_waiting", label: "Cliente esperando", count: data.counts.customers_waiting });
    if (data.customerWaitingGuard) items.push({ value: "no_reply", label: "Sem retorno do corretor", count: data.customerWaitingGuard.rows.length });
    return items;
  }, [data.counts, data.customerWaitingGuard, data.leads]);
  const leadHref = selectedLead ? `/leads/${selectedLead.id}` : "/leads";
  const conversationHref = selectedLead ? negotiationConversationHref(selectedLead.id, conversationMode) : "/conversas";

  return (
    <NegotiationsFrame activeTab={activeTab} generatedAt={generatedAt} role={data.scope.role} branches={data.scope.branches} branchId={data.scope.branchId}>
      <div aria-label="Negociações da equipe">
        {data.scope.scopeMessage ? (
          <section className={litePage.empty} role="status">
            <h2 className={litePage.emptyTitle}>Escopo indisponível</h2>
            <p className={litePage.emptyText}>{data.scope.scopeMessage}</p>
          </section>
        ) : activeTab === "statistics" ? (
          <div className={styles.root} style={{ marginTop: 20 }}>
            {closingOutcomes ? <NegotiationClosingOutcomes summary={closingOutcomes} /> : null}
            {closingHistory?.length ? <NegotiationClosingHistory history={closingHistory} leads={data.leads} generatedAt={generatedAt} branchId={data.scope.branchId} /> : null}
            <NegotiationStatsView brokerStats={data.brokerStats} dailyStats={data.dailyStats} aiHealth={data.aiHealth} counts={data.counts} />
          </div>
        ) : (
          <>
            <div className={`${s.bar} ${s.barTop}`}>
              <div className={s.chips} role="group" aria-label="Nível">
                {chips.map((chip) => (
                  <button key={chip.value} type="button" className={s.chip} aria-pressed={activeFilter === chip.value} onClick={() => setActiveFilter(chip.value)}>{chip.label} {chip.count}</button>
                ))}
              </div>
              <div className={s.tools}>
                <input className={s.search} type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar atendimento" aria-label="Buscar nas negociações" />
                <div className={s.toolSelect}><LiteSelect label="Corretor" hideLabel value={brokerFilter} options={brokerOptions} onChange={setBrokerFilter} /></div>
              </div>
            </div>
            {activeFilter === "no_reply" && data.customerWaitingGuard ? (
              <div style={{ marginTop: 20 }}>
                <NegotiationWaitingPanel rows={data.customerWaitingGuard.rows} onOpen={(row) => router.push(negotiationConversationHref(row.leadId, conversationMode))} />
              </div>
            ) : (
              <div className={s.card}>
                {pageRows.length ? (
                  <div className={s.scroll}>
                    <table className={`${s.table} ${s.resp}`} aria-label="Lista de negociações">
                      <thead><tr><th>Cliente</th><th>Nível</th><th>Etapa</th><th>Corretor</th><th>Leitura da IA</th><th className={s.num}>Última conversa</th></tr></thead>
                      <tbody>
                        {pageRows.map((lead) => (
                          <tr key={lead.id} tabIndex={0} aria-selected={selectedLead?.id === lead.id} onClick={() => openLead(lead)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openLead(lead); } }}>
                            <td className={s.who}><b>{lead.name}</b><small>{leadSubline(lead)}</small></td>
                            <td className={s.stc}><span className={`${s.lvl} ${lead.level === "closing" ? s.lvlHot : ""}`}>{CHIP_LABELS[lead.level]}</span></td>
                            <td className={s.hm}>{statusLabel(lead.status)}</td>
                            <td className={s.hm}>{lead.brokerName}</td>
                            <td className={s.hm}>{directorReading(lead.ai)}</td>
                            <td className={s.num}>{relativeTime(lead.lastExchangeAt ?? lead.lastCustomerMessageAt ?? lead.lastBrokerMessageAt, generatedAt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className={s.empty}>
                    <h3>{data.leads.length ? "Nenhum atendimento neste filtro" : "Nenhum atendimento ativo"}</h3>
                    <p>{data.leads.length ? "Tente outro nível, corretor ou busca." : "Os atendimentos aparecem aqui quando há sinais de conversa ou uma etapa comercial ativa."}</p>
                  </div>
                )}
                <div className={s.foot}>
                  <span>Mostrando {pageRows.length} de {filteredLeads.length}</span>
                  <LitePagination {...pagination} label="Páginas de negociações" />
                </div>
              </div>
            )}
          </>
        )}
      </div>

      <LiteSidePanel open={Boolean(selectedLead)} onOpenChange={(open) => { if (!open) closeLead(); }} title={selectedLead?.name ?? "Atendimento"} description={selectedLead ? `${LEVEL_LABELS[selectedLead.level]} · ${statusLabel(selectedLead.status)}` : undefined}>
        {selectedLead ? (
          <div className={styles.drawerStack}>
            <div className={styles.drawerActions}>
              <Link className={litePage.primaryButton} href={conversationHref}>Abrir conversa</Link>
              <Link className={styles.textLink} href={leadHref}>Ver lead</Link>
            </div>
            <NegotiationLeadTrail lead={selectedLead} />
            <NegotiationLeadSituation lead={selectedLead} now={generatedAt} />
            <NegotiationLeadAi lead={selectedLead} now={generatedAt} />

            <section className={styles.drawerSection}>
              <h3 className={styles.drawerTitle}>Linha do tempo</h3>
              <LiteSkeletonToContent loading={timelineLoading} skeleton={<Skeleton label="Carregando linha do tempo" lines={5} />} minHeight={240} className={styles.timelineSkeleton}>
                {timelineError ? (
                  <div className={styles.loading} role="alert">
                    <p>{timelineError}</p>
                    <button type="button" className={styles.textLink} onClick={() => { if (selectedLead) void loadTimeline(selectedLead.id); }}>Tentar novamente</button>
                  </div>
                ) : timeline.length ? (
                  <ol className={styles.timeline}>
                    {timeline.map((event) => (
                      <li key={event.id} className={styles.timelineItem}>
                        <p className={styles.timelineLabel}>{event.label}</p>
                        <time className={styles.timelineAt} dateTime={event.at}>{formatLiteDate(event.at, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}</time>
                        {event.detail ? <p className={styles.timelineDetail}>{event.detail}</p> : null}
                      </li>
                    ))}
                  </ol>
                ) : <p className={styles.loading}>Sem eventos registrados para este atendimento.</p>}
              </LiteSkeletonToContent>
            </section>
          </div>
        ) : null}
      </LiteSidePanel>
    </NegotiationsFrame>
  );
}

/**
 * Coluna da tabela (04/12, pedido do diretor): quem vê Negociações é diretor, gestor ou supervisor, então a linha traz
 * a leitura para a direção (ação da direção quando há, senão em que pé está a venda), nunca o passo do corretor.
 */
export function directorReading(ai: { directorAttention: string | null; directorAction: string | null; directorBrief: string | null; summary: string | null }) {
  if (ai.directorAttention && ai.directorAttention !== "NONE" && ai.directorAction) return ai.directorAction;
  return ai.directorBrief ?? ai.summary ?? "A IA ainda não leu esta conversa.";
}
