import { headers } from "next/headers";
import { ComercialPage } from "@/features/comercial-lite/comercial-kit";

import litePage from "@/components/lite/page/lite-page.module.css";
import { listTrackingLinks } from "@/features/tracking-links/service";
import { requireCapability } from "@/shared/auth/authorization";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";

import { TrackingLinks1a1 } from "@/features/marketing-lite/links-1a1";

export const dynamic = "force-dynamic";

async function publicBaseUrl() {
  const env = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (env) return env.replace(/\/+$/, "");
  const list = await headers();
  const host = list.get("x-forwarded-host") ?? list.get("host") ?? "crm.ancorasaude.cloud";
  const proto = list.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

/**
 * Marketing > Links rastreáveis (26/11/2026). Diretor e a função marketing, empresa toda. Antes da migration 0245,
 * a tela mostra que ainda não está ligada, sem quebrar o resto da área.
 */
export default async function MarketingLinksPage() {
  const context = await requireCapability(await getRequiredTenantContext(), "acessar_campanhas_meta");
  const [data, baseUrl] = await Promise.all([listTrackingLinks(context.tenantId), publicBaseUrl()]);

  if (!data.ready) {
    return (
      <ComercialPage title="Links rastreáveis" summary="Ainda não ligado">
        <section className={litePage.empty}>
          <p className={litePage.emptyTitle}>Links rastreáveis ainda não ligados</p>
          <p className={litePage.emptyText}>Falta uma atualização do banco nesta empresa. Assim que ela entrar, você cria os links aqui.</p>
        </section>
      </ComercialPage>
    );
  }

  // Marketing 1:1 com o artifact (29/11/2026): a moldura, as gavetas e o resumo vêm do componente cliente.
  return <TrackingLinks1a1 initialLinks={data.links} numbers={data.numbers} baseUrl={baseUrl} />;
}
