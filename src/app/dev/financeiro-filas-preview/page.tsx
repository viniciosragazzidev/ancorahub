import "@/components/arc/venancor-scope.css";

import { notFound } from "next/navigation";

import type { RequestDetail, RequestListItem } from "@/features/erp/requests/service";
import { PaymentsBoard } from "@/features/erp/requests/ui/payments-board";
import { ReviewQueue } from "@/features/erp/requests/ui/review-queue";

/**
 * Dev-only: filas do Financeiro com dados de exemplo (sem banco).
 * /dev/financeiro-filas-preview?tela=solicitacoes|pagamentos&id=r1&visao=dia|mes&vazio=1
 */
type Row = [id: string, kind: RequestListItem["kind"], status: RequestListItem["status"], broker: string, client: string, plan: string, cents: number, submittedAt: string, due: string | null, erp: NonNullable<RequestListItem["erp"]>["stage"] | null];

const ROWS: Row[] = [
  ["r1", "advance", "finance_review", "Viviani Silva de Oliveira", "Silgo Transportes Ltda.", "Amil · S380 QC", 420000, "2026-12-01T18:22:00.000Z", null, null],
  ["r2", "commission", "finance_review", "Edinaldo Luiz da Silva", "Marcos Paulo Ferreira", "Bradesco · Nacional Flex", 315000, "2026-12-02T10:40:00.000Z", null, null],
  ["r3", "advance", "finance_review", "Cristiane Marques Rodrigues", "Família Andrade", "SulAmérica · Direto", 198000, "2026-12-03T09:05:00.000Z", null, null],
  ["r4", "commission", "manager_review", "Rafael Souza Lima", "Clínica Bem Viver", "Unimed · Rio Empresarial", 510000, "2026-12-03T11:12:00.000Z", null, null],
  ["r5", "advance", "approved", "Amanda Ribeiro Brandão", "Lúcia Helena Costa", "Amil · S450", 211000, "2026-11-25T10:00:00.000Z", "2026-12-01", "aprovado"],
  ["r6", "commission", "approved", "Diego Moraes", "Padaria Pão Nobre", "Porto · Bronze", 150000, "2026-11-26T10:00:00.000Z", "2026-12-03", "conferencia"],
  ["r7", "advance", "approved", "Fernanda Castro", "Escola Pequeno Príncipe", "Amil · S380", 330000, "2026-11-28T10:00:00.000Z", "2026-12-03", "repasse"],
  ["r8", "commission", "approved", "Igor Mendes", "Renato Alves", "Hapvida · Mix", 95000, "2026-11-29T10:00:00.000Z", "2026-12-05", "aprovado"],
  ["r9", "advance", "paid", "Juliana Prado", "Transportadora Rápida", "Bradesco · Top", 640000, "2026-11-20T10:00:00.000Z", "2026-11-28", "quitado"],
];

const ITEMS: RequestListItem[] = ROWS.map(([id, kind, status, brokerName, clientName, carrierPlan, amountCents, submittedAt, paymentDueDate, erp]) => ({
  id, kind, status, clientName, clientDetail: "", brokerId: `b-${id}`, brokerName, brokerCode: `C-${id.slice(1).padStart(3, "0")}`, supervisorName: "Ana Supervisora", carrierPlan, amountCents, submittedAt,
  paymentDueDate, paidAt: status === "paid" ? "2026-11-28T15:00:00.000Z" : null, authorizerRole: status === "manager_review" ? "commercial_manager" : null,
  returnedCategory: null, returnedReason: null, returnedStage: null, approvedBy: "Ana Supervisora", erp: erp ? { entryId: `e-${id}`, stage: erp } : null,
  lastDecisionBy: "Ana Supervisora", lastDecisionAt: "2026-12-02T12:00:00.000Z", lastReason: status === "manager_review" ? "Valor acima da regra de adiantamento." : null,
}));

const DETAIL: RequestDetail = {
  id: "r1", kind: "advance", status: "finance_review", extractedOnly: false, clientName: "Silgo Transportes Ltda.", leadId: "lead-1", leadName: "Silgo Transportes", leadLink: null,
  brokerId: "b-r1", branchId: "u1", brokerName: "Viviani Silva de Oliveira", brokerCode: "C-001", brokerBond: "interno", supervisorName: "Ana Supervisora", amountCents: 420000,
  paymentDueDate: null, submittedAt: "2026-12-01T18:22:00.000Z", proposalName: "proposta-silgo.pdf", proofName: "comprovante-silgo.pdf", returnedCategory: null, returnedReason: null,
  returnedStage: null, authorizerRole: null, saleId: null, saleError: null, version: 2, canDecide: true, erpEntry: null,
  rules: { verdict: "pode", title: "Dentro da regra de adiantamento", lines: [{ tone: "ok", text: "Amil PME paga até 100% da primeira mensalidade." }] },
  data: {
    holderName: "Carlos Silgo", companyName: "Silgo Transportes Ltda.", planType: "pme", carrierName: "Amil", planName: "S380 QC", monthlyValue: 4200, coverageStartDate: "2026-12-10",
    paidValue: 4200, paidAt: "2026-12-01", paymentMethod: "Boleto", people: [{ name: "Carlos Silgo", age: 44, birthDate: null, holder: true }, { name: "Marta Silgo", age: 41, birthDate: null, holder: false }],
    phones: ["21999990000"], emails: [], cpfs: [], cnpj: "12345678000190", documentKind: "proposta", proposalNumber: "883120",
  },
  events: [
    { action: "submitted", stage: "broker", actorName: "Viviani Silva de Oliveira", at: "2026-12-01T18:22:00.000Z", category: null, reason: null, paymentDueDate: null },
    { action: "approved", stage: "supervisor", actorName: "Ana Supervisora", at: "2026-12-02T12:00:00.000Z", category: null, reason: null, paymentDueDate: null },
  ],
};

export default async function FinanceQueuesPreview({ searchParams }: { searchParams: Promise<{ tela?: string; id?: string; visao?: string; vazio?: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const raw = await searchParams;
  const items = raw.vazio ? [] : ITEMS;
  return (
    <div className="arc-venancor" style={{ minHeight: "100vh", background: "var(--background)" }}>
      {raw.tela === "pagamentos"
        ? <PaymentsBoard items={items.filter((item) => item.status === "approved" || item.status === "paid")} month="2026-12" view={raw.visao === "mes" ? "mes" : "dia"} error={null} />
        : <ReviewQueue scope="finance" items={items.filter((item) => item.status !== "approved" && item.status !== "paid")} detail={raw.id === "r1" ? DETAIL : null} authorizers={[{ role: "commercial_manager", name: "Paulo Gestor", label: "Gerente comercial" }, { role: "admin_manager", name: "Keila", label: "Adm" }]} error={null} />}
    </div>
  );
}
