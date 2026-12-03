import Link from "next/link";
import { Button } from "@/components/ui/button";
import { getFinancialEntry } from "@/features/erp/finance";
import { requestViewer } from "@/features/erp/requests/errors";
import { requestHrefForEntry } from "@/features/erp/requests/service";
import { FinancialEntryDetail } from "@/features/erp/components/ledger-entry-detail";
import { ErpPage } from "@/features/erp/ui/erp-page";

export default async function FinancialEntryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const detail = await getFinancialEntry(id);
  // Veio de uma solicitação de comissão ou adiantamento: o ERP leva de volta a ela (CRM e ERP ligados).
  const requestHref = await requestHrefForEntry(await requestViewer(), detail.entry.requestId).catch(() => null);
  return <ErpPage pathname={`/financeiro/lancamentos/${id}`} breadcrumb="Financeiro" title={detail.entry.description}
    actions={<>
      {requestHref ? <Button variant="outline" render={<Link href={requestHref} />}>Abrir solicitação</Button> : null}
      <Button variant="outline" render={<Link href="/financeiro" />}>Voltar ao financeiro</Button>
    </>}>
    <FinancialEntryDetail detail={detail} />
  </ErpPage>;
}
