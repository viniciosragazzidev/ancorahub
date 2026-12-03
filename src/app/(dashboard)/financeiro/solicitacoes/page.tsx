import { QueuePage } from "@/features/erp/requests/ui/queue-page";

/** Solicitações para o financeiro analisar (telas 09 e 10). */
export default async function FinanceRequestsPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { id } = await searchParams;
  return <QueuePage scope="finance" selectedId={id ?? null} />;
}
