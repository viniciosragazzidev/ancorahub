import "server-only";

import { and, eq, gte, isNull, lt } from "drizzle-orm";

import { getDatabase, schema } from "@/shared/db";
import { isNotificationCapabilityEnabled } from "@/features/notifications/queries";
import { publishNotification } from "@/features/notifications/send-push-helper";
import { applyCap, oldestBornAt, REMINDER_CAPS, REMINDER_MAX_AGE_HOURS, taskOverdueKey } from "@/features/notifications/reminder-guard-core";
import { existingNotificationKeys, getRemindersSince } from "@/features/notifications/reminder-guard";

export type TaskOverdueSweepResult = {
  tenants: number;
  /** Tarefas vencidas dentro da janela (depois da marca "desde" e há no máximo 24 h). */
  overdue: number;
  /** Avisos enviados nesta rodada. */
  notifications: number;
  alreadySent: number;
  deferred: number;
};

/**
 * Aviso de tarefa vencida ao responsável (sino + push), UMA vez por tarefa.
 *
 * 30/11/2026: na primeira rodada em produção saíram 263 avisos de tarefas vencidas havia semanas. Agora só vale
 * tarefa que venceu depois da marca "desde" e há no máximo 24 h, com chave idempotente por tarefa e responsável.
 */
export async function runTaskOverdueSweep(tenantId?: string, options: { now?: Date; since?: Date } = {}): Promise<TaskOverdueSweepResult> {
  const empty: TaskOverdueSweepResult = { tenants: 0, overdue: 0, notifications: 0, alreadySent: 0, deferred: 0 };
  if (!(await isNotificationCapabilityEnabled("task_overdue"))) return empty;

  const db = getDatabase();
  const now = options.now ?? new Date();
  const since = options.since ?? await getRemindersSince(now);
  const floor = oldestBornAt(since, now, REMINDER_MAX_AGE_HOURS.taskOverdue);

  const tenants = await db
    .select({ id: schema.tenants.id })
    .from(schema.tenants)
    .where(tenantId ? eq(schema.tenants.id, tenantId) : eq(schema.tenants.status, "active"));

  const result: TaskOverdueSweepResult = { ...empty, tenants: tenants.length };

  for (const tenant of tenants) {
    const overdueTasks = await db
      .select({
        id: schema.leadTasks.id,
        title: schema.leadTasks.title,
        leadId: schema.leadTasks.leadId,
        assignedTo: schema.leadTasks.assignedTo,
        leadName: schema.leads.nome,
      })
      .from(schema.leadTasks)
      .innerJoin(schema.leads, eq(schema.leadTasks.leadId, schema.leads.id))
      .where(and(
        eq(schema.leadTasks.tenantId, tenant.id),
        isNull(schema.leadTasks.completedAt),
        lt(schema.leadTasks.dueAt, now),
        gte(schema.leadTasks.dueAt, floor),
      ));
    if (!overdueTasks.length) continue;
    result.overdue += overdueTasks.length;

    const candidates = overdueTasks
      .filter((task): task is typeof task & { assignedTo: string } => Boolean(task.assignedTo))
      .map((task) => ({ ...task, key: taskOverdueKey(task.id, task.assignedTo) }));
    const existing = await existingNotificationKeys(tenant.id, candidates.map((task) => task.key));
    const fresh = candidates.filter((task) => !existing.has(task.key));
    result.alreadySent += candidates.length - fresh.length;

    const capped = applyCap(fresh, REMINDER_CAPS.notificationsPerTenant);
    result.deferred += capped.deferred;
    const sent = await Promise.all(capped.now.map((task) => publishNotification({
      capability: "task_overdue",
      tenantId: tenant.id,
      recipientUserId: task.assignedTo,
      leadId: task.leadId,
      type: "task_overdue",
      title: "Tarefa vencida ⏰",
      message: `A tarefa \"${task.title}\" do lead ${task.leadName} está com prazo vencido.`,
      pushTitle: "Tarefa Vencida! ⏰",
      pushBody: `\"${task.title}\" — ${task.leadName}. Prazo expirado.`,
      url: `/leads/${task.leadId}`,
      tag: `task-${task.id}`,
      idempotencyKey: task.key,
    }).catch(() => false)));
    result.notifications += sent.filter(Boolean).length;
  }

  return result;
}
