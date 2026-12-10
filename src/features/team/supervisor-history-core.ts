/** Um período do corretor com um supervisor. endedAt null = supervisor atual. */
export type SupervisorPeriod = {
  supervisorId: string;
  name: string;
  startedAt: string;
  endedAt: string | null;
  /** Período que já existia quando o histórico começou: o início real é anterior e não é conhecido. */
  backfilled: boolean;
};

const day = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric" });

/** "Desde 02/12/2026", "02/12/2026 a 09/12/2026"; período anterior ao histórico: "Desde antes de 10/12/2026" ou "Até 15/12/2026". */
export function supervisorPeriodLabel(period: SupervisorPeriod): string {
  const start = day.format(new Date(period.startedAt));
  if (!period.endedAt) return period.backfilled ? `Desde antes de ${start}` : `Desde ${start}`;
  const end = day.format(new Date(period.endedAt));
  return period.backfilled ? `Até ${end}` : `${start} a ${end}`;
}
