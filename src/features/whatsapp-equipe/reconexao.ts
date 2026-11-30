import "server-only";

import { and, eq, inArray } from "drizzle-orm";

import { isNotificationCapabilityEnabled } from "@/features/notifications/queries";
import { publishNotification } from "@/features/notifications/send-push-helper";
import { TIPO_AVISO_RECONEXAO } from "@/features/whatsapp-autorreparo/aviso";
import { TITULO_AVISO_RECONEXAO } from "@/features/whatsapp-autorreparo/texto";
import { getDatabase, schema } from "@/shared/db";

/** Os pedidos de reconexão saem pelo aviso da direção (in-app e push). Não há aviso de reconexão por WhatsApp. */
const CAPACIDADE = "relationship_message" as const;

export type PedidoReconexao = { corretorId: string; idempotencyKey: string };

/**
 * Pede a reconexão do WhatsApp a um ou mais corretores: aviso no app com push, abrindo Configurações › WhatsApp.
 * A chave idempotente decide a janela (uma hora no pedido individual, 15 minutos no aviso do plantão): quem já
 * recebeu nessa janela não recebe de novo e volta em `jaAvisados`.
 */
export async function enviarPedidosDeReconexao(input: { tenantId: string; mensagem: string; pedidos: readonly PedidoReconexao[] }): Promise<
  { ok: false; motivo: "avisos_desligados" } | { ok: true; avisados: string[]; jaAvisados: string[] }
> {
  if (!(await isNotificationCapabilityEnabled(CAPACIDADE))) return { ok: false, motivo: "avisos_desligados" };
  const chaves = input.pedidos.map((pedido) => pedido.idempotencyKey);
  const existentes = chaves.length
    ? new Set((await getDatabase()
      .select({ chave: schema.notifications.idempotencyKey })
      .from(schema.notifications)
      .where(and(eq(schema.notifications.tenantId, input.tenantId), inArray(schema.notifications.idempotencyKey, chaves))))
      .map((linha) => linha.chave))
    : new Set<string | null>();

  const avisados: string[] = [];
  const jaAvisados: string[] = [];
  for (const pedido of input.pedidos) {
    if (existentes.has(pedido.idempotencyKey)) {
      jaAvisados.push(pedido.corretorId);
      continue;
    }
    const enviado = await publishNotification({
      capability: CAPACIDADE,
      tenantId: input.tenantId,
      recipientUserId: pedido.corretorId,
      type: TIPO_AVISO_RECONEXAO,
      title: TITULO_AVISO_RECONEXAO,
      message: input.mensagem,
      url: "/settings?tab=whatsapp",
      tag: `whatsapp-reconexao-${pedido.corretorId}`,
      idempotencyKey: pedido.idempotencyKey,
    });
    if (!enviado) return { ok: false, motivo: "avisos_desligados" };
    avisados.push(pedido.corretorId);
  }
  return { ok: true, avisados, jaAvisados };
}
