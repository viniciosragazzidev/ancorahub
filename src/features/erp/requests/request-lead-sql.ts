import { sql, type SQL } from "drizzle-orm";

import { schema } from "@/shared/db";

/**
 * Lead que nasceu de uma solicitação aprovada (03/12/2026): o titular vira cliente do corretor, já convertido.
 * Não é entrada: fica fora de fila, distribuição, plantão, cadência e das métricas de entrada.
 * Sem "server-only" para servir a qualquer consulta.
 */
export const REQUEST_LEAD_SOURCE = "solicitacao";

type LeadsTable = typeof schema.leads;

/** Cliente da solicitação já convertido: a venda ainda pode ser registrada se faltou dado na aprovação. */
export function requestLeadAwaitingSale(status: string, formData: unknown) {
  return status === "converted" && (formData as { origem?: unknown } | null)?.origem === REQUEST_LEAD_SOURCE;
}

/** Filtro das métricas de entrada: lead comum entra; lead de solicitação não. */
export function notRequestLead(table: LeadsTable = schema.leads): SQL {
  return sql`${table.sourceChannel} is distinct from ${REQUEST_LEAD_SOURCE}`;
}
