import { describe, expect, it } from "vitest";

import { companyBrokerCode, decodeProductionFile, groupProductionBySupervisor, matchProductionBroker, matchProductionByCode, mergeProductionWithDuty, parseBrlCents, summarizeDutyProduction, parseProductionRows, previousCompetence, ProductionImportError } from "./production-import";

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

  it("casa pelo código quando o nome no sistema traz o código", () => {
    expect(matchProductionBroker({ code: "7185", name: "EDINALDO LUIZ DA SILVA" }, [...brokers, { id: "x", name: "Edinaldo Luiz 7185" }], none)).toEqual({ brokerId: "x", kind: "code" });
    expect(matchProductionBroker({ code: "71", name: "FULANO" }, [{ id: "x", name: "Edinaldo Luiz 7185" }], none)).toEqual({ brokerId: null, kind: null });
  });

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


describe("produção x plantões", () => {
  const entries = [
    { brokerId: "a", monthlyCents: 100_000, contracts: 2, lives: 5 },
    { brokerId: "a", monthlyCents: 50_000, contracts: 1, lives: 1 },
    { brokerId: "b", monthlyCents: 20_000, contracts: 1, lives: 2 },
    { brokerId: "z", monthlyCents: 900_000, contracts: 9, lives: 9 },
    { brokerId: null, monthlyCents: 10_000, contracts: 1, lives: 1 },
  ];
  const duty = [
    { brokerId: "a", brokerName: "Ana", worked: 3, scheduled: 4, absent: 1, leadsReceived: 7 },
    { brokerId: "b", brokerName: "Bia", worked: 0, scheduled: 2, absent: 2, leadsReceived: 2 },
    { brokerId: "c", brokerName: "Caio", worked: 2, scheduled: 2, absent: 0, leadsReceived: 4 },
    { brokerId: "d", brokerName: "Duda", worked: 0, scheduled: 0, absent: 0 },
  ];

  it("soma a produção de cada corretor que pegou plantão, com zero para quem não produziu", () => {
    const rows = mergeProductionWithDuty(entries, duty);
    expect(rows.map((row) => [row.brokerId, row.monthlyCents, row.worked, row.perShiftCents])).toEqual([
      ["a", 150_000, 3, 50_000],
      ["b", 20_000, 0, null],
      ["c", 0, 2, 0],
    ]);
  });

  it("resume só quem fez plantão contra a produção total; quem só estava na escala conta à parte", () => {
    const rows = mergeProductionWithDuty(entries, duty);
    expect(summarizeDutyProduction(rows, 1_080_000)).toEqual({ brokers: 2, worked: 5, monthlyCents: 150_000, sharePercent: 14, perShiftCents: 30_000, perBrokerCents: 75_000, leadsReceived: 11, withoutProduction: 1, onlyScheduled: 1 });
    expect(rows.find((row) => row.brokerId === "a")!.leadsReceived).toBe(7);
  });
});

describe("total por supervisor", () => {
  const entries = [
    { id: "1", fileName: "ANA", brokerId: "a", brokerName: "Ana", supervisorCode: "12", supervisorName: "Sueli", monthlyCents: 300, contracts: 1, lives: 2 },
    { id: "2", fileName: "BIA", brokerId: "b", brokerName: "Bia", supervisorCode: "12", supervisorName: "SUELI", monthlyCents: 100, contracts: 1, lives: 1 },
    { id: "3", fileName: "CAIO", brokerId: null, brokerName: null, supervisorCode: null, supervisorName: "Rui", monthlyCents: 500, contracts: 2, lives: 3 },
    { id: "4", fileName: "DUDA", brokerId: "d", brokerName: "Duda", supervisorCode: null, supervisorName: null, monthlyCents: 1100, contracts: 3, lives: 4 },
  ];

  it("agrupa pelo código do supervisor, soma a equipe e deixa Sem supervisor por último", () => {
    const groups = groupProductionBySupervisor(entries, [{ brokerId: "a", worked: 3 }, { brokerId: "d", worked: 9 }]);
    expect(groups.map((group) => [group.supervisorName, group.brokers, group.monthlyCents, group.sharePercent, group.worked])).toEqual([
      ["Rui", 1, 500, 25, 0],
      ["Sueli", 2, 400, 20, 3],
      ["Sem supervisor", 1, 1100, 55, 9],
    ]);
    expect(groups[1]!.members.map((member) => member.name)).toEqual(["Ana", "Bia"]);
  });

  it("sem supervisor na planilha, usa o supervisor do cadastro do corretor", () => {
    const groups = groupProductionBySupervisor([
      { id: "1", fileName: "ANA", brokerId: "a", brokerName: "Ana", supervisorCode: null, supervisorName: null, systemSupervisorId: "s1", systemSupervisorName: "Sueli", monthlyCents: 300, contracts: 1, lives: 1 },
      { id: "2", fileName: "BIA", brokerId: "b", brokerName: "Bia", supervisorCode: null, supervisorName: null, systemSupervisorId: "s1", systemSupervisorName: "Sueli", monthlyCents: 200, contracts: 1, lives: 1 },
      { id: "3", fileName: "CAIO", brokerId: null, brokerName: null, supervisorCode: null, supervisorName: null, monthlyCents: 100, contracts: 1, lives: 1 },
    ], []);
    expect(groups.map((group) => [group.key, group.supervisorName, group.brokers, group.monthlyCents])).toEqual([["u:s1", "Sueli", 2, 500], ["none", "Sem supervisor", 1, 100]]);
  });
});

describe("vínculo pelo código", () => {
  const people = [
    { id: "bruna", name: "Bruna Soares 9805" },
    { id: "edi", name: "Edinaldo Luiz 7185" },
    { id: "ana", name: "Ana 12" },
    { id: "bia", name: "Bia 12" },
  ];

  it("o código vale mais que o nome da planilha (9805 é a Bruna, mesmo com outro nome no arquivo)", () => {
    expect(matchProductionByCode("9805", people, new Map())).toBe("bruna");
    expect(matchProductionBroker({ code: "9805", name: "GLEICE BARROS FAJARDO" }, people, new Map())).toEqual({ brokerId: "bruna", kind: "code" });
  });

  it("código salvo antes, número no nome depois; dois corretores com o mesmo número não casam", () => {
    expect(matchProductionByCode("12", people, new Map())).toBeNull();
    expect(matchProductionByCode("12", people, new Map([["12", "ana"]]))).toBe("ana");
    expect(matchProductionByCode("718", people, new Map())).toBeNull();
    expect(matchProductionByCode("ABC", people, new Map())).toBeNull();
  });
});

describe("código do perfil e número no nome", () => {
  const people = [
    { id: "anderson", name: "Anderson Nascimento 86", code: "COR-012102" },
    { id: "bruna", name: "Bruna Soares 9805", code: null },
    { id: "carla", name: "Carla Souza", code: "0412" },
    { id: "davi", name: "Davi Lima 500", code: "77" },
  ];

  it("sem código numérico no perfil (vazio ou COR-...), usa o número do nome (Anderson Nascimento 86 é o 86)", () => {
    expect(matchProductionByCode("9805", people, new Map())).toBe("bruna");
    expect(matchProductionByCode("COR-012102", people, new Map())).toBeNull();
    expect(matchProductionByCode("86", people, new Map())).toBe("anderson");
    expect(matchProductionByCode("086", people, new Map())).toBe("anderson");
  });

  it("com código no perfil, acha pelo perfil e também pelo número do nome", () => {
    expect(matchProductionByCode("412", people, new Map())).toBe("carla");
    expect(matchProductionByCode("77", people, new Map())).toBe("davi");
    expect(matchProductionByCode("500", people, new Map())).toBe("davi");
  });

  it("o código ligado antes nesta tela vem primeiro", () => {
    expect(matchProductionByCode("86", people, new Map([["86", "carla"]]))).toBe("carla");
  });
});

describe("conferência nos dois: perfil e nome (até 5 dígitos)", () => {
  const people = [
    { id: "anderson", name: "Anderson Nascimento 86", code: "COR-012102" },
    { id: "elisa", name: "Elisa Prado", code: "12345" },
    { id: "fabio", name: "Fabio 321", code: "654" },
    { id: "gil", name: "Gil Ramos 654" , code: null },
    { id: "hugo", name: "Hugo 123456", code: null },
  ];

  it("acha pelo perfil ou pelo nome, os dois valem", () => {
    expect(matchProductionByCode("86", people, new Map())).toBe("anderson");
    expect(matchProductionByCode("12345", people, new Map())).toBe("elisa");
    expect(matchProductionByCode("321", people, new Map())).toBe("fabio");
  });

  it("dois com o mesmo código: desempata quem tem no perfil", () => {
    expect(matchProductionByCode("654", people, new Map())).toBe("fabio");
  });

  it("COR-... e números com mais de 5 dígitos não são código da empresa", () => {
    expect(matchProductionByCode("123456", people, new Map())).toBeNull();
    expect(matchProductionByCode("12102", people, new Map())).toBeNull();
  });
});

describe("código mostrado em Equipe", () => {
  it("usa o numérico do perfil; sem ele, o número do nome; COR-... não conta", () => {
    expect(companyBrokerCode("Anderson Nascimento 86", "COR-012102")).toBe("86");
    expect(companyBrokerCode("Elisa Prado", "12345")).toBe("12345");
    expect(companyBrokerCode("Fabio 321", "654")).toBe("654");
    expect(companyBrokerCode("Adriana de Barros Gabriel", "COR-000123")).toBeNull();
    expect(companyBrokerCode("Hugo 123456", null)).toBeNull();
  });
});
