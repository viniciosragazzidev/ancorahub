/**
 * Até onde o vigia "Ninguém fica sem resposta" olha as mensagens (dias corridos). Puro, sem I/O, vale no servidor e
 * na tela: guard.ts lê as mensagens com este alcance, e a área "Sem resposta" usa o mesmo número para dizer com
 * honestidade quando uma espera ficou de fora (30/11/2026).
 */
export const GUARD_LOOKBACK_DAYS = 7;

/** O cliente escreveu pela última vez antes do alcance do vigia: ninguém vai avisar nem redistribuir sozinho. */
export function outsideGuardReach(lastCustomerMessageAt: Date | string | null | undefined, now: Date) {
  if (!lastCustomerMessageAt) return false;
  const at = (lastCustomerMessageAt instanceof Date ? lastCustomerMessageAt : new Date(lastCustomerMessageAt)).getTime();
  return Number.isFinite(at) && now.getTime() - at > GUARD_LOOKBACK_DAYS * 86_400_000;
}
