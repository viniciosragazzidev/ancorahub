"use client";

import { useState } from "react";

import { closingPdfHref, ClosingReportView, type ClosingViewFilters } from "./closing-report-view";
import type { ClosingPeriod } from "./closing-report-model";
import type { ClosingReportData } from "./closing-report-queries";
import type { NegotiationConversationMode } from "./negotiations-dashboard";
import { NegotiationsFrame } from "./negotiations-frame";
import litePage from "@/components/lite/page/lite-page.module.css";

/** Aba "Fechamento e convertidos": os filtros da tela vão junto para o PDF. */
export function ClosingReportPage({ data, period, conversationMode }: { data: ClosingReportData; period: { period: ClosingPeriod; fromDay: string; toDay: string; label: string }; conversationMode: NegotiationConversationMode }) {
  const [filters, setFilters] = useState<ClosingViewFilters>({ situation: "all", brokerId: "all", query: "" });
  const pdfHref = data.scope.scopeMessage ? null : closingPdfHref({ period: period.period, fromDay: period.fromDay, toDay: period.toDay, branchId: data.scope.branchId, filters });
  return (
    <NegotiationsFrame activeTab="closing" generatedAt={new Date(data.generatedAt)} role={data.scope.role} branches={data.scope.branches} branchId={data.scope.branchId} pdfHref={pdfHref}>
      {data.scope.scopeMessage ? (
        <section className={litePage.empty} role="status">
          <h2 className={litePage.emptyTitle}>Escopo indisponível</h2>
          <p className={litePage.emptyText}>{data.scope.scopeMessage}</p>
        </section>
      ) : (
        <ClosingReportView data={data} period={period} filters={filters} onFiltersChange={setFilters} conversationMode={conversationMode} />
      )}
    </NegotiationsFrame>
  );
}
