"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { LEAD_STATUS_LABELS } from "@/features/leads/lead-status-constants";
import { PostSaleCoverageBand } from "@/features/post-sale-audit/coverage-band";

import { BrokerSectionTabs, type PortfolioBroker } from "./broker-portfolio-view";
import { POST_SALE_CHANNEL_LABELS, summarizeBrokerPostSale, type BrokerPostSaleMessage } from "./post-sale-model";
import { getBrokerPostSaleConversationAction } from "./actions";
import type { BrokerPostSaleConversationMessage, BrokerPostSaleData } from "./post-sale-queries";
import type { PortfolioPeriod } from "./queries";
import s from "./broker-portfolio.module.css";
import p from "./broker-post-sale.module.css";

type Filter = "all" | "replied" | "silent" | "converted";
const PAGE_SIZE = 20;
const PERIODS: Array<[PortfolioPeriod, string, string]> = [["30", "30 dias", "30"], ["90", "90 dias", "90"], ["all", "Tudo", "tudo"]];

const sp = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", ...options });
const dayMonth = sp({ day: "2-digit", month: "2-digit" });
const clock = sp({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

function stamp(value: string | null) {
  if (!value) return "sem data";
  const date = new Date(value);
  return `${dayMonth.format(date)} ${clock.format(date).replace(":", "h")}`;
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}

function rate(value: number | null) {
  return value === null ? "sem base" : `${value}%`;
}

function channelLabel(message: BrokerPostSaleMessage) {
  return message.channel ? POST_SALE_CHANNEL_LABELS[message.channel] : "Sem canal";
}

function messageText(message: BrokerPostSaleMessage) {
  return message.text ?? message.kindLabel;
}

function yesNo(value: boolean | null) {
  return value === null ? "sem resposta" : value ? "sim" : "não";
}

const CLOSED_LABELS = { yes: "sim", no: "não", deciding: "ainda decidindo" } as const;

function ReplyBadge({ message }: { message: BrokerPostSaleMessage }) {
  return message.repliedAt
    ? <span className={`${s.group} ${s.groupConverted}`}>Respondida</span>
    : <span className={`${s.group} ${s.groupFaint}`}>Sem resposta</span>;
}

export function BrokerPostSaleView({ broker, data, carteiraHref, profileHref, postSaleHref, companyPostSaleHref = "/equipe/pos-venda" }: {
  broker: PortfolioBroker;
  /** null quando a leitura falhou. */
  data: BrokerPostSaleData | null;
  carteiraHref: string;
  profileHref: string;
  postSaleHref: string;
  /** Painel de pós-venda da empresa; null para quem não entra nele (supervisor). */
  companyPostSaleHref?: string | null;
}) {
  const router = useRouter();
  const messages = useMemo(() => data?.messages ?? [], [data]);
  const summary = useMemo(() => summarizeBrokerPostSale(messages), [messages]);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(messages[0]?.id ?? null);
  const drawerRef = useRef<HTMLElement>(null);

  const counts: Record<Filter, number> = {
    all: messages.length,
    replied: summary.responded,
    silent: messages.length - summary.responded,
    converted: messages.filter((message) => message.leadStatus === "converted").length,
  };
  const chips: Array<[Filter, string]> = [["all", "Todas"], ["replied", "Respondidas"], ["silent", "Sem resposta"], ["converted", "Viraram venda"]];
  const term = query.trim().toLocaleLowerCase("pt-BR");
  const visible = messages.filter((message) => {
    if (filter === "replied" && !message.repliedAt) return false;
    if (filter === "silent" && message.repliedAt) return false;
    if (filter === "converted" && message.leadStatus !== "converted") return false;
    return !term || message.leadName.toLocaleLowerCase("pt-BR").includes(term);
  });
  const totalPages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const current = Math.min(page, totalPages);
  const pageRows = visible.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const selected = messages.find((message) => message.id === selectedId) ?? null;
  const period = data?.period ?? "30";
  const periodLabel = period === "all" ? "desde o início" : `nos últimos ${period} dias`;
  const meta = [broker.code ? `Cód. ${broker.code}` : null, broker.branchName ? `Unidade ${broker.branchName}` : null].filter(Boolean).join(" · ");

  function pick(id: string) {
    setSelectedId(id);
    if (window.matchMedia("(max-width: 1100px)").matches) window.setTimeout(() => drawerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 0);
  }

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
          {companyPostSaleHref ? <Link className={s.outline} href={companyPostSaleHref}>Pós-venda da empresa</Link> : null}
        </div>
      </div>

      <BrokerSectionTabs active="pos-venda" carteiraHref={carteiraHref} profileHref={profileHref} postSaleHref={postSaleHref} />

      {data === null ? (
        <div className={s.tableCard} role="alert">
          <div className={s.empty}>
            <h3>Não consegui carregar o pós-venda deste corretor</h3>
            <p>A leitura do banco falhou agora. A carteira e o perfil continuam valendo.</p>
            <button type="button" className={p.retry} onClick={() => router.refresh()}>Tentar de novo</button>
          </div>
        </div>
      ) : (
        <>
          <div className={s.kpis}>
            <div className={s.kpi}><p>Mensagens enviadas</p><b>{summary.sent}</b><span>para {summary.leads} {summary.leads === 1 ? "cliente" : "clientes"}</span></div>
            <div className={s.kpi}><p>Taxa de contato</p><b>{rate(summary.contactRate)}</b><span>{summary.responded} de {summary.sent} respondidas</span></div>
            <div className={s.kpi}><p>Cliente confirmou contato</p><b>{rate(summary.attendanceRate)}</b><span>{summary.attended} de {summary.attendanceAnswered} · {summary.noContact} sem contato</span></div>
            <div className={s.kpi}><p>Viraram venda</p><b>{summary.converted}</b><span>{rate(summary.conversionRate)} de {summary.leads} {summary.leads === 1 ? "cliente" : "clientes"}</span></div>
            <div className={s.kpi}><p>Nota média</p><b>{summary.averageRating === null ? "sem nota" : summary.averageRating.toLocaleString("pt-BR")}</b><span>{summary.ratingCount} {summary.ratingCount === 1 ? "nota" : "notas"} · {summary.openAlerts} {summary.openAlerts === 1 ? "alerta aberto" : "alertas abertos"}</span></div>
          </div>

          <PostSaleCoverageBand coverage={data.coverage ?? null} periodText={periodLabel} showBroker={false} />

          <div className={s.split}>
            <div>
              <div className={s.bar}>
                <div className={s.chips} role="group" aria-label="Resposta">
                  {chips.map(([value, label]) => (
                    <button key={value} type="button" className={s.chip} aria-pressed={filter === value} onClick={() => { setFilter(value); setPage(1); }}>{label} {counts[value]}</button>
                  ))}
                </div>
                <div className={s.tools}>
                  <div className={s.seg} role="group" aria-label="Período das mensagens">
                    {PERIODS.map(([value, label, param]) => (
                      <Link key={value} href={`?aba=pos-venda&periodo=${param}`} scroll={false} aria-current={period === value ? "true" : undefined}>{label}</Link>
                    ))}
                  </div>
                  <label className={s.searchLabel}>
                    <span className={s.srOnly}>Buscar cliente</span>
                    <input className={s.search} type="search" placeholder="Buscar cliente" value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} />
                  </label>
                </div>
              </div>

              <div className={s.tableCard}>
                {messages.length === 0 ? (
                  <div className={s.empty}><h3>Nenhuma mensagem de pós-contato {periodLabel}</h3><p>Elas aparecem aqui quando a régua de pós-venda ou um envio manual fala com um cliente deste corretor.</p></div>
                ) : visible.length === 0 ? (
                  <div className={s.empty}><h3>Nenhuma mensagem neste filtro</h3><p>Tente outro filtro, período ou busca.</p></div>
                ) : (
                  <>
                    <div className={s.scroll}>
                      <table className={s.table} aria-label="Mensagens de pós-contato">
                        <thead><tr><th>Cliente</th><th>Enviada</th><th>Canal</th><th>Mensagem</th><th className={s.right}>Resposta</th></tr></thead>
                        <tbody>
                          {pageRows.map((message) => (
                            <tr key={message.id} tabIndex={0} aria-selected={selectedId === message.id} onClick={() => pick(message.id)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); pick(message.id); } }}>
                              <td className={s.client}><b>{message.leadName}</b><small>{LEAD_STATUS_LABELS[message.leadStatus] ?? message.leadStatus}</small></td>
                              <td className={p.date}>{stamp(message.sentAt)}</td>
                              <td className={p.channel}>{channelLabel(message)}</td>
                              <td><span className={p.msg}>{messageText(message)}</span></td>
                              <td className={s.last}><ReplyBadge message={message} /></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className={s.mlist}>
                      {pageRows.map((message) => (
                        <button key={message.id} type="button" className={s.mrow} aria-pressed={selectedId === message.id} onClick={() => pick(message.id)}>
                          <b>{message.leadName}</b>
                          <span className={s.when}>{stamp(message.sentAt)}</span>
                          <span className={s.group}>{channelLabel(message)} · {message.repliedAt ? "respondida" : "sem resposta"}</span>
                          <span className={s.mai}>{messageText(message)}</span>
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
                    {data.truncated ? <p className={p.truncated}>Mostrando as {messages.length} mais recentes. Escolha um período menor para ver as anteriores.</p> : null}
                  </>
                )}
              </div>
            </div>

            {selected ? <PostSaleDrawer key={selected.id} ref={drawerRef} message={selected} companyPostSaleHref={companyPostSaleHref} /> : null}
          </div>
        </>
      )}
    </div>
  );
}

function PostSaleDrawer({ ref, message, companyPostSaleHref }: { ref: React.Ref<HTMLElement>; message: BrokerPostSaleMessage; companyPostSaleHref: string | null }) {
  return (
    <aside ref={ref} className={s.drawer} aria-label="Detalhe da mensagem">
      <h2>{message.leadName}</h2>
      <p className={s.drawerSub}>{message.kindLabel} · {channelLabel(message)}</p>
      {message.openAlert ? (
        <div className={s.flag}>
          <p>Alerta aberto no pós-venda</p>
          <p>{companyPostSaleHref ? "A resposta do cliente pede atenção. Trate em Pós-venda da empresa." : "A resposta do cliente pede atenção. A diretoria ou o gestor tratam no pós-venda da empresa."}</p>
        </div>
      ) : null}
      <dl className={s.dl}>
        <dt>Enviada</dt><dd>{stamp(message.sentAt)}</dd>
        <dt>Respondida</dt><dd>{message.repliedAt ? stamp(message.repliedAt) : "sem resposta"}</dd>
        <dt>Confirmou contato</dt><dd>{yesNo(message.contacted)}</dd>
        <dt>Diz que fechou</dt><dd>{message.closedAnswer ? CLOSED_LABELS[message.closedAnswer] : "sem resposta"}</dd>
        <dt>Nota</dt><dd>{message.rating ?? "sem nota"}</dd>
        <dt>Situação do lead</dt><dd>{message.leadStatus === "converted" && message.convertedAt ? `venda em ${dayMonth.format(new Date(message.convertedAt))}` : LEAD_STATUS_LABELS[message.leadStatus] ?? message.leadStatus}</dd>
      </dl>
      {message.repliedAt ? <PostSaleConversation message={message} /> : <div className={s.ai}><p>Mensagem enviada</p><span className={p.fullText}>{messageText(message)}</span></div>}
      <div className={s.drawerLinks}>
        <Link href={`/leads/${message.leadId}`}>Ver lead</Link>
        {companyPostSaleHref ? <Link href={companyPostSaleHref}>Abrir pós-venda</Link> : null}
      </div>
    </aside>
  );
}

const WHO_LABEL: Record<BrokerPostSaleConversationMessage["who"], string> = { client: "Cliente", survey: "Pós-venda", team: "Equipe" };

/** Resposta do cliente e a conversa a partir do envio (10/12/2026). */
function PostSaleConversation({ message }: { message: BrokerPostSaleMessage }) {
  const [state, setState] = useState<BrokerPostSaleConversationMessage[] | "loading" | { error: string }>("loading");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    void getBrokerPostSaleConversationAction(message.id)
      .then((result) => { if (active) setState(result.success ? result.messages : { error: result.error }); })
      .catch(() => { if (active) setState({ error: "Não consegui carregar a conversa agora." }); });
    return () => { active = false; };
  }, [message.id, attempt]);

  if (state === "loading") {
    return <div className={p.thread} aria-busy="true"><p className={p.threadNote} role="status">Carregando a conversa…</p></div>;
  }
  if (!Array.isArray(state)) {
    return (
      <div className={p.thread} role="alert">
        <p className={p.threadNote}>{state.error} Os dados acima continuam valendo.</p>
        <button type="button" className={p.retry} onClick={() => { setState("loading"); setAttempt((value) => value + 1); }}>Tentar de novo</button>
      </div>
    );
  }
  const firstReply = state.find((item) => item.direction === "in");
  return (
    <>
      {firstReply ? <div className={s.ai}><p>Resposta do cliente</p><span className={p.fullText}>{firstReply.body}</span></div> : null}
      <section className={p.thread} aria-label={`Conversa com ${message.leadName}`}>
        <h3 className={p.threadTitle}>Conversa</h3>
        {state.length ? (
          <ol className={p.bubbles} role="log">
            {state.map((item) => (
              <li key={item.id} className={item.direction === "in" ? p.bubbleIn : p.bubbleOut}>
                <span className={p.bubbleMeta}>{WHO_LABEL[item.who]} · <time dateTime={item.sentAt}>{stamp(item.sentAt)}</time></span>
                <span className={p.fullText}>{item.body}</span>
              </li>
            ))}
          </ol>
        ) : <p className={p.threadNote}>A conversa ainda não aparece no WhatsApp da equipe.</p>}
      </section>
    </>
  );
}
