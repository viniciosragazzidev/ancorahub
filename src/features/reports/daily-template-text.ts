import { buildWaitedLine, type WaitedBrokerLine } from "@/features/customer-waiting/waiting-report-rules";

import { buildPlantaoReportText, type PlantaoReportMetrics } from "./plantao-report-core";

/** Variável do template da Meta: no máximo 512 caracteres (09/11: passou e todas as tentativas quebraram). */
export const TEMPLATE_VARIABLE_MAX = 512;

/**
 * O texto do plantão cabendo no template das 19h: com a linha "Clientes que esperaram mais de 2 h" inteira; se não
 * couber, com os corretores que cabem e "+N"; no limite, sem a linha. Puro.
 */
export function fitDailyTemplateText(
  plantao: { metrics: PlantaoReportMetrics; text: string; waited: { thresholdMinutes: number; lines: WaitedBrokerLine[] } | null },
  now: Date,
) {
  if (plantao.text.length <= TEMPLATE_VARIABLE_MAX || !plantao.waited) return plantao.text;
  const base = buildPlantaoReportText(plantao.metrics, now);
  const room = TEMPLATE_VARIABLE_MAX - base.length - 2;
  if (room <= 0) return base;
  const compact = buildWaitedLine(plantao.waited.lines, plantao.waited.thresholdMinutes, room);
  return compact.length <= room ? buildPlantaoReportText(plantao.metrics, now, compact) : base;
}
