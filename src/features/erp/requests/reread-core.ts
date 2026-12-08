/**
 * Releitura das propostas antigas (08/12/2026): a leitura nova só completa o que está vazio. O que alguém já
 * conferiu ou corrigiu (o corretor no envio, o financeiro na revisão) nunca é trocado. Puro, para testar.
 */
import type { RequestData } from "./contracts";

/** Versão da leitura: sobe quando a regra de leitura muda e as propostas antigas devem ser lidas de novo. */
// 3 (08/12/2026): campos preenchidos de formulário PDF.
export const READ_VERSION = 3;

const TEXT_FIELDS = ["companyName", "carrierName", "planName", "paymentMethod", "proposalNumber"] as const;
const VALUE_FIELDS = ["planType", "monthlyValue", "coverageStartDate", "paidValue", "paidAt", "documentKind", "cnpj"] as const;

export function fillMissing(current: RequestData, fresh: RequestData): { data: RequestData; filled: string[] } {
  const data: RequestData = { ...current };
  const filled: string[] = [];
  if (!data.holderName.trim() && fresh.holderName.trim()) { data.holderName = fresh.holderName; filled.push("holderName"); }
  for (const key of TEXT_FIELDS) {
    if (!(data[key] ?? "").trim() && (fresh[key] ?? "").trim()) { Object.assign(data, { [key]: fresh[key] }); filled.push(key); }
  }
  for (const key of VALUE_FIELDS) {
    if (data[key] == null && fresh[key] != null) { Object.assign(data, { [key]: fresh[key] }); filled.push(key); }
  }
  for (const key of ["people", "phones", "emails", "cpfs"] as const) {
    if (data[key].length === 0 && fresh[key].length > 0) { Object.assign(data, { [key]: fresh[key] }); filled.push(key); }
  }
  return { data, filled };
}
