import { describe, expect, it } from "vitest";

import { decodeProductionFile, matchProductionBroker, parseBrlCents, parseProductionRows, previousCompetence, ProductionImportError } from "./production-import";

const CSV = [
  "Corretor,Nome,Supervisor,Nome,Total Mensalidade,Taxas,Qtd.Contratos,Qtd.Vidas",
  "890,MARCO AURELIO DE CARVALHO,12,ANA SUPERVISORA,\"34931,76\",0,2,202",
  "7185,EDINALDO LUIZ DA SILVA,,,\"14198,2\",0,9,19",
  "129,CRISTIANE MARQUES RODRIGU,,,\"12.282,61\",\"10,50\",13,29",
  ",Total,,,\"61412,57\",0,24,250",
].join("\r\n");

describe("planilha de produção", () => {
  it("lê as colunas pelo cabeçalho, com os dois \"Nome\" e valores em reais", () => {
    const rows = parseProductionRows(CSV);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toEqual({ line: 2, code: "890", name: "MARCO AURELIO DE CARVALHO", supervisorCode: "12", supervisorName: "ANA SUPERVISORA", monthlyCents: 3493176, taxesCents: 0, contracts: 2, lives: 202 });
    expect(rows[1]).toMatchObject({ code: "7185", monthlyCents: 1419820, supervisorCode: null, supervisorName: null });
    expect(rows[2]).toMatchObject({ code: "129", monthlyCents: 1228261, taxesCents: 1050, contracts: 13, lives: 29 });
  });

  it("aceita ponto e vírgula e recusa código repetido ou coluna faltando", () => {
    const semicolon = "Corretor;Nome;Total Mensalidade;Qtd.Contratos;Qtd.Vidas\n10;Ana;1.000,00;1;2";
    expect(parseProductionRows(semicolon)[0]).toMatchObject({ code: "10", name: "Ana", monthlyCents: 100000 });
    expect(() => parseProductionRows("Corretor;Nome;Total Mensalidade;Qtd.Contratos;Qtd.Vidas\n10;Ana;1;1;1\n10;Bia;1;1;1")).toThrow(/aparece mais de uma vez/);
    expect(() => parseProductionRows("Corretor;Nome;Qtd.Vidas\n10;Ana;1")).toThrow(ProductionImportError);
  });

  it("converte valores em reais", () => {
    expect(parseBrlCents("34931,76")).toBe(3493176);
    expect(parseBrlCents("R$ 1.234,5")).toBe(123450);
    expect(parseBrlCents("1.234")).toBe(123400);
    expect(parseBrlCents("1234.56")).toBe(123456);
    expect(parseBrlCents("")).toBe(0);
    expect(() => parseBrlCents("abc")).toThrow();
  });

  it("lê CSV do Excel em Windows-1252", () => {
    const bytes = new Uint8Array([0x4a, 0x6f, 0xe3, 0x6f]); // "João" em Windows-1252
    expect(decodeProductionFile(bytes)).toBe("João");
    expect(decodeProductionFile(new TextEncoder().encode("João"))).toBe("João");
  });

  it("competência padrão é o mês anterior", () => {
    expect(previousCompetence(new Date("2026-12-02T15:00:00Z"))).toBe("2026-11");
    expect(previousCompetence(new Date("2027-01-10T15:00:00Z"))).toBe("2026-12");
  });
});

describe("casamento com o corretor do sistema", () => {
  const brokers = [
    { id: "a", name: "Marco Aurélio de Carvalho" },
    { id: "b", name: "Cristiane Marques Rodrigues" },
    { id: "c", name: "Edinaldo Silva" },
    { id: "d", name: "Ana Paula Souza" },
    { id: "e", name: "Ana Paula Lima" },
  ];
  const none = new Map<string, string>();

  it("usa o código salvo antes do nome", () => {
    expect(matchProductionBroker({ code: "890", name: "Outro Nome" }, brokers, new Map([["890", "c"]]))).toEqual({ brokerId: "c", kind: "code" });
  });

  it("casa nome igual sem acento, nome cortado e primeiro e último nome", () => {
    expect(matchProductionBroker({ code: "1", name: "MARCO AURELIO DE CARVALHO" }, brokers, none)).toEqual({ brokerId: "a", kind: "name" });
    expect(matchProductionBroker({ code: "2", name: "CRISTIANE MARQUES RODRIGU" }, brokers, none)).toEqual({ brokerId: "b", kind: "prefix" });
    expect(matchProductionBroker({ code: "3", name: "EDINALDO LUIZ DA SILVA" }, brokers, none)).toEqual({ brokerId: "c", kind: "first_last" });
  });

  it("não chuta quando há dois candidatos ou nenhum", () => {
    expect(matchProductionBroker({ code: "4", name: "ANA PAULA" }, brokers, none)).toEqual({ brokerId: null, kind: null });
    expect(matchProductionBroker({ code: "5", name: "JOSE NINGUEM" }, brokers, none)).toEqual({ brokerId: null, kind: null });
  });
});
