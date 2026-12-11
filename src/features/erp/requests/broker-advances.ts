import "server-only";
import { and, desc, eq, ne } from "drizzle-orm";

import { getDatabase, schema } from "@/shared/db";
import { canViewRequest, isFinance, isSupervisor, type RequestViewer } from "./access";
import { requestDataSchema, type RequestStatus } from "./contracts";

/** Um pedido de adiantamento no perfil do corretor (11/12/2026): a proposta fica ligada a quem vendeu. */
export type BrokerAdvanceItem = {
  id: string;
  status: RequestStatus;
  clientName: string;
  carrierPlan: string;
  amountCents: number;
  submittedAt: string | null;
  paymentDueDate: string | null;
  paidAt: string | null;
  /** Link do PDF da proposta; null quando o pedido não tem proposta guardada. */
  proposalHref: string | null;
  /** Onde quem vê abre o pedido inteiro; null quando a fila dele não mostra este pedido. */
  requestHref: string | null;
};

/** Fila em que quem vê o perfil abre o pedido (o detalhe usa o mesmo acesso dos arquivos). */
function queueHref(viewer: RequestViewer, row: { id: string; supervisorId: string | null }) {
  const id = encodeURIComponent(row.id);
  if (isFinance(viewer)) return `/financeiro/solicitacoes?id=${id}&tipo=adiantamento`;
  if (isSupervisor(viewer) && row.supervisorId === viewer.userId) return `/equipe/solicitacoes?id=${id}`;
  return null;
}

/**
 * Pedidos de adiantamento de um corretor, do mais novo ao mais antigo, só os que quem vê pode abrir (o mesmo
 * `canViewRequest` do detalhe e do PDF): diretor e financeiro veem todos, supervisor os da equipe dele.
 */
export async function listBrokerAdvances(tenantId: string, viewer: RequestViewer, brokerId: string): Promise<BrokerAdvanceItem[]> {
  const table = schema.commissionRequests;
  const rows = await getDatabase()
    .select({
      id: table.id,
      status: table.status,
      clientName: table.clientName,
      brokerId: table.brokerId,
      supervisorId: table.supervisorId,
      branchId: table.branchId,
      authorizerRole: table.authorizerRole,
      amountCents: table.amountCents,
      submittedAt: table.submittedAt,
      paymentDueDate: table.paymentDueDate,
      paidAt: table.paidAt,
      proposalKey: table.proposalKey,
      reviewed: table.reviewed,
      extracted: table.extracted,
    })
    .from(table)
    .where(and(eq(table.tenantId, tenantId), eq(table.brokerId, brokerId), eq(table.kind, "advance"), ne(table.status, "draft")))
    .orderBy(desc(table.submittedAt))
    .limit(300);
  return rows
    .filter((row) => canViewRequest(viewer, row))
    .map((row) => {
      const parsed = requestDataSchema.safeParse(row.reviewed ?? row.extracted);
      const data = parsed.success ? parsed.data : null;
      return {
        id: row.id,
        status: row.status as RequestStatus,
        clientName: row.clientName || "Cliente sem nome",
        carrierPlan: [data?.carrierName, data?.planName].filter(Boolean).join(" · "),
        amountCents: Number(row.amountCents),
        submittedAt: row.submittedAt?.toISOString() ?? null,
        paymentDueDate: row.paymentDueDate,
        paidAt: row.paidAt?.toISOString() ?? null,
        proposalHref: row.proposalKey ? `/api/solicitacoes/${encodeURIComponent(row.id)}/arquivo?tipo=proposta` : null,
        requestHref: queueHref(viewer, row),
      };
    });
}
