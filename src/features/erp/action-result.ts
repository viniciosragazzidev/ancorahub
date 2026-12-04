import "server-only";
import { z } from "zod";
import { ErpError, type ErpActionResult } from "./contracts";
import { dbCauseOf } from "./requests/entry-failure";

/** Falha do banco numa ação do ERP, em pt-BR. */
function dbActionText(code: string | null, text = "", constraint: string | null = null) {
  const rule = constraint ?? /constraint "([^"]+)"/.exec(text)?.[1] ?? null;
  // Regra antiga de duas pessoas no banco (0230), tirada pela 0255: o Financeiro aprova sozinho desde 03/12/2026.
  if (code === "23514" && rule && /independent_(approval|settlement)/.test(rule)) return "O banco ainda exige outra pessoa para aprovar: falta aplicar a atualização 0255 do banco. Avise o diretor.";
  if (code === "23514" && rule && /positive_amount/.test(rule)) return "O banco recusou: o valor precisa ser maior que zero.";
  // 04/12/2026: a regra recusada vai junto, para o suporte achar a trava sem abrir o log.
  if (code === "23514") return rule ? `O banco recusou um valor fora da regra (${rule}).` : "O banco recusou um valor fora da regra.";
  switch (code) {
    case "42501": return "O banco recusou a permissão para gravar no financeiro. Avise o diretor.";
    case "42P01": case "42703": return "O banco está sem uma atualização do financeiro. Avise o diretor para aplicar as atualizações.";
    case "40P01": case "55P03": case "40001": return "Outra pessoa mexia neste item ao mesmo tempo. Tente de novo.";
    case "23505": return "Este registro já existe. Atualize a página para ver.";
    case "23503": return "Este item está ligado a outro registro e não pode mudar assim.";
    case "P0001": return "O banco bloqueou a mudança: este fato do financeiro já está aprovado e não muda.";
    default: return code ? "O banco não aceitou a operação." : null;
  }
}

const FIELD_LABELS: Record<string, string> = {
  reason: "o motivo ou parecer (mínimo de 5 caracteres)", evidenceDocumentId: "o comprovante ou evidência", occurredOn: "a data do fato", dueOn: "o vencimento",
  competence: "a competência", amountCents: "o valor", reference: "a referência", description: "a descrição", beneficiaryId: "o beneficiário", saleId: "a venda",
  branchId: "a unidade", entryIds: "as comissões do repasse", leadId: "o negócio", status: "a etapa", coverageStartsOn: "o início de cobertura", decision: "a decisão",
};
/** Zod defaults are English; ERP screens always answer in Portuguese. */
export function erpValidationMessage(error: z.ZodError) {
  const issue = error.issues[0];
  if (!issue) return "Confira os campos informados.";
  if (!/^(Invalid|Too small|Too big|Expected|Unrecognized|Required)/i.test(issue.message)) return issue.message;
  const field = issue.path.map(String).find((part) => FIELD_LABELS[part]);
  return field ? `Confira ${FIELD_LABELS[field]}.` : "Confira os campos informados.";
}

export async function erpAction(work: () => Promise<{ message: string; id?: string }>): Promise<ErpActionResult> {
  try { return { ok: true, ...await work() }; }
  catch (error) {
    if (error instanceof ErpError) return { ok: false, message: error.message };
    if (error instanceof z.ZodError) return { ok: false, message: erpValidationMessage(error) };
    // 04/12/2026: o log guarda a causa (antes só o tipo) e a tela diz o que o banco recusou, sem SQL.
    const correlationId = crypto.randomUUID().slice(0, 8);
    const cause = dbCauseOf(error);
    console.error("erp.action_failed", { correlationId, errorType: error instanceof Error ? error.name : "unknown", message: error instanceof Error ? error.message.slice(0, 500) : String(error), cause });
    return { ok: false, message: `${dbActionText(cause?.code ?? null, cause?.message ?? "", cause?.constraint ?? null) ?? "Não foi possível concluir. Atualize a página e tente de novo."} Código para o suporte: ${correlationId}.` };
  }
}
