import { connection } from "next/server";
import { redirect } from "next/navigation";

import { listAttentionQueues, loadAttention } from "@/features/customer-waiting/attention";
import { canOpenAttention, resolveAttentionPeriod } from "@/features/customer-waiting/attention-rules";
import { getResponseGuardSettings } from "@/features/customer-waiting/waiting-list";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";

import { AttentionView } from "./attention-view";

export const dynamic = "force-dynamic";

/**
 * Leads > Sem resposta (30/11/2026): os casos de descaso do corretor num lugar só. Diretor vê a empresa, gestor a
 * unidade e supervisor a equipe (escopo de /leads); o corretor vai para a visão "Esperando resposta" com os dele.
 * Filtros: período (hoje, 7 dias, 30 dias, personalizado até 31 dias) e fila.
 */
export default async function SemRespostaPage({
  searchParams,
}: {
  searchParams: Promise<{ periodo?: string; de?: string; ate?: string; fila?: string }>;
}) {
  await connection();
  const context = await getRequiredTenantContext();
  if (!canOpenAttention(context)) redirect(context.role === "broker" ? "/leads?view=esperando" : "/access-denied");

  const params = await searchParams;
  const now = new Date();
  const period = resolveAttentionPeriod(params, now);
  const [queues, settings] = await Promise.all([listAttentionQueues(context), getResponseGuardSettings(context.tenantId)]);
  const queueId = params.fila && queues.some((queue) => queue.id === params.fila) ? params.fila : null;
  const data = await loadAttention(context, { period, queueId, settings, now });

  return (
    <AttentionView
      data={data}
      period={{ key: period.key, from: period.from, to: period.to, error: period.error }}
      queues={queues}
      queueId={queueId}
      viewer={{ role: context.role, userId: context.userId }}
    />
  );
}
