import type { ClosingReportRow } from "./closing-report-model";

export type ClosingReportFilters = { situation?: string | null; brokerId?: string | null; query?: string | null };

/** Os mesmos filtros na tela e no PDF: situação ("f" fechamento, "c" convertidos), corretor e busca. */
export function filterClosingReportRows(rows: readonly ClosingReportRow[], filters: ClosingReportFilters) {
  const needle = (filters.query ?? "").trim().toLocaleLowerCase("pt-BR");
  return rows.filter((row) => {
    if (filters.situation === "f" && row.situation !== "closing") return false;
    if (filters.situation === "c" && row.situation !== "converted") return false;
    if (filters.brokerId && filters.brokerId !== "all" && row.brokerId !== filters.brokerId) return false;
    if (needle && ![row.name, row.brokerName, row.phone, row.planName].some((value) => value?.toLocaleLowerCase("pt-BR").includes(needle))) return false;
    return true;
  });
}
