"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";

import { LiteActionButton } from "@/components/lite/controls/action-button";
import { LEAD_STATUS_LABELS } from "@/features/leads/lead-status-constants";
import type { NegotiationTimelineEvent } from "@/features/negotiations/queries";

import { getPortfolioTimelineAction, markPortfolioCheckedAction } from "./actions";
import { PORTFOLIO_GROUP_LABELS, PORTFOLIO_LIMITS, REVIEW_REASON_LABELS, type PortfolioGroup } from "./portfolio-model";
import type { BrokerPortfolioData, PortfolioLead, PortfolioPeriod, PortfolioWhatsApp } from "./queries";
import s from "./broker-portfolio.module.css";

export type PortfolioBroker = {
  id: string;
  name: string;
  code: string | null;
  branchName: string | null;
  supervisorName: string | null;
};

type Filter = "all" | PortfolioGroup;
const PAGE_SIZE = 20;
const DAY = 24 * 60 * 60 * 1000;
const CHIPS: Array<[Filter, string]> = [["all", "Todos"], ["closing", "Fechamento"], ["negotiation", "Negociação"], ["converted", "Convertidos"], ["nocontact", "Sem contato no CRM"], ["few", "Poucas mensagens"]];
const PERIODS: Array<[PortfolioPeriod, string, string]> = [["30", "30 dias", "30"], ["90", "90 dias", "90"], ["all", "Tudo", "tudo"]];

const sp = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", ...options });
const dayMonth = sp({ day: "2-digit", month: "2-digit" });
const clock = sp({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const dayKey = sp({ year: "numeric", month: "2-digit", day: "2-digit" });

function hourLabel(date: Date) {
  return clock.format(date).replace(":", "h").replace(/h00$/, "h");
}

/** "05/12 10h12", "hoje 11h05", "ontem 17h40". */
function stamp(value: string | null, now: Date) {
  if (!value) return "nunca";
  const date = new Date(value);
  const day = dayKey.format(date);
  const prefix = day === dayKey.format(now) ? "hoje" : day === dayKey.format(new Date(now.getTime() - DAY)) ? "ontem" : dayMonth.format(date);
  return `${prefix} ${clock.format(date).replace(":", "h")}`;
}

/** "há 12 min", "há 3 h", "ontem", "há 5 dias". */
function ago(value: string | null, now: Date) {
  if (!value) return "sem troca";
  const diff = now.getTime() - new Date(value).getTime();
  if (diff < 60 * 60 * 1000) return `há ${Math.max(1, Math.round(diff / 60000))} min`;
  if (dayKey.format(new Date(value)) === dayKey.format(now)) return `há ${Math.round(diff / 3600000)} h`;
  if (dayKey.format(new Date(value)) === dayKey.format(new Date(now.getTime() - DAY))) return "ontem";
  return `há ${Math.max(2, Math.round(diff / DAY))} dias`;
}

function days(count: number) {
  return `${count} ${count === 1 ? "dia" : "dias"}`;
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}

function whatsappPill(state: PortfolioWhatsApp, now: Date) {
  if (state.state === "silent") {
    const at = new Date(state.lastAt);
    const day = dayKey.format(at) === dayKey.format(new Date(now.getTime() - DAY)) ? "ontem" : dayKey.format(at) === dayKey.format(now) ? "hoje" : dayMonth.format(at);
    return { className: s.pillWarning, text: `WhatsApp sem registrar desde ${day} ${hourLabel(at)}` };
  }
  if (state.state === "disconnected") return { className: s.pillDanger, text: "WhatsApp desconectado" };
  if (state.state === "never") return { className: s.pillDanger, text: "WhatsApp nunca conectado" };
  return { className: "", text: state.lastAt ? `WhatsApp registrando · última ${ago(state.lastAt, now)}` : "WhatsApp registrando" };
}

function stageLabel(lead: PortfolioLead) {
  return LEAD_STATUS_LABELS[lead.status] ?? lead.status;
}

function subLine(lead: PortfolioLead, now: Date) {
  if (lead.status === "converted") return lead.stageEnteredAt ? `venda em ${dayMonth.format(new Date(lead.stageEnteredAt))}` : "venda registrada";
  if (lead.status === "lost") return "marcado como perdido";
  if (lead.group === "nocontact") {
    const received = lead.assignedAt ? Math.max(0, Math.floor((now.getTime() - new Date(lead.assignedAt).getTime()) / DAY)) : null;
    return received === null ? "sem data de entrada" : received === 0 ? "recebido hoje" : `recebido há ${days(received)}`;
  }
  return lead.daysAtStage === null ? "sem data na etapa" : `${days(lead.daysAtStage)} na etapa`;
}

function aiText(lead: PortfolioLead) {
  if (lead.group === "nocontact") return "Nenhuma mensagem do corretor registrada no CRM.";
  if (lead.group === "few") return `Poucas mensagens para a IA ler (${lead.messageCount}). A leitura sai a partir de ${PORTFOLIO_LIMITS.fewMessages}.`;
  return lead.ai.directorBrief ?? lead.ai.summary ?? "A IA ainda não leu esta conversa.";
}

function groupClass(group: PortfolioGroup | null) {
  if (group === "closing") return `${s.group} ${s.groupClosing}`;
  if (group === "converted") return `${s.group} ${s.groupConverted}`;
  if (group === "nocontact" || group === "few") return `${s.group} ${s.groupFaint}`;
  return s.group;
}

function groupLabel(lead: PortfolioLead) {
  return lead.group ? PORTFOLIO_GROUP_LABELS[lead.group] : stageLabel(lead);
}

export function BrokerPortfolioView({ broker, data, profileHref, postSaleHref, conversationsHref, conversationMode, canCheck }: {
  broker: PortfolioBroker;
  data: BrokerPortfolioData;
  profileHref: string;
  /** Aba Pós-venda: só aparece para quem pode ler o pós-venda (diretor, gestor e supervisor da equipe). */
  postSaleHref?: string;
  conversationsHref: string;
  /** Conversa de um lead no caminho de quem vê: equipe em /mensagens, demais em /conversas. */
  conversationMode: "team" | "inbox";
  canCheck: boolean;
}) {
  const now = useMemo(() => new Date(data.generatedAt), [data.generatedAt]);
  const [checks, setChecks] = useState<Record<string, { at: string; byName: string }>>({});
  const leads = useMemo(() => data.leads.map((lead) => checks[lead.id] ? { ...lead, review: null, checked: checks[lead.id] } : lead), [data.leads, checks]);
  const reviewLeads = leads.filter((lead) => lead.review);
  const tableLeads = leads.filter((lead) => lead.group && !lead.review);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(reviewLeads[0]?.id ?? tableLeads[0]?.id ?? null);
  const drawerRef = useRef<HTMLElement>(null);

  const counts = useMemo(() => {
    const result: Record<Filter, number> = { all: 0, closing: 0, negotiation: 0, converted: 0, nocontact: 0, few: 0 };
    for (const lead of tableLeads) { result.all += 1; result[lead.group!] += 1; }
    return result;
  }, [tableLeads]);
  const term = query.trim().toLocaleLowerCase("pt-BR");
  const visible = tableLeads.filter((lead) => (filter === "all" || lead.group === filter) && (!term || lead.name.toLocaleLowerCase("pt-BR").includes(term)));
  const totalPages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const current = Math.min(page, totalPages);
  const pageRows = visible.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const selected = leads.find((lead) => lead.id === selectedId) ?? null;
  const pill = whatsappPill(data.whatsapp, now);
  const converted = counts.converted;
  const periodLabel = data.period === "all" ? "desde o início" : `nos últimos ${data.period} dias`;

  function pick(id: string) {
    setSelectedId(id);
    if (window.matchMedia("(max-width: 1100px)").matches) window.setTimeout(() => drawerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 0);
  }

  const meta = [broker.code ? `Cód. ${broker.code}` : null, broker.branchName ? `Unidade ${broker.branchName}` : null].filter(Boolean).join(" · ");

  return (
    <div className={s.page}>
      <Link className={s.back} href="/equipe">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>Equipe
      </Link>

      <div className={s.head}>
        <div className={s.who}>
          <div className={s.avatar} aria-hidden="true">{initials(broker.name)}</div>
          <div>
            <h1 className={s.title}>{broker.name}</h1>
            <p className={s.meta}>{meta}{broker.supervisorName ? <span className={s.metaSupervisor}>{meta ? " · " : ""}Supervisão {broker.supervisorName}</span> : null}</p>
          </div>
        </div>
        <div className={s.headActions}>
          <span className={`${s.pill} ${pill.className}`}>{pill.text}</span>
          <Link className={s.outline} href={conversationsHref}>Abrir conversas</Link>
        </div>
      </div>

      <BrokerSectionTabs active="carteira" carteiraHref={`/equipe/${encodeURIComponent(broker.id)}`} profileHref={profileHref} postSaleHref={postSaleHref} />

      <div className={s.kpis}>
        <div className={`${s.kpi} ${s.kpiPortfolio}`}><p>Na carteira</p><b>{counts.all + reviewLeads.length}</b><span>{counts.all - converted} ativos</span></div>
        <div className={s.kpi}><p>Em negociação</p><b>{counts.negotiation}</b><span>{data.counts.cooling} esfriando</span></div>
        <div className={s.kpi}><p>Em fechamento</p><b>{counts.closing}</b><span>{data.counts.closingStale} sem troca há 3 dias</span></div>
        <div className={s.kpi}><p>Convertidos<span className={s.mobileOnly}> {data.period === "all" ? "" : `${data.period} dias`}</span></p><b>{converted}</b><span>{periodLabel}</span></div>
        <div className={`${s.kpi} ${s.kpiWarning}`}><p>Em análise</p><b>{reviewLeads.length}</b><span>para conferir</span></div>
      </div>

      <div className={s.split}>
        <div>
          <section className={s.card} aria-labelledby="carteira-analise">
            <div className={s.cardHead}>
              <h2 id="carteira-analise">Em análise do supervisor <span className={s.count}>{reviewLeads.length}</span></h2>
              <span className={s.cardNote}>Sinais que pedem conferência, não acusação</span>
            </div>
            {reviewLeads.length === 0 ? (
              <p className={s.cardEmpty}>Nada para conferir. Nenhum lead com sinal de venda fora do CRM ou conversa que parou de registrar.</p>
            ) : reviewLeads.map((lead) => (
              <button key={lead.id} type="button" className={s.review} aria-pressed={selectedId === lead.id} onClick={() => pick(lead.id)}>
                <span><b>{lead.name}</b><small className={s.stageLine}>{stageLabel(lead)} · {subLine(lead, now)}</small></span>
                <span><span className={s.reason}>{REVIEW_REASON_LABELS[lead.review!.reason]}</span><small className={s.why}>{lead.review!.why}</small></span>
                <span className={s.when}>{ago(lead.review!.signalAt ?? lead.lastExchangeAt, now)}</span>
              </button>
            ))}
          </section>

          <div className={s.bar}>
            <div className={s.chips} role="group" aria-label="Grupo">
              {CHIPS.map(([value, label]) => (
                <button key={value} type="button" className={s.chip} aria-pressed={filter === value} onClick={() => { setFilter(value); setPage(1); }}>{label} {counts[value]}</button>
              ))}
            </div>
            <div className={s.tools}>
              <div className={s.seg} role="group" aria-label="Período dos convertidos">
                {PERIODS.map(([value, label, param]) => (
                  <Link key={value} href={`?periodo=${param}`} scroll={false} aria-current={data.period === value ? "true" : undefined}>{label}</Link>
                ))}
              </div>
              <label className={s.searchLabel}>
                <span className={s.srOnly}>Buscar cliente</span>
                <input className={s.search} type="search" placeholder="Buscar cliente" value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} />
              </label>
            </div>
          </div>

          <div className={s.tableCard}>
            {tableLeads.length === 0 ? (
              <div className={s.empty}><h3>Nenhum lead na carteira</h3><p>Os leads aparecem aqui quando a distribuição entrega o primeiro para este corretor.</p></div>
            ) : visible.length === 0 ? (
              <div className={s.empty}><h3>Nenhum lead neste filtro</h3><p>Tente outro grupo, período ou busca.</p></div>
            ) : (
              <>
                <div className={s.scroll}>
                  <table className={s.table} aria-label="Leads do corretor">
                    <thead><tr><th>Cliente</th><th>Grupo</th><th>Etapa</th><th>Leitura da IA</th><th className={s.right}>Última conversa</th></tr></thead>
                    <tbody>
                      {pageRows.map((lead) => (
                        <tr key={lead.id} tabIndex={0} aria-selected={selectedId === lead.id} onClick={() => pick(lead.id)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); pick(lead.id); } }}>
                          <td className={s.client}><b>{lead.name}</b><small>{subLine(lead, now)}</small></td>
                          <td><span className={groupClass(lead.group)}>{groupLabel(lead)}</span></td>
                          <td className={s.stage}>{stageLabel(lead)}</td>
                          <td className={s.aiCell}><span title={aiText(lead)}>{aiText(lead)}</span></td>
                          <td className={s.last}>{ago(lead.lastExchangeAt, now)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className={s.mlist}>
                  {pageRows.map((lead) => (
                    <button key={lead.id} type="button" className={s.mrow} aria-pressed={selectedId === lead.id} onClick={() => pick(lead.id)}>
                      <b>{lead.name}</b>
                      <span className={s.when}>{ago(lead.lastExchangeAt, now)}</span>
                      <span className={groupClass(lead.group)}>{groupLabel(lead)} · {stageLabel(lead)}</span>
                      <span className={s.mai}>{aiText(lead)}</span>
                    </button>
                  ))}
                </div>
                <div className={s.foot}>
                  <span>Mostrando {pageRows.length} de {visible.length}</span>
                  {totalPages > 1 ? (
                    <span className={s.pager}>
                      <button type="button" aria-label="Página anterior" disabled={current <= 1} onClick={() => setPage(current - 1)}>‹</button>
                      <span>{current} de {totalPages}</span>
                      <button type="button" aria-label="Próxima página" disabled={current >= totalPages} onClick={() => setPage(current + 1)}>›</button>
                    </span>
                  ) : <span>1 de 1</span>}
                </div>
              </>
            )}
          </div>
        </div>

        {selected ? (
          <PortfolioDrawer
            ref={drawerRef}
            lead={selected}
            now={now}
            conversationHref={conversationMode === "team" ? `/mensagens/${selected.id}` : `/conversas?leadId=${encodeURIComponent(selected.id)}`}
            canCheck={canCheck && data.reviewsReady}
            onChecked={(at) => setChecks((prev) => ({ ...prev, [selected.id]: at }))}
          />
        ) : null}
      </div>
    </div>
  );
}

function PortfolioDrawer({ ref, lead, now, conversationHref, canCheck, onChecked }: {
  ref: React.Ref<HTMLElement>;
  lead: PortfolioLead;
  now: Date;
  conversationHref: string;
  canCheck: boolean;
  onChecked: (check: { at: string; byName: string }) => void;
}) {
  const [timeline, setTimeline] = useState<{ leadId: string; events: NegotiationTimelineEvent[] } | null>(null);
  const [justChecked, setJustChecked] = useState<{ at: string; byName: string } | null>(null);
  const savedCheck = useRef<{ at: string; byName: string } | null>(null);
  const review = lead.review;

  useEffect(() => {
    let alive = true;
    setJustChecked(null);
    getPortfolioTimelineAction(lead.id)
      .then((result) => { if (alive) setTimeline({ leadId: lead.id, events: result.success ? result.events : [] }); })
      .catch(() => { if (alive) setTimeline({ leadId: lead.id, events: [] }); });
    return () => { alive = false; };
  }, [lead.id]);

  const loading = timeline?.leadId !== lead.id;
  const events = loading ? [] : [...timeline!.events].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 3);
  const items = events.length ? events.map((event) => ({ key: event.id, at: dayMonth.format(new Date(event.at)), text: event.label })) : lead.assignedAt ? [{ key: "assigned", at: dayMonth.format(new Date(lead.assignedAt)), text: "Lead recebido" }] : [];
  const checked = justChecked ?? lead.checked;
  const checkedLabel = checked ? `Conferido por ${checked.byName} em ${dayMonth.format(new Date(checked.at))} ${clock.format(new Date(checked.at)).replace(":", "h")}` : null;

  return (
    <aside ref={ref} className={s.drawer} aria-label="Detalhe do lead">
      <h2>{lead.name}</h2>
      <p className={s.drawerSub}>{review ? "Em análise" : groupLabel(lead)} · {stageLabel(lead)}</p>
      {review && !justChecked ? (
        <div className={s.flag}>
          <p>Em análise: {REVIEW_REASON_LABELS[review.reason]}</p>
          <p>{review.evidence}</p>
        </div>
      ) : null}
      {checkedLabel ? (
        <div className={s.checked}>
          <p>{checkedLabel}</p>
          <p>Sai de Em análise. Volta só se aparecer um sinal novo.</p>
        </div>
      ) : null}
      <dl className={s.dl}>
        <dt>Na carteira desde</dt><dd>{lead.assignedAt ? dayMonth.format(new Date(lead.assignedAt)) : "sem data"}</dd>
        <dt>Última do cliente</dt><dd>{stamp(lead.lastCustomerMessageAt, now)}</dd>
        <dt>Última do corretor</dt><dd>{stamp(lead.lastBrokerMessageAt, now)}</dd>
        <dt>Mensagens no CRM</dt><dd>{lead.messageCount}</dd>
      </dl>
      <div className={s.ai}><p>Leitura da IA</p>{aiText(lead)}</div>
      {loading ? (
        <div aria-label="Carregando"><div className={s.tlSkeleton} style={{ width: "60%" }} /><div className={s.tlSkeleton} style={{ width: "85%" }} /></div>
      ) : items.length ? (
        <ol className={s.tl}>
          {items.map((item) => <li key={item.key}><time>{item.at}</time><span>{item.text}</span></li>)}
        </ol>
      ) : null}
      {review && canCheck && !lead.checked ? (
        <LiteActionButton
          className={s.checkWrap}
          buttonClassName={s.checkButton}
          busyLabel="Marcando…"
          doneLabel="Conferido"
          keeps="O lead continua em análise."
          errorFallback="Não consegui marcar como conferido agora."
          onAction={async () => {
            const result = await markPortfolioCheckedAction({ leadId: lead.id, reason: review.reason });
            if (!result.success) return { ok: false, message: result.error };
            savedCheck.current = { at: result.checkedAt, byName: result.byName };
            setJustChecked(savedCheck.current);
            return { ok: true };
          }}
          onDone={() => { if (savedCheck.current) onChecked(savedCheck.current); }}
        >
          Marcar como conferido
        </LiteActionButton>
      ) : null}
      <div className={s.drawerLinks}>
        <Link href={conversationHref}>Abrir conversa</Link>
        <Link href={`/leads/${lead.id}`}>Ver lead</Link>
      </div>
    </aside>
  );
}

/** Abas Carteira | Pós-venda | Perfil do corretor (artifact "Carteira do corretor"; Pós-venda para diretor, gestor e supervisor). */
export function BrokerSectionTabs({ active, carteiraHref, profileHref, postSaleHref }: { active: "carteira" | "pos-venda" | "adiantamentos" | "perfil"; carteiraHref: string; profileHref: string; postSaleHref?: string }) {
  // Adiantamentos (11/12/2026): os pedidos e as propostas ligados ao perfil do corretor.
  const advancesHref = `${carteiraHref.split("?")[0]}?aba=adiantamentos`;
  return (
    <nav className={s.tabs} aria-label="Seções do corretor">
      <Link className={s.tab} href={carteiraHref} aria-current={active === "carteira" ? "page" : undefined}>Carteira</Link>
      {postSaleHref ? <Link className={s.tab} href={postSaleHref} aria-current={active === "pos-venda" ? "page" : undefined}>Pós-venda</Link> : null}
      <Link className={s.tab} href={advancesHref} aria-current={active === "adiantamentos" ? "page" : undefined}>Adiantamentos</Link>
      <Link className={s.tab} href={profileHref} aria-current={active === "perfil" ? "page" : undefined}>Perfil</Link>
    </nav>
  );
}

export function BrokerProfileTabsBar({ brokerId, showPostSale = false }: { brokerId: string; showPostSale?: boolean }) {
  const base = `/equipe/${encodeURIComponent(brokerId)}`;
  return <div className={s.tabsBar}><BrokerSectionTabs active="perfil" carteiraHref={base} profileHref={`${base}?aba=perfil`} postSaleHref={showPostSale ? `${base}?aba=pos-venda` : undefined} /></div>;
}
