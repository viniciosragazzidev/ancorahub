import { describe, expect, it } from "vitest";

import { companyFeeInputSchema, companyNet, feeValueLabel, parseCompanyFees, upsertCompanyFee, type CompanyFee } from "./company-fees";

const fee = (over: Partial<CompanyFee>): CompanyFee => ({ id: "f", name: "ISS", kind: "percent", value: 5, base: "comissao_operadora", carrierId: null, carrierName: null, active: true, updatedAt: "", updatedBy: null, ...over });

describe("taxas e impostos da empresa (03/12/2026)", () => {
  it("fica com a empresa: comissão da operadora menos as taxas e o pagamento ao corretor", () => {
    const net = companyNet({ carrierCommissionCents: 100000, saleValueCents: 50000, brokerPaymentCents: 40000, carrier: { id: "amil", name: "Amil" } }, [
      fee({ id: "iss", name: "ISS", value: 5 }),
      fee({ id: "adm", name: "Taxa administrativa", kind: "fixed", value: 1500 }),
      fee({ id: "venda", name: "Taxa sobre a venda", value: 2, base: "valor_venda" }),
      fee({ id: "corretor", name: "IR do corretor", value: 1.5, base: "pagamento_corretor" }),
    ]);
    expect(net.lines.map((line) => [line.name, line.cents])).toEqual([["IR do corretor", 600], ["ISS", 5000], ["Taxa administrativa", 1500], ["Taxa sobre a venda", 1000]]);
    expect(net.feesCents).toBe(8100);
    expect(net.netCents).toBe(100000 - 8100 - 40000);
    expect(net.missing).toEqual([]);
  });

  it("taxa desligada ou de outra operadora não entra; da mesma operadora entra pelo id ou pelo nome", () => {
    const fees = [fee({ id: "off", active: false }), fee({ id: "bradesco", carrierId: "b", carrierName: "Bradesco" }), fee({ id: "amil", carrierId: "catalog:9", carrierName: "AMIL" })];
    const net = companyNet({ carrierCommissionCents: 10000, saleValueCents: null, brokerPaymentCents: 0, carrier: { id: null, name: "Amil" } }, fees);
    expect(net.lines.map((line) => line.id)).toEqual(["amil"]);
  });

  it("sem a comissão da operadora o líquido fica em aberto e diz o que falta", () => {
    const net = companyNet({ carrierCommissionCents: null, saleValueCents: null, brokerPaymentCents: 30000, carrier: { id: null, name: null } }, [fee({}), fee({ id: "v", name: "Venda", base: "valor_venda" })]);
    expect(net.netCents).toBeNull();
    expect(net.lines.map((line) => line.cents)).toEqual([null, null]);
    expect(net.missing[0]).toMatch(/Comissão da operadora desconhecida/);
    expect(net.missing).toHaveLength(3);
  });

  it("valida a entrada e lê o que está guardado sem quebrar", () => {
    expect(companyFeeInputSchema.safeParse({ id: null, name: "ISS", kind: "percent", value: 120, base: "comissao_operadora", carrierId: null, active: true }).success).toBe(false);
    expect(companyFeeInputSchema.safeParse({ id: null, name: "Taxa", kind: "fixed", value: 12.5, base: "comissao_operadora", carrierId: null, active: true }).success).toBe(false);
    expect(parseCompanyFees("[{\"id\":\"a\",\"name\":\"ISS\",\"kind\":\"percent\",\"value\":5},{\"bad\":1}]")).toHaveLength(1);
    expect(parseCompanyFees("não é json")).toEqual([]);
    expect(upsertCompanyFee([fee({ id: "a" })], fee({ id: "a", value: 3 }))[0]!.value).toBe(3);
    expect(feeValueLabel({ kind: "percent", value: 3.65 })).toBe("3,65%");
    expect(feeValueLabel({ kind: "fixed", value: 1500 })).toMatch(/15,00/);
  });
});
