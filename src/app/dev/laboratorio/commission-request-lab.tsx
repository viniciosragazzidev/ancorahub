"use client";

/**
 * Nova Solicitação de comissão ou adiantamento (03/12/2026) no laboratório: as telas reais do corretor (etapas 1 e 2,
 * leitura, revisão e situação), com a leitura dos PDFs e o envio simulados. "Falha" faz a Sasá não conseguir ler.
 */
import { useMemo, useState } from "react";

import { DevLabProvider, type DevLab } from "@/lib/dev-lab";
import { emptyRequestData, type RequestData, type RequestKind } from "@/features/erp/requests/contracts";
import type { RequestDetail } from "@/features/erp/requests/service";
import { BrokerRequestDetail } from "@/features/erp/requests/ui/broker-request-detail";
import { NewRequestFlow } from "@/features/erp/requests/ui/new-request-flow";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const LEADS = [
  { id: "lab-mf", name: "Maria Fernanda de Albuquerque Santos", detail: "Proposta enviada · (21) 99876-1234" },
  { id: "lab-jr", name: "Jorge Ricardo Pimentel", detail: "Em negociação · (21) 98111-4402" },
  { id: "lab-cl", name: "Clínica Lumière Odontologia Ltda", detail: "Cotação enviada · PME" },
];

const READING: RequestData = {
  ...emptyRequestData(),
  holderName: "Maria Fernanda de Albuquerque Santos",
  planType: "familiar",
  carrierName: "Amil",
  planName: "Amil S450 QC Nacional",
  monthlyValue: 2384.7,
  coverageStartDate: "2026-12-10",
  paidValue: 2384.7,
  paidAt: "2026-12-01",
  paymentMethod: "Pix",
  people: [
    { name: "Maria Fernanda de A. Santos", age: 44, birthDate: null, holder: true },
    { name: "Paulo Henrique Santos", age: 46, birthDate: null, holder: false },
    { name: "Laura Santos", age: 12, birthDate: null, holder: false },
  ],
  phones: ["21998761234"],
};

function labDetail(kind: RequestKind, leadId: string | null, readable: boolean, status: RequestDetail["status"]): RequestDetail {
  return {
    id: "lab-solicitacao",
    kind,
    status,
    data: readable ? READING : null,
    extractedOnly: status === "draft",
    clientName: readable ? READING.holderName : "",
    leadId,
    leadName: LEADS.find((lead) => lead.id === leadId)?.name ?? (readable ? READING.holderName : null),
    leadLink: leadId ? "broker_marked" : "ai_matched",
    brokerId: "lab-corretor",
    branchId: null,
    brokerName: "Edinaldo Luiz Ferreira",
    brokerCode: "1042",
    brokerBond: "Interno",
    supervisorName: "Renan Costa",
    amountCents: 238470,
    paymentDueDate: null,
    submittedAt: status === "draft" ? null : new Date().toISOString(),
    proposalName: "proposta-maria-fernanda-amil-s450.pdf",
    proofName: "comprovante-pix-0112.pdf",
    returnedCategory: null,
    returnedReason: null,
    returnedStage: null,
    authorizerRole: null,
    saleId: null,
    saleError: null,
    salePending: null,
    companyNet: null,
    erpReview: null,
    erpReviewRule: null,
    emailOrigin: null,
    version: 1,
    canDecide: false,
    rules: null,
    erpEntry: null,
    events: status === "draft" ? [] : [{ action: "submitted", stage: "broker", actorName: "Edinaldo Luiz Ferreira", at: new Date().toISOString(), category: null, reason: null, paymentDueDate: null }],
  };
}

export function CommissionRequestLab({ delay, failing }: { delay: number; failing: boolean }) {
  const [screen, setScreen] = useState<{ step: "new" } | { step: "review"; readError: string | null; kind: RequestKind; leadId: string | null } | { step: "sent"; kind: RequestKind; leadId: string | null }>({ step: "new" });
  const lab = useMemo<DevLab>(() => ({
    commissionRequest: {
      read: async (form) => {
        await wait(delay + 1500);
        const kind = form.get("kind") === "commission" ? "commission" : "advance";
        const leadId = typeof form.get("leadId") === "string" ? (form.get("leadId") as string) : null;
        setScreen({ step: "review", readError: failing ? "Não consegui ler a proposta." : null, kind, leadId });
        return { ok: true, id: "lab-solicitacao", readError: failing ? "Não consegui ler a proposta." : null };
      },
      opened: () => undefined,
      submit: async (input) => {
        await wait(delay);
        setScreen({ step: "sent", kind: input.kind === "commission" ? "commission" : "advance", leadId: screen.step === "review" ? screen.leadId : null });
        return { ok: true };
      },
      sent: () => undefined,
    },
  }), [delay, failing, screen]);

  return (
    <DevLabProvider value={lab}>
      <div className="arc-venancor">
        {screen.step === "new" ? <NewRequestFlow leads={LEADS} initialLeadId={null} /> : null}
        {screen.step === "review" ? <BrokerRequestDetail detail={labDetail(screen.kind, screen.leadId, !screen.readError, "draft")} readFailed={Boolean(screen.readError)} /> : null}
        {screen.step === "sent" ? <BrokerRequestDetail detail={labDetail(screen.kind, screen.leadId, true, "supervisor_review")} readFailed={false} /> : null}
      </div>
    </DevLabProvider>
  );
}
