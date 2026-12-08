/**
 * Cadastro automático do que as importações já leram (08/12/2026): operadora, plano e tipo de cada proposta lida pela
 * Sasá (solicitações e caixa de e-mail) entram no catálogo da corretora, para a direção montar as regras sem cadastrar
 * um a um. Puro, para testar sem banco.
 */
import { sameCarrierName } from "../requests/rules-check";

import { normalizarNome } from "./advance-rules";

export type ImportedPlanType = "individual" | "familiar" | "pme" | "empresarial";
export type ImportedPick = { carrierName: string; planName: string | null; planType: ImportedPlanType | null };
export type KnownCarrier = { name: string; privateId: string | null; plans: readonly { name: string }[] };
export type CatalogAddition = { carrierName: string; privateId: string | null; plans: { name: string; type: ImportedPlanType }[] };

const TYPES = new Set<ImportedPlanType>(["individual", "familiar", "pme", "empresarial"]);

/** As propostas lidas, sem repetir operadora e plano. Lê só o que a extração gravou (texto), nunca inventa. */
export function importedPicks(rows: readonly unknown[]): ImportedPick[] {
  const seen = new Map<string, ImportedPick>();
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const value = row as { carrierName?: unknown; planName?: unknown; planType?: unknown };
    const carrierName = typeof value.carrierName === "string" ? value.carrierName.trim().slice(0, 120) : "";
    if (!normalizarNome(carrierName)) continue;
    const planName = typeof value.planName === "string" && normalizarNome(value.planName) ? value.planName.trim().slice(0, 160) : null;
    const planType = typeof value.planType === "string" && TYPES.has(value.planType as ImportedPlanType) ? (value.planType as ImportedPlanType) : null;
    const key = `${normalizarNome(carrierName)}|${normalizarNome(planName)}`;
    const current = seen.get(key);
    if (!current) seen.set(key, { carrierName, planName, planType });
    else if (!current.planType && planType) current.planType = planType;
  }
  return [...seen.values()];
}

/**
 * O que falta no catálogo. Operadora que já existe (mesmo escrita diferente, "BRADESCO SAUDE S.A." e "Bradesco
 * Saúde") recebe só os planos novos, com o nome já cadastrado; plano conta como existente pelo nome normalizado.
 */
export function catalogAdditions(picks: readonly ImportedPick[], known: readonly KnownCarrier[]): CatalogAddition[] {
  const additions: CatalogAddition[] = [];
  for (const pick of picks) {
    const match = known.find((carrier) => sameCarrierName(carrier.name, pick.carrierName))
      ?? additions.find((carrier) => sameCarrierName(carrier.carrierName, pick.carrierName));
    const carrierName = match ? ("carrierName" in match ? match.carrierName : match.name) : pick.carrierName;
    let addition = additions.find((carrier) => normalizarNome(carrier.carrierName) === normalizarNome(carrierName));
    const knownCarrier = known.find((carrier) => normalizarNome(carrier.name) === normalizarNome(carrierName));
    if (!addition) {
      addition = { carrierName, privateId: knownCarrier?.privateId ?? null, plans: [] };
      additions.push(addition);
    }
    if (!pick.planName) continue;
    const planKey = normalizarNome(pick.planName);
    const exists = (knownCarrier?.plans ?? []).some((plan) => normalizarNome(plan.name) === planKey) || addition.plans.some((plan) => normalizarNome(plan.name) === planKey);
    if (!exists) addition.plans.push({ name: pick.planName, type: pick.planType ?? "individual" });
  }
  // Operadora conhecida sem plano novo não precisa de nada; a nova entra mesmo sem plano (regra da operadora inteira).
  return additions.filter((addition) => addition.plans.length > 0 || !known.some((carrier) => normalizarNome(carrier.name) === normalizarNome(addition.carrierName)));
}
