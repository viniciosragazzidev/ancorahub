/**
 * Números do início da Adm (03/12/2026, artifact "ERP · Início do Financeiro e da Adm").
 * Funções puras sobre as listas que as telas já usam: o início nunca conta diferente da fila.
 */
import type { RequestKind } from "./contracts";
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

