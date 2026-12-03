/**
 * Números dos inícios do Financeiro e da Adm (03/12/2026, artifact "ERP · Início do Financeiro e da Adm").
 * Funções puras sobre as listas que as telas já usam: o início nunca conta diferente da fila.
 */
import type { RequestKind } from "./contracts";
import { todayIso } from "./format";
import type { RequestListItem } from "./service";

export const HOME_LIST_LIMIT = 5;
export const HOME_LATE_LIMIT = 3;

export type HomeItem = {
  id: string;
  kind: RequestKind;
  brokerName: string;
  brokerCode: string | null;
  clientName: string;
  carrierPlan: string;
  amountCents: number;
  submittedAt: string | null;
  paymentDueDate: string | null;
  /** Adm: o motivo que o financeiro deu ao pedir a autorização. */
  reason: string | null;
  /** Adm: quem pediu a autorização e quando. */
  askedBy: string | null;
  askedAt: string | null;
};

export type HomeTotal = { count: number; cents: number };

export type FinanceHome = {
  toApprove: HomeTotal & { advances: number; commissions: number; items: HomeItem[]; oldestAt: string | null };
  late: HomeTotal & { items: HomeItem[] };
  today: HomeTotal;
  nextWeek: HomeTotal;
  erpReview: HomeTotal;
  paidThisMonth: HomeTotal;
};

export type AdmHome = {
  toAuthorize: HomeTotal & { items: HomeItem[]; oldestAt: string | null };
  authorizedThisMonth: HomeTotal;
  refusedThisMonth: HomeTotal;
};

function toItem(item: RequestListItem): HomeItem {
  return {
    id: item.id,
    kind: item.kind,
    brokerName: item.brokerName,
    brokerCode: item.brokerCode,
    clientName: item.clientName,
    carrierPlan: item.carrierPlan,
    amountCents: item.amountCents,
    submittedAt: item.submittedAt,
    paymentDueDate: item.paymentDueDate,
    reason: item.lastReason,
    askedBy: item.lastDecisionBy,
    askedAt: item.lastDecisionAt,
  };
}

function total(items: readonly { amountCents: number }[]): HomeTotal {
  return { count: items.length, cents: items.reduce((sum, item) => sum + item.amountCents, 0) };
}

export function addDaysIso(isoDate: string, days: number) {
  const [y, m, d] = isoDate.split("-").map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return date.toISOString().slice(0, 10);
}

const byOldest = (a: { submittedAt: string | null }, b: { submittedAt: string | null }) => (a.submittedAt ?? "").localeCompare(b.submittedAt ?? "");
const byDue = (a: { paymentDueDate: string | null }, b: { paymentDueDate: string | null }) => (a.paymentDueDate ?? "").localeCompare(b.paymentDueDate ?? "");

/**
 * Início do Financeiro. `review` = fila do financeiro (em análise); `payments` = aprovadas e pagas.
 * Pago no mês: data da baixa no mês corrente (fuso de São Paulo, como o resto das datas).
 */
export function summarizeFinanceHome(review: readonly RequestListItem[], payments: readonly RequestListItem[], today: string): FinanceHome {
  const pending = review.filter((item) => item.status === "finance_review").sort(byOldest);
  const open = payments.filter((item) => item.status === "approved" && item.paymentDueDate);
  const late = open.filter((item) => item.paymentDueDate! < today).sort(byDue);
  const week = addDaysIso(today, 7);
  const month = today.slice(0, 7);
  const paid = payments.filter((item) => item.status === "paid" && item.paidAt && todayIso(new Date(item.paidAt)).startsWith(month));
  const erpReview = payments.filter((item) => item.status === "approved" && item.erp?.stage === "conferencia");
  return {
    toApprove: {
      ...total(pending),
      advances: pending.filter((item) => item.kind === "advance").length,
      commissions: pending.filter((item) => item.kind === "commission").length,
      items: pending.slice(0, HOME_LIST_LIMIT).map(toItem),
      oldestAt: pending[0]?.submittedAt ?? null,
    },
    late: { ...total(late), items: late.slice(0, HOME_LATE_LIMIT).map(toItem) },
    today: total(open.filter((item) => item.paymentDueDate === today)),
    nextWeek: total(open.filter((item) => item.paymentDueDate! > today && item.paymentDueDate! <= week)),
    erpReview: total(erpReview),
    paidThisMonth: total(paid),
  };
}

/** Início da Adm: os pedidos de autorização que estão com ela, mais antigos primeiro. */
export function summarizeAdmHome(
  waiting: readonly RequestListItem[],
  decided: { authorized: readonly { amountCents: number }[]; refused: readonly { amountCents: number }[] },
): AdmHome {
  const items = waiting.filter((item) => item.status === "manager_review" && item.authorizerRole === "admin_manager").sort(byOldest);
  return {
    toAuthorize: { ...total(items), items: items.slice(0, HOME_LIST_LIMIT).map(toItem), oldestAt: items[0]?.submittedAt ?? null },
    authorizedThisMonth: total(decided.authorized),
    refusedThisMonth: total(decided.refused),
  };
}

