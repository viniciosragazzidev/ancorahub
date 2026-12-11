"use client";

/**
 * Aba "Adiantamentos" do perfil do corretor (11/12/2026): os pedidos de adiantamento dele, cada um com a proposta
 * em PDF, para a proposta ficar ligada ao perfil de quem vendeu. Mesmo visual da Carteira (cabeçalho, abas e tabela).
 */
import Link from "next/link";
import { useMemo, useState } from "react";

import { BROKER_STATUS_LABEL, type RequestStatus } from "@/features/erp/requests/contracts";
import type { BrokerAdvanceItem } from "@/features/erp/requests/broker-advances";
import { BrokerSectionTabs, type PortfolioBroker } from "./broker-portfolio-view";
import s from "./broker-portfolio.module.css";

const PAGE_SIZE = 20;
const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const shortDate = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Sao_Paulo" });

type Filter = "all" | "open" | "returned" | "paid";
const CHIPS: Array<[Filter, string]> = [["all", "Todos"], ["open", "Em análise"], ["returned", "Devolvidos"], ["paid", "Aprovados e pagos"]];
const OPEN: ReadonlySet<RequestStatus> = new Set(["supervisor_review", "finance_review", "manager_review"]);

function inFilter(item: BrokerAdvanceItem, filter: Filter) {
  if (filter === "open") return OPEN.has(item.status);
  if (filter === "returned") return item.status === "returned";
  if (filter === "paid") return item.status === "approved" || item.status === "paid";
  return true;
}

function statusClass(status: RequestStatus) {
  if (status === "approved" || status === "paid") return `${s.group} ${s.groupConverted}`;
  if (status === "returned") return `${s.group} ${s.groupReturned}`;
  if (status === "cancelled") return `${s.group} ${s.groupFaint}`;
  return `${s.group} ${s.groupClosing}`;
}

/** "AAAA-MM-DD" do vencimento vira data sem fuso; instantes saem no fuso de São Paulo. */
function dateText(value: string | null) {
  if (!value) return null;
  const at = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00-03:00`) : new Date(value);
  return Number.isNaN(at.getTime()) ? null : shortDate.format(at);
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}

export function BrokerAdvancesView({ broker, items, carteiraHref, profileHref, postSaleHref }: {
  broker: PortfolioBroker;
  /** null: a lista não carregou. */
  items: BrokerAdvanceItem[] | null;
  carteiraHref: string;
  profileHref: string;
  postSaleHref?: string;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const all = useMemo(() => items ?? [], [items]);
  const counts = useMemo(() => Object.fromEntries(CHIPS.map(([value]) => [value, all.filter((item) => inFilter(item, value)).length])) as Record<Filter, number>, [all]);
  const visible = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("pt-BR");
    return all.filter((item) => inFilter(item, filter) && (!needle || item.clientName.toLocaleLowerCase("pt-BR").includes(needle) || item.carrierPlan.toLocaleLowerCase("pt-BR").includes(needle)));
  }, [all, filter, query]);
  const totalPages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const current = Math.min(page, totalPages);
  const pageRows = visible.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const paidCents = all.filter((item) => item.status === "paid").reduce((sum, item) => sum + item.amountCents, 0);
  const openCents = all.filter((item) => OPEN.has(item.status) || item.status === "approved").reduce((sum, item) => sum + item.amountCents, 0);
  const withProposal = all.filter((item) => item.proposalHref).length;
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
      </div>

      <BrokerSectionTabs active="adiantamentos" carteiraHref={carteiraHref} profileHref={profileHref} postSaleHref={postSaleHref} />

      {items === null ? (
        <div className={s.tableCard}><div className={s.empty}><h3>Não consegui carregar os adiantamentos</h3><p>A conexão com o servidor caiu. Nada foi perdido. Recarregue a página para tentar de novo.</p></div></div>
      ) : (
        <>
          <div className={s.kpis}>
            <div className={`${s.kpi} ${s.kpiPortfolio}`}><p>Pedidos</p><b>{all.length}</b><span>{withProposal} com proposta</span></div>
            <div className={s.kpi}><p>Em análise</p><b>{counts.open}</b><span>com supervisor, financeiro ou gerente</span></div>
            <div className={s.kpi}><p>Devolvidos</p><b>{counts.returned}</b><span>esperando o corretor</span></div>
            <div className={s.kpi}><p>A receber</p><b>{currency.format(openCents / 100)}</b><span>em análise ou aprovado</span></div>
            <div className={s.kpi}><p>Pago</p><b>{currency.format(paidCents / 100)}</b><span>desde o início</span></div>
          </div>

          <div className={s.bar}>
            <div className={s.chips} role="group" aria-label="Situação">
              {CHIPS.map(([value, label]) => (
                <button key={value} type="button" className={s.chip} aria-pressed={filter === value} onClick={() => { setFilter(value); setPage(1); }}>{label} {counts[value]}</button>
              ))}
            </div>
            <div className={s.tools}>
              <label className={s.searchLabel}>
                <span className={s.srOnly}>Buscar cliente</span>
                <input className={s.search} type="search" placeholder="Buscar cliente" value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} />
              </label>
            </div>
          </div>

          <div className={s.tableCard}>
            {all.length === 0 ? (
              <div className={s.empty}><h3>Nenhum pedido de adiantamento</h3><p>Os pedidos aparecem aqui quando o corretor pede pelo app ou quando chegam por e-mail no nome dele.</p></div>
            ) : visible.length === 0 ? (
              <div className={s.empty}><h3>Nenhum pedido neste filtro</h3><p>Tente outra situação ou busca.</p></div>
            ) : (
              <>
                <div className={s.scroll}>
                  <table className={`${s.table} ${s.staticRows}`} aria-label="Pedidos de adiantamento do corretor">
                    <thead><tr><th>Cliente</th><th>Situação</th><th className={s.right}>Valor</th><th>Pedido em</th><th>Proposta</th></tr></thead>
                    <tbody>
                      {pageRows.map((item) => (
                        <tr key={item.id}>
                          <td className={s.client}>
                            {item.requestHref ? <Link href={item.requestHref} className={s.rowLink}><b>{item.clientName}</b></Link> : <b>{item.clientName}</b>}
                            {item.carrierPlan ? <small>{item.carrierPlan}</small> : null}
                          </td>
                          <td><span className={statusClass(item.status)}>{BROKER_STATUS_LABEL[item.status]}</span></td>
                          <td className={s.last}>{currency.format(item.amountCents / 100)}</td>
                          <td className={s.stage}>{dateText(item.submittedAt) ?? "Sem data"}</td>
                          <td>{item.proposalHref ? <a className={s.rowLink} href={item.proposalHref} target="_blank" rel="noreferrer">Ver proposta</a> : <span className={s.cardNote}>Sem proposta</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className={s.mlist}>
                  {pageRows.map((item) => (
                    <div key={item.id} className={s.mrow}>
                      {item.requestHref ? <Link href={item.requestHref} className={s.rowLink}><b>{item.clientName}</b></Link> : <b>{item.clientName}</b>}
                      <span className={s.when}>{currency.format(item.amountCents / 100)}</span>
                      <span className={statusClass(item.status)}>{BROKER_STATUS_LABEL[item.status]}{item.submittedAt ? ` · ${dateText(item.submittedAt)}` : ""}</span>
                      {item.proposalHref ? <a className={`${s.rowLink} ${s.mai}`} href={item.proposalHref} target="_blank" rel="noreferrer">Ver proposta</a> : <span className={`${s.cardNote} ${s.mai}`}>Sem proposta</span>}
                    </div>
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
        </>
      )}
    </div>
  );
}
