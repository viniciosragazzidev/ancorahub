import "server-only";

import { and, count, eq, inArray, isNotNull, isNull } from "drizzle-orm";

import { countOpenDirectionQuestions } from "@/features/ai-qualification/direction-questions-service";
import { countWaitingLeads } from "@/features/customer-waiting/waiting-list";
import { countInternalChatUnread } from "@/features/internal-chat/unread";
import { pendingAuthorizations } from "@/features/erp/requests/service";
import { resolveReportDataScope } from "@/features/reports/metrics/metric-scope";
import type { TenantContext } from "@/shared/auth/types";
import { getDatabase, schema } from "@/shared/db";
import type { NavCounts } from "@/shared/navigation/nav-counters";

/** Mesmos estados de "esperando corretor" do painel (src/features/dashboard/today.ts). */
const WAITING_STATES = ["queued", "unassigned", "returned_to_queue"] as const;

/**
 * Contadores do menu do diretor (25/11/2026, docs/research/deskcomm-crm-engenharia-reversa.md, item 2):
 * as mesmas regras do painel "Hoje", só as duas contagens que pedem ação. O escopo é o do relatório
 * (diretor: empresa; gestor: unidade; supervisor: equipe). "Esperando resposta" (27/11/2026) segue o escopo de /leads
 * e vale também para o corretor, só com os clientes dele.
 */
export async function getNavCounts(context: TenantContext): Promise<NavCounts> {
  // Falhou: sem número, o resto segue.
  const waitingReply = countWaitingLeads(context).catch(() => 0);
  if (context.role === "broker") return { "esperando-resposta": await waitingReply };
  const db = getDatabase();
  const scope = await resolveReportDataScope(context);
  const alive = and(
    eq(schema.leads.tenantId, context.tenantId),
    isNull(schema.leads.deletedAt),
    isNull(schema.leads.archivedAt),
    scope.leadScope,
  );
  // Chat interno (30/11/2026): não lidas de quem pede. Sem chave, sem tabelas ou fora da equipe administrativa: zero.
  const chatUnread = countInternalChatUnread(context).catch(() => 0);
  // Autorizações de comissão e adiantamento esperando quem vê (04/12/2026). Falhou: sem número.
  const authorizations = pendingAuthorizations({ tenantId: context.tenantId, userId: context.userId, role: context.role, jobTitle: context.jobTitle, branchId: context.branchId, branchIds: context.branchIds })
    .catch(() => ({ commission: 0, advance: 0 }));
  const [[waiting], [withoutFirstContact], directionQuestions] = await Promise.all([
    db.select({ value: count() }).from(schema.leads).where(and(alive, isNull(schema.leads.corretorId), inArray(schema.leads.distributionStatus, [...WAITING_STATES]))),
    db.select({ value: count() }).from(schema.leads).where(and(alive, isNotNull(schema.leads.corretorId), inArray(schema.leads.status, ["new", "distributed"]), isNull(schema.leads.serviceStartedAt))),
    // Perguntas da IA esperando a direção (26/11/2026). Falhou ou sem a tabela: sem número, o resto segue.
    countOpenDirectionQuestions(context).catch(() => 0),
  ]);
  return {
    leads: Number(withoutFirstContact?.value ?? 0),
    distribuicao: Number(waiting?.value ?? 0),
    "atendimento-ia": directionQuestions,
    "esperando-resposta": await waitingReply,
    "chat-interno": await chatUnread,
    "autorizacao-comissao": (await authorizations).commission,
    "autorizacao-adiantamento": (await authorizations).advance,
  };
}
