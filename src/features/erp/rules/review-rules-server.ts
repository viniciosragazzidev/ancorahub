import "server-only";

import { getSystemSetting, setSystemSetting } from "@/features/system-settings/queries";

import { requireErpAccess } from "../access";
import { parseReviewRules, type ReviewRule } from "./review-rules";

/** Regras de conferência obrigatória: uma lista por empresa nas configurações, como as taxas e as regras de adiantamento. */
function rulesKey(tenantId: string) {
  return `erp_regras_conferencia:${tenantId}`;
}

/**
 * Lê as regras. Falha de leitura NÃO vira lista vazia: sem saber as regras, ninguém aprova sozinho (fail closed).
 */
export async function getReviewRules(tenantId: string): Promise<ReviewRule[]> {
  return parseReviewRules(await getSystemSetting(rulesKey(tenantId)));
}

export async function saveReviewRules(tenantId: string, rules: readonly ReviewRule[]) {
  await setSystemSetting(rulesKey(tenantId), JSON.stringify(rules));
}

/** Quantas regras ligadas, para o botão. Falha vira 0. */
export async function countActiveReviewRulesForViewer() {
  try {
    const auth = await requireErpAccess("finance", "erp_view_finance");
    return (await getReviewRules(auth.context.tenantId)).filter((rule) => rule.active).length;
  } catch {
    return 0;
  }
}
