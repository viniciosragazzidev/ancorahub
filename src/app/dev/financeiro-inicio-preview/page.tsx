import "@/components/arc/venancor-scope.css";

import { notFound } from "next/navigation";

import type { FinanceHome, HomeItem } from "@/features/erp/requests/home";
import { FinanceHomeView } from "@/features/erp/requests/ui/role-home";

/** Dev-only: início do Financeiro com dados de exemplo (sem banco). /dev/financeiro-inicio-preview?estado=cheio|vazio|primeiro|erp */
const item = (id: string, kind: HomeItem["kind"], brokerName: string, clientName: string, carrierPlan: string, amountCents: number, submittedAt: string, paymentDueDate: string | null = null): HomeItem => ({
  id, kind, brokerName, brokerCode: "C-0" + id, clientName, carrierPlan, amountCents, submittedAt, paymentDueDate, reason: null, askedBy: null, askedAt: null,
});

const FULL: FinanceHome = {
  toApprove: {
    count: 7, cents: 1843000, advances: 4, commissions: 3, oldestAt: "2026-12-01T18:22:00.000Z",
    items: [
      item("41", "advance", "Viviani Silva de Oliveira", "Silgo Transportes Ltda.", "Amil · S380 QC", 420000, "2026-12-01T18:22:00.000Z"),
      item("42", "commission", "Edinaldo Luiz da Silva", "Marcos Paulo Ferreira", "Bradesco · Nacional Flex", 315000, "2026-12-02T10:40:00.000Z"),
      item("43", "advance", "Cristiane Marques Rodrigues", "Família Andrade", "SulAmérica · Direto", 198000, "2026-12-03T09:05:00.000Z"),
      item("44", "commission", "Rafael Souza Lima", "Clínica Bem Viver", "Unimed · Rio Empresarial", 510000, "2026-12-03T11:12:00.000Z"),
    ],
  },
  late: {
    count: 2, cents: 361000,
    items: [
      item("51", "advance", "Amanda Ribeiro Brandão", "Lúcia Helena Costa", "Amil · S450", 211000, "2026-11-25T10:00:00.000Z", "2026-12-01"),
      item("52", "commission", "Diego Moraes", "Padaria Pão Nobre", "Porto · Bronze", 150000, "2026-11-26T10:00:00.000Z", "2026-12-02"),
    ],
  },
  today: { count: 3, cents: 742000 },
  nextWeek: { count: 9, cents: 2310500 },
  erpReview: { count: 4, cents: 1288000 },
  paidThisMonth: { count: 12, cents: 4520000 },
};

const EMPTY: FinanceHome = {
  toApprove: { count: 0, cents: 0, advances: 0, commissions: 0, oldestAt: null, items: [] },
  late: { count: 0, cents: 0, items: [] },
  today: { count: 0, cents: 0 },
  nextWeek: { count: 0, cents: 0 },
  erpReview: { count: 0, cents: 0 },
  paidThisMonth: { count: 0, cents: 0 },
};

export default async function FinanceHomePreview({ searchParams }: { searchParams: Promise<{ estado?: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const { estado = "cheio" } = await searchParams;
  const home = estado === "vazio" || estado === "primeiro" ? EMPTY : FULL;
  return (
    <div className="arc-venancor" style={{ minHeight: "100vh", background: "var(--background)" }}>
      <FinanceHomeView firstName="Keila" date="2026-12-03" home={home} erpFailed={estado === "erp"} firstTime={estado === "primeiro"} />
    </div>
  );
}
