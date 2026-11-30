/**
 * Prévia da área "Requalificação dos frios" (aba Qualidade do Painel) com dados de exemplo, montada pela mesma conta
 * pura da tela real (summarizeRequalification). Só desenvolvimento.
 */
import { summarizeRequalification, type LiveColdRow, type PeriodColdLeadRow } from "@/features/dashboard/requalification/requalification-summary";

const HOUR = 3_600_000;

export function requalificationFixture(now: Date) {
  const ago = (hours: number) => new Date(now.getTime() - hours * HOUR);
  const rows: PeriodColdLeadRow[] = [];
  const add = (queueId: string, count: number, over: Partial<PeriodColdLeadRow>) => {
    for (let index = 0; index < count; index += 1) {
      rows.push({ queueId, coldNow: true, coldSince: ago(1 + index), attempts: 0, responded: false, recovered: null, ...over });
    }
  };
  add("pf", 4, { attempts: 1, coldNow: false, responded: true, recovered: "warm" });
  add("pf", 1, { attempts: 1, coldNow: false, responded: true, recovered: "hot" });
  add("pf", 6, { attempts: 1 });
  add("pf", 4, { attempts: 0, coldSince: ago(2) });
  add("pf", 3, { attempts: 0, coldSince: ago(30) });
  add("pme", 2, { attempts: 1, coldNow: false, responded: true, recovered: "warm" });
  add("pme", 3, { attempts: 2 });
  add("pme", 2, { attempts: 0, coldSince: ago(28) });
  add("wa", 1, { attempts: 1, coldNow: false, responded: true, recovered: "hot" });
  add("wa", 2, { attempts: 1, coldNow: true, responded: true });
  add("wa", 3, { attempts: 0, coldSince: ago(26) });
  const live: LiveColdRow[] = [
    { queueId: "pf", coldSince: ago(2.6), attempts: 0 },
    { queueId: "pf", coldSince: ago(2.2), attempts: 0 },
    { queueId: "pf", coldSince: ago(1.5), attempts: 0 },
    { queueId: "pme", coldSince: ago(0.5), attempts: 0 },
  ];
  return summarizeRequalification({
    rows,
    live: { rows: live, automaticEnabled: true, turboCovers: false },
    now,
    queueNames: new Map([["pf", "FILA PF - RENAN"], ["pme", "FILA PME - RENAN"], ["wa", "Whatsapp Renan"]]),
  });
}
