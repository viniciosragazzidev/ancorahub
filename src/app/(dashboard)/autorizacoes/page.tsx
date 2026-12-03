import { QueuePage } from "@/features/erp/requests/ui/queue-page";

/** Autorizações pedidas pelo financeiro (tela 11). */
export default async function AuthorizationsPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { id } = await searchParams;
  return <QueuePage scope="manager" selectedId={id ?? null} />;
}
