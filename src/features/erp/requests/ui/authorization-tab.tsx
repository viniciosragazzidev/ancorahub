import "server-only";
/**
 * Aba "Autorização" (04/12/2026, pedido do diretor): o pedido de autorização de comissão fica em Comissões, o de
 * adiantamento em Adiantamentos, com o número no item do menu. Sem rota "Autorizações" à parte para o diretor.
 * Só aparece para quem autoriza (diretor, Gerente Financeiro, gerente comercial, Adm).
 */
import { LiteRouteTabs } from "@/components/lite/page/route-tabs";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";

import { authorizerRolesOf } from "../access";
import type { RequestKind } from "../contracts";
import { pendingAuthorizations } from "../service";

export const AUTHORIZATION_TAB = "autorizacao";

/** Se quem vê autoriza, e quantos pedidos deste tipo esperam por ele. */
export async function authorizationTabState(kind: RequestKind): Promise<{ show: boolean; count: number }> {
  const context = await getRequiredTenantContext();
  const viewer = { tenantId: context.tenantId, userId: context.userId, role: context.role, jobTitle: context.jobTitle, branchId: context.branchId, branchIds: context.branchIds };
  if (!authorizerRolesOf(viewer).length) return { show: false, count: 0 };
  const pending = await pendingAuthorizations(viewer).catch(() => ({ commission: 0, advance: 0 }));
  return { show: true, count: kind === "commission" ? pending.commission : pending.advance };
}

export function AuthorizationTabs({ base, mainLabel, active, count }: { base: string; mainLabel: string; active: "main" | typeof AUTHORIZATION_TAB; count: number }) {
  return (
    <LiteRouteTabs
      label={`Seções de ${mainLabel}`}
      active={active}
      tabs={[
        { id: "main", label: mainLabel, href: base },
        { id: AUTHORIZATION_TAB, label: count ? `Autorização · ${count}` : "Autorização", href: `${base}?secao=${AUTHORIZATION_TAB}` },
      ]}
    />
  );
}
