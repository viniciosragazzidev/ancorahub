import "server-only";

import { randomUUID } from "node:crypto";
import { and, eq, isNull, ne, or, sql } from "drizzle-orm";

import { schema } from "@/shared/db";

type Tx = Parameters<Parameters<ReturnType<typeof import("@/shared/db").getDatabase>["transaction"]>[0]>[0];

/**
 * 03/12 (Cristiano Rodrigues): o lead é do corretor e ponto. Quando o corretor muda de unidade, a carteira dele
 * (leads e clientes) vai junto, para o gestor da unidade nova ver tudo. Dono, etapa e histórico não mudam; só a
 * unidade e a fila (a padrão da unidade nova). O histórico de etapas guarda a unidade da época e fica como está.
 */
export async function moveBrokerBookToUnit(tx: Tx, input: { tenantId: string; brokerId: string; toBranchId: string; toQueueId: string; actorId: string }) {
  const outsideUnit = or(isNull(schema.leads.branchId), ne(schema.leads.branchId, input.toBranchId));
  const leads = await tx.update(schema.leads)
    .set({ branchId: input.toBranchId, queueId: input.toQueueId, dutyScheduleId: null, updatedAt: new Date() })
    .where(and(eq(schema.leads.tenantId, input.tenantId), eq(schema.leads.corretorId, input.brokerId), isNull(schema.leads.deletedAt), outsideUnit))
    .returning({ id: schema.leads.id });
  const clients = await tx.update(schema.clients)
    .set({ branchId: input.toBranchId })
    .where(and(
      eq(schema.clients.tenantId, input.tenantId),
      eq(schema.clients.corretorId, input.brokerId),
      sql`${schema.clients.branchId} is distinct from ${input.toBranchId}`,
    ))
    .returning({ id: schema.clients.id });
  if (leads.length || clients.length) {
    await tx.insert(schema.auditLogs).values({
      id: randomUUID(),
      userId: input.actorId,
      entidade: "user",
      entidadeId: input.brokerId,
      acao: "broker.book_moved_with_unit",
      metadata: { tenantId: input.tenantId, toBranchId: input.toBranchId, leads: leads.length, clients: clients.length },
    });
  }
  return { leads: leads.length, clients: clients.length };
}
