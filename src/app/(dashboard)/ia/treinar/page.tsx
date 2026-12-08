import { redirect } from "next/navigation";

import { canReviewAi } from "@/features/conversation-intelligence/training-core";
import { loadReviewScreen } from "@/features/conversation-intelligence/training-screen";
import { TreinarEmpty, TreinarHeader, TreinarWorkspace } from "@/features/conversation-intelligence/components/treinar-workspace";
import t from "@/features/conversation-intelligence/components/treinar.module.css";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";

export const dynamic = "force-dynamic";

/**
 * Treinar a IA (07/12/2026), 1:1 com o artifact "IA · Treinar a IA": diretor e gestor dizem se a IA acertou nas
 * mudanças de etapa. Diretor vê a empresa; gestor, os leads das unidades dele.
 */
export default async function TreinarIaPage() {
  const context = await getRequiredTenantContext();
  if (!canReviewAi(context.role, context.jobTitle)) redirect("/access-denied");
  const data = await loadReviewScreen(context);
  if (!data.available) {
    return (
      <div className={t.page}>
        <TreinarHeader />
        <div className={t.card}>
          <TreinarEmpty icon="alert" title="A fila ainda não está ligada" text="Falta rodar a migração 0259 neste servidor. A IA continua lendo as conversas normalmente." />
        </div>
      </div>
    );
  }
  return <TreinarWorkspace data={data} />;
}
