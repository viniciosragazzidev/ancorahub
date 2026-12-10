"use client";

/**
 * Equipe › Pós-venda 1:1 (28/11/2026, artifact "Equipe", prancheta Pós-venda): título com o período e "Nova
 * campanha" como único primário, faixa de quatro números, seções em pílula (Visão geral, Corretores, Leads,
 * Campanhas, Automações), auditoria por corretor em tabela com a gaveta do corretor (e dela a conversa do lead),
 * campanhas recentes como lista e a campanha nova numa gaveta. A régua automática e a regra R0 continuam como
 * estavam: só a direção altera. Tudo sai de uma lista de pesquisas do período; os filtros não voltam ao servidor.
 */
import { useMemo, useRef, useState, useTransition } from "react";
import { AlertTriangle, MessageCircle, Send, Star } from "@/components/icons";
import { useRouter } from "next/navigation";

import { DotsIcon, PlMenu, PlSheet } from "@/app/(dashboard)/leads/distribuicao/plantao/_components/plantoes-1a1-kit";
import { LiteActionButton, LiteSelect } from "@/components/lite/controls";
import { LiteWave } from "@/components/lite/motion/wave";
import page from "@/components/lite/page/lite-page.module.css";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ComercialPage, ListFoot, SearchField, StatStrip, cm } from "@/features/comercial-lite/comercial-kit";
import {
  createPostSaleCampaignAction,
  duplicatePostSaleCampaignAction,
  getPostSaleWorkspaceAction,
  previewPostSaleAudienceAction,
  retryFailedPostSaleCampaignAction,
  sendPostSaleTestAction,
  startPostSaleCampaignAction,
} from "@/features/post-sale-audit/actions";
import { AUTO_RULE_LIMITS, postSaleRuleLabel } from "@/features/post-sale-audit/auto-rules";
import { describePostSaleRetryResult } from "@/features/post-sale-audit/campaign-retry";
import { POST_SALE_TEST_HOURLY_LIMIT, postSaleAudienceToForm } from "@/features/post-sale-audit/campaign-test";
import {
  EMPTY_POST_SALE_FILTERS,
  postSaleByBroker,
  postSaleByDay,
  postSaleByRule,
  sortPostSaleSurveys,
  summarizePostSaleSurveys,
  type BrokerBreakdown,
  type PostSaleListFilters,
  type PostSaleSurveyRow,
} from "@/features/post-sale-audit/overview";
import { R0_DEFAULTS } from "@/features/post-sale-audit/r0-rules";
import { POST_SALE_EXCLUSION_LABELS, type PostSaleAudience, type PostSaleExclusionReason } from "@/features/post-sale-audit/rules";
import { POST_SALE_WAHA_OPENING_DEFAULT } from "@/features/post-sale-audit/template-contract";
import { cn } from "@/lib/utils";

import t from "../_components/team-1a1.module.css";
import x from "../_components/equipe-sec-1a1.module.css";
import { PostSaleAutoRules } from "./post-sale-auto-rules";
import { PostSaleChips, PostSaleLeadPanel, PostSaleStageBadge } from "./post-sale-lead-panel";
import { PostSaleLeads } from "./post-sale-leads";
import { PostSaleOverview } from "./post-sale-overview";
import { PostSaleR0Settings } from "./post-sale-r0-settings";
import { PostSaleHandoffSettings } from "./post-sale-handoff-settings";
import { PostSaleTemplates } from "./post-sale-templates";
import { PostSaleFollowThrough } from "./post-sale-follow-through";
import { PostSaleToday } from "./post-sale-today";
import { POST_SALE_TAB_LABELS, POST_SALE_TABS, postSaleTabHref, type PostSaleTab } from "./post-sale-tabs";
import styles from "./post-sale.module.css";

type WorkspaceData = Extract<Awaited<ReturnType<typeof getPostSaleWorkspaceAction>>, { ok: true }>["data"];
type AudienceKind = "broker" | "queue" | "period" | "leadIds";
type Preview = Awaited<ReturnType<typeof previewPostSaleAudienceAction>>;
type Panel = { kind: "broker"; broker: BrokerBreakdown } | { kind: "lead"; row: PostSaleSurveyRow; from?: BrokerBreakdown } | null;

const PAGE_SIZE = 20;
const BROKER_COLUMNS = "minmax(0,2fr) 70px 90px 140px 90px minmax(0,1.4fr) minmax(0,1.3fr)";
const fmt = (value: number) => value.toLocaleString("pt-BR");

function dayKey(date = new Date()) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

function plural(count: number, one: string, many: string) {
  return `${fmt(count)} ${count === 1 ? one : many}`;
}

export function PostSaleWorkspace({ initialData, initialAudience, initialPreview, initialFeedback, initialTab = "visao-geral", initialRespondedOnly = false }: {
  initialTab?: PostSaleTab;
  initialData: WorkspaceData;
  initialAudience?: PostSaleAudience;
  initialPreview?: Preview;
  initialFeedback?: string;
  /** Link antigo `?aba=respostas`: abre Leads só com quem respondeu. */
  initialRespondedOnly?: boolean;
}) {
  const router = useRouter();
  const [data, setData] = useState(initialData);
  const [tab, setTab] = useState<PostSaleTab>(initialTab);
  const [filters, setFilters] = useState<PostSaleListFilters>(initialRespondedOnly ? { ...EMPTY_POST_SALE_FILTERS, stage: "responded" } : EMPTY_POST_SALE_FILTERS);
  const [panel, setPanel] = useState<Panel>(null);
  const [periodError, setPeriodError] = useState("");
  const [campaignOpen, setCampaignOpen] = useState(Boolean(initialAudience || initialPreview || initialFeedback));
  const [busy, startTransition] = useTransition();

  const surveys = data.surveys;
  const summary = useMemo(() => summarizePostSaleSurveys(surveys), [surveys]);
  const rules = useMemo(() => postSaleByRule(surveys), [surveys]);
  const days = useMemo(() => postSaleByDay(surveys, data.periodDays), [surveys, data.periodDays]);
  const brokers = useMemo(() => postSaleByBroker(surveys), [surveys]);
  const enabledAutomations = data.autoRules.rules.filter((rule) => rule.enabled).length + (data.r0.enabled ? 1 : 0);
  const sent = surveys.filter((row) => row.sentAt).length;
  const answered = surveys.filter((row) => row.lastReplyAt).length;

  /** Troca a aba sem recarregar a página e deixa a URL em `?aba=` (dá para voltar ou mandar o link). */
  function changeTab(value: string) {
    if (!(POST_SALE_TABS as readonly string[]).includes(value)) return;
    const next = value as PostSaleTab;
    setTab(next);
    window.history.replaceState(window.history.state, "", postSaleTabHref(window.location.search, next, window.location.pathname));
  }

  function showLeads(patch: Partial<PostSaleListFilters>) {
    setFilters({ ...EMPTY_POST_SALE_FILTERS, ...patch });
    changeTab("leads");
  }

  async function refresh(periodDays = data.periodDays) {
    const refreshed = await getPostSaleWorkspaceAction(periodDays);
    if (refreshed.ok) setData(refreshed.data);
    return refreshed;
  }

  function changePeriod(value: string) {
    const periodDays = Number(value);
    if (![7, 30, 90].includes(periodDays) || periodDays === data.periodDays) return;
    setPeriodError("");
    startTransition(async () => {
      const refreshed = await refresh(periodDays);
      if (!refreshed.ok) { setPeriodError(`${refreshed.error} O período anterior continua na tela.`); return; }
      setFilters((current) => ({ ...current, day: "" }));
      // O período fica na URL (?period=): recarregar mantém o mesmo relatório.
      const params = new URLSearchParams(window.location.search);
      params.set("period", String(periodDays));
      window.history.replaceState(window.history.state, "", `${window.location.pathname}?${params.toString()}`);
    });
  }

  const brokerRows = panel?.kind === "broker" ? surveys.filter((row) => (row.brokerId ?? "sem-corretor") === panel.broker.brokerId) : [];
  const panelTitle = panel?.kind === "broker" ? panel.broker.brokerName : panel?.kind === "lead" ? panel.row.leadName : "";
  const panelDescription = panel?.kind === "broker"
    ? `${plural(panel.broker.leads, "lead", "leads")} em pós-venda nos últimos ${data.periodDays} dias`
    : panel?.kind === "lead" ? `${panel.row.brokerName ?? "Sem corretor"} · ${postSaleRuleLabel(panel.row.ruleKey)}` : undefined;
  const showPeriod = tab !== "campanhas" && tab !== "automacoes";
  const tabCounts: Partial<Record<PostSaleTab, string>> = {
    corretores: fmt(brokers.length),
    leads: fmt(surveys.length),
    campanhas: data.campaigns.length ? fmt(data.campaigns.length) : undefined,
    automacoes: `${enabledAutomations} ${enabledAutomations === 1 ? "ligada" : "ligadas"}`,
  };

  return (
    <ComercialPage
      title="Pós-venda"
      summary={`${plural(sent, "pesquisa enviada", "pesquisas enviadas")} e ${plural(answered, "respondida", "respondidas")} nos últimos ${data.periodDays} dias`}
      actions={(
        <div className={x.headActions}>
          {showPeriod ? (
            <div className={x.period}>
              <LiteSelect label="Período" hideLabel value={String(data.periodDays)} onChange={changePeriod} options={[{ value: "7", label: "7 dias" }, { value: "30", label: "30 dias" }, { value: "90", label: "90 dias" }]} />
            </div>
          ) : null}
          <button type="button" className={cn(cm.pill, cm.primary)} onClick={() => { changeTab("campanhas"); setCampaignOpen(true); }}>Nova campanha</button>
        </div>
      )}
    >
      <StatStrip vivo label="Números do período" items={[
        { label: "Enviadas", value: fmt(summary.sent), detail: `${fmt(summary.delivered)} entregues`, icon: <Send aria-hidden="true" /> },
        { label: "Respondidas", value: fmt(summary.responded), detail: summary.responseRate === null ? "sem envios ainda" : `${summary.responseRate}% de resposta`, icon: <MessageCircle aria-hidden="true" /> },
        { label: "Nota média", value: summary.averageRating === null ? "Sem nota" : `${summary.averageRating.toLocaleString("pt-BR")}/5`, detail: plural(summary.ratingCount, "nota", "notas"), icon: <Star aria-hidden="true" /> },
        { label: "Alertas abertos", value: fmt(summary.openAlerts), detail: "pedem retorno", icon: <AlertTriangle aria-hidden="true" /> },
      ]} />
      {busy && showPeriod ? <p className={cm.muted} role="status">Atualizando o período…</p> : null}
      {periodError ? <p className={cm.muted} role="alert">{periodError}</p> : null}

      <div className={x.views} role="tablist" aria-label="Seções do pós-venda">
        {POST_SALE_TABS.map((value) => (
          <button key={value} type="button" role="tab" aria-selected={tab === value} className={x.view} onClick={() => changeTab(value)}>
            {POST_SALE_TAB_LABELS[value]}{tabCounts[value] ? <span className={x.viewCount}>{tabCounts[value]}</span> : null}
          </button>
        ))}
      </div>

      {tab === "visao-geral" ? (
        <div role="tabpanel" className="min-w-0">
          <PostSaleOverview
            summary={summary}
            rules={rules}
            days={days}
            alerts={data.alerts}
            periodDays={data.periodDays}
            coverage={data.coverage ?? null}
            onFilter={showLeads}
            onAlertHandled={async () => { await refresh(); }}
          />
        </div>
      ) : null}

      {tab === "corretores" ? <BrokersTable brokers={brokers} onOpen={(broker) => setPanel({ kind: "broker", broker })} /> : null}

      {tab === "leads" ? (
        <div role="tabpanel" className="min-w-0">
          <PostSaleLeads rows={surveys} filters={filters} onFiltersChange={setFilters} onOpen={(row) => setPanel({ kind: "lead", row })} periodDays={data.periodDays} />
        </div>
      ) : null}

      <PostSaleCampaigns
        data={data}
        showList={tab === "campanhas"}
        formOpen={campaignOpen}
        onFormOpenChange={setCampaignOpen}
        initialAudience={initialAudience}
        initialPreview={initialPreview}
        initialFeedback={initialFeedback}
        onChanged={async () => { await refresh(); router.refresh(); }}
      />

      {tab === "automacoes" ? (
        <div role="tabpanel" className="grid min-w-0 gap-4">
          <PostSaleToday canForce={data.r0.canEdit} />
          <details className={page.card}>
            <summary className={page.cellTitle} style={{ cursor: "pointer" }}>Como funciona a régua</summary>
            <div className="grid gap-2 text-sm text-[var(--text-secondary)]">
              <p>Régua R1 a R5: sai alguns dias úteis depois de cada marco (seg a sex, 8h às 18h). No número oficial sai o template aprovado pos_venda_apresentacao. O piloto é opcional: sem piloto, a regra vale para todas as filas, até o limite dela por dia; em piloto, até {AUTO_RULE_LIMITS.pilotDailyLimit} por dia.</p>
              <p>Proteções da régua: no máximo 1 conversa de pós-venda por cliente a cada {AUTO_RULE_LIMITS.cooldownDays} dias (manual e automática somadas), nada se houve conversa humana nas últimas 24 h, se o cliente pediu para parar, se o número é inválido ou se o lead é de um diretor. Até {data.autoRules.tenantDailyLimit} conversas por dia na empresa, divididas entre as regras ligadas: cada uma ganha uma parte igual e o que uma não usa vai para as outras.</p>
              <p>Proteções da R0: no máximo 1 conversa por cliente a cada {R0_DEFAULTS.cooldownDays} dias, nada se o corretor respondeu nas últimas {R0_DEFAULTS.brokerRecentReplyHours} h, se há pesquisa em andamento, se o cliente pediu para parar ou se o lead é de um diretor.</p>
              <p>A IA nunca informa preço e o corretor não vê nada na linha do tempo.</p>
            </div>
          </details>
          <PostSaleR0Settings initial={data.r0} queues={data.queues} onSaved={(r0) => setData((current) => ({ ...current, r0: { ...current.r0, ...r0 } }))} />
          <PostSaleHandoffSettings initial={data.handoff} onSaved={(handoff) => setData((current) => ({ ...current, handoff: { ...current.handoff, ...handoff } }))} />
          <PostSaleTemplates />
          <PostSaleFollowThrough />
          <PostSaleAutoRules initial={data.autoRules} queues={data.queues} branches={data.branches} brokers={data.brokers} onSaved={(rule) => setData((current) => ({ ...current, autoRules: { ...current.autoRules, rules: current.autoRules.rules.map((item) => item.key === rule.key ? rule : item) } }))} />
          {!data.r0.canEdit ? <p className={page.muted}>Só a direção pode alterar as automações.</p> : null}
        </div>
      ) : null}

      <PlSheet open={panel !== null} onOpenChange={(open) => { if (!open) setPanel(null); }} title={panelTitle} description={panelDescription}>
        {panel?.kind === "broker" ? <BrokerSheet broker={panel.broker} rows={brokerRows} onOpenLead={(row) => setPanel({ kind: "lead", row, from: panel.broker })} /> : null}
        {panel?.kind === "lead" ? (
          <div className={styles.panel}>
            {panel.from ? <button type="button" className={x.back} onClick={() => setPanel({ kind: "broker", broker: panel.from! })}>Voltar para {panel.from.brokerName}</button> : null}
            <PostSaleLeadPanel key={panel.row.id} row={panel.row} />
          </div>
        ) : null}
      </PlSheet>
    </ComercialPage>
  );
}

/** Auditoria por corretor: uma linha por corretor com pesquisas no período; o clique abre a gaveta. */
function BrokersTable({ brokers, onOpen }: { brokers: BrokerBreakdown[]; onOpen: (broker: BrokerBreakdown) => void }) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const needle = query.trim().toLocaleLowerCase("pt-BR");
  const rows = brokers.filter((broker) => !needle || broker.brokerName.toLocaleLowerCase("pt-BR").includes(needle));
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const current = Math.min(page, totalPages);
  const pageRows = rows.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const alerts = (broker: BrokerBreakdown) => broker.openAlerts || broker.noContact ? (
    <span className={x.chips}>
      {broker.openAlerts ? <span className={cn(cm.badge, cm.bWarn)}>{broker.openAlerts} {broker.openAlerts === 1 ? "aberto" : "abertos"}</span> : null}
      {broker.noContact ? <span className={cn(cm.badge, cm.bWarn)}>{broker.noContact} sem contato</span> : null}
    </span>
  ) : <span className={cm.muted}>Nenhum</span>;

  return (
    <section className={cm.card} aria-label="Auditoria por corretor" role="tabpanel">
      <div className={cm.bar}>
        <SearchField value={query} onChange={(value) => { setQuery(value); setPage(1); }} placeholder="Buscar corretor" label="Buscar corretor" />
      </div>
      {rows.length === 0 ? (
        <div className={cm.empty}><p className={cm.emptyTitle}>{brokers.length ? "Nenhum corretor encontrado" : "Nenhuma pesquisa no período"}</p><p className={cm.emptyText}>{brokers.length ? "Ajuste a busca." : "Quando as pesquisas saírem, cada corretor aparece aqui."}</p></div>
      ) : (
        <>
          <div className={cm.desktopOnly}>
            <ScrollArea orientation="horizontal">
              <div className={t.tableMin} role="table" aria-label="Pós-venda por corretor">
                <div className={cn(cm.row, cm.th)} role="row" style={{ gridTemplateColumns: BROKER_COLUMNS }}>
                  <span role="columnheader">Corretor</span><span role="columnheader">Leads</span><span role="columnheader">Enviadas</span><span role="columnheader">Respondidas</span><span role="columnheader">Nota</span><span role="columnheader">Falou com o cliente?</span><span role="columnheader">Alertas</span>
                </div>
                {pageRows.map((broker) => (
                  <div key={broker.brokerId} className={cm.row} role="row" tabIndex={0} style={{ gridTemplateColumns: BROKER_COLUMNS }} onClick={() => onOpen(broker)} onKeyDown={(event) => { if (event.key === "Enter") onOpen(broker); }}>
                    <span role="cell" className={cm.t1}>{broker.brokerName}</span>
                    <span role="cell" className={cm.num}>{fmt(broker.leads)}</span>
                    <span role="cell" className={cm.num}>{fmt(broker.sent)}</span>
                    <span role="cell" className={cm.num}>{fmt(broker.responded)}{broker.responseRate !== null ? <span className={cm.muted}> · {broker.responseRate}%</span> : null}</span>
                    <span role="cell" className={cn(cm.num, broker.averageRating === null && cm.muted)}>{broker.averageRating === null ? "Sem nota" : `${broker.averageRating.toLocaleString("pt-BR")}/5`}</span>
                    <span role="cell">{broker.contactedAnswered ? <span className={cm.badge}>{broker.contactedPercent}% sim · {broker.contactedYes} de {broker.contactedAnswered}</span> : <span className={cm.muted}>Sem resposta</span>}</span>
                    <span role="cell">{alerts(broker)}</span>
                  </div>
                ))}
              </div>
            </ScrollArea>
          </div>
          <div className={cm.mobileOnly}>
            {pageRows.map((broker) => (
              <div key={broker.brokerId} className={cm.mRow} role="button" tabIndex={0} onClick={() => onOpen(broker)} onKeyDown={(event) => { if (event.key === "Enter") onOpen(broker); }}>
                <div className={cm.mBody}><span className={cm.t1}>{broker.brokerName}</span><span className={cm.sub}>{fmt(broker.responded)} de {fmt(broker.sent)} responderam</span></div>
                <div className={cm.mEnd}>{alerts(broker)}</div>
              </div>
            ))}
          </div>
          <ListFoot page={current} totalPages={totalPages} total={rows.length} pageSize={PAGE_SIZE} noun={rows.length === 1 ? "corretor" : "corretores"} onPage={setPage} label="Páginas de corretores" />
        </>
      )}
    </section>
  );
}

/** Gaveta do corretor: números dele e os leads em pós-venda; o lead abre a conversa na mesma gaveta. */
function BrokerSheet({ broker, rows, onOpenLead }: { broker: BrokerBreakdown; rows: PostSaleSurveyRow[]; onOpenLead: (row: PostSaleSurveyRow) => void }) {
  const sorted = sortPostSaleSurveys(rows);
  return (
    <>
      <dl className={cn(cm.dl, cm.num)}>
        <dt>Enviadas</dt><dd>{fmt(broker.sent)}</dd>
        <dt>Respondidas</dt><dd>{fmt(broker.responded)}{broker.responseRate !== null ? ` (${broker.responseRate}%)` : ""}</dd>
        <dt>Nota média</dt><dd>{broker.averageRating === null ? "Sem nota" : `${broker.averageRating.toLocaleString("pt-BR")}/5`}</dd>
        <dt>Falou com o cliente</dt><dd>{broker.contactedAnswered ? `${broker.contactedYes} de ${broker.contactedAnswered} disseram sim` : "Sem resposta a essa pergunta"}</dd>
        <dt>Alertas abertos</dt><dd>{fmt(broker.openAlerts)}</dd>
        {broker.failed ? <><dt>Não saíram</dt><dd>{fmt(broker.failed)}</dd></> : null}
      </dl>
      <section aria-label={`Leads de ${broker.brokerName}`}>
        <h3 className={x.h3}>Leads ({fmt(sorted.length)})</h3>
        <ul className={cn(x.list, x.tgList)}>
          {sorted.map((row) => (
            <li key={row.id}>
              <button type="button" className={x.leadBtn} onClick={() => onOpenLead(row)}>
                <span style={{ minWidth: 0 }}>
                  <span className={cm.t1}>{row.leadName}</span>
                  <span className={cm.sub}>{postSaleRuleLabel(row.ruleKey)}{row.alertOpen ? " · alerta aberto" : ""}</span>
                  {row.lastReplyAt ? <PostSaleChips row={row} limit={3} /> : null}
                </span>
                <PostSaleStageBadge row={row} />
              </button>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

/** Campanha manual (público, prévia com exclusões, disparo) numa gaveta, e campanhas recentes com "Reenviar as que falharam". */
function PostSaleCampaigns({ data, showList, formOpen, onFormOpenChange, initialAudience, initialPreview, initialFeedback, onChanged }: {
  data: WorkspaceData;
  showList: boolean;
  formOpen: boolean;
  onFormOpenChange: (open: boolean) => void;
  initialAudience?: PostSaleAudience;
  initialPreview?: Preview;
  initialFeedback?: string;
  onChanged: () => Promise<void>;
}) {
  const [kind, setKind] = useState<AudienceKind>(initialAudience?.kind === "leadIds" ? "leadIds" : "broker");
  const [brokerId, setBrokerId] = useState("");
  const [queueId, setQueueId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [name, setName] = useState(`Pós-venda ${dayKey()}`);
  const [openingMessage, setOpeningMessage] = useState(POST_SALE_WAHA_OPENING_DEFAULT);
  const [preview, setPreview] = useState<Preview | null>(initialPreview ?? null);
  const [feedback, setFeedback] = useState(initialFeedback ?? "");
  const [retryFeedback, setRetryFeedback] = useState<{ campaignId: string; text: string; error: boolean } | null>(null);
  // "Duplicar" (26/11): o rascunho copiado e o público salvo dele, usado enquanto ninguém mexe no público.
  const [draftId, setDraftId] = useState<string | null>(null);
  const [draftAudience, setDraftAudience] = useState<PostSaleAudience | null>(null);
  const [leadIdsAudience, setLeadIdsAudience] = useState<PostSaleAudience | null>(initialAudience?.kind === "leadIds" ? initialAudience : null);
  const [testNote, setTestNote] = useState("");
  const [listNote, setListNote] = useState("");
  const formRef = useRef<HTMLDivElement>(null);
  const [busy, startTransition] = useTransition();

  /** Mexer no público solta o público copiado: vale o que está no formulário. */
  function audienceChanged<T>(set: (value: T) => void) {
    return (value: T) => { setDraftAudience(null); setPreview(null); set(value); };
  }

  const audience = useMemo(() => {
    if (draftAudience) return draftAudience;
    if (kind === "leadIds") return leadIdsAudience;
    const dates = { ...(from ? { arrivalFrom: from } : {}), ...(to ? { arrivalTo: to } : {}) };
    if (kind === "broker") return brokerId ? { kind: "broker" as const, brokerId, ...dates } : null;
    if (kind === "queue") return queueId ? { kind: "filters" as const, queueId, ...dates } : null;
    return { kind: "filters" as const, ...dates };
  }, [brokerId, draftAudience, from, kind, leadIdsAudience, queueId, to]);

  /** Campanha iniciada (servidor confirmou): a onda leva o formulário ao resumo (10/12/2026). */
  const [startedSummary, setStartedSummary] = useState<{ name: string; queued: number; skipped: number; failed: number } | null>(null);
  const dispatchRef = useRef<HTMLButtonElement>(null);
  function closeForm(open: boolean) {
    if (!open) setStartedSummary(null);
    onFormOpenChange(open);
  }

  function previewAudience() {
    if (!audience) { setFeedback("Escolha um corretor ou uma fila."); return; }
    setFeedback("");
    startTransition(async () => {
      const result = await previewPostSaleAudienceAction(audience);
      setPreview(result);
      if (!result.ok) setFeedback(result.error);
    });
  }

  function dispatchCampaign() {
    if (!audience || !preview?.ok || !preview.data.canStart) return;
    setFeedback("");
    startTransition(async () => {
      const created = await createPostSaleCampaignAction({ name, audience, openingMessage, ...(draftId ? { draftId } : {}) });
      if (!created.ok) { setFeedback(created.error); return; }
      const started = await startPostSaleCampaignAction(created.data.id);
      if (!started.ok) { setFeedback(started.error); return; }
      const done = `Campanha iniciada. ${started.data.queued} mensagens na fila, ${started.data.skipped} ignoradas e ${started.data.failed} falhas.`;
      setStartedSummary({ name, ...started.data });
      setListNote(done);
      setPreview(null);
      setDraftId(null);
      setDraftAudience(null);
      await onChanged();
    });
  }

  async function sendTest() {
    if (!audience) return { ok: false as const, error: "Escolha um corretor ou uma fila." };
    setTestNote("");
    const result = await sendPostSaleTestAction({ audience, openingMessage });
    if (!result.ok) return result;
    const left = result.data.remaining;
    const channel = result.data.channelType === "meta" ? "canal Meta" : "WhatsApp";
    setTestNote(`Teste enviado para o seu celular com os dados de ${result.data.exampleName}, pelo ${channel} do disparo. ${left === 0 ? "O próximo teste libera em até 1 hora." : `Ainda dá para mandar ${left} nesta hora.`}`);
    return { ok: true as const };
  }

  function duplicate(campaign: WorkspaceData["campaigns"][number]) {
    setFeedback("");
    startTransition(async () => {
      const result = await duplicatePostSaleCampaignAction(campaign.id);
      if (!result.ok) { setListNote(`${result.error} Nada foi copiado.`); return; }
      const values = postSaleAudienceToForm(result.data.audience);
      setKind(values.kind);
      setBrokerId(values.kind === "broker" ? values.brokerId : "");
      setQueueId(values.kind === "queue" ? values.queueId : "");
      setFrom(values.kind === "leadIds" ? "" : values.from);
      setTo(values.kind === "leadIds" ? "" : values.to);
      if (values.kind === "leadIds") setLeadIdsAudience({ kind: "leadIds", leadIds: values.leadIds });
      setName(result.data.name);
      setOpeningMessage(result.data.openingMessage);
      setDraftId(result.data.id);
      setDraftAudience(result.data.audience);
      setPreview(null);
      setTestNote("");
      setFeedback(`Rascunho "${result.data.name}" criado com o mesmo público e texto. Revise, veja a prévia e dispare.`);
      onFormOpenChange(true);
      await onChanged();
    });
  }

  function retryFailed(campaign: WorkspaceData["campaigns"][number]) {
    const retryable = campaign.counts.retryable;
    if (!retryable) return;
    if (!window.confirm(`Reenviar ${retryable} ${retryable === 1 ? "pesquisa que falhou" : "pesquisas que falharam"} em "${campaign.name}"? As regras de hoje valem de novo (opt-out, 60 dias, conversa humana em 24 h, número errado).`)) return;
    setRetryFeedback(null);
    startTransition(async () => {
      const result = await retryFailedPostSaleCampaignAction(campaign.id);
      setRetryFeedback(result.ok
        ? { campaignId: campaign.id, text: describePostSaleRetryResult(result.data), error: false }
        : { campaignId: campaign.id, text: result.error, error: true });
      await onChanged();
    });
  }

  return (
    <>
      {showList ? (
        <section className={cm.card} aria-labelledby="pos-venda-campanhas" role="tabpanel">
          <div className={x.ch}>
            <h2 id="pos-venda-campanhas" className={x.h2}>Campanhas recentes</h2>
            <span className={x.chSub}>{plural(data.campaigns.length, "campanha", "campanhas")}</span>
          </div>
          {listNote ? <p className={x.empty} role="status">{listNote}</p> : null}
          {data.campaigns.length ? data.campaigns.map((campaign) => (
            <div key={campaign.id} className={x.li}>
              <span className={x.liBody}>
                <span className={cm.t1}>{campaign.name}</span>
                <span className={cm.sub}>{new Date(campaign.createdAt).toLocaleDateString("pt-BR")} · {postSaleRuleLabel(campaign.ruleKey)}</span>
                <span className={cn(cm.sub, cm.num)}>{campaign.counts.sent} enviadas · {campaign.counts.failed} falharam · {campaign.counts.skipped} puladas{campaign.counts.queued ? ` · ${campaign.counts.queued} na fila` : ""}</span>
                {retryFeedback?.campaignId === campaign.id ? <span className={cm.sub} style={{ whiteSpace: "normal" }} role={retryFeedback.error ? "alert" : "status"}>{retryFeedback.text}</span> : null}
              </span>
              {campaign.ruleKey === null && campaign.status !== "draft" && campaign.counts.retryable > 0 ? (
                <button type="button" className={cn(cm.pill, cm.quiet)} disabled={busy} onClick={() => retryFailed(campaign)}>Reenviar as que falharam ({campaign.counts.retryable})</button>
              ) : null}
              {campaign.ruleKey === null ? (
                <PlMenu triggerClassName={cm.icon} triggerLabel={`Ações de ${campaign.name}`} trigger={<DotsIcon />} items={[{ label: "Duplicar", onSelect: () => duplicate(campaign), disabled: busy }]} />
              ) : null}
            </div>
          )) : <p className={x.empty}>Nenhuma campanha foi criada ainda.</p>}
        </section>
      ) : null}

      <PlSheet
        open={formOpen}
        onOpenChange={closeForm}
        title="Nova campanha"
        description="Escolha o público e veja a prévia com as exclusões antes de disparar."
        width={560}
        footer={startedSummary ? (
          <button type="button" className={cn(cm.pill, cm.primary)} style={{ marginLeft: "auto" }} onClick={() => closeForm(false)}>Concluir</button>
        ) : (
          <>
            <button type="button" className={cn(cm.pill, cm.quiet)} onClick={previewAudience} disabled={busy}>{busy ? "Calculando…" : "Ver prévia"}</button>
            <LiteActionButton
              tone="secondary"
              busyLabel="Enviando teste…"
              doneLabel="Teste enviado"
              keeps="A campanha não foi disparada."
              errorFallback="Não deu para enviar o teste agora."
              disabled={busy || !audience}
              buttonClassName={cn(cm.pill, cm.quiet)}
              onAction={sendTest}
            >
              Enviar teste para mim
            </LiteActionButton>
            <button ref={dispatchRef} type="button" className={cn(cm.pill, cm.primary)} style={{ marginLeft: "auto" }} onClick={dispatchCampaign} disabled={busy || !preview?.ok || !preview.data.canStart}>Disparar campanha</button>
          </>
        )}
      >
        <LiteWave
          revealed={Boolean(startedSummary)}
          source={dispatchRef}
          type="vertical"
          style={{ background: "var(--surface)" }}
          revealedContent={(
            <div className={x.blk} style={{ background: "var(--surface)", minHeight: "100%" }} role="status">
              <p className={cm.t1} style={{ margin: 0 }}>Campanha iniciada</p>
              {startedSummary ? (
                <>
                  <p className={page.muted} style={{ margin: 0 }}>{startedSummary.name}</p>
                  <ul className="grid gap-1 text-sm">
                    <li><span className="tabular-nums">{startedSummary.queued.toLocaleString("pt-BR")}</span> {startedSummary.queued === 1 ? "mensagem na fila" : "mensagens na fila"}</li>
                    <li className="text-[var(--text-secondary)]"><span className="tabular-nums">{startedSummary.skipped.toLocaleString("pt-BR")}</span> ignoradas</li>
                    {startedSummary.failed ? <li className="text-[var(--danger)]"><span className="tabular-nums">{startedSummary.failed.toLocaleString("pt-BR")}</span> falharam</li> : null}
                  </ul>
                  <p className={x.fieldHint}>O andamento aparece na lista de campanhas.</p>
                </>
              ) : null}
            </div>
          )}
        >
        <div style={{ background: "var(--surface)" }}>
        <div ref={formRef} className={x.blk}>
          <div className="grid gap-4 md:grid-cols-2">
            <LiteSelect label="Público" value={kind} onChange={audienceChanged((value: string) => setKind(value as AudienceKind))} options={[
              { value: "broker", label: "Por corretor" }, { value: "queue", label: "Por fila" }, { value: "period", label: "Por período de chegada" }, ...(leadIdsAudience?.kind === "leadIds" ? [{ value: "leadIds", label: "Leads selecionados" }] : []),
            ]} />
            {kind === "leadIds" && leadIdsAudience?.kind === "leadIds" ? <p className={`${page.muted} self-end`}>{leadIdsAudience.leadIds.length} leads selecionados.</p> : null}
            {kind === "broker" ? <LiteSelect label="Corretor" value={brokerId} onChange={audienceChanged(setBrokerId)} placeholder="Selecione o corretor" options={data.brokers.map((broker) => ({ value: broker.id, label: broker.name }))} /> : null}
            {kind === "queue" ? <LiteSelect label="Fila" value={queueId} onChange={audienceChanged(setQueueId)} placeholder="Selecione a fila" options={data.queues.map((queue) => ({ value: queue.id, label: queue.name }))} /> : null}
            <label className={x.field}><span className={x.label}>Chegada a partir de</span><input className={x.input} type="date" value={from} onChange={(event) => audienceChanged(setFrom)(event.target.value)} /></label>
            <label className={x.field}><span className={x.label}>Chegada até</span><input className={x.input} type="date" value={to} onChange={(event) => audienceChanged(setTo)(event.target.value)} /></label>
            <label className={x.field}><span className={x.label}>Nome da campanha</span><input className={x.input} value={name} onChange={(event) => setName(event.target.value)} maxLength={120} /></label>
          </div>
          <label className={x.field}>
            <span className={x.label}>Texto inicial do WhatsApp via WAHA</span>
            <textarea className={x.textarea} value={openingMessage} onChange={(event) => setOpeningMessage(event.target.value)} rows={4} maxLength={4096} />
            <span className={x.fieldHint}>Variáveis: {"{{nome}}, {{assistente}}, {{empresa}}, {{corretor}}"}. No canal Meta sai o template aprovado pos_venda_apresentacao.</span>
          </label>
          <span className={x.fieldHint}>O teste vai para o celular do seu perfil, com os dados de um cliente do público e pelo mesmo canal do disparo. Até {POST_SALE_TEST_HOURLY_LIMIT} por hora.</span>
          {testNote ? <p className={x.sheetNote} role="status">{testNote}</p> : null}
          {feedback ? <p className={x.sheetNote} role="status">{feedback}</p> : null}
        </div>
        {preview?.ok ? (
          <section className={x.blk} aria-label="Prévia da campanha">
            <p className={cm.t1} style={{ margin: 0 }}>{preview.data.totalEligible} elegíveis de {preview.data.totalSelected} selecionados</p>
            <ul className="grid gap-1 text-sm text-[var(--text-secondary)]">{Object.entries(preview.data.excluded).filter(([, total]) => total > 0).map(([reason, total]) => <li key={reason}>{total} fora: {POST_SALE_EXCLUSION_LABELS[reason as PostSaleExclusionReason] ?? reason.replaceAll("_", " ")}</li>)}</ul>
            <div className={x.chips}>{preview.data.examples.map((example) => <span className={cm.badge} key={example.leadId}>{example.name} · {example.channelType === "meta" ? "Meta" : "WhatsApp"}</span>)}</div>
            {!preview.data.canStart ? <p className={x.sheetNote} role="alert">{preview.data.totalEligible === 0 ? ((preview.data.excluded.template_unapproved ?? 0) > 0 ? "Nenhum lead pode receber agora. Os leads do número oficial esperam a Meta aprovar o template pos_venda_apresentacao." : "Nenhum lead pode receber agora. Ajuste o público.") : "Reduza o público para iniciar a campanha."}</p> : null}
          </section>
        ) : null}
        {preview && !preview.ok ? <p className={x.sheetNote} role="alert">{preview.error}</p> : null}
        </div>
        </LiteWave>
      </PlSheet>
    </>
  );
}
