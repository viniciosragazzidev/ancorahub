/**
 * Média de indicações por corretor no plantão de hoje (30/11/2026, pedido do Vinicios): leads distribuídos no plantão
 * divididos pelos corretores confirmados hoje. Sem corretor confirmado não há média (null, mostrado como "—").
 */
export function perBrokerAverage(distributed: number, brokers: number): number | null {
  if (!Number.isFinite(distributed) || !Number.isFinite(brokers) || brokers <= 0) return null;
  return distributed / brokers;
}

/** "7", "6,5" ou "—": uma casa decimal só quando a conta não fecha inteira. */
export function formatPerBroker(value: number | null): string {
  if (value === null) return "—";
  return value.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
}
