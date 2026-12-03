import "server-only";

import { and, eq, inArray, ne, or } from "drizzle-orm";

import { publishNotification } from "@/features/notifications/send-push-helper";
import { getDatabase, schema } from "@/shared/db";

import { ADMIN_MANAGER_JOB_TITLE, FINANCE_MANAGER_JOB_TITLE } from "./access";
import { KIND_LABEL, returnCategoryLabel, type RequestKind, type RequestStatus } from "./contracts";
import { formatDayMonth } from "./format";

export type RequestEvent = "submitted" | "resubmitted" | "supervisor_approved" | "approved" | "authorization_requested" | "returned" | "paid" | "rescheduled";

type NotifyInput = {
  event: RequestEvent;
  tenantId: string;
  requestId: string;
  status: RequestStatus;
  kind: RequestKind;
  clientName: string;
  brokerId: string;
  supervisorId: string | null;
  branchId: string | null;
  leadId: string | null;
  paymentDueDate?: string | null;
  authorizerRole?: string | null;
  category?: string | null;
  reason?: string | null;
};

type Message = { to: string[]; title: string; message: string; url: string };

/** Quem recebe e o que diz cada evento. Função pura, testada. Só no app (sem WhatsApp). */
export function buildMessages(input: NotifyInput, people: { finance: string[]; financeManagers: string[]; commercialManagers: string[]; adminManagers: string[] }): Message[] {
  const kind = KIND_LABEL[input.kind].toLowerCase();
  const who = input.clientName || "cliente sem nome";
  const due = input.paymentDueDate ? formatDayMonth(input.paymentDueDate) : null;
  const brokerUrl = `/solicitacoes/${input.requestId}`;
  const supervisorUrl = `/equipe/solicitacoes?id=${input.requestId}`;
  const financeUrl = `/financeiro/solicitacoes?id=${input.requestId}`;
  const managerUrl = `/autorizacoes?id=${input.requestId}`;
  switch (input.event) {
    case "submitted":
    case "resubmitted": {
      const verb = input.event === "submitted" ? "Nova solicitação" : "Solicitação reenviada";
      if (input.status === "supervisor_review" && input.supervisorId) return [{ to: [input.supervisorId], title: verb, message: `Pedido de ${kind} de ${who}.`, url: supervisorUrl }];
      return [{ to: people.finance, title: verb, message: `Pedido de ${kind} de ${who}.`, url: financeUrl }];
    }
    case "supervisor_approved":
      return [{ to: people.finance, title: "Solicitação para analisar", message: `O supervisor aprovou o ${kind} de ${who}.`, url: financeUrl }];
    case "authorization_requested": {
      const to = input.authorizerRole === "admin_manager" ? people.adminManagers : input.authorizerRole === "finance_manager" ? people.financeManagers : people.commercialManagers;
      return [{ to, title: "Autorização pedida", message: `O financeiro pede sua autorização no ${kind} de ${who}.`, url: managerUrl }];
    }
    case "approved": {
      const message = `${KIND_LABEL[input.kind]} de ${who} aprovado. Pagamento previsto para ${due ?? "a data combinada"}.`;
      return [
        { to: [input.brokerId], title: "Solicitação aprovada", message, url: brokerUrl },
        ...(input.supervisorId ? [{ to: [input.supervisorId], title: "Solicitação aprovada", message, url: supervisorUrl }] : []),
      ];
    }
    case "returned":
      return [{ to: [input.brokerId], title: "Solicitação devolvida", message: `${returnCategoryLabel(input.category)}: ${input.reason ?? ""}`.trim().slice(0, 240), url: brokerUrl }];
    case "paid":
      return [{ to: [input.brokerId], title: "Pagamento feito", message: `O ${kind} de ${who} foi pago.`, url: brokerUrl }];
    case "rescheduled": {
      const message = `O pagamento do ${kind} de ${who} mudou para ${due ?? "outra data"}.`;
      return [
        { to: [input.brokerId], title: "Pagamento remarcado", message, url: brokerUrl },
        ...(input.supervisorId ? [{ to: [input.supervisorId], title: "Pagamento remarcado", message, url: supervisorUrl }] : []),
      ];
    }
  }
}

export async function loadPeople(tenantId: string, branchId: string | null) {
  const rows = await getDatabase()
    .select({ userId: schema.tenantMemberships.userId, role: schema.tenantMemberships.role, jobTitle: schema.tenantMemberships.jobTitle, branchId: schema.tenantMemberships.branchId })
    .from(schema.tenantMemberships)
    .where(and(
      eq(schema.tenantMemberships.tenantId, tenantId),
      eq(schema.tenantMemberships.status, "active"),
      or(inArray(schema.tenantMemberships.jobTitle, ["finance", ADMIN_MANAGER_JOB_TITLE, FINANCE_MANAGER_JOB_TITLE]), eq(schema.tenantMemberships.role, "manager"), eq(schema.tenantMemberships.role, "director")),
      ne(schema.tenantMemberships.role, "broker"),
    ));
  const finance = rows.filter((row) => row.jobTitle === "finance").map((row) => row.userId);
  // Plantão usa o papel de diretor por dentro, mas não decide pagamentos.
  const directors = rows.filter((row) => row.role === "director" && row.jobTitle !== "plantao").map((row) => row.userId);
  const financeManagers = rows.filter((row) => row.jobTitle === FINANCE_MANAGER_JOB_TITLE).map((row) => row.userId);
  const commercial = rows.filter((row) => row.role === "manager" && row.jobTitle !== "finance" && row.jobTitle !== ADMIN_MANAGER_JOB_TITLE && (!branchId || !row.branchId || row.branchId === branchId)).map((row) => row.userId);
  const admin = rows.filter((row) => row.jobTitle === ADMIN_MANAGER_JOB_TITLE).map((row) => row.userId);
  // Sem ninguém na função, a direção recebe.
  return {
    finance: finance.length ? finance : directors,
    financeManagers: financeManagers.length ? financeManagers : directors,
    commercialManagers: commercial.length ? commercial : directors,
    adminManagers: admin.length ? admin : directors,
  };
}

export async function notifyRequest(input: NotifyInput) {
  const people = await loadPeople(input.tenantId, input.branchId);
  const messages = buildMessages(input, people);
  const sends = messages.flatMap((message) => [...new Set(message.to)].map((recipientUserId) => publishNotification({
    capability: "commission_request",
    tenantId: input.tenantId,
    recipientUserId,
    leadId: input.leadId,
    type: `commission_request_${input.event}`,
    title: message.title,
    message: message.message,
    url: message.url,
    tag: `commission-request-${input.requestId}`,
    idempotencyKey: `commission-request:${input.requestId}:${input.event}:${input.status}:${recipientUserId}:${Date.now()}`,
  })));
  await Promise.allSettled(sends);
}
