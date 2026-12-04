"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Menu } from "@base-ui/react/menu";
import { usePathname, useRouter } from "next/navigation";

import { markRequestsPaidAction, retryRequestEntryAction, updatePaymentAction } from "../actions";
import { KIND_LABEL } from "../contracts";
import { formatCents, formatDayGroup, formatMonth, shiftMonth, todayIso } from "../format";
import type { RequestListItem } from "../service";
import { IconBack, IconDots, IconDownload, IconNext } from "./icons";
import { PendingsButton, splitPending, type Pending } from "./pendings";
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

type Fix = "entry" | "approve" | "date" | null;
type Situation = { label: string; tone: "ok" | "warn" | "bad" | "neu"; next: string; fix: Fix; why?: string };

/**
 * A solicitação aprovada já é o lançamento do financeiro (03/12/2026, pedido do diretor): a situação diz o motivo
 * quando algo trava, quem faz o próximo passo e, quando é o financeiro, a ação que resolve (no menu ⋯).
 */
export function situation(item: RequestListItem, today: string): Situation {
  if (item.status === "paid") return { label: "Pago", tone: "ok", next: "Nada a fazer", fix: null };
  if (!item.erp) {
    if (!item.paymentDueDate) return { label: "Sem data prevista", tone: "warn", next: "Financeiro define a data", fix: "date" };
    if (item.erpReviewRule) return { label: "Lançamento não criado", tone: "warn", next: "Financeiro envia para a conferência da Adm", fix: "entry", why: `A regra "${item.erpReviewRule}" exige a conferência da Adm.` };
    return { label: "Lançamento não criado", tone: "warn", next: "Financeiro cria e aprova", fix: "entry" };
  }
  if (item.erp.stage === "recusado") return { label: "Recusado na conferência", tone: "bad", next: "Financeiro corrige o lançamento", fix: null };
  if (item.erp.stage === "conferencia") {
    // Financeiro aprova sozinho (03/12/2026); só espera a Adm quando uma regra exige ou alguém pediu a conferência.
    const why = item.erpReview ?? (item.erpReviewRule ? `Conferência obrigatória pela regra "${item.erpReviewRule}".` : null);
    if (why) return { label: "Aguardando conferência", tone: "neu", next: "Adm ou diretor confere", fix: null, why };
    return { label: "Aguardando aprovação", tone: "warn", next: "Financeiro aprova o lançamento", fix: "approve" };
  }
  const late = item.paymentDueDate && item.paymentDueDate < today;
  if (item.erp.stage === "repasse") return { label: late ? "Atrasado" : "Em repasse", tone: late ? "bad" : "neu", next: "Financeiro dá a baixa do repasse", fix: null };
  if (item.erp.stage === "quitado") return { label: "Pago", tone: "ok", next: "Nada a fazer", fix: null };
  if (late) return { label: "Atrasado", tone: "bad", next: "Financeiro paga e dá a baixa", fix: null };
  if (item.paymentDueDate === today) return { label: "Marcado para hoje", tone: "warn", next: "Financeiro paga e dá a baixa", fix: null };
  return { label: "Pronto para pagar", tone: "neu", next: "Financeiro paga na data", fix: null };
}

/** Texto da ação e a linha de apoio no menu ⋯ e no "!". */
function fixLabel(fix: Exclude<Fix, null>, item: RequestListItem): [string, string] {
  if (fix === "date") return ["Definir a data prevista", "Com a data, o lançamento é criado"];
  if (item.erpReviewRule) return ["Enviar para conferência", `Regra "${item.erpReviewRule}": a Adm confere`];
  if (fix === "approve") return ["Aprovar o lançamento", "Fica pronto para pagar"];
  return ["Criar e aprovar o lançamento", "Sai aprovado, pronto para pagar"];
}

/** "Pedir conferência da Adm" vale enquanto o lançamento não foi aprovado e nenhuma regra já exige a Adm. */
function canAskReview(item: RequestListItem, tag: Situation) {
  return item.status === "approved" && Boolean(item.paymentDueDate) && (tag.fix === "entry" || tag.fix === "approve") && !item.erpReviewRule;
}

/** Dá para marcar como pago daqui: aprovada, com data, fora de repasse e sem conferência da Adm pendente. */
function payable(item: RequestListItem, tag: Situation) {
  if (item.status !== "approved" || !item.paymentDueDate) return false;
  if (!item.erp) return !item.erpReviewRule;
  if (item.erp.stage === "aprovado") return true;
  return item.erp.stage === "conferencia" && !tag.why;
}

/** Tela 12: pagamentos aprovados pela data prevista, por dia ou por mês, com o relatório do dia. */
export function PaymentsBoard({ items, month, view, error }: { items: RequestListItem[]; month: string; view: View; error: string | null }) {
  const router = useRouter();
  const pathname = usePathname();
  const today = todayIso();
  const [reportMenu, setReportMenu] = useState(false);
  const [notice, setNotice] = useState<{ text: string; bad: boolean } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const dateInput = useRef<HTMLInputElement>(null);
  const [rescheduling, setRescheduling] = useState<RequestListItem | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [paidOn, setPaidOn] = useState(today);
  const [paying, setPaying] = useState(false);

  useEffect(() => {
    if (!reportMenu) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent && event.key !== "Escape") return;
      if (event instanceof MouseEvent && (event.target as HTMLElement).closest("[data-keep-menu]")) return;
      setReportMenu(false);
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", close);
    };
  }, [reportMenu]);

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
    setBusy(item.id);
    setNotice(null);
    const result = action === "erp" ? await retryRequestEntryAction({ id: item.id }) : await updatePaymentAction({ id: item.id, action, paymentDueDate });
    setBusy(null);
    // Falha não vira aviso grande (03/12/2026): fica no "!" da linha, com o motivo e o próximo passo.
    if (!result.ok) return setRowErrors((current) => ({ ...current, [item.id]: `${result.error} O pagamento continua como estava.` }));
    setRowErrors((current) => { const next = { ...current }; delete next[item.id]; return next; });
    const erp = "approved" in result ? result as unknown as { warning: string | null; approved: boolean; review: string | null } : null;
    const warning = erp?.warning ?? null;
    const entry = !erp ? "lançamento em dia"
      : erp.approved ? "lançamento aprovado, pronto para pagar"
      : erp.review ? `lançamento enviado para a conferência da Adm (${erp.review.replace(/.$/, "")})`
      : "lançamento criado, ainda não aprovado";
    setNotice({ text: action === "erp" ? (warning ? `${item.brokerName}: ${entry}. O que ficou pendente está no "!" da linha.` : `${item.brokerName}: ${entry}.`) : `${item.brokerName}: nova data salva. Aviso enviado.`, bad: false });
    // Criado mas não aprovado por um erro: o motivo fica no "!" com "Tentar de novo".
    if (erp && !erp.approved && !erp.review && warning) setRowErrors((current) => ({ ...current, [item.id]: warning }));
    router.refresh();
  }

  async function markPaid(ids: string[], on: string) {
    if (!ids.length) return;
    setPaying(true);
    setBusy(ids.length === 1 ? ids[0]! : null);
    setNotice(null);
    const result = await markRequestsPaidAction({ ids, paidOn: on });
    setPaying(false);
    setBusy(null);
    if (!result.ok) return setNotice({ text: `${result.error} Nada foi marcado.`, bad: true });
    setRowErrors((current) => {
      const next = { ...current };
      for (const id of result.paid) delete next[id];
      for (const fail of result.failed) next[fail.id] = `${fail.error} Continua a pagar.`;
      return next;
    });
    setPicked(new Set());
    const paid = result.paid.length;
    const failed = result.failed.length;
    setNotice({
      text: paid && !failed ? (paid === 1 ? "Marcado como pago. Aviso enviado ao corretor." : `${paid} pagamentos marcados como pagos. Avisos enviados.`)
        : paid ? `${paid} ${paid === 1 ? "marcado" : "marcados"} como ${paid === 1 ? "pago" : "pagos"}; ${failed} não ${failed === 1 ? "deu" : "deram"}: o motivo está no "!" da linha.`
        : `Nenhum foi marcado: o motivo está no "!" da linha.`,
      bad: !paid,
    });
    router.refresh();
  }

  /** O que falta em cada linha, com quem resolve e a ação: mora no "!" ao lado do selo. */
  function pendingsOf(item: RequestListItem, tag: Situation): Pending[] {
    const list: Pending[] = [];
    const openDate = () => { setRescheduling(item); window.setTimeout(() => dateInput.current?.showPicker?.(), 0); };
    const busyRow = busy === item.id;
    const rowError = rowErrors[item.id];
    if (rowError) list.push({ ...splitPending(rowError), action: { label: "Tentar de novo", onClick: () => void run(item, "erp"), busy: busyRow } });
    if (tag.fix && item.status === "approved" && !(rowError && tag.fix === "entry")) {
      list.push({ what: tag.why ?? `${tag.label}.`, who: tag.next, action: { label: fixLabel(tag.fix, item)[0], onClick: tag.fix === "date" ? openDate : () => void run(item, "erp"), busy: busyRow } });
    } else if (!tag.fix && tag.why) {
      list.push({ what: tag.why, who: `${tag.next}. Depois, fica pronto para pagar.`, ...(item.erp ? { action: { label: "Abrir o lançamento", href: `/financeiro/lancamentos/${item.erp.entryId}` } } : {}) });
    } else if (!tag.fix && tag.tone === "bad") {
      list.push({ what: `${tag.label}.`, who: tag.next, ...(item.erp ? { action: { label: "Abrir o lançamento", href: `/financeiro/lancamentos/${item.erp.entryId}` } } : {}) });
    }
    if (item.salePending) {
      const action = !item.saleLinked
        ? (tag.fix === "entry" ? undefined : { label: "Tentar de novo", onClick: () => void run(item, "erp"), busy: busyRow })
        : item.leadId ? { label: "Abrir o cliente", href: `/leads/${item.leadId}` } : undefined;
      list.push({ ...splitPending(item.salePending), ...(action ? { action } : {}) });
    }
    return list;
  }

  const payableIds = groups.flatMap(([, rows]) => rows).filter((item) => payable(item, situation(item, today))).map((item) => item.id);
  const allPicked = payableIds.length > 0 && payableIds.every((id) => picked.has(id));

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
      {picked.size ? (
        <div className={styles.bulk} role="region" aria-label="Selecionados">
          <span><b className={styles.num}>{picked.size}</b> {picked.size === 1 ? "selecionado" : "selecionados"} · <span className={styles.num}>{formatCents(sum(items.filter((item) => picked.has(item.id))))}</span></span>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 8, marginLeft: "auto" }}><span className={styles.lab}>Pago em</span>
            <input className={styles.bulkDate} type="date" max={today} value={paidOn} disabled={paying} onChange={(event) => setPaidOn(event.target.value)} /></label>
          <button type="button" className={styles.btn} disabled={paying} onClick={() => setPicked(new Set())}>Limpar</button>
          <button type="button" className={cx("cta", "sm")} disabled={paying || !paidOn} aria-disabled={paying} onClick={() => void markPaid([...picked], paidOn)}>{paying ? "Marcando…" : picked.size === 1 ? "Marcar como pago" : `Marcar ${picked.size} como pagos`}</button>
        </div>
      ) : null}
      {notice ? <div className={cx("inline", notice.bad && "bad")} role={notice.bad ? "alert" : "status"}><span>{notice.text}</span></div> : null}
      <section className={styles.card} style={{ flex: 1 }}>
        {error ? (
          <div className={styles.empty}><p className={styles.et}>Não deu para carregar os pagamentos</p><p className={styles.es}>{error}</p><button type="button" className={styles.btn} onClick={() => router.refresh()}>Tentar de novo</button></div>
        ) : groups.length ? (
          <div className={styles.tableWrap}>
            <table>
              <thead><tr><th className={styles.pickCell}>{payableIds.length ? <label className={styles.pick}><input type="checkbox" aria-label="Selecionar todos que dá para marcar como pago" checked={allPicked} disabled={paying} onChange={() => setPicked(allPicked ? new Set() : new Set(payableIds))} /></label> : null}</th><th>Corretor</th><th>Cliente</th><th>Tipo</th><th>Operadora</th><th className={styles.right}>Valor</th><th>Aprovado por</th><th>Situação</th><th className={styles.right}><span className="sr-only">Ações</span></th></tr></thead>
              <tbody>
                {groups.map(([key, rows]) => (
                  <Fragment key={key}>
                    <tr><td colSpan={9} style={{ padding: 0, height: "auto" }}><div className={styles.dayg}><b>{view === "dia" ? formatDayGroup(key, today) : formatMonth(key)}</b><span>{count(rows.length)} · {formatCents(sum(rows))}</span></div></td></tr>
                    {rows.map((item) => {
                      const tag = situation(item, today);
                      return (
                        <tr key={item.id} aria-busy={busy === item.id}>
                          <td className={styles.pickCell}>{payable(item, tag) ? (
                            <label className={styles.pick}><input type="checkbox" aria-label={`Selecionar ${item.brokerName}, ${item.clientName}`} checked={picked.has(item.id)} disabled={paying}
                              onChange={(event) => setPicked((current) => { const next = new Set(current); if (event.target.checked) next.add(item.id); else next.delete(item.id); return next; })} /></label>
                          ) : null}</td>
                          <td><div className={styles.who}><b>{item.brokerName}</b>{item.brokerCode ? <span className={styles.num}>Cód. {item.brokerCode}</span> : null}</div></td>
                          <td>{item.clientName}</td>
                          <td>{KIND_LABEL[item.kind]}</td>
                          <td>{item.carrierPlan.split(" · ")[0]}</td>
                          <td className={cx("right", "num")}>{formatCents(item.amountCents)}</td>
                          <td>{item.approvedBy ?? ""}</td>
                          <td>
                            <div className={styles.sit} title={tag.next}>
                              <span className={cx("bd", `t-${tag.tone}`)}>{busy === item.id ? "Salvando…" : tag.label}</span>
                              <PendingsButton items={pendingsOf(item, tag)} subject={item.brokerName} />
                            </div>
                          </td>
                          <td className={styles.right}>
                            {/* Portal (03/12/2026): o menu abre por cima de tudo, sem ser cortado pela rolagem da tabela. */}
                            <Menu.Root>
                              <Menu.Trigger className={styles.ellip} aria-label={`Ações de ${item.brokerName}`}><IconDots /></Menu.Trigger>
                              <Menu.Portal>
                                <Menu.Positioner className="arc-venancor" data-skin="diretor" side="bottom" align="end" sideOffset={6} collisionPadding={12} style={{ zIndex: 60 }}>
                                  <Menu.Popup className={styles.menu} style={{ position: "static", width: 260, textAlign: "left" }} aria-label="Ações do pagamento">
                                    {payable(item, tag) ? <Menu.Item className={styles.mi} onClick={() => void markPaid([item.id], today)}>Marcar como pago<span>Pago hoje, sem conferência</span></Menu.Item> : null}
                                    {tag.fix && item.status === "approved" ? (
                                      <Menu.Item className={styles.mi} onClick={() => {
                                        if (tag.fix === "date") { setRescheduling(item); window.setTimeout(() => dateInput.current?.showPicker?.(), 0); } else void run(item, "erp");
                                      }}>{fixLabel(tag.fix, item)[0]}<span>{fixLabel(tag.fix, item)[1]}</span></Menu.Item>
                                    ) : null}
                                    {canAskReview(item, tag) ? <Menu.Item className={styles.mi} render={<Link href={`/financeiro/solicitacoes?aba=aprovadas&id=${item.id}&conferencia=1`} style={{ textDecoration: "none" }} />}>Pedir conferência da Adm<span>Diga o que a Adm deve conferir</span></Menu.Item> : null}
                                    {item.erp ? <Menu.Item className={styles.mi} render={<Link href={`/financeiro/lancamentos/${item.erp.entryId}`} style={{ textDecoration: "none" }} />}>Abrir o lançamento<span>Conferência, repasse e baixa</span></Menu.Item> : null}
                                    {item.status === "approved" && tag.fix !== "date" && (!item.erp || item.erp.stage === "conferencia") ? <Menu.Item className={styles.mi} onClick={() => { setRescheduling(item); window.setTimeout(() => dateInput.current?.showPicker?.(), 0); }}>Mudar a data prevista</Menu.Item> : null}
                                    <Menu.Item className={styles.mi} render={<Link href={`/financeiro/solicitacoes?aba=aprovadas&id=${item.id}`} style={{ textDecoration: "none" }} />}>Abrir solicitação</Menu.Item>
                                  </Menu.Popup>
                                </Menu.Positioner>
                              </Menu.Portal>
                            </Menu.Root>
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
