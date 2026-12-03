"use client";

import { useRouter } from "next/navigation";

import { Button } from "@/components/arc/button/button";
import { LiteSuccess } from "@/components/lite/motion";

import { aiSalePromptCopy, type AiSalePrompt } from "@/features/conversation-intelligence/sale-detection-core";

import { stageLabel } from "./format";
import type { LeadDetailController } from "./use-lead-detail";

/** Current stage and the sale documentation flow (register, in review, approved, rejected). */
export function SaleSection({ c, mode = "broker", aiSalePrompt = null, registrationV2Enabled = false, hasActiveSale = false, justRegistered = false, conversation = false }: { c: LeadDetailController; /** Registrar venda em conversa (19/11): um botão só, sem documentos nesta fase. */ conversation?: boolean; mode?: "broker" | "management"; aiSalePrompt?: AiSalePrompt | null; registrationV2Enabled?: boolean; hasActiveSale?: boolean; /** Venda acabou de ser registrada nesta tela: confirma aqui mesmo (o toast é só apoio). */ justRegistered?: boolean }) {
  const {
    isDistributed,
    leadStatus,
    whatsappOpenedAt,
    approvedDocument,
    rejectedDocument,
    requestingSale,
    handleRequestSale,
    setShowSaleConfirm,
    stepNotice,
  } = c;

  const router = useRouter();

  if (isDistributed && mode === "broker") return null;

  // "register" só com o lead Convertido; "confirm" e "check" só antes do desfecho.
  const showSalePrompt = aiSalePrompt === "register" ? leadStatus === "converted" : aiSalePrompt !== null && leadStatus !== "converted" && leadStatus !== "lost";
  const salePromptCopy = showSalePrompt && aiSalePrompt ? aiSalePromptCopy(aiSalePrompt) : null;

  const canRegisterSale =
    !approvedDocument &&
    !rejectedDocument &&
    leadStatus !== "converted" &&
    leadStatus !== "lost" &&
    leadStatus !== "documentation_pending";
  const canStartV2Registration = !hasActiveSale && leadStatus !== "lost" && (leadStatus !== "converted" || aiSalePrompt === "register");

  return (
    <section aria-labelledby="stage-heading" className="arc-venancor flex flex-col gap-4 rounded-3xl bg-(--surface) p-5 shadow-(--shadow-resting)">
      <div>
        <h2 id="stage-heading" className="text-base font-semibold text-(--foreground)">
          Etapa atual
        </h2>
        <p className="mt-1 text-sm text-(--text-secondary)">{stageLabel(leadStatus)}</p>
        {whatsappOpenedAt ? (
          <p className="mt-1 text-sm tabular-nums text-(--success)">Contato aberto às {whatsappOpenedAt}</p>
        ) : null}
        {justRegistered && mode === "broker" ? (
          <LiteSuccess label="Venda registrada" className="mt-2 text-sm font-medium text-(--success)" />
        ) : stepNotice && mode === "broker" ? (
          // Mudar etapa (nível 1): a confirmação fica aqui, na etapa que mudou, em vez do toast.
          stepNotice.tone === "success"
            ? <LiteSuccess key={stepNotice.id} label={stepNotice.text} className="mt-2 text-sm font-medium text-(--success)" />
            : <p key={stepNotice.id} role="status" className="mt-2 text-sm font-medium text-(--warning)">{stepNotice.text}</p>
        ) : null}
      </div>

      {conversation && mode === "broker" && !isDistributed && canStartV2Registration ? (
        <div className="flex flex-col gap-3 border-t border-(--border) pt-4">
          {salePromptCopy ? <p className="text-sm font-medium text-(--success)">{salePromptCopy.title}</p> : null}
          <p className="text-sm text-(--text-secondary)">Fechou? Mande a proposta e o comprovante que a Sasá preenche a solicitação.</p>
          <Button variant="secondary" onClick={() => router.push(`/solicitacoes/nova?lead=${encodeURIComponent(c.leadId)}`)}>
            Nova Solicitação
          </Button>
        </div>
      ) : null}

      {!conversation && registrationV2Enabled && mode === "broker" && !isDistributed && canStartV2Registration ? (
        <div className="flex flex-col gap-3 border-t border-(--border) pt-4">
          {aiSalePrompt === "register" ? <p className="text-sm font-medium text-(--foreground)">Venda detectada pela IA</p> : null}
          <p className="text-sm text-(--text-secondary)">Pessoas, plano e documentos em quatro passos. Conclui com a confirmação da operadora aprovada.</p>
          <Button variant="secondary" onClick={() => setShowSaleConfirm(true)}>
            {leadStatus === "documentation_pending" ? "Continuar registro" : "Registrar venda"}
          </Button>
        </div>
      ) : null}

      {!conversation && !registrationV2Enabled && mode === "broker" && approvedDocument && leadStatus !== "converted" ? (
        <div className="flex flex-col gap-3 border-t border-(--border) pt-4">
          <p className="text-sm font-medium text-(--success)">Documentação aprovada pelo supervisor</p>
          <p className="text-sm text-(--text-secondary)">
            O documento &quot;{approvedDocument.filename}&quot; foi aprovado. Confirme a venda para finalizar.
          </p>
          <Button variant="secondary" onClick={() => setShowSaleConfirm(true)}>
            Confirmar venda
          </Button>
        </div>
      ) : null}

      {!conversation && !registrationV2Enabled && mode === "broker" && !approvedDocument && rejectedDocument && leadStatus !== "converted" ? (
        <div className="flex flex-col gap-3 border-t border-(--border) pt-4">
          <p className="text-sm font-medium text-(--warning)">Documentação rejeitada pelo supervisor</p>
          <p className="text-sm text-(--text-secondary)">
            O documento &quot;{rejectedDocument.filename}&quot; foi rejeitado. Reenvie a documentação corrigida.
          </p>
          <Button variant="secondary" onClick={handleRequestSale} disabled={requestingSale}>
            Reenviar documentação
          </Button>
        </div>
      ) : null}

      {!conversation && !registrationV2Enabled && mode === "broker" && !approvedDocument && !rejectedDocument && leadStatus === "documentation_pending" ? (
        <div className="border-t border-(--border) pt-4">
          <p className="text-sm font-medium text-(--foreground)">Documentação em análise</p>
          <p className="mt-1 text-sm text-(--text-secondary)">Aguardando aprovação do supervisor.</p>
        </div>
      ) : null}

      {!conversation && !registrationV2Enabled && mode === "broker" && salePromptCopy ? (
        <div className="flex flex-col gap-3 border-t border-(--border) pt-4">
          <p className="text-sm font-medium text-(--success)">{salePromptCopy.title}</p>
          <p className="text-sm text-(--text-secondary)">{salePromptCopy.body}</p>
          <Button variant="secondary" onClick={() => setShowSaleConfirm(true)}>
            Registrar venda
          </Button>
        </div>
      ) : null}

      {!conversation && !registrationV2Enabled && mode === "broker" && canRegisterSale ? (
        <div className="border-t border-(--border) pt-4">
          <Button variant="secondary" onClick={handleRequestSale} loading={requestingSale} disabled={requestingSale}>
            Registrar venda
          </Button>
        </div>
      ) : null}
    </section>
  );
}
