import "server-only";

import { redirect } from "next/navigation";

import { authorizerRolesOf, isFinance, isSupervisor } from "../access";
import type { RequestKind } from "../contracts";
import { MISSING_TABLE_MESSAGE } from "../errors";
import { authorizerOptions, getRequestDetail, isMissingTable, listRequests, RequestError, type RequestDetail, type RequestListItem } from "../service";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { emailInboxFor } from "../email-import/run";
import { EmailInbox, type EmailInboxBroker, type EmailInboxItem } from "./email-inbox";
import { gmailConnectionViewFor } from "../email-import/gmail-connection";
import type { GmailConnectionView } from "../email-import/gmail-connection-core";
import { GmailConnectionCard } from "./gmail-connection-card";
import { ReviewQueue, type AuthorizerOption, type QueueScope } from "./review-queue";

const ALLOWED: Record<QueueScope, (viewer: Parameters<typeof isFinance>[0]) => boolean> = {
  supervisor: isSupervisor,
  finance: isFinance,
  manager: (viewer) => authorizerRolesOf(viewer).length > 0,
};

/** Filas do supervisor (telas 07 e 08), do financeiro (09 e 10) e do gerente (11). `?id=` abre o painel. */
export async function QueuePage({ scope, selectedId, kind = null, embedded = false }: { scope: QueueScope; selectedId: string | null; kind?: RequestKind | null; embedded?: boolean }) {
  const context = await getRequiredTenantContext();
  const viewer = { tenantId: context.tenantId, userId: context.userId, role: context.role, jobTitle: context.jobTitle, branchId: context.branchId, branchIds: context.branchIds };
  if (!ALLOWED[scope](viewer)) redirect("/dashboard");
  let items: RequestListItem[] = [];
  let detail: RequestDetail | null = null;
  let authorizers: AuthorizerOption[] = [];
  let error: string | null = null;
  // Adiantamento por e-mail (04/12/2026): e-mails que não acharam o corretor esperam o financeiro escolher.
  let inbox: { items: EmailInboxItem[]; brokers: EmailInboxBroker[] } = { items: [], brokers: [] };
  // Conexão da caixa com a conta Google (07/12/2026): o financeiro conecta por aqui.
  let gmail: GmailConnectionView | null = null;
  try {
    items = await listRequests(viewer, scope, { kind });
    if (scope === "finance" && kind !== "commission" && !embedded) {
      inbox = await emailInboxFor(viewer.tenantId).catch(() => inbox);
      gmail = await gmailConnectionViewFor(viewer.tenantId).catch(() => null);
    }
    if (selectedId) {
      detail = await getRequestDetail(viewer, selectedId).catch((cause) => {
        if (cause instanceof RequestError) return null;
        throw cause;
      });
      if (detail && scope === "finance") authorizers = await authorizerOptions(viewer, detail.branchId);
    }
  } catch (cause) {
    if (isMissingTable(cause)) error = MISSING_TABLE_MESSAGE;
    else {
      console.error("[erp-requests] fila", cause instanceof Error ? cause.message : cause);
      error = "A conexão com o servidor caiu. Nada foi perdido.";
    }
  }
  return (
    <div className="arc-venancor">
      <ReviewQueue scope={scope} items={items} detail={detail} authorizers={authorizers} error={error} embedded={embedded} slot={gmail ? <GmailConnectionCard view={gmail} /> : null} analyzeExtra={inbox.items.length ? <EmailInbox items={inbox.items} brokers={inbox.brokers} /> : null} analyzeExtraCount={inbox.items.length} />
    </div>
  );
}
