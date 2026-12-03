"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

import { retryRequestEntryAction, updatePaymentAction } from "../actions";
import { KIND_LABEL } from "../contracts";
import { formatCents, formatDayGroup, formatMonth, shiftMonth, todayIso } from "../format";
import type { RequestListItem } from "../service";
import { IconBack, IconDots, IconDownload, IconNext } from "./icons";
import styles from "./requests.module.css";

const cx = (...names: Array<string | false | null | undefined>) => names.filter(Boolean).map((name) => styles[name as string] ?? name).join(" ");

type View = "dia" | "mes";

function addDays(iso: string, days: number) {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return date.toISOString().slice(0, 10);
}

function count(n: number) {
  return `${n} ${n === 1 ? "pagamento" : "pagamentos"}`;
}

function sum(items: RequestListItem[]) {
  return items.reduce((total, item) => total + item.amountCents, 0);
}

const ERP_STAGE: Record<NonNullable<RequestListItem["erp"]>["stage"], string> = {
  conferencia: "Conferência no ERP",
  aprovado: "Aprovado no ERP",
  repasse: "Em repasse",
  quitado: "Pago",
  recusado: "Recusado no ERP",
};

/** A baixa é sempre no ERP: a situação mostra onde o pagamento está lá. */
function situation(item: RequestListItem, today: string) {
  if (item.status === "paid") return { label: "Pago", tone: "ok" };
  if (!item.erp) return { label: "Falta lançar no ERP", tone: "bad" };
  if (item.erp.stage === "recusado") return { label: ERP_STAGE.recusado, tone: "bad" };
  if (item.paymentDueDate && item.paymentDueDate < today) return { label: "Atrasado", tone: "bad" };
  if (item.paymentDueDate === today) return { label: "Marcado para hoje", tone: "warn" };
  return { label: ERP_STAGE[item.erp.stage], tone: "neu" };
}

/** Tela 12: pagamentos aprovados pela data prevista, por dia ou por mês, com o relatório do dia. */
export function PaymentsBoard({ items, month, view, error }: { items: RequestListItem[]; month: string; view: View; error: string | null }) {
  const router = useRouter();
  const pathname = usePathname();
  const today = todayIso();
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [reportMenu, setReportMenu] = useState(false);
  const [notice, setNotice] = useState<{ text: string; bad: boolean } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const dateInput = useRef<HTMLInputElement>(null);
  const [rescheduling, setRescheduling] = useState<RequestListItem | null>(null);

  useEffect(() => {
    if (!menuFor && !reportMenu) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent && event.key !== "Escape") return;
      if (event instanceof MouseEvent && (event.target as HTMLElement).closest("[data-keep-menu]")) return;
      setMenuFor(null);
      setReportMenu(false);
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", close);
    };
  }, [menuFor, reportMenu]);

  const go = (next: { mes?: string; visao?: View }) => {
    const search = new URLSearchParams({ mes: next.mes ?? month, visao: next.visao ?? view });
    // Menus Adiantamentos e Comissões do Financeiro: o tipo continua ao trocar de mês ou de visão.
    const tipo = new URLSearchParams(window.location.search).get("tipo");
    if (tipo) search.set("tipo", tipo);
    router.push(`${pathname}?${search.toString()}`, { scroll: false });
  };

  const scheduled = items.filter((item) => item.status === "approved");
  const todayItems = items.filter((item) => item.paymentDueDate === today);
  const nextWeek = scheduled.filter((item) => item.paymentDueDate && item.paymentDueDate > today && item.paymentDueDate <= addDays(today, 7));
  const inMonth = items.filter((item) => item.paymentDueDate?.startsWith(month));
  const paidInMonth = items.filter((item) => item.status === "paid" && item.paidAt && todayIso(new Date(item.paidAt)).startsWith(month));

  const groups = useMemo(() => {
    const source = view === "dia" ? inMonth : items;
    const keyOf = (item: RequestListItem) => (view === "dia" ? item.paymentDueDate ?? "" : (item.paymentDueDate ?? "").slice(0, 7));
    const map = new Map<string, RequestListItem[]>();
    for (const item of [...source].sort((a, b) => (a.paymentDueDate ?? "").localeCompare(b.paymentDueDate ?? "") || a.brokerName.localeCompare(b.brokerName))) {
      const key = keyOf(item);
      map.set(key, [...(map.get(key) ?? []), item]);
    }
    return [...map.entries()];
  }, [items, inMonth, view]);

  async function run(item: RequestListItem, action: "reschedule" | "erp", paymentDueDate?: string) {
    setMenuFor(null);
    setBusy(item.id);
    setNotice(null);
    const result = action === "erp" ? await retryRequestEntryAction({ id: item.id }) : await updatePaymentAction({ id: item.id, action, paymentDueDate });
    setBusy(null);
    if (!result.ok) return setNotice({ text: `${result.error} O pagamento continua como estava.`, bad: true });
    setNotice({ text: action === "erp" ? `${item.brokerName}: lançado no ERP para conferência.` : `${item.brokerName}: nova data salva. Aviso enviado.`, bad: false });
    router.refresh();
  }

  const strip: Array<[string, number, number]> = [
    ["Marcados para hoje", sum(todayItems), todayItems.length],
    ["Próximos 7 dias", sum(nextWeek), nextWeek.length],
    ["Previstos no mês", sum(inMonth), inMonth.length],
    ["Pagos no mês", sum(paidInMonth), paidInMonth.length],
  ];
  const monthName = formatMonth(month).split(" ")[0];

  return (
    <main className={cx("r", "pg", "desk")}>
      <header className={styles.top}>
        <div><h1 className={styles.h1}>Pagamentos</h1><p className={styles.sub}>Comissões e adiantamentos aprovados, pela data prevista.</p></div>
        <div className={styles.acts} style={{ flexWrap: "wrap" }}>
          <div className={styles.seg} role="radiogroup" aria-label="Agrupar">
            <button type="button" className={cx("sg", view === "dia" && "sgOn")} role="radio" aria-checked={view === "dia"} onClick={() => go({ visao: "dia" })}>Por dia</button>
            <button type="button" className={cx("sg", view === "mes" && "sgOn")} role="radio" aria-checked={view === "mes"} onClick={() => go({ visao: "mes" })}>Por mês</button>
          </div>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
          <button type="button" className={styles.ic} aria-label="Mês anterior" onClick={() => go({ mes: shiftMonth(month, -1) })}><IconBack /></button>
          <span className={cx("btn", "num")} style={{ cursor: "default" }}>{formatMonth(month)}</span>
          <button type="button" className={styles.ic} aria-label="Próximo mês" onClick={() => go({ mes: shiftMonth(month, 1) })}><IconNext /></button>
          </div>
          <div style={{ position: "relative" }} data-keep-menu>
            <button type="button" className={cx("cta", "sm")} aria-expanded={reportMenu} onClick={() => setReportMenu(!reportMenu)}><IconDownload /> Relatório de hoje</button>
            {reportMenu ? (
              <div className={styles.menu} style={{ top: 52, right: 0, width: 240 }} role="menu" aria-label="Relatório de hoje">
                <a className={styles.mi} role="menuitem" href={`/api/financeiro/pagamentos/relatorio?data=${today}&formato=xlsx`} style={{ textDecoration: "none" }}>Planilha (xlsx)<span>Para a empresa de pagamento</span></a>
                <a className={styles.mi} role="menuitem" href={`/api/financeiro/pagamentos/relatorio?data=${today}&formato=pdf`} style={{ textDecoration: "none" }}>PDF<span>Para conferir e arquivar</span></a>
              </div>
            ) : null}
          </div>
        </div>
      </header>
      <section className={styles.strip} aria-label="Resumo">
        {strip.map(([label, cents, n]) => (
          <div key={label} className={styles.st}><p className={styles.sl}>{label}</p><p className={styles.sv}>{formatCents(cents)}</p><p className={cx("sl", "num")}>{count(n)}</p></div>
        ))}
      </section>
      {notice ? <div className={cx("inline", notice.bad && "bad")} role={notice.bad ? "alert" : "status"}><span>{notice.text}</span></div> : null}
      <section className={styles.card} style={{ flex: 1 }}>
        {error ? (
          <div className={styles.empty}><p className={styles.et}>Não deu para carregar os pagamentos</p><p className={styles.es}>{error}</p><button type="button" className={styles.btn} onClick={() => router.refresh()}>Tentar de novo</button></div>
        ) : groups.length ? (
          <div className={styles.tableWrap}>
            <table>
              <thead><tr><th>Corretor</th><th>Cliente</th><th>Tipo</th><th>Operadora</th><th className={styles.right}>Valor</th><th>Aprovado por</th><th>Situação</th><th className={styles.right}><span className="sr-only">Ações</span></th></tr></thead>
              <tbody>
                {groups.map(([key, rows]) => (
                  <Fragment key={key}>
                    <tr><td colSpan={8} style={{ padding: 0, height: "auto" }}><div className={styles.dayg}><b>{view === "dia" ? formatDayGroup(key, today) : formatMonth(key)}</b><span>{count(rows.length)} · {formatCents(sum(rows))}</span></div></td></tr>
                    {rows.map((item) => {
                      const tag = situation(item, today);
                      return (
                        <tr key={item.id} aria-busy={busy === item.id}>
                          <td><div className={styles.who}><b>{item.brokerName}</b>{item.brokerCode ? <span className={styles.num}>Cód. {item.brokerCode}</span> : null}</div></td>
                          <td>{item.clientName}</td>
                          <td>{KIND_LABEL[item.kind]}</td>
                          <td>{item.carrierPlan.split(" · ")[0]}</td>
                          <td className={cx("right", "num")}>{formatCents(item.amountCents)}</td>
                          <td>{item.approvedBy ?? ""}</td>
                          <td><span className={cx("bd", `t-${tag.tone}`)}>{busy === item.id ? "Salvando…" : tag.label}</span></td>
                          <td className={styles.right} style={{ position: "relative", overflow: "visible" }} data-keep-menu>
                            <button type="button" className={styles.ellip} aria-label={`Ações de ${item.brokerName}`} aria-expanded={menuFor === item.id} onClick={() => setMenuFor(menuFor === item.id ? null : item.id)}><IconDots /></button>
                            {menuFor === item.id ? (
                              <div className={styles.menu} style={{ top: 44, right: 8, width: 240, textAlign: "left" }} role="menu" aria-label="Ações do pagamento">
                                {item.erp ? <Link className={styles.mi} role="menuitem" href={`/financeiro/lancamentos/${item.erp.entryId}`} style={{ textDecoration: "none" }}>Abrir no ERP<span>Baixa e repasse são feitos lá</span></Link> : null}
                                {!item.erp && item.status === "approved" ? <button type="button" className={styles.mi} role="menuitem" onClick={() => void run(item, "erp")}>Lançar no ERP</button> : null}
                                {item.status === "approved" && (!item.erp || item.erp.stage === "conferencia") ? <button type="button" className={styles.mi} role="menuitem" onClick={() => { setRescheduling(item); setMenuFor(null); window.setTimeout(() => dateInput.current?.showPicker?.(), 0); }}>Mudar a data prevista</button> : null}
                                <Link className={styles.mi} role="menuitem" href={`/financeiro/solicitacoes?aba=aprovadas&id=${item.id}`} style={{ textDecoration: "none" }}>Abrir solicitação</Link>
                              </div>
                            ) : null}
                          </td>
                        </tr>
                      );
                    })}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className={styles.empty}><p className={styles.et}>Nenhum pagamento previsto em {monthName?.toLowerCase()}</p><p className={styles.es}>Quando o financeiro aprovar uma solicitação, ela entra aqui na data prevista.</p></div>
        )}
        {groups.length && !error ? <div className={styles.foot}><span>{monthName}: {count(inMonth.length)} {inMonth.length === 1 ? "previsto" : "previstos"}</span><span className={styles.num}>{formatCents(sum(inMonth))}</span></div> : null}
      </section>
      <input
        ref={dateInput}
        type="date"
        aria-label="Nova data prevista"
        min={today}
        className="sr-only"
        value={rescheduling?.paymentDueDate ?? today}
        onChange={(event) => {
          const item = rescheduling;
          setRescheduling(null);
          if (item && event.target.value && event.target.value !== item.paymentDueDate) void run(item, "reschedule", event.target.value);
        }}
      />
    </main>
  );
}
