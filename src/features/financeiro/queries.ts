import "server-only";

import { and, desc, eq, gte, lte, sql, type SQL } from "drizzle-orm";

import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { getDatabase, schema } from "@/shared/db";
import { periodStart, type PeriodValue } from "@/shared/period";
import { inContextUnit } from "@/shared/auth/unit-scope";

// ─── Types ──────────────────────────────────────────────────────────────────

export type FinanceiroPeriod = PeriodValue | "all";

export type FinancialDashboardData = {
  summary: {
    totalRevenue: string;
    totalCommissions: string;
    pendingCommissions: string;
    paidCommissions: string;
    salesCount: number;
    activeGoals: number;
    periodRevenue: string;
    periodCommissions: string;
  };
  recentSales: Array<{
    id: string;
    leadName: string;
    brokerName: string | null;
    saleDate: Date;
    saleValue: string;
    commissionAmount: string | null;
    status: "active" | "cancelled";
  }>;
  pendingSchedules: Array<{
    id: string;
    saleId: string;
    leadName: string;
    referenceMonth: string;
    dueDate: Date | null;
    amount: string;
    percentage: string;
    monthNumber: number;
  }>;
  activeGoals: Array<{
    id: string;
    name: string;
    scope: string;
    targetType: string;
    targetValue: string;
    currentValue: string | null;
    percentage: string | null;
    period: string;
  }>;
  monthlyTrend: Array<{
    month: string;
    revenue: string;
    commissions: string;
  }>;
  chargebackQueue: Array<{
    id: string;
    leadId: string;
    leadName: string;
    cancellationDate: string | null;
    reason: string | null;
    amount: string;
  }>;
};

// ─── Query ──────────────────────────────────────────────────────────────────

export async function getFinancialDashboardData(
  period: FinanceiroPeriod = 30,
): Promise<FinancialDashboardData> {
  const context = await getRequiredTenantContext();
  const db = getDatabase();
  const isAll = period === "all";

  // Scope conditions
  const salesConditions = [eq(schema.sales.tenantId, context.tenantId)];
  if (context.role === "broker") {
    salesConditions.push(eq(schema.sales.brokerId, context.userId));
  } else if (context.role === "manager" && context.branchId) {
    salesConditions.push(inContextUnit(schema.leads.branchId, context));
  }

  // Período atual — janela granular (N dias) ou all-time
  const now = new Date();
  const periodStartDate = isAll ? undefined : periodStart(period, now);
  const dateFilter = isAll ? [] : [gte(schema.sales.saleDate, periodStartDate!)];

  // ── Period summary (janela agregada) ──
  const [periodSummary] = await db
    .select({
      totalRevenue: sql<string>`COALESCE(SUM(${schema.sales.saleValue}), 0)`,
      salesCount: sql<number>`COUNT(*)`,
    })
    .from(schema.sales)
    .innerJoin(schema.leads, eq(schema.sales.leadId, schema.leads.id))
    .where(and(...salesConditions, ...dateFilter));

  // ── Commission totals ──
  const commissionConditions = [eq(schema.sales.tenantId, context.tenantId)];
  if (context.role === "broker") {
    commissionConditions.push(eq(schema.sales.brokerId, context.userId));
  } else if (context.role === "manager" && context.branchId) {
    commissionConditions.push(inContextUnit(schema.leads.branchId, context));
  }

  const [totalComm] = await db
    .select({
      total: sql<string>`COALESCE(SUM(${schema.commissionSchedule.amount}), 0)`,
    })
    .from(schema.commissionSchedule)
    .innerJoin(schema.sales, eq(schema.commissionSchedule.saleId, schema.sales.id))
    .innerJoin(schema.leads, eq(schema.sales.leadId, schema.leads.id))
    .where(and(...commissionConditions, ...dateFilter));

  const [pendingComm] = await db
    .select({
      total: sql<string>`COALESCE(SUM(${schema.commissionSchedule.amount}), 0)`,
    })
    .from(schema.commissionSchedule)
    .innerJoin(schema.sales, eq(schema.commissionSchedule.saleId, schema.sales.id))
    .innerJoin(schema.leads, eq(schema.sales.leadId, schema.leads.id))
    .where(
      and(
        ...commissionConditions,
        ...dateFilter,
        eq(schema.commissionSchedule.status, "pending"),
      ),
    );

  const [paidComm] = await db
    .select({
      total: sql<string>`COALESCE(SUM(${schema.commissionSchedule.amount}), 0)`,
    })
    .from(schema.commissionSchedule)
    .innerJoin(schema.sales, eq(schema.commissionSchedule.saleId, schema.sales.id))
    .innerJoin(schema.leads, eq(schema.sales.leadId, schema.leads.id))
    .where(
      and(
        ...commissionConditions,
        ...dateFilter,
        eq(schema.commissionSchedule.status, "paid"),
      ),
    );

  // ── Active goals count ──
  const goalsConditions: (SQL<unknown> | undefined)[] = [
    eq(schema.goals.tenantId, context.tenantId),
    eq(schema.goals.active, true),
    lte(schema.goals.startDate, now),
    gte(schema.goals.endDate, now),
  ];
  if (context.role === "broker") {
    goalsConditions.push(
      and(
        eq(schema.goals.scope, "broker"),
        eq(schema.goals.scopeId, context.userId),
      ),
    );
  }

  const [goalsResult] = await db
    .select({ count: sql<number>`COUNT(*)::int` })
    .from(schema.goals)
    .where(and(...goalsConditions));
  const activeGoals = goalsResult?.count ?? 0;

  // ── Recent sales (last 10) ──
  const recentSales = await db
    .select({
      id: schema.sales.id,
      leadName: schema.leads.nome,
      brokerName: schema.user.name,
      saleDate: schema.sales.saleDate,
      saleValue: schema.sales.saleValue,
      commissionAmount: sql<string | null>`COALESCE(${schema.commissionSchedule.amount}::text, null)`,
      status: schema.sales.status,
    })
    .from(schema.sales)
    .innerJoin(schema.leads, eq(schema.sales.leadId, schema.leads.id))
    .innerJoin(schema.user, eq(schema.sales.brokerId, schema.user.id))
    .leftJoin(schema.commissionSchedule, eq(schema.sales.id, schema.commissionSchedule.saleId))
    .where(and(...salesConditions, ...dateFilter))
    .orderBy(desc(schema.sales.createdAt))
    .limit(10);

  // ── Pending commission schedules (next 5 upcoming) ──
  const pendingSchedules = await db
    .select({
      id: schema.commissionSchedule.id,
      saleId: schema.commissionSchedule.saleId,
      leadName: schema.leads.nome,
      referenceMonth: schema.commissionSchedule.referenceMonth,
      dueDate: schema.commissionSchedule.dueDate,
      amount: schema.commissionSchedule.amount,
      percentage: schema.commissionSchedule.percentage,
      monthNumber: schema.commissionSchedule.monthNumber,
    })
    .from(schema.commissionSchedule)
    .innerJoin(schema.sales, eq(schema.commissionSchedule.saleId, schema.sales.id))
    .innerJoin(schema.leads, eq(schema.sales.leadId, schema.leads.id))
    .where(
      and(
        eq(schema.sales.tenantId, context.tenantId),
        eq(schema.commissionSchedule.status, "pending"),
        ...(context.role === "broker" ? [eq(schema.sales.brokerId, context.userId)] : []),
        ...(context.role === "manager" && context.branchId ? [inContextUnit(schema.leads.branchId, context)] : []),
      ),
    )
    .orderBy(schema.commissionSchedule.dueDate)
    .limit(5);

  // ── Active goals with progress ──
  const activeGoalRecords = await db
    .select({
      id: schema.goals.id,
      name: schema.goals.name,
      scope: schema.goals.scope,
      targetType: schema.goals.targetType,
      targetValue: schema.goals.targetValue,
      currentValue: schema.goalProgress.currentValue,
      percentage: schema.goalProgress.percentage,
      period: schema.goals.period,
    })
    .from(schema.goals)
    .leftJoin(schema.goalProgress, eq(schema.goals.id, schema.goalProgress.goalId))
    .where(and(...goalsConditions))
    .orderBy(desc(schema.goals.createdAt))
    .limit(5);

  const chargebackQueue = await db
    .select({
      id: schema.activeCustomers.id,
      leadId: schema.activeCustomers.leadId,
      leadName: schema.leads.nome,
      cancellationDate: schema.activeCustomers.cancellationDate,
      reason: schema.activeCustomers.cancellationReason,
      amount: sql<string>`COALESCE(SUM(${schema.commissionSchedule.amount}), 0)`,
    })
    .from(schema.activeCustomers)
    .innerJoin(schema.leads, eq(schema.activeCustomers.leadId, schema.leads.id))
    .innerJoin(schema.commissionSchedule, eq(schema.activeCustomers.saleId, schema.commissionSchedule.saleId))
    .where(and(
      eq(schema.activeCustomers.tenantId, context.tenantId),
      eq(schema.commissionSchedule.status, "chargeback_pending"),
      ...(context.role === "broker" ? [eq(schema.activeCustomers.brokerId, context.userId)] : []),
      ...(context.role === "manager" && context.branchId ? [inContextUnit(schema.activeCustomers.branchId, context)] : []),
    ))
    .groupBy(schema.activeCustomers.id, schema.activeCustomers.leadId, schema.leads.nome, schema.activeCustomers.cancellationDate, schema.activeCustomers.cancellationReason)
    .orderBy(desc(schema.activeCustomers.cancellationDate))
    .limit(10);

  // ── Monthly trend ──
  const monthlyTrend: Array<{ month: string; revenue: string; commissions: string }> = [];
  if (isAll) {
    // Últimos 6 meses (mensal)
    for (let i = 5; i >= 0; i--) {
      const m = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const monthLabel = `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, "0")}`;
      const mStart = new Date(m.getFullYear(), m.getMonth(), 1);
      const mEnd = new Date(m.getFullYear(), m.getMonth() + 1, 0, 23, 59, 59);

      const [mRev] = await db
        .select({ v: sql<string>`COALESCE(SUM(${schema.sales.saleValue}), 0)` })
        .from(schema.sales)
        .innerJoin(schema.leads, eq(schema.sales.leadId, schema.leads.id))
        .where(
          and(
            ...salesConditions,
            gte(schema.sales.saleDate, mStart),
            lte(schema.sales.saleDate, mEnd),
          ),
        );

      const [mComm] = await db
        .select({ v: sql<string>`COALESCE(SUM(${schema.commissionSchedule.amount}), 0)` })
        .from(schema.commissionSchedule)
        .innerJoin(schema.sales, eq(schema.commissionSchedule.saleId, schema.sales.id))
        .innerJoin(schema.leads, eq(schema.sales.leadId, schema.leads.id))
        .where(
          and(
            ...commissionConditions,
            gte(schema.sales.saleDate, mStart),
            lte(schema.sales.saleDate, mEnd),
          ),
        );

      monthlyTrend.push({
        month: monthLabel,
        revenue: mRev?.v ?? "0",
        commissions: mComm?.v ?? "0",
      });
    }
  } else {
    // Série diária dos últimos N dias
    const [revRows, commRows] = await Promise.all([
      db
        .select({
          day: sql<string>`to_char(${schema.sales.saleDate}, 'YYYY-MM-DD')`,
          total: sql<string>`COALESCE(SUM(${schema.sales.saleValue}), 0)`,
        })
        .from(schema.sales)
        .innerJoin(schema.leads, eq(schema.sales.leadId, schema.leads.id))
        .where(and(...salesConditions, ...dateFilter))
        .groupBy(sql`to_char(${schema.sales.saleDate}, 'YYYY-MM-DD')`),
      db
        .select({
          day: sql<string>`to_char(${schema.sales.saleDate}, 'YYYY-MM-DD')`,
          total: sql<string>`COALESCE(SUM(${schema.commissionSchedule.amount}), 0)`,
        })
        .from(schema.commissionSchedule)
        .innerJoin(schema.sales, eq(schema.commissionSchedule.saleId, schema.sales.id))
        .innerJoin(schema.leads, eq(schema.sales.leadId, schema.leads.id))
        .where(and(...commissionConditions, ...dateFilter))
        .groupBy(sql`to_char(${schema.sales.saleDate}, 'YYYY-MM-DD')`),
    ]);
    const revMap = new Map(revRows.map((r) => [r.day, r.total]));
    const commMap = new Map(commRows.map((r) => [r.day, r.total]));
    for (let i = period - 1; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      monthlyTrend.push({
        month: key,
        revenue: revMap.get(key) ?? "0",
        commissions: commMap.get(key) ?? "0",
      });
    }
  }

  return {
    summary: {
      totalRevenue: periodSummary?.totalRevenue ?? "0",
      totalCommissions: totalComm?.total ?? "0",
      pendingCommissions: pendingComm?.total ?? "0",
      paidCommissions: paidComm?.total ?? "0",
      salesCount: periodSummary?.salesCount ?? 0,
      activeGoals,
      periodRevenue: periodSummary?.totalRevenue ?? "0",
      periodCommissions: pendingComm?.total ?? "0",
    },
    recentSales: recentSales.map((s) => ({
      ...s,
      commissionAmount: s.commissionAmount ?? null,
    })),
    pendingSchedules,
    activeGoals: activeGoalRecords,
    monthlyTrend,
    chargebackQueue,
  };
}
