import "server-only";

import { z } from "zod";

import { getRequiredTenantContext } from "@/shared/auth/tenant-context";

import { formatWhenLower } from "./format";
import { AlreadyDecidedError, isMissingTable, RequestError } from "./service";

export const MISSING_TABLE_MESSAGE = "As solicitações ainda não estão ligadas nesta empresa (falta rodar a migração 0252).";

/** Quem está agindo, no formato que o serviço entende. */
export async function requestViewer() {
  const context = await getRequiredTenantContext();
  return { tenantId: context.tenantId, userId: context.userId, role: context.role, jobTitle: context.jobTitle, branchId: context.branchId, branchIds: context.branchIds };
}

/** Mensagem curta para a tela: causa e o que continua valendo. */
export function requestFailure(error: unknown, fallback: string): string {
  if (error instanceof AlreadyDecidedError) return `${error.by} já decidiu, ${formatWhenLower(error.at.toISOString())}. Nada mudou do seu lado.`;
  if (error instanceof RequestError) return error.message;
  if (error instanceof z.ZodError) return error.issues[0]?.message ?? fallback;
  if (isMissingTable(error)) return MISSING_TABLE_MESSAGE;
  console.error("[erp-requests]", error instanceof Error ? error.message.slice(0, 300) : error);
  return fallback;
}
