import "server-only";

import { getSystemSetting, setSystemSetting } from "@/features/system-settings/queries";

import { requireErpAccess } from "../access";
import { parseCompanyFees, type CompanyFee } from "./company-fees";

/** Taxas e impostos da empresa: uma lista por empresa nas configurações, como as regras de adiantamento. */
function feesKey(tenantId: string) {
  return `erp_taxas_empresa:${tenantId}`;
}

export async function getCompanyFees(tenantId: string): Promise<CompanyFee[]> {
  return parseCompanyFees(await getSystemSetting(feesKey(tenantId)).catch(() => null));
}

export async function saveCompanyFees(tenantId: string, fees: readonly CompanyFee[]) {
  await setSystemSetting(feesKey(tenantId), JSON.stringify(fees));
}

/** Quantas taxas ligadas, para o botão (quem vê o Financeiro). Falha vira 0. */
export async function countActiveCompanyFeesForViewer() {
  try {
    const auth = await requireErpAccess("finance", "erp_view_finance");
    return (await getCompanyFees(auth.context.tenantId)).filter((fee) => fee.active).length;
  } catch {
    return 0;
  }
}
