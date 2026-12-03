import "@/components/arc/venancor-scope.css";

import { notFound } from "next/navigation";

import { PaymentsBoard } from "@/features/erp/requests/ui/payments-board";
import { ReviewQueue } from "@/features/erp/requests/ui/review-queue";

import { FINANCE_AUTHORIZERS, FINANCE_DETAIL, FINANCE_ITEMS } from "./fixture";

/**
 * Dev-only: filas do Financeiro com dados de exemplo (sem banco).
 * /dev/financeiro-filas-preview?tela=solicitacoes|pagamentos&id=r1&visao=dia|mes&vazio=1
 */
export default async function FinanceQueuesPreview({ searchParams }: { searchParams: Promise<{ tela?: string; id?: string; visao?: string; vazio?: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const raw = await searchParams;
  const items = raw.vazio ? [] : FINANCE_ITEMS;
  return (
    <div className="arc-venancor" style={{ minHeight: "100vh", background: "var(--background)" }}>
      {raw.tela === "pagamentos"
        ? <PaymentsBoard items={items.filter((item) => item.status === "approved" || item.status === "paid")} month="2026-12" view={raw.visao === "mes" ? "mes" : "dia"} error={null} />
        : <ReviewQueue scope="finance" items={items.filter((item) => item.status !== "approved" && item.status !== "paid")} detail={raw.id === "r1" ? FINANCE_DETAIL : null} authorizers={FINANCE_AUTHORIZERS} error={null} />}
    </div>
  );
}
