import { redirect } from "next/navigation";

import { canAnswerDirectionQuestions, canTeachDirectionAnswers } from "@/features/ai-qualification/direction-questions-core";
import { listDirectionQuestions } from "@/features/ai-qualification/direction-questions-service";
import { ComercialPage } from "@/features/comercial-lite/comercial-kit";
import cm from "@/features/comercial-lite/comercial-1a1.module.css";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";

import { DirectionQuestionsWorkspace } from "./_components/direction-questions-workspace";

export const dynamic = "force-dynamic";

/**
 * Perguntas para a direção (26/11/2026; 1:1 com o artifact "Crescimento: IA acompanhar" desde 29/11/2026): o que a IA
 * de qualificação não soube responder ao lead. Só quem responde abre (diretor: empresa; gestor: só os leads da unidade,
 * mesmo escopo dos relatórios).
 */
export default async function DirectionQuestionsPage() {
  const context = await getRequiredTenantContext();
  if (!canAnswerDirectionQuestions(context.role, context.jobTitle)) redirect("/access-denied");
  const list = await listDirectionQuestions(context);
  const open = list.ready ? list.rows.filter((row) => row.status === "open").length : 0;
  return (
    <ComercialPage
      title="Perguntas para a direção"
      summary={!list.ready ? "Aguardando atualização do banco" : open ? `${open.toLocaleString("pt-BR")} ${open === 1 ? "pergunta aberta" : "perguntas abertas"}` : "Nenhuma pergunta aberta"}
    >
      {list.ready ? (
        <DirectionQuestionsWorkspace initialRows={list.rows} canTeach={canTeachDirectionAnswers(context.role)} />
      ) : (
        <section className={cm.card}>
          <div className={cm.empty}>
            <p className={cm.emptyTitle}>Falta atualizar o banco</p>
            <p className={cm.emptyText}>Falta aplicar a migration 0246 no banco. Até lá, a IA responde como antes e nenhuma pergunta é registrada.</p>
          </div>
        </section>
      )}
    </ComercialPage>
  );
}
