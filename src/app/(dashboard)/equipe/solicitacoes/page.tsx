import { QueuePage } from "@/features/erp/requests/ui/queue-page";

/** Solicitações da equipe (telas 07 e 08). */
export default async function SupervisorRequestsPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { id } = await searchParams;
  return <QueuePage scope="supervisor" selectedId={id ?? null} />;
}
