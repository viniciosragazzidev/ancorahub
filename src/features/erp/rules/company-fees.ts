/**
 * Taxas e impostos da empresa (03/12/2026, pedido do diretor): quanto do valor fica com a empresa depois de ISS,
 * PIS, COFINS, IR, taxa administrativa e do pagamento ao corretor. Cada taxa escolhe a base (padrão: a comissão que a
 * operadora paga à empresa) e vale para a empresa toda ou para uma operadora. Puro: serve à tela e aos testes.
 */
import { z } from "zod";

export const FEE_KINDS = ["percent", "fixed"] as const;
export type FeeKind = (typeof FEE_KINDS)[number];
export const FEE_BASES = ["comissao_operadora", "valor_venda", "pagamento_corretor"] as const;
export type FeeBase = (typeof FEE_BASES)[number];

export const FEE_KIND_LABELS: Record<FeeKind, string> = { percent: "Percentual", fixed: "Valor fixo" };
export const FEE_BASE_LABELS: Record<FeeBase, string> = {
  comissao_operadora: "Comissão da operadora",
  valor_venda: "Valor da venda",
  pagamento_corretor: "Pagamento ao corretor",
};
export const FEE_BASE_HINTS: Record<FeeBase, string> = {
  comissao_operadora: "O que a operadora paga à empresa pela venda.",
  valor_venda: "A mensalidade do contrato.",
  pagamento_corretor: "A comissão ou o adiantamento pago ao corretor.",
};

export type CompanyFee = {
  id: string;
  name: string;
  kind: FeeKind;
  /** Percentual em pontos (5 = 5%) ou valor fixo em centavos. */
  value: number;
  base: FeeBase;
  /** Vazio: vale para a empresa toda. */
  carrierId: string | null;
  carrierName: string | null;
  active: boolean;
  updatedAt: string;
  updatedBy: string | null;
};

export const companyFeeInputSchema = z.object({
  id: z.string().uuid().nullable(),
  name: z.string().trim().min(2, "Escreva o nome da taxa.").max(60, "Nome muito longo."),
  kind: z.enum(FEE_KINDS),
  value: z.number().finite().positive("Informe o valor da taxa."),
  base: z.enum(FEE_BASES),
  carrierId: z.string().min(1).nullable(),
  active: z.boolean(),
}).superRefine((input, ctx) => {
  if (input.kind === "percent" && input.value > 100) ctx.addIssue({ code: "custom", path: ["value"], message: "O percentual vai até 100%." });
  if (input.kind === "fixed" && !Number.isInteger(input.value)) ctx.addIssue({ code: "custom", path: ["value"], message: "Valor fixo em centavos." });
});
export type CompanyFeeInput = z.infer<typeof companyFeeInputSchema>;

const storedFee = z.object({
  id: z.string(),
  name: z.string(),
  kind: z.enum(FEE_KINDS),
  value: z.number(),
  base: z.enum(FEE_BASES).catch("comissao_operadora"),
  carrierId: z.string().nullable().catch(null),
  carrierName: z.string().nullable().catch(null),
  active: z.boolean().catch(true),
  updatedAt: z.string().catch(""),
  updatedBy: z.string().nullable().catch(null),
});

/** Lê o que está guardado; item quebrado fica de fora em vez de derrubar a tela. */
export function parseCompanyFees(raw: string | null | undefined): CompanyFee[] {
  if (!raw) return [];
  try {
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return list.flatMap((item) => {
      const parsed = storedFee.safeParse(item);
      return parsed.success ? [parsed.data] : [];
    });
  } catch {
    return [];
  }
}

export function upsertCompanyFee(fees: readonly CompanyFee[], fee: CompanyFee): CompanyFee[] {
  return fees.some((item) => item.id === fee.id) ? fees.map((item) => (item.id === fee.id ? fee : item)) : [...fees, fee];
}

export function orderCompanyFees(fees: readonly CompanyFee[]) {
  return [...fees].sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, "pt-BR"));
}

/** "5%" ou "R$ 12,00". */
export function feeValueLabel(fee: Pick<CompanyFee, "kind" | "value">) {
  if (fee.kind === "percent") return `${fee.value.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
  return (fee.value / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function sameCarrier(fee: CompanyFee, carrier: { id: string | null; name: string | null }) {
  if (!fee.carrierId) return true;
  if (carrier.id && fee.carrierId === carrier.id) return true;
  const norm = (value: string | null) => (value ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  return Boolean(fee.carrierName && carrier.name && norm(fee.carrierName) === norm(carrier.name));
}

export type CompanyNetLine = { id: string; name: string; label: string; base: FeeBase; cents: number | null };
export type CompanyNet = {
  /** Comissão que a operadora paga à empresa: o bruto. Null quando não se sabe. */
  grossCents: number | null;
  lines: CompanyNetLine[];
  feesCents: number;
  brokerPaymentCents: number;
  /** Bruto − taxas − pagamento ao corretor. Null quando falta o bruto. */
  netCents: number | null;
  /** O que faltou para o cálculo, com quem resolve. */
  missing: string[];
};

/**
 * Quanto fica com a empresa. Taxas ativas da empresa toda e da operadora da venda; cada uma sobre a sua base.
 * Taxa cuja base não se sabe aparece sem valor e entra em "missing".
 */
export function companyNet(input: {
  carrierCommissionCents: number | null;
  saleValueCents: number | null;
  brokerPaymentCents: number;
  carrier: { id: string | null; name: string | null };
}, fees: readonly CompanyFee[]): CompanyNet {
  const bases: Record<FeeBase, number | null> = {
    comissao_operadora: input.carrierCommissionCents,
    valor_venda: input.saleValueCents,
    pagamento_corretor: input.brokerPaymentCents,
  };
  const missing: string[] = [];
  const lines = orderCompanyFees(fees).filter((fee) => fee.active && sameCarrier(fee, input.carrier)).map((fee) => {
    const base = bases[fee.base];
    const cents = fee.kind === "fixed" ? fee.value : base == null ? null : Math.round((base * fee.value) / 100);
    if (cents == null) missing.push(`${fee.name}: falta ${FEE_BASE_LABELS[fee.base].toLowerCase()}.`);
    return { id: fee.id, name: fee.name, label: `${feeValueLabel(fee)} sobre ${FEE_BASE_LABELS[fee.base].toLowerCase()}`, base: fee.base, cents };
  });
  const feesCents = lines.reduce((sum, line) => sum + (line.cents ?? 0), 0);
  if (input.carrierCommissionCents == null) missing.unshift("Comissão da operadora desconhecida: o plano da venda não tem regra de comissão.");
  return {
    grossCents: input.carrierCommissionCents,
    lines,
    feesCents,
    brokerPaymentCents: input.brokerPaymentCents,
    netCents: input.carrierCommissionCents == null ? null : input.carrierCommissionCents - feesCents - input.brokerPaymentCents,
    missing,
  };
}
