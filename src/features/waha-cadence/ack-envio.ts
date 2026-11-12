/**
 * Efeito de um ack do WAHA sobre a mensagem enviada (pura, sem banco).
 * ack 2 = entregue, ack 3 = lido. `sent` e `failed` não mudam o registro de entrega.
 */
export type EfeitoAck = { entregue: true; lido: boolean };

export function efeitoDoAckNoEnvio(status: string): EfeitoAck | null {
  if (status === "read") return { entregue: true, lido: true };
  if (status === "delivered") return { entregue: true, lido: false };
  return null;
}
