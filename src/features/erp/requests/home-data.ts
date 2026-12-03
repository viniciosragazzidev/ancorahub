import "server-only";
/**
 * Dados dos inícios do Financeiro e da Adm (03/12/2026). Lê as mesmas listas das filas (listRequests) e junta os
 * números do mês e a conferência do ERP. Cada parte que falha sozinha (o ERP) vira um aviso só no cartão dela.
 */
import { and, count, desc, eq, gte, inArray, lt, sql, sum } from "drizzle-orm";

import { getDatabase, schema } from "@/shared/db";

import { FINANCIAL_LABELS, type FinancialKind } from "../contracts";
import { todayIso } from "./format";
import { summarizeAdmHome, summarizeFinanceHome, type AdmHome, type FinanceHome } from "./home";
import { listRequests, type RequestListItem } from "./service";
import type { ErpReviewSummary } from "./ui/role-home";

type Viewer = Parameters<typeof listRequests>[0];

/** Início e fim do mês corrente (São Paulo), como instantes, para filtrar pelo horário da decisão ou da baixa. */
function monthBounds(today: string) {
  const start = `${today.slice(0, 7)}-01`;
  const [y, m] = start.split("-").map(Number) as [number, number];
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  return { from: new Date(`${start}T03:00:00Z`), to: new Date(`${next}T03:00:00Z`) };
}

export async function getFinanceHome(viewer: Viewer): Promise<{ home: FinanceHome; erpFailed: boolean; firstTime: boolean }> {
  const today = todayIso();
  const db = getDatabase();
  const table = schema.commissionRequests;
  const [review, approved] = await Promise.all([
    listRequests(viewer, "finance", { statuses: ["finance_review"] }),
    listRequests(viewer, "payments", { statuses: ["approved"] }),
  ]);
  const { from, to } = monthBounds(today);
  const [paid] = await db.select({ count: count(), cents: sum(table.amountCents) }).from(table)
    .where(and(eq(table.tenantId, viewer.tenantId), eq(table.status, "paid"), gte(table.paidAt, from), lt(table.paidAt, to)));
  // A conferência vem do ERP: aprovada sem lançamento ligado conta como "não carregou" só se o ERP falhou de fato.
  let erpFailed = false;
  if (approved.length) {
    const { entriesForRequests } = await import("./finance-entry");
    await entriesForRequests(viewer.tenantId, approved.slice(0, 1).map((item) => item.id)).catch(() => { erpFailed = true; });
  }
  const home = summarizeFinanceHome(review, approved, today);
  home.paidThisMonth = { count: Number(paid?.count ?? 0), cents: Number(paid?.cents ?? 0) };
  let firstTime = false;
  if (!review.length && !approved.length && !home.paidThisMonth.count) {
    const [any] = await db.select({ id: table.id }).from(table).where(and(eq(table.tenantId, viewer.tenantId), sql`${table.status} <> 'draft'`)).limit(1);
    firstTime = !any;
  }
  return { home, erpFailed, firstTime };
}

export async function getAdmHome(viewer: Viewer): Promise<{ home: AdmHome; review: ErpReviewSummary | null }> {
  const today = todayIso();
  const db = getDatabase();
  const waiting: RequestListItem[] = await listRequests(viewer, "manager", { statuses: ["manager_review"] });
  const { from, to } = monthBounds(today);
  const events = schema.commissionRequestEvents;
  const decided = await db.select({ action: events.action, amountCents: schema.commissionRequests.amountCents })
    .from(events)
    .innerJoin(schema.commissionRequests, eq(schema.commissionRequests.id, events.requestId))
    .where(and(eq(events.tenantId, viewer.tenantId), eq(events.actorId, viewer.userId), eq(events.stage, "manager"), inArray(events.action, ["approved", "refused", "returned"]), gte(events.createdAt, from), lt(events.createdAt, to)));
  const home = summarizeAdmHome(waiting, {
    authorized: decided.filter((row) => row.action === "approved").map((row) => ({ amountCents: Number(row.amountCents) })),
    refused: decided.filter((row) => row.action !== "approved").map((row) => ({ amountCents: Number(row.amountCents) })),
  });
  const review = await erpReview(viewer.tenantId).catch((error) => {
    console.error("[erp-requests] conferência do ERP no início", error);
    return null;
  });
  return { home, review };
}

/** Lançamentos aguardando a segunda aprovação no ERP (o financeiro preparou, a Adm confere). */
async function erpReview(tenantId: string): Promise<ErpReviewSummary> {
  const db = getDatabase();
  const entries = schema.erpFinancialEntries;
  const where = and(eq(entries.tenantId, tenantId), eq(entries.status, "submitted"));
  const [totals] = await db.select({ count: count(), cents: sum(entries.amountCents) }).from(entries).where(where);
  const rows = await db.select({ id: entries.id, kind: entries.kind, reference: entries.reference, amountCents: entries.amountCents, createdAt: entries.createdAt, beneficiaryName: schema.user.name, description: entries.description })
    .from(entries).leftJoin(schema.user, eq(schema.user.id, entries.beneficiaryId))
    .where(where).orderBy(desc(entries.createdAt)).limit(3);
  return {
    count: Number(totals?.count ?? 0),
    cents: Number(totals?.cents ?? 0),
    items: rows.map((row) => ({
      id: row.id,
      beneficiaryName: row.beneficiaryName ?? row.description,
      kindLabel: FINANCIAL_LABELS[row.kind as FinancialKind] ?? "Lançamento",
      reference: row.reference,
      amountCents: Number(row.amountCents),
      createdAt: row.createdAt.toISOString(),
    })),
  };
}

