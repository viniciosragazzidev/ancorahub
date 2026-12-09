"use client";

import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { LiteActionButton } from "@/components/lite/controls";

import { PurgeButton } from "../../components/purge-button";
import { decideRequestAction, emailBodyAction, markRequestsPaidAction, purgeRequestAction, retryRequestEntryAction } from "../actions";
import {
  advanceRangeError,
  advanceRangeLabel,
  advanceRangeOptions,
  parseAdvanceRange,
  AUTHORIZER_LABEL,
  BROKER_STATUS_LABEL,
  BROKER_STATUS_TONE,
  KIND_LABEL,
  RETURN_CATEGORIES,
  type AdvancePlan,
  type AdvanceRange,
  type AuthorizerRole,
  type RequestStatus,
  type ReturnCategory,
} from "../contracts";
import { formatCents, formatDate, formatDayMonth, formatDueDate, formatWhen, formatWhenLower, initials, todayIso } from "../format";
import type { RequestDetail, RequestListItem } from "../service";
import { IconAlert, IconCalendar, IconCheck, IconClose, IconDots, IconDown, IconFile, IconInfo, IconNext, IconSearch } from "./icons";
import { PendingsButton, splitPending, type Pending } from "./pendings";
import styles from "./requests.module.css";

const cx = (...names: Array<string | false | null | undefined>) => names.filter(Boolean).map((name) => styles[name as string] ?? name).join(" ");

export type QueueScope = "supervisor" | "finance" | "manager";
export type AuthorizerOption = { role: AuthorizerRole; name: string | null; label: string };

type Tab = { id: string; label: string; statuses: RequestStatus[] | null; count: boolean; filter?: (item: RequestListItem) => boolean };

const TABS: Record<QueueScope, Tab[]> = {
  supervisor: [
    { id: "pendentes", label: "Pendentes", statuses: ["supervisor_review"], count: true },
    { id: "aprovadas", label: "Aprovadas", statuses: ["finance_review", "manager_review", "approved", "paid"], count: true },
    { id: "devolvidas", label: "Devolvidas", statuses: ["returned"], count: true },
    { id: "todas", label: "Todas", statuses: null, count: false },
  ],
  finance: [
    { id: "analisar", label: "Para analisar", statuses: ["finance_review"], count: true },
    { id: "gerente", label: "Aguardando gerente", statuses: ["manager_review"], count: true },
    { id: "supervisores", label: "Com os supervisores", statuses: ["supervisor_review"], count: true },
    { id: "aprovadas", label: "Aprovadas", statuses: ["approved", "paid"], count: false },
    { id: "devolvidas", label: "Devolvidas", statuses: ["returned"], count: false },
  ],
  manager: [
    { id: "pendentes", label: "Pendentes", statuses: ["manager_review"], count: true },
    { id: "autorizadas", label: "Autorizadas", statuses: ["approved", "paid"], count: false },
    { id: "recusadas", label: "Recusadas", statuses: ["returned"], count: false, filter: (item) => item.returnedStage === "manager" },
  ],
};

const PENDING: Record<QueueScope, RequestStatus> = { supervisor: "supervisor_review", finance: "finance_review", manager: "manager_review" };

const COPY: Record<QueueScope, { title: string; sub: string; empty: [string, string] }> = {
  supervisor: { title: "Solicitações", sub: "Comissões e adiantamentos que sua equipe pediu.", empty: ["Nada pendente na sua equipe", "Quando um corretor enviar uma solicitação, ela aparece aqui e você recebe um aviso."] },
  finance: { title: "Solicitações", sub: "Comissões e adiantamentos aprovados pelos supervisores.", empty: ["Nada para analisar", "Quando um supervisor aprovar uma solicitação, ela aparece aqui e você recebe um aviso."] },
  manager: { title: "Autorizações", sub: "O financeiro pediu sua aprovação nestas solicitações.", empty: ["Nenhum pedido de autorização", "Quando o financeiro pedir sua aprovação, ele aparece aqui e você recebe um aviso."] },
};

function inMonth(iso: string | null, month = todayIso().slice(0, 7)) {
  return Boolean(iso && todayIso(new Date(iso)).startsWith(month));
}

function addBusinessDays(iso: string, days: number) {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  let left = days;
  while (left > 0) {
    date.setUTCDate(date.getUTCDate() + 1);
    const day = date.getUTCDay();
    if (day !== 0 && day !== 6) left -= 1;
  }
  return date.toISOString().slice(0, 10);
}

function situation(scope: QueueScope, item: RequestListItem): { label: string; tone: string } {
  if (item.status === PENDING[scope]) return { label: "Pendente", tone: "warn" };
  if (scope === "manager" && (item.status === "approved" || item.status === "paid")) return { label: "Autorizada", tone: "ok" };
  if (scope === "manager" && item.status === "returned") return { label: "Recusada", tone: "bad" };
  return { label: BROKER_STATUS_LABEL[item.status], tone: BROKER_STATUS_TONE[item.status] === "warn" ? "neu" : BROKER_STATUS_TONE[item.status] };
}

export function ReviewQueue({
  scope,
  items,
  detail,
  authorizers = [],
  error,
  embedded = false,
  slot = null,
  analyzeExtra = null,
  analyzeExtraCount = 0,
}: {
  scope: QueueScope;
  items: RequestListItem[];
  detail: RequestDetail | null;
  authorizers?: AuthorizerOption[];
  error: string | null;
  /** Dentro de outra tela (aba "Autorização" de Comissões e Adiantamentos, 04/12/2026): sem título próprio. */
  embedded?: boolean;
  /** Bloco extra entre o resumo e a lista (e-mails sem corretor, 04/12/2026). */
  slot?: ReactNode;
  /** E-mails sem corretor entram em "Para analisar" (07/12/2026): ficam no topo dessa aba e somam na contagem. */
  analyzeExtra?: ReactNode;
  analyzeExtraCount?: number;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const tabs = TABS[scope];
  const tabId = tabs.some((tab) => tab.id === params.get("aba")) ? params.get("aba")! : tabs[0]!.id;
  const [query, setQuery] = useState("");

  const counts = useMemo(() => Object.fromEntries(tabs.map((tab) => [tab.id, items.filter((item) => (!tab.statuses || tab.statuses.includes(item.status)) && (!tab.filter || tab.filter(item))).length])), [items, tabs]);
  const tab = tabs.find((item) => item.id === tabId)!;
  const withExtra = (id: string, value: number) => (id === "analisar" ? value + analyzeExtraCount : value);
  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    return items
      .filter((item) => (!tab.statuses || tab.statuses.includes(item.status)) && (!tab.filter || tab.filter(item)))
      .filter((item) => !term || item.clientName.toLowerCase().includes(term) || item.brokerName.toLowerCase().includes(term) || (item.brokerCode ?? "").toLowerCase().includes(term));
  }, [items, tab, query]);
  const total = visible.reduce((sum, item) => sum + item.amountCents, 0);

  const go = (next: { aba?: string; id?: string | null }) => {
    const search = new URLSearchParams(params.toString());
    if (next.aba !== undefined) search.set("aba", next.aba);
    if (next.id === null) search.delete("id");
    else if (next.id) search.set("id", next.id);
    const text = search.toString();
    router.push(`${pathname}${text ? `?${text}` : ""}`, { scroll: false });
  };

  const pending = items.filter((item) => item.status === PENDING[scope]);
  const strip: Array<[string, string]> | null =
    scope === "supervisor"
      ? [
          ["Pendentes", String(pending.length)],
          ["Valor pendente", formatCents(pending.reduce((sum, item) => sum + item.amountCents, 0))],
          ["Aprovadas no mês", String(items.filter((item) => item.status !== "supervisor_review" && item.status !== "returned" && inMonth(item.submittedAt)).length)],
          ["Devolvidas no mês", String(items.filter((item) => item.status === "returned" && inMonth(item.lastDecisionAt)).length)],
        ]
      : scope === "finance"
        ? [
            ["Para analisar", String(pending.length + analyzeExtraCount)],
            ["Valor para analisar", formatCents(pending.reduce((sum, item) => sum + item.amountCents, 0))],
            ["Aguardando gerente", String(counts.gerente ?? 0)],
            ["Com os supervisores", String(counts.supervisores ?? 0)],
          ]
        : null;

  const copy = COPY[scope];
  const Root = embedded ? "div" : "main";
  return (
    <Root className={cx("r", "pg", "desk", embedded && "embed")}>
      {embedded ? null : (
        <header className={styles.top}>
          <div><h1 className={styles.h1}>{copy.title}</h1><p className={styles.sub}>{copy.sub}</p></div>
          {scope === "finance" ? <div className={styles.acts}><Link className={styles.btn} href="/financeiro/pagamentos">Pagamentos</Link></div> : null}
        </header>
      )}
      {strip ? (
        <section className={styles.strip} aria-label="Resumo">
          {strip.map(([label, value]) => <div key={label} className={styles.st}><p className={styles.sl}>{label}</p><p className={styles.sv}>{value}</p></div>)}
        </section>
      ) : null}
      {slot}
      <section className={styles.card} style={{ flex: 1 }}>
        <div className={styles.cardHead}>
          <div className={styles.tabs} role="tablist">
            {tabs.map((item) => (
              <button key={item.id} type="button" role="tab" aria-selected={item.id === tabId} className={cx("tab", item.id === tabId && "tabOn")} onClick={() => go({ aba: item.id, id: null })}>
                {item.label}{item.count ? <span className={styles.n}> {withExtra(item.id, counts[item.id] ?? 0)}</span> : null}
              </button>
            ))}
          </div>
          {scope !== "manager" ? (
            <label className={styles.search}>
              <IconSearch />
              <input className={styles.searchInput} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Cliente, corretor ou código" aria-label="Buscar solicitação" maxLength={100} />
            </label>
          ) : null}
        </div>
        {error ? (
          <div className={styles.empty}><p className={styles.et}>Não deu para carregar as solicitações</p><p className={styles.es}>{error}</p><button type="button" className={styles.btn} onClick={() => router.refresh()}>Tentar de novo</button></div>
        ) : visible.length || (tab.id === "analisar" && analyzeExtraCount && !query) ? (
          <>
            {tab.id === "analisar" ? analyzeExtra : null}
            {visible.length ? <div className={styles.tableWrap}>
              <QueueTable scope={scope} items={visible} selectedId={detail?.id ?? null} onOpen={(id) => go({ id })} />
            </div> : null}
            {visible.length ? <div className={styles.foot}><span>{visible.length} {scope === "manager" ? (visible.length === 1 ? "pedido" : "pedidos") : visible.length === 1 ? "solicitação" : "solicitações"}</span><span className={styles.num}>{formatCents(total)} no total</span></div> : null}
          </>
        ) : (
          <div className={styles.empty}>
            {tab.id === tabs[0]!.id && !query ? <><p className={styles.et}>{copy.empty[0]}</p><p className={styles.es}>{copy.empty[1]}</p></> : <p className={styles.et}>{query ? "Nada com essa busca" : "Nada nesta aba"}</p>}
          </div>
        )}
      </section>
      {detail ? <DecisionPanel key={detail.id + detail.version} scope={scope} detail={detail} authorizers={authorizers} onClose={() => go({ id: null })} /> : null}
    </Root>
  );
}

function QueueTable({ scope, items, selectedId, onOpen }: { scope: QueueScope; items: RequestListItem[]; selectedId: string | null; onOpen: (id: string) => void }) {
  const broker = (item: RequestListItem) => <div className={styles.who}><b>{item.brokerName}</b>{item.brokerCode ? <span className={styles.num}>Cód. {item.brokerCode}</span> : null}</div>;
  const row = (item: RequestListItem, cells: ReactNode) => (
    <tr
      key={item.id}
      className={cx("rowBtn", item.id === selectedId && "on")}
      tabIndex={0}
      aria-label={`Abrir ${item.clientName}`}
      onClick={() => onOpen(item.id)}
      onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onOpen(item.id); } }}
    >
      {cells}
    </tr>
  );
  if (scope === "manager") {
    return (
      <table>
        <thead><tr><th>Cliente</th><th>Corretor</th><th>Tipo</th><th className={styles.right}>Valor</th><th>Pedido por</th><th>Por quê</th><th>Pedido em</th></tr></thead>
        <tbody>
          {items.map((item) => row(item, <>
            <td><div className={styles.who}><b>{item.clientName}</b><span>{item.carrierPlan}</span></div></td>
            <td>{broker(item)}</td>
            <td>{KIND_LABEL[item.kind]}</td>
            <td className={cx("right", "num")}>{formatCents(item.amountCents)}</td>
            <td>{item.lastDecisionBy ?? ""}</td>
            <td>{item.lastReason ?? ""}</td>
            <td className={styles.num}>{item.lastDecisionAt ? formatWhen(item.lastDecisionAt) : ""}</td>
          </>))}
        </tbody>
      </table>
    );
  }
  return (
    <table>
      <thead><tr><th>Cliente</th><th>Corretor</th><th>Tipo</th><th>Operadora · plano</th><th className={styles.right}>Valor</th><th>{scope === "finance" ? "Aprovada pelo supervisor" : "Enviada"}</th><th>Situação</th></tr></thead>
      <tbody>
        {items.map((item) => {
          const tag = situation(scope, item);
          return row(item, <>
            <td><div className={styles.who}><b>{item.clientName}</b><span>{item.clientDetail}</span><EmailBadge item={item} /></div></td>
            <td>{broker(item)}</td>
            <td>{KIND_LABEL[item.kind]}</td>
            <td>{item.carrierPlan}</td>
            <td className={cx("right", "num")}>{formatCents(item.amountCents)}</td>
            {scope === "finance" ? <td>{item.supervisorName ?? "Sem supervisor"}</td> : <td className={styles.num}>{item.submittedAt ? formatWhen(item.submittedAt) : ""}</td>}
            <td><span className={cx("bd", `t-${tag.tone}`)}>{tag.label}</span></td>
          </>);
        })}
      </tbody>
    </table>
  );
}

/** Origem "Por e-mail" (04/12/2026): o selo na linha; "Precisa revisar" quando a leitura deixou algo de fora. */
function EmailBadge({ item }: { item: RequestListItem }) {
  if (!item.emailOrigin) return null;
  return <span className={cx("bd", item.emailOrigin.review ? "t-warn" : "t-neu")} style={{ alignSelf: "flex-start", marginTop: 4 }}>{item.emailOrigin.review ? "Por e-mail · Precisa revisar" : "Por e-mail"}{item.emailOrigin.receivedAt ? <span className={styles.num}> · {formatWhen(item.emailOrigin.receivedAt)}</span> : null}</span>;
}

/** No painel: de quem veio, o link para a mensagem e o que precisa revisar, um motivo por linha. */
function EmailOriginNote({ detail }: { detail: RequestDetail }) {
  const origin = detail.emailOrigin;
  if (!origin) return null;
  const reasons = origin.review?.split("\n").filter(Boolean) ?? [];
  return (
    <div className={cx("inline", reasons.length > 0 && "warn")}>
      {reasons.length ? <IconAlert /> : <IconInfo />}
      <div>
        <span>Veio por e-mail{origin.from ? ` de ${origin.from}` : ""}. </span>
        <a className={styles.link} style={{ minHeight: 0 }} href={origin.link} target="_blank" rel="noreferrer">Abrir o e-mail</a>
        {reasons.length ? <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>{reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul> : null}
        {origin.replied ? <p className={styles.sub} style={{ margin: "6px 0 0" }}>A decisão já foi respondida no e-mail.</p> : null}
        <EmailBody requestId={detail.id} />
      </div>
    </div>
  );
}

/** Corpo do e-mail na gaveta (08/12/2026): lido do Gmail quando a pessoa abre, sem sair da tela. */
function EmailBody({ requestId }: { requestId: string }) {
  const [state, setState] = useState<{ open: boolean; loading: boolean; body: string | null; error: string | null }>({ open: false, loading: false, body: null, error: null });
  async function toggle() {
    if (state.open) { setState((current) => ({ ...current, open: false })); return; }
    if (state.body !== null) { setState((current) => ({ ...current, open: true })); return; }
    setState({ open: true, loading: true, body: null, error: null });
    const result = await emailBodyAction(requestId);
    if (!result.ok) setState({ open: true, loading: false, body: null, error: result.error });
    else setState({ open: true, loading: false, body: result.body ?? "", error: result.body ? null : "O e-mail não tem texto, só anexos." });
  }
  return (
    <div style={{ marginTop: 6 }}>
      <button type="button" className={styles.link} style={{ minHeight: 0, padding: 0 }} aria-expanded={state.open} onClick={() => void toggle()}>
        {state.open ? "Esconder o corpo do e-mail" : "Ver o corpo do e-mail"}
      </button>
      {state.open ? (
        state.loading ? <p className={styles.sub} style={{ margin: "6px 0 0" }}>Lendo o e-mail…</p>
          : state.error ? <p className={styles.sub} style={{ margin: "6px 0 0" }}>{state.error}</p>
            : <div style={{ marginTop: 6, maxHeight: 320, overflow: "auto", whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontSize: 14, lineHeight: 1.5, color: "var(--text-secondary)", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius-panel)", padding: "10px 14px" }}>{state.body}</div>
      ) : null}
    </div>
  );
}

/* ---------------- painel lateral ---------------- */

type PanelMode = "detail" | "return" | "authorize";

function DecisionPanel({ scope, detail, authorizers, onClose }: { scope: QueueScope; detail: RequestDetail; authorizers: AuthorizerOption[]; onClose: () => void }) {
  const router = useRouter();
  const [mode, setMode] = useState<PanelMode>("detail");
  const [menu, setMenu] = useState(false);
  const [dueDate, setDueDate] = useState(detail.paymentDueDate ?? addBusinessDays(todayIso(), 5));
  const [advanceRange, setAdvanceRange] = useState<AdvanceRange | null>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (mode === "detail") onClose();
      else setMode("detail");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode, onClose]);

  const finished = () => window.setTimeout(() => { router.refresh(); onClose(); }, 900);
  async function decide(decision: unknown) {
    const result = await decideRequestAction({ id: detail.id, decision });
    if (!result.ok) return { ok: false as const, message: result.error };
    return { ok: true as const };
  }

  const amount = formatCents(detail.amountCents);
  const title = detail.clientName || "Cliente sem nome";
  const shortClient = title.split(/\s+/).length > 3 ? `${title.split(/\s+/).slice(0, 2).join(" ")} ${title.split(/\s+/)[2]![0]}. ${title.split(/\s+/).at(-1)}` : title;

  if (mode === "return") {
    return (
      <Panel label={scope === "manager" ? "Recusar pagamento" : "Devolver ao corretor"} onScrim={() => setMode("detail")}>
        <ReturnForm scope={scope} detail={detail} shortClient={shortClient} onCancel={() => setMode("detail")} decide={decide} onDone={finished} />
      </Panel>
    );
  }
  if (mode === "authorize") {
    return (
      <Panel label="Pedir autorização" onScrim={() => setMode("detail")}>
        <AuthorizeForm detail={detail} shortClient={shortClient} authorizers={authorizers} dueDate={dueDate} onCancel={() => setMode("detail")} decide={decide} onDone={finished} />
      </Panel>
    );
  }

  const supervisorApproval = detail.events.find((event) => event.stage === "supervisor" && event.action === "approved");
  const authorization = detail.events.find((event) => event.action === "authorization_requested");
  const chosenRange = supervisorApproval?.category ? parseAdvanceRange(supervisorApproval?.category, detail.advancePlan?.total ?? null) : null;
  const advanceChoice = chosenRange ? advanceRangeLabel(chosenRange, detail.advancePlan?.total ?? null) : null;
  const decidable = detail.canDecide;
  return (
    <Panel label={title} onScrim={onClose}>
      <div className={styles.ph}>
        <div><h2 className={styles.pt}>{title}</h2><p className={cx("ps", "num")}>{KIND_LABEL[detail.kind]} · {amount}{scope === "supervisor" && detail.submittedAt ? ` · enviada ${formatWhenLower(detail.submittedAt)}` : ""}</p></div>
        {scope === "finance" && decidable ? (
          <div className={styles.acts} style={{ position: "relative" }}>
            <button type="button" className={styles.ic} aria-label="Mais ações" aria-expanded={menu} onClick={() => setMenu(!menu)}><IconDots /></button>
            <button type="button" className={styles.ic} aria-label="Fechar" onClick={onClose}><IconClose /></button>
            {menu ? (
              <div className={styles.menu} style={{ top: 52, right: 52 }} role="menu" aria-label="Mais ações">
                <button type="button" className={styles.mi} role="menuitem" onClick={() => { setMenu(false); setMode("authorize"); }}>Pedir autorização<span>Ao gerente comercial ou à gerente administrativa</span></button>
                {detail.leadId ? <Link className={styles.mi} role="menuitem" href={`/leads/${detail.leadId}`} style={{ textDecoration: "none" }}>Abrir no lead</Link> : null}
              </div>
            ) : null}
          </div>
        ) : (
          <button type="button" className={styles.ic} aria-label="Fechar" onClick={onClose}><IconClose /></button>
        )}
      </div>
      <div className={cx("pb", "pbScroll")}>
        {!decidable ? <div className={styles.inline}><IconInfo /><span>{lockedSentence(detail)}</span></div> : null}
        <EmailOriginNote detail={detail} />
        {scope === "manager" && authorization ? (
          <div className={styles.inline}><IconInfo /><span><b style={{ fontWeight: 500 }}>{authorization.actorName}, do financeiro:</b> {lowerFirst(authorization.reason ?? "")}</span></div>
        ) : null}
        {scope !== "supervisor" && decidable ? <DueDateField value={dueDate} onChange={setDueDate} hint={scope === "finance" ? "O corretor e o supervisor recebem essa data." : null} /> : null}
        {scope === "supervisor" && decidable && detail.advancePlan ? <AdvanceRangeField kind={detail.kind} plan={detail.advancePlan} value={advanceRange} onChange={setAdvanceRange} /> : null}
        <RulesGroup rules={detail.rules} />
        {scope !== "supervisor" ? <CompanyNetGroup net={detail.companyNet} /> : null}
        <ProposalGroup detail={detail} />
        {/* 04/12/2026: quem libera (financeiro, diretor, Adm) também vê os PDFs que o corretor mandou. */}
        <FilesGroup detail={detail} />
        {scope === "supervisor" ? <ClientGroup detail={detail} /> : null}
        <BrokerGroup detail={detail} />
        {scope === "finance" ? (
          <div className={styles.grp}><p className={styles.gt}>Supervisor</p><dl className={styles.facts}><dt>Aprovou</dt><dd>{supervisorApproval ? `${supervisorApproval.actorName}, ${formatWhenLower(supervisorApproval.at)}` : "Corretor sem supervisor"}</dd>{advanceChoice ? <><dt>Parcelas</dt><dd>{advanceChoice}</dd></> : null}</dl></div>
        ) : null}
        {scope === "manager" ? (
          <div className={styles.grp}><p className={styles.gt}>Quem já aprovou</p><dl className={styles.facts}><dt>Supervisor</dt><dd>{supervisorApproval ? `${supervisorApproval.actorName}, ${formatWhenLower(supervisorApproval.at)}` : "Corretor sem supervisor"}</dd>{advanceChoice ? <><dt>Parcelas</dt><dd>{advanceChoice}</dd></> : null}</dl></div>
        ) : null}
        {scope === "finance" ? <ClientGroup detail={detail} /> : null}
        {scope === "finance" && (detail.status === "approved" || detail.status === "paid") ? <SaleGroup detail={detail} onDone={() => router.refresh()} /> : null}
        {scope === "finance" && (detail.status === "approved" || detail.status === "paid") ? <ErpEntryGroup detail={detail} onDone={() => router.refresh()} /> : null}
        {scope === "finance" && detail.status === "approved" && detail.paymentDueDate && !detail.erpReviewRule && !detail.erpReview && !detail.erpEntry?.payoutId ? <MarkPaidGroup detail={detail} onDone={() => { router.refresh(); onClose(); }} /> : null}
        {detail.canPurge ? (
          <div className={styles.grp}><p className={styles.gt}>Apagar</p><PurgeButton label="Apagar solicitação" warning="A solicitação, o histórico e o lançamento dela no financeiro somem. A venda registrada fica." run={() => purgeRequestAction(detail.id)} onDone={() => { router.refresh(); onClose(); }} /></div>
        ) : null}
      </div>
      {decidable ? (
        <div className={styles.pf}>
          <button type="button" className={styles.btn} onClick={() => setMode("return")}>{scope === "manager" ? "Recusar" : "Devolver"}</button>
          <LiteActionButton
            busyLabel={scope === "manager" ? "Autorizando…" : "Aprovando…"}
            doneLabel={scope === "supervisor" ? "Aprovada, foi ao financeiro" : scope === "manager" ? "Autorizada, aviso enviado" : "Aprovada, aviso enviado"}
            onAction={() => {
              const problem = scope === "supervisor" && detail.advancePlan ? advanceRangeError(detail.advancePlan, advanceRange, detail.kind) : null;
              if (problem) return Promise.resolve({ ok: false as const, message: problem });
              return decide({ type: "approve", ...(scope === "supervisor" ? (advanceRange ? { advanceRange } : {}) : { paymentDueDate: dueDate }) });
            }}
            keeps="A solicitação continua pendente."
            errorFallback={scope === "manager" ? "Não consegui autorizar agora." : "Não consegui aprovar agora."}
            buttonClassName={cx("cta", "sm", "ctaFill")}
            className={styles.grow}
            onDone={finished}
          >
            {scope === "supervisor" ? "Aprovar e mandar ao financeiro" : scope === "manager" ? "Autorizar pagamento" : "Aprovar pagamento"}
          </LiteActionButton>
        </div>
      ) : null}
    </Panel>
  );
}

const ENTRY_STATUS: Record<string, string> = { submitted: "Aguardando conferência da Adm ou do diretor", approved: "Pronto para pagar", rejected: "Recusado na conferência" };

/**
 * A venda da solicitação (03/12/2026): sai na aprovação final, com o titular como cliente do corretor. O que falta
 * não trava o pagamento; fica dito com quem resolve, e o financeiro tenta de novo pelo mesmo caminho.
 */
function SaleGroup({ detail, onDone }: { detail: RequestDetail; onDone: () => void }) {
  return (
    <div className={styles.grp}>
      {/* Pendências no "!" (03/12/2026): o mesmo flutuante da linha de Pagamentos, sem caixa no meio do painel. */}
      <p className={cx("gt", "gtPend")}>
        Venda
        <PendingsButton
          subject="a venda"
          items={detail.salePending ? [{ ...splitPending(detail.salePending), ...(detail.saleId && detail.leadId ? { action: { label: "Abrir o cliente", href: `/leads/${detail.leadId}` } } : {}) }] : []}
        />
      </p>
      <dl className={styles.facts}><dt>Situação</dt><dd>{detail.saleId ? "Registrada, cliente do corretor" : "Não registrada"}</dd></dl>
      {detail.saleId ? (
        detail.leadId ? <Link className={styles.btn} href={`/leads/${detail.leadId}`} style={{ textDecoration: "none" }}>Abrir o cliente</Link> : null
      ) : (
        <LiteActionButton
          busyLabel="Registrando…"
          doneLabel="Venda em dia"
          onAction={async () => {
            const result = await retryRequestEntryAction({ id: detail.id });
            if (!result.ok) return { ok: false as const, message: result.error };
            return result.warning ? { ok: false as const, message: result.warning } : { ok: true as const };
          }}
          keeps="A solicitação continua aprovada."
          errorFallback="Não consegui registrar a venda agora."
          buttonClassName={styles.btn}
          onDone={onDone}
        >
          Tentar de novo
        </LiteActionButton>
      )}
    </div>
  );
}

/**
 * Quanto fica com a empresa (03/12/2026, pedido do diretor): comissão da operadora menos as taxas e impostos
 * cadastrados (Adiantamentos, Taxas e impostos) e o pagamento ao corretor. O que falta para o cálculo fica no "!".
 */
function CompanyNetGroup({ net }: { net: RequestDetail["companyNet"] }) {
  if (!net) return null;
  const minus = (cents: number | null) => (cents == null ? "Sem base" : `− ${formatCents(cents)}`);
  return (
    <div className={styles.grp}>
      <p className={cx("gt", "gtPend")}>
        Quanto fica com a empresa
        <PendingsButton
          subject="o cálculo"
          items={net.missing.map((text) => ({ ...splitPending(text), action: { label: "Ver as taxas", href: "/financeiro/adiantamentos" } }))}
        />
      </p>
      <dl className={styles.facts}>
        <dt>Comissão da operadora</dt><dd className={styles.num}>{net.grossCents == null ? "Em aberto" : formatCents(net.grossCents)}</dd>
        {net.lines.map((line) => (
          <Fragment key={line.id}><dt title={line.label}>{line.name}</dt><dd className={styles.num}>{minus(line.cents)}</dd></Fragment>
        ))}
        <dt>Pagamento ao corretor</dt><dd className={styles.num}>{minus(net.brokerPaymentCents)}</dd>
        <dt><b style={{ fontWeight: 500 }}>Fica com a empresa</b></dt><dd className={styles.num}><b style={{ fontWeight: 500 }}>{net.netCents == null ? "Em aberto" : formatCents(net.netCents)}</b></dd>
      </dl>
      {!net.lines.length ? <span className={styles.hint}>Nenhuma taxa cadastrada. Cadastre em Adiantamentos, Taxas e impostos.</span> : null}
    </div>
  );
}

/**
 * O lançamento desta solicitação no livro do ERP (03/12/2026): o Financeiro cria e aprova sozinho. A conferência da Adm
 * só entra quando uma regra de conferência obrigatória bate ou quando o Financeiro pede, com o motivo.
 */
/** Marcar como pago (04/12/2026): a data e um clique, sem conferência. Sem lançamento aprovado, cria e aprova antes. */
function MarkPaidGroup({ detail, onDone }: { detail: RequestDetail; onDone: () => void }) {
  const today = todayIso();
  const [paidOn, setPaidOn] = useState(today);
  return (
    <div className={styles.grp}>
      <p className={styles.gt}>Pagamento</p>
      <div className={styles.field}>
        <label className={styles.lab} htmlFor="pago-em">Pago em</label>
        <div className={cx("inp", "inpWrap")}>
          <span className={styles.num}>{formatDueDate(paidOn)}</span><IconCalendar />
          <input id="pago-em" className={styles.dateInput} type="date" max={today} value={paidOn} onClick={(event) => { try { event.currentTarget.showPicker?.(); } catch { /* sem showPicker */ } }} onChange={(event) => { if (event.target.value) setPaidOn(event.target.value); }} />
        </div>
        <span className={styles.hint}>O corretor recebe o aviso de pago.</span>
      </div>
      <LiteActionButton
        busyLabel="Marcando…"
        doneLabel="Pago, aviso enviado"
        onAction={async () => {
          const result = await markRequestsPaidAction({ ids: [detail.id], paidOn });
          if (!result.ok) return { ok: false as const, message: result.error };
          const fail = result.failed[0];
          return fail ? { ok: false as const, message: fail.error } : { ok: true as const };
        }}
        keeps="Continua a pagar."
        errorFallback="Não consegui marcar como pago agora."
        buttonClassName={styles.btn}
        onDone={onDone}
      >
        Marcar como pago
      </LiteActionButton>
    </div>
  );
}

function ErpEntryGroup({ detail, onDone }: { detail: RequestDetail; onDone: () => void }) {
  const params = useSearchParams();
  const entry = detail.erpEntry;
  const [asking, setAsking] = useState(params.get("conferencia") === "1");
  const [reason, setReason] = useState("");
  const waiting = detail.erpReview ?? (entry?.status === "submitted" && detail.erpReviewRule ? `Conferência obrigatória pela regra "${detail.erpReviewRule}".` : null);
  const canAct = !entry || (entry.status === "submitted" && !waiting);
  const mainLabel = detail.erpReviewRule ? "Enviar para conferência" : entry ? "Aprovar o lançamento" : "Criar e aprovar o lançamento";
  const pendings: Pending[] = waiting
    ? [{ what: waiting, who: "A Adm ou o diretor confere. Depois, fica pronto para pagar." }]
    : detail.erpReviewRule
      ? [{ what: `A regra "${detail.erpReviewRule}" exige a conferência da Adm.`, who: "O Financeiro envia. A Adm ou o diretor aprova." }]
      : !entry ? [{ what: "O lançamento ainda não foi criado.", who: "O Financeiro cria e aprova por aqui. A solicitação continua aprovada." }] : [];
  const status = !entry ? "Não criado"
    : entry.payoutId ? "Em repasse"
    : entry.status === "submitted" ? (waiting ? "Aguardando conferência da Adm" : "Aguardando sua aprovação")
    : ENTRY_STATUS[entry.status] ?? entry.status;
  return (
    <div className={styles.grp}>
      <p className={cx("gt", "gtPend")}>
        Lançamento
        <PendingsButton subject="o lançamento" items={pendings} />
      </p>
      <dl className={styles.facts}>
        <dt>Situação</dt><dd>{status}</dd>
        {entry ? <><dt>Evidência</dt><dd>{entry.hasEvidence ? "Comprovante anexado" : "Sem comprovante: anexe no lançamento"}</dd></> : null}
      </dl>
      {canAct && !asking ? (
        <LiteActionButton
          busyLabel={detail.erpReviewRule ? "Enviando…" : "Aprovando…"}
          doneLabel={detail.erpReviewRule ? "Enviado" : "Aprovado"}
          onAction={async () => {
            const result = await retryRequestEntryAction({ id: detail.id });
            if (!result.ok) return { ok: false as const, message: result.error };
            if (!result.approved && !result.review) return { ok: false as const, message: result.warning ?? "Lançamento criado, ainda não aprovado." };
            return { ok: true as const };
          }}
          keeps="A solicitação continua aprovada."
          errorFallback="Não consegui criar o lançamento agora."
          buttonClassName={styles.btn}
          onDone={onDone}
        >
          {mainLabel}
        </LiteActionButton>
      ) : null}
      {canAct && !detail.erpReviewRule && !asking ? (
        <button type="button" className={cx("btn", "ghost")} onClick={() => setAsking(true)}>Pedir conferência da Adm</button>
      ) : null}
      {canAct && !detail.erpReviewRule && asking ? (
        <div className={styles.field}>
          <label className={styles.lab} htmlFor="conferencia-adm">O que a Adm deve conferir?</label>
          <textarea id="conferencia-adm" className={cx("ta", "taInput")} value={reason} maxLength={300} onChange={(event) => setReason(event.target.value)} />
          <span className={styles.hint}>O lançamento fica aguardando a Adm ou o diretor aprovar.</span>
          <LiteActionButton
            busyLabel="Enviando…"
            doneLabel="Enviado à Adm"
            onAction={async () => {
              if (reason.trim().length < 5) return { ok: false as const, message: "Diga em poucas palavras o que a Adm deve conferir." };
              const result = await retryRequestEntryAction({ id: detail.id, review: reason.trim() });
              return result.ok ? { ok: true as const } : { ok: false as const, message: result.error };
            }}
            keeps="A solicitação continua aprovada."
            errorFallback="Não consegui pedir a conferência agora."
            buttonClassName={styles.btn}
            onDone={() => { setAsking(false); onDone(); }}
          >
            Pedir conferência da Adm
          </LiteActionButton>
          <button type="button" className={cx("btn", "ghost")} onClick={() => setAsking(false)}>Cancelar</button>
        </div>
      ) : null}
      {entry ? <Link className={canAct ? cx("btn", "ghost") : styles.btn} href={`/financeiro/lancamentos/${entry.entryId}`} style={{ textDecoration: "none" }}>Abrir o lançamento</Link> : null}
    </div>
  );
}

/** Conferência com as regras de adiantamento e comissão do Comercial: pode, confira ou não pode, com o porquê. */
function RulesGroup({ rules }: { rules: RequestDetail["rules"] }) {
  if (!rules) return null;
  const tone = rules.verdict === "nao_pode" ? "bad" : rules.verdict === "atencao" ? "warn" : null;
  return (
    <div className={styles.grp}>
      <p className={styles.gt}>Regras do comercial</p>
      <div className={cx("inline", tone)} role={tone ? "alert" : "status"}>
        {tone ? <IconAlert /> : <IconCheck />}
        <span>
          <b style={{ fontWeight: 500 }}>{rules.title}</b>
          {rules.lines.map((line) => <span key={line.text} style={{ display: "block" }}>{line.text}</span>)}
        </span>
      </div>
    </div>
  );
}

function Panel({ label, onScrim, children }: { label: string; onScrim: () => void; children: ReactNode }) {
  return (
    <>
      <button type="button" className={cx("scrim", "scrimFixed")} aria-label="Fechar" onClick={onScrim} />
      <aside className={cx("panel", "panelFixed")} role="dialog" aria-modal="true" aria-label={label}>{children}</aside>
    </>
  );
}

function lowerFirst(text: string) {
  return text ? `${text.charAt(0).toLowerCase()}${text.slice(1)}` : text;
}

function lockedSentence(detail: RequestDetail) {
  const last = detail.events.find((event) => event.action !== "submitted" && event.action !== "resubmitted");
  if (last && (detail.status === "approved" || detail.status === "paid")) return `${last.actorName} já aprovou, ${formatWhenLower(last.at)}${detail.paymentDueDate ? `, com pagamento em ${formatDayMonth(detail.paymentDueDate)}` : ""}.`;
  if (last && detail.status === "returned") return `${last.actorName} devolveu, ${formatWhenLower(last.at)}.`;
  return `${BROKER_STATUS_LABEL[detail.status]}.`;
}

/** Supervisor (04/12/2026): quais parcelas o adiantamento ou a comissão cobre, da próxima ainda não pedida até a última. */
function AdvanceRangeField({ kind, plan, value, onChange }: { kind: RequestDetail["kind"]; plan: AdvancePlan; value: AdvanceRange | null; onChange: (value: AdvanceRange) => void }) {
  const options = advanceRangeOptions(plan);
  const done = plan.total !== null && plan.next > plan.total;
  const doneWord = kind === "advance" ? "adiantada" : "pedida";
  const hint = done ? `As ${plan.total} parcelas deste cliente já foram ${doneWord}s.`
    : plan.total === null ? "Sem regra de comissão para esta operadora: uma parcela por vez."
    : `${plan.total} ${plan.total === 1 ? "parcela" : "parcelas"} na regra${plan.next > 1 ? `; até a ${plan.next - 1}ª já foi ${doneWord}` : ""}.`;
  return (
    <div className={styles.field}>
      <span className={styles.lab} id="advance-range">{kind === "advance" ? "O adiantamento cobre" : "A comissão cobre"}</span>
      {done ? null : (
        <div className={cx("seg", "segWrap")} role="radiogroup" aria-labelledby="advance-range">
          {options.map((option) => {
            const on = value?.from === option.from && value?.to === option.to;
            return <button key={option.to} type="button" className={cx("sg", on && "sgOn")} role="radio" aria-checked={on} onClick={() => onChange(option)}>{advanceRangeLabel(option, plan.total)}</button>;
          })}
        </div>
      )}
      <span className={styles.hint}>{hint}</span>
    </div>
  );
}

function DueDateField({ value, onChange, hint }: { value: string; onChange: (value: string) => void; hint: string | null }) {
  return (
    <div className={styles.field}>
      <label className={styles.lab} htmlFor="previsao">Previsão de pagamento</label>
      <div className={cx("inp", "inpWrap")}>
        <span className={styles.num}>{formatDueDate(value)}</span><IconCalendar />
        <input id="previsao" className={styles.dateInput} type="date" min={todayIso()} value={value} onClick={(event) => { try { event.currentTarget.showPicker?.(); } catch { /* sem showPicker: o navegador abre o seu */ } }} onChange={(event) => { if (event.target.value) onChange(event.target.value); }} />
      </div>
      {hint ? <span className={styles.hint}>{hint}</span> : null}
    </div>
  );
}

function money(value: number | null | undefined) {
  return value == null ? null : formatCents(Math.round(value * 100));
}

function livesText(detail: RequestDetail) {
  const people = detail.data?.people ?? [];
  if (!people.length) return null;
  const holder = people.find((person) => person.holder);
  const ages = people.map((person) => (person.age == null ? null : person === holder ? `titular ${person.age}` : String(person.age))).filter(Boolean) as string[];
  if (!ages.length) return String(people.length);
  const list = ages.length > 1 ? `${ages.slice(0, -1).join(", ")} e ${ages.at(-1)} anos` : `${ages[0]} anos`;
  return `${people.length} (${list})`;
}

function ProposalGroup({ detail }: { detail: RequestDetail }) {
  const data = detail.data;
  const paid = data?.paidValue != null ? [money(data.paidValue), data.paidAt ? `em ${formatDayMonth(data.paidAt)}` : null].filter(Boolean).join(" ") + (data.paymentMethod ? `, ${data.paymentMethod}` : "") : null;
  const lives = livesText(detail);
  return (
    <div className={styles.grp}>
      <p className={styles.gt}>Proposta</p>
      <dl className={styles.facts}>
        <dt>Operadora</dt><dd>{data?.carrierName ?? "Não informada"}</dd>
        <dt>Plano</dt><dd>{data?.planName ?? "Não informado"}</dd>
        <dt>Mensalidade</dt><dd>{money(data?.monthlyValue) ?? "Não informada"}</dd>
        <dt>Vigência</dt><dd>{data?.coverageStartDate ? formatDate(data.coverageStartDate) : "Não informada"}</dd>
        {paid ? <><dt>Pagamento</dt><dd>{paid}</dd></> : null}
        {lives ? <><dt>Vidas</dt><dd>{lives}</dd></> : null}
      </dl>
    </div>
  );
}

const LEAD_LINK: Record<string, string> = { broker_marked: "Marcado pelo corretor", ai_matched: "Achado pela Sasá nos leads do corretor", new_client: "Cliente novo, criado na solicitação" };

function ClientGroup({ detail }: { detail: RequestDetail }) {
  const holder = detail.data?.people.find((person) => person.holder)?.name || detail.data?.holderName || detail.clientName;
  const phone = detail.data?.phones[0];
  return (
    <div className={styles.grp}>
      <p className={styles.gt}>Cliente{detail.leadId ? <Link href={`/leads/${detail.leadId}`}>Abrir lead</Link> : null}</p>
      <dl className={styles.facts}>
        <dt>Titular</dt><dd>{holder}</dd>
        {detail.data?.companyName ? <><dt>Empresa</dt><dd>{detail.data.companyName}</dd></> : null}
        {phone ? <><dt>Contato</dt><dd>{phoneText(phone)}</dd></> : null}
        <dt>Lead</dt><dd>{LEAD_LINK[detail.leadLink ?? ""] ?? "Sem lead"}</dd>
      </dl>
    </div>
  );
}

function phoneText(value: string) {
  const d = value.replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return value;
}

function BrokerGroup({ detail }: { detail: RequestDetail }) {
  return (
    <div className={styles.grp}>
      <p className={styles.gt}>Corretor</p>
      <dl className={styles.facts}>
        <dt>Nome</dt><dd>{detail.brokerName}</dd>
        <dt>Código</dt><dd>{detail.brokerCode ?? "Sem código"}</dd>
        {detail.brokerBond ? <><dt>Vínculo</dt><dd>{detail.brokerBond === "interno" ? "Interno" : detail.brokerBond === "externo" ? "Externo" : detail.brokerBond}</dd></> : null}
      </dl>
    </div>
  );
}

function FilesGroup({ detail }: { detail: RequestDetail }) {
  const href = (which: string) => `/api/solicitacoes/${encodeURIComponent(detail.id)}/arquivo?tipo=${which}`;
  return (
    <div className={styles.grp}>
      <p className={styles.gt}>Documentos</p>
      <div className={styles.files}>
        <a className={styles.file} href={href("proposta")} target="_blank" rel="noreferrer"><span className={styles.fi}><IconFile /></span><span className={styles.who}><b>Proposta</b><span>{detail.proposalName ?? "proposta.pdf"}</span></span><IconNext /></a>
        <a className={styles.file} href={href("comprovante")} target="_blank" rel="noreferrer"><span className={styles.fi}><IconFile /></span><span className={styles.who}><b>Comprovante de pagamento</b><span>{detail.proofName ?? "comprovante.pdf"}</span></span><IconNext /></a>
        {detail.boletoName ? <a className={styles.file} href={href("boleto")} target="_blank" rel="noreferrer"><span className={styles.fi}><IconFile /></span><span className={styles.who}><b>Boleto</b><span>{detail.boletoName}</span></span><IconNext /></a> : null}
      </div>
    </div>
  );
}

type Decide = (decision: unknown) => Promise<{ ok: true } | { ok: false; message: string }>;

function ReturnForm({ scope, detail, shortClient, onCancel, decide, onDone }: { scope: QueueScope; detail: RequestDetail; shortClient: string; onCancel: () => void; decide: Decide; onDone: () => void }) {
  const [category, setCategory] = useState<ReturnCategory | null>(null);
  const [open, setOpen] = useState(true);
  const [reason, setReason] = useState("");
  const refusing = scope === "manager";
  const label = refusing ? "Recusar pagamento" : "Devolver ao corretor";
  const ready = Boolean(category) && reason.trim().length >= 3;
  const brokerShort = detail.brokerName.split(/\s+/).slice(0, 2).join(" ");
  return (
    <>
      <div className={styles.ph}>
        <div><h2 className={styles.pt}>{label}</h2><p className={styles.ps}>{shortClient} · {brokerShort}</p></div>
        <button type="button" className={styles.ic} aria-label="Fechar" onClick={onCancel}><IconClose /></button>
      </div>
      <div className={cx("pb", "pbScroll")}>
        <div className={styles.field}>
          <span className={styles.lab} id="cat-label">O que aconteceu?</span>
          <button type="button" className={cx("inp", !category && "ph0")} aria-labelledby="cat-label" aria-expanded={open} onClick={() => setOpen(!open)} style={{ cursor: "pointer" }}>
            {category ? RETURN_CATEGORIES.find((item) => item.value === category)?.label : "Escolha"} <IconDown />
          </button>
        </div>
        {open ? (
          <div className={cx("menu", "menuInline")} role="listbox" aria-label="Categorias">
            {RETURN_CATEGORIES.map((item) => (
              <button key={item.value} type="button" className={cx("mi", item.value === category && "miOn")} role="option" aria-selected={item.value === category} onClick={() => { setCategory(item.value); setOpen(false); }}>{item.label}</button>
            ))}
          </div>
        ) : null}
        <div className={styles.field}>
          <label className={styles.lab} htmlFor="motivo">Motivo</label>
          <textarea id="motivo" className={cx("ta", "taInput")} value={reason} maxLength={600} onChange={(event) => setReason(event.target.value)} />
          <span className={styles.hint}>{refusing ? "O financeiro e o corretor leem isso no aviso e na solicitação." : "O corretor lê isso no aviso e na solicitação."}</span>
        </div>
      </div>
      <div className={styles.pf}>
        <button type="button" className={cx("btn", "ghost")} onClick={onCancel}>Cancelar</button>
        {ready ? (
          <LiteActionButton
            busyLabel={refusing ? "Recusando…" : "Devolvendo…"}
            doneLabel={refusing ? "Recusada, aviso enviado" : "Devolvida, aviso enviado"}
            onAction={() => decide({ type: refusing ? "refuse" : "return", category, reason })}
            keeps="A solicitação continua pendente."
            errorFallback={refusing ? "Não consegui recusar agora." : "Não consegui devolver agora."}
            buttonClassName={cx("cta", "sm", "ctaFill")}
            className={styles.grow}
            onDone={onDone}
          >
            {label}
          </LiteActionButton>
        ) : (
          <button type="button" className={cx("cta", "sm", "ctaOff")} style={{ flex: 1 }} aria-disabled="true" title={!category ? "Escolha o que aconteceu" : "Escreva o motivo"}>{label}</button>
        )}
      </div>
    </>
  );
}

function AuthorizeForm({ detail, shortClient, authorizers, dueDate, onCancel, decide, onDone }: { detail: RequestDetail; shortClient: string; authorizers: AuthorizerOption[]; dueDate: string; onCancel: () => void; decide: Decide; onDone: () => void }) {
  const [role, setRole] = useState<AuthorizerRole>(authorizers[0]?.role ?? "commercial_manager");
  const [reason, setReason] = useState("");
  const ready = reason.trim().length >= 3;
  return (
    <>
      <div className={styles.ph}>
        <div><h2 className={styles.pt}>Pedir autorização</h2><p className={cx("ps", "num")}>{shortClient} · {formatCents(detail.amountCents)}</p></div>
        <button type="button" className={styles.ic} aria-label="Fechar" onClick={onCancel}><IconClose /></button>
      </div>
      <div className={cx("pb", "pbScroll")}>
        <div className={styles.opts} role="radiogroup" aria-label="Quem autoriza?">
          <p className={styles.lab}>Quem autoriza?</p>
          {authorizers.map((option) => (
            <button key={option.role} type="button" className={cx("opt", role === option.role && "optOn")} role="radio" aria-checked={role === option.role} onClick={() => setRole(option.role)}>
              <span className={styles.radio} />
              <span className={styles.av} aria-hidden="true">{initials(option.name ?? option.label)}</span>
              <span className={styles.who}><b>{option.name ?? AUTHORIZER_LABEL[option.role]}</b><span>{option.name ? option.label : "Ninguém nessa função: a direção recebe"}</span></span>
            </button>
          ))}
        </div>
        <div className={styles.field}>
          <label className={styles.lab} htmlFor="porque">Por que precisa de autorização?</label>
          <textarea id="porque" className={cx("ta", "taInput")} value={reason} maxLength={600} onChange={(event) => setReason(event.target.value)} />
        </div>
        <div className={styles.inline}><IconInfo /><span>Previsão sugerida: <b style={{ fontWeight: 500 }}>{formatDate(dueDate)}</b>. Quem autorizar pode mudar.</span></div>
      </div>
      <div className={styles.pf}>
        <button type="button" className={cx("btn", "ghost")} onClick={onCancel}>Cancelar</button>
        {ready ? (
          <LiteActionButton
            busyLabel="Pedindo…"
            doneLabel="Pedido enviado"
            onAction={() => decide({ type: "request_authorization", authorizer: role, reason, paymentDueDate: dueDate })}
            keeps="A solicitação continua com você."
            errorFallback="Não consegui pedir agora."
            buttonClassName={cx("cta", "sm", "ctaFill")}
            className={styles.grow}
            onDone={onDone}
          >
            Pedir autorização
          </LiteActionButton>
        ) : (
          <button type="button" className={cx("cta", "sm", "ctaOff")} style={{ flex: 1 }} aria-disabled="true" title="Escreva o motivo">Pedir autorização</button>
        )}
      </div>
    </>
  );
}

