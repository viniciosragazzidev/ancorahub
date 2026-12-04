import { z } from "zod";

/**
 * ERP › Solicitações (03/12/2026): pedido de comissão ou adiantamento do corretor.
 * Fluxo: rascunho → supervisor → financeiro (→ gerente) → aprovada → paga. Devolvida volta ao corretor,
 * que corrige e reenvia para quem devolveu. Corretor sem supervisor vai direto ao financeiro.
 */
export const REQUEST_KINDS = ["advance", "commission"] as const;
export type RequestKind = (typeof REQUEST_KINDS)[number];

export const REQUEST_STATUSES = ["draft", "supervisor_review", "finance_review", "manager_review", "approved", "paid", "returned", "cancelled"] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export type ReviewStage = "supervisor" | "finance" | "manager";
/** Gerente financeiro (03/12/2026): o cargo acima do Financeiro, perfil diretor. */
export const AUTHORIZER_ROLES = ["finance_manager", "commercial_manager", "admin_manager"] as const;
export type AuthorizerRole = (typeof AUTHORIZER_ROLES)[number];

export const KIND_LABEL: Record<RequestKind, string> = { advance: "Adiantamento", commission: "Comissão" };

/** `?tipo=` das filas do Financeiro (filtro por adiantamento ou comissão). */
export function kindFromParam(value: string | null | undefined): RequestKind | null {
  return value === "adiantamento" ? "advance" : value === "comissao" ? "commission" : null;
}

export const AUTHORIZER_LABEL: Record<AuthorizerRole, string> = {
  finance_manager: "Gerente financeiro",
  commercial_manager: "Gerente comercial",
  admin_manager: "Gerente administrativa",
};

/** Rótulo da situação para o corretor (tela 05). Quem analisa vê "Pendente" na própria fila. */
export const BROKER_STATUS_LABEL: Record<RequestStatus, string> = {
  draft: "Rascunho",
  supervisor_review: "Com o supervisor",
  finance_review: "Com o financeiro",
  manager_review: "Aguardando gerente",
  approved: "Aprovada",
  paid: "Paga",
  returned: "Devolvida",
  cancelled: "Cancelada",
};

export type StatusTone = "warn" | "ok" | "bad" | "neu";
export const BROKER_STATUS_TONE: Record<RequestStatus, StatusTone> = {
  draft: "neu",
  supervisor_review: "warn",
  finance_review: "neu",
  manager_review: "neu",
  approved: "ok",
  paid: "neu",
  returned: "bad",
  cancelled: "neu",
};

export const RETURN_CATEGORIES = [
  { value: "missing_document", label: "Pendência de documento" },
  { value: "wrong_proof", label: "Comprovante errado" },
  { value: "unreadable_proposal", label: "Proposta ilegível ou incompleta" },
  { value: "data_mismatch", label: "Dados diferentes da proposta" },
  { value: "amount_mismatch", label: "Valor diferente do pago" },
  { value: "other", label: "Outro motivo" },
] as const;
export type ReturnCategory = (typeof RETURN_CATEGORIES)[number]["value"];
export const RETURN_CATEGORY_VALUES = RETURN_CATEGORIES.map((item) => item.value) as [ReturnCategory, ...ReturnCategory[]];
export function returnCategoryLabel(value: string | null | undefined) {
  return RETURN_CATEGORIES.find((item) => item.value === value)?.label ?? "Outro motivo";
}

export const STAGE_LABEL: Record<ReviewStage, string> = { supervisor: "supervisor", finance: "financeiro", manager: "gerente" };

/** Etapa que decide cada situação. */
export function stageOf(status: RequestStatus): ReviewStage | null {
  if (status === "supervisor_review") return "supervisor";
  if (status === "finance_review") return "finance";
  if (status === "manager_review") return "manager";
  return null;
}

/** Para onde vai ao enviar: supervisor, ou financeiro quando o corretor não tem supervisor. */
export function statusAfterSubmit(hasSupervisor: boolean): RequestStatus {
  return hasSupervisor ? "supervisor_review" : "finance_review";
}

/** Reenvio depois de devolvida: volta para quem devolveu. Gerente devolve pelo financeiro. */
export function statusAfterResubmit(returnedStage: string | null, hasSupervisor: boolean): RequestStatus {
  if (returnedStage === "finance" || returnedStage === "manager") return "finance_review";
  return statusAfterSubmit(hasSupervisor);
}

/**
 * Supervisor, no adiantamento (04/12/2026): quais parcelas da comissão o adiantamento cobre. Sempre começa na próxima
 * parcela ainda não adiantada daquele cliente (1ª; depois 2ª...) e vai até, no máximo, a última parcela da regra.
 */
export type AdvanceRange = { from: number; to: number };
/** O que o supervisor pode escolher: a próxima parcela livre e o total de parcelas (null quando não há regra de comissão). */
export type AdvancePlan = { next: number; total: number | null; installmentsCents: number[] };

const RANGE_CATEGORY = /^parcelas:(\d{1,2})-(\d{1,2})$/;

export function advanceRangeCategory(range: AdvanceRange) {
  return `parcelas:${range.from}-${range.to}`;
}

/** Lê a escolha guardada na aprovação do supervisor. "primeira" e "total" são do primeiro formato (mesmo dia). */
export function parseAdvanceRange(category: string | null | undefined, total: number | null = null): AdvanceRange | null {
  if (!category) return null;
  if (category === "primeira") return { from: 1, to: 1 };
  if (category === "total") return { from: 1, to: total ?? 99 };
  const match = RANGE_CATEGORY.exec(category);
  if (!match) return null;
  const from = Number(match[1]);
  const to = Number(match[2]);
  return from >= 1 && to >= from ? { from, to } : null;
}

export function advanceRangeLabel(range: AdvanceRange, total: number | null = null) {
  const all = total !== null && range.from === 1 && range.to >= total;
  if (range.to >= 99) return "Todas as parcelas";
  const text = range.from === range.to ? `${range.from}ª parcela` : range.to === range.from + 1 ? `${range.from}ª e ${range.to}ª parcelas` : `${range.from}ª a ${range.to}ª parcelas`;
  return all && range.from !== range.to ? `${text} (todas)` : text;
}

/** Opções da escolha: da próxima parcela livre até a última. Sem regra de comissão, só a próxima. */
export function advanceRangeOptions(plan: AdvancePlan): AdvanceRange[] {
  const last = plan.total ?? plan.next;
  const options: AdvanceRange[] = [];
  for (let to = plan.next; to <= last; to += 1) options.push({ from: plan.next, to });
  return options;
}

/** Por que a escolha não vale; null quando vale. */
export function advanceRangeError(plan: AdvancePlan, range: AdvanceRange | null | undefined, kind: RequestKind = "advance"): string | null {
  const [done, noun] = kind === "advance" ? ["adiantadas", "O adiantamento"] : ["pedidas", "A comissão"];
  if (plan.total !== null && plan.next > plan.total) return `As ${plan.total} parcelas deste cliente já foram ${done}.`;
  if (!range) return `Escolha quais parcelas ${noun.toLowerCase()} cobre.`;
  if (range.from !== plan.next) return `${noun} começa na ${plan.next}ª parcela: as anteriores já foram ${done}.`;
  if (range.to < range.from) return "Confira as parcelas escolhidas.";
  if (plan.total === null ? range.to !== range.from : range.to > plan.total) return plan.total === null ? "Sem regra de comissão para esta operadora: escolha uma parcela por vez." : `Esta venda tem ${plan.total} parcelas.`;
  return null;
}

export type RequestDecision =
  | { type: "approve"; paymentDueDate?: string; advanceRange?: AdvanceRange }
  | { type: "return"; category: ReturnCategory; reason: string }
  | { type: "request_authorization"; authorizer: AuthorizerRole; reason: string; paymentDueDate?: string }
  | { type: "refuse"; category: ReturnCategory; reason: string };

export type TransitionResult = { ok: true; status: RequestStatus } | { ok: false; error: string };

/** Tabela pura de transições: quem pode decidir o quê em cada situação. */
export function transition(status: RequestStatus, stage: ReviewStage, decision: RequestDecision): TransitionResult {
  const current = stageOf(status);
  if (current !== stage) return { ok: false, error: "Esta solicitação não está mais com você." };
  switch (decision.type) {
    case "approve":
      if (stage === "supervisor") return { ok: true, status: "finance_review" };
      if (!decision.paymentDueDate) return { ok: false, error: "Informe a previsão de pagamento." };
      return { ok: true, status: "approved" };
    case "return":
      if (stage === "manager") return { ok: false, error: "O gerente recusa; quem devolve ao corretor é o financeiro." };
      return { ok: true, status: "returned" };
    case "request_authorization":
      if (stage !== "finance") return { ok: false, error: "Só o financeiro pede autorização." };
      return { ok: true, status: "manager_review" };
    case "refuse":
      if (stage !== "manager") return { ok: false, error: "Só o gerente recusa a autorização." };
      return { ok: true, status: "returned" };
  }
}

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida.");

export const personSchema = z.object({
  name: z.string().trim().max(160),
  age: z.number().int().min(0).max(120).nullable(),
  birthDate: isoDate.nullable(),
  holder: z.boolean(),
});
export type RequestPerson = z.infer<typeof personSchema>;

/** O que a Sasá leu da proposta e do comprovante, já revisável pelo corretor. */
export const requestDataSchema = z.object({
  holderName: z.string().trim().max(160),
  companyName: z.string().trim().max(200).nullable(),
  planType: z.enum(["individual", "familiar", "pme", "empresarial"]).nullable(),
  carrierName: z.string().trim().max(160).nullable(),
  planName: z.string().trim().max(200).nullable(),
  monthlyValue: z.number().nonnegative().max(10_000_000).nullable(),
  coverageStartDate: isoDate.nullable(),
  paidValue: z.number().nonnegative().max(10_000_000).nullable(),
  paidAt: isoDate.nullable(),
  paymentMethod: z.string().trim().max(60).nullable(),
  people: z.array(personSchema).max(60),
  phones: z.array(z.string().max(20)).max(5),
  emails: z.array(z.string().max(160)).max(5),
  cpfs: z.array(z.string().regex(/^\d{11}$/)).max(60),
  cnpj: z.string().regex(/^\d{14}$/).nullable(),
  /** Proposta assinada, cotação ou outro papel (das 4 propostas de exemplo de 03/12, 2 eram cotação). */
  documentKind: z.enum(["proposta", "cotacao", "outro"]).nullable().default(null),
  proposalNumber: z.string().trim().max(60).nullable().default(null),
});
export type RequestData = z.infer<typeof requestDataSchema>;

export function emptyRequestData(): RequestData {
  return { holderName: "", companyName: null, planType: null, carrierName: null, planName: null, monthlyValue: null, coverageStartDate: null, paidValue: null, paidAt: null, paymentMethod: null, people: [], phones: [], emails: [], cpfs: [], cnpj: null, documentKind: null, proposalNumber: null };
}

/**
 * Venda da solicitação aprovada (03/12/2026): o que falta, com quem resolve. Sem venda, o motivo que o registro
 * devolveu; com venda e sem as idades das vidas, o corretor completa no lead. Null quando nada falta.
 */
export function salePendingOf(row: { status: string; saleId: string | null; saleError: string | null; reviewed: unknown; extracted: unknown }): string | null {
  if (row.status !== "approved" && row.status !== "paid") return null;
  if (!row.saleId) return row.saleError ?? "Venda ainda não registrada. O financeiro usa Tentar de novo.";
  const parsed = requestDataSchema.safeParse(row.reviewed ?? row.extracted);
  if (parsed.success && !parsed.data.people.some((person) => person.age != null)) return "Faltam as idades das vidas. O corretor completa no lead.";
  return null;
}

/** Nome que aparece nas tabelas: empresa no PME, titular no resto. */
export function clientDisplayName(data: Pick<RequestData, "holderName" | "companyName">) {
  return (data.companyName || data.holderName || "Cliente sem nome").trim();
}

/** Valor da solicitação: o pago no comprovante, senão a mensalidade. */
export function requestAmountCents(data: Pick<RequestData, "paidValue" | "monthlyValue">) {
  const value = data.paidValue ?? data.monthlyValue ?? 0;
  return Math.round(value * 100);
}

/** O que ainda falta para enviar (o corretor confere na tela 04). */
export function missingForSubmit(data: RequestData): string[] {
  const missing: string[] = [];
  if (!data.holderName.trim() && !data.companyName?.trim()) missing.push("o nome do titular");
  if (!data.carrierName?.trim()) missing.push("a operadora");
  if (!data.monthlyValue) missing.push("a mensalidade");
  if (!data.coverageStartDate) missing.push("a vigência");
  // No PME o cliente é a empresa: a proposta pode vir sem as vidas listadas (ex.: SulAmérica, 03/12/2026).
  if (!data.people.length && !data.companyName?.trim()) missing.push("as pessoas do contrato");
  return missing;
}
