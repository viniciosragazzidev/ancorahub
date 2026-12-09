import { describe, expect, it } from "vitest";

import { brokerFromSender, emailOf, findBroker, htmlToText, kindFromName, kindFromText, parseEmailRequest, parseRange, pickDocuments, replyBody } from "./parse";

describe("parseEmailRequest (e-mails reais de adiantamentos@)", () => {
  it("cadastrar e antecipar total, sulamerica SILGO, CORRETORA ROSANGELA, 1792", () => {
    const read = parseEmailRequest("cadastrar e antecipar total, sulamerica SILGO, CORRETORA ROSANGELA, 1792", "");
    expect(read.brokerCodes).toEqual(["1792"]);
    expect(read.brokerName).toBe("ROSANGELA");
    expect(read.range).toEqual({ type: "total" });
  });

  it("separa o código do corretor do código da supervisora", () => {
    const read = parseEmailRequest("Adiantamento", "Corretor FABRICIO DA SILVA 9245, SUPERVISORA ANDRESA SOUZA 10807");
    expect(read.brokerCodes).toEqual(["9245"]);
    expect(read.brokerName).toBe("FABRICIO DA SILVA");
    expect(read.looseCodes).not.toContain("10807");
  });

  it("antecipar TOTAL, corretor: 3570", () => {
    const read = parseEmailRequest("antecipar TOTAL, corretor: 3570", "");
    expect(read.brokerCodes).toEqual(["3570"]);
    expect(read.range).toEqual({ type: "total" });
  });

  it("Solicito o ADIANTAMENTO TOTAL DE COMISSÃO, código só no texto encaminhado", () => {
    const read = parseEmailRequest("Solicito o ADIANTAMENTO TOTAL DE COMISSÃO", "---------- Forwarded message ---------\nNome: Maria\nCódigo 4410\nValor R$ 512,30 em 12/11/2026");
    expect(read.range).toEqual({ type: "total" });
    expect(read.brokerCodes).toEqual([]);
    expect(read.looseCodes).toEqual(["4410"]);
  });

  it("não toma valor, data ou hora por código", () => {
    const read = parseEmailRequest("pedido", "valor R$ 1250,00 pago em 03/12/2026 às 14:30, 15% de taxa");
    expect(read.looseCodes).toEqual([]);
  });
});

describe("parseRange", () => {
  it.each([
    ["antecipar a 1ª parcela", { type: "first" }],
    ["adiantar parcelas 1 a 3", { type: "installments", from: 1, to: 3 }],
    ["1ª e 2ª parcelas", { type: "installments", from: 1, to: 2 }],
    ["todas as parcelas", { type: "total" }],
    ["boleto valor total R$ 300", null],
  ])("%s", (text, expected) => {
    expect(parseRange(text)).toEqual(expected);
  });
});

describe("anexos", () => {
  it("pelo nome", () => {
    expect(kindFromName("Comprovante Pix.pdf")).toBe("comprovante");
    expect(kindFromName("BOLETO_1.pdf")).toBe("boleto");
    expect(kindFromName("Proposta SulAmérica.pdf")).toBe("proposta");
    expect(kindFromName("scan001.pdf")).toBeNull();
  });

  it("pelo texto", () => {
    expect(kindFromText("Comprovante de pagamento. Valor pago R$ 300,00. Autenticação ABC")).toBe("comprovante");
    expect(kindFromText("Proposta de adesão. Titular: Maria. Dependentes: 1. Declaração de saúde")).toBe("proposta");
    expect(kindFromText("")).toBeNull();
  });

  it("escolhe os três e completa o que o nome e o texto não disseram", () => {
    const picked = pickDocuments([
      { index: 0, name: "scan1.pdf", text: "", pages: 12 },
      { index: 1, name: "boleto.pdf", text: "", pages: 1 },
      { index: 2, name: "img.pdf", text: "Comprovante de pagamento efetuado", pages: 1 },
    ]);
    expect(picked).toEqual({ boleto: 1, comprovante: 2, proposta: 0 });
  });

  it("sem anexo, nada escolhido", () => {
    expect(pickDocuments([])).toEqual({});
  });
});

describe("apoio", () => {
  it("emailOf", () => {
    expect(emailOf("Andresa Souza <Andresa@AncoraSaude.com.br>")).toBe("andresa@ancorasaude.com.br");
    expect(emailOf("adm@x.com")).toBe("adm@x.com");
    expect(emailOf(null)).toBeNull();
  });

  it("htmlToText", () => {
    expect(htmlToText("<div>Corretor <b>JOÃO</b> 123</div><br>antecipar&nbsp;total")).toBe("Corretor JOÃO 123\nantecipar total");
  });

  it("resposta de aprovação traz a previsão", () => {
    const body = replyBody({ type: "approved", paymentDueDate: "2026-12-10", clientName: "Maria Silva", brokerName: "Rosangela" });
    expect(body).toContain("aprovado");
    expect(body).toContain("10/12/2026");
  });

  it("resposta de recusa traz o motivo", () => {
    const body = replyBody({ type: "refused", reason: "Comprovante ilegível", clientName: "Maria", brokerName: "Rosangela" });
    expect(body).toContain("recusado");
    expect(body).toContain("Comprovante ilegível");
  });
});

describe("findBroker", () => {
  const brokers = [
    { id: "rosangela", name: "Rosangela Martins", code: "1792" },
    { id: "fabricio", name: "Fabricio da Silva 9245", code: null },
    { id: "andresa", name: "Andresa Souza", code: "10807" },
    { id: "joao", name: "João Pedro", code: null },
  ];
  const saved = new Map([["3570", "joao"]]);

  it("pelo código do perfil", () => {
    expect(findBroker(parseEmailRequest("cadastrar e antecipar total, sulamerica SILGO, CORRETORA ROSANGELA, 1792", ""), brokers, saved)).toEqual({ brokerId: "rosangela", code: "1792" });
  });

  it("pelo número escrito no nome, sem cair na supervisora", () => {
    expect(findBroker(parseEmailRequest("x", "Corretor FABRICIO DA SILVA 9245, SUPERVISORA ANDRESA SOUZA 10807"), brokers, saved).brokerId).toBe("fabricio");
  });

  it("pelo código ligado na produção importada", () => {
    expect(findBroker(parseEmailRequest("antecipar TOTAL, corretor: 3570", ""), brokers, saved).brokerId).toBe("joao");
  });

  it("sem corretor: devolve o código lido para o motivo", () => {
    expect(findBroker(parseEmailRequest("antecipar total, corretor 5555", ""), brokers, saved)).toEqual({ brokerId: null, code: "5555" });
  });
});

describe("brokerFromSender", () => {
  const people = [
    { id: "s1", email: "Adriano.Afonso@ancorasaude.com.br", role: "supervisor" },
    { id: "b1", email: "rafa@ancorasaude.com.br", role: "broker" },
    { id: "m1", email: "gestor@ancorasaude.com.br", role: "manager" },
    { id: "b2", email: "dois@x.com", role: "broker" },
    { id: "s2", email: "dois@x.com", role: "supervisor" },
  ];
  it("acha corretor ou supervisor pelo e-mail, sem diferenciar maiúsculas", () => {
    expect(brokerFromSender("adriano.afonso@ancorasaude.com.br", people)?.id).toBe("s1");
    expect(brokerFromSender("rafa@ancorasaude.com.br", people)?.id).toBe("b1");
  });
  it("prefere o corretor e ignora gestor e remetente desconhecido", () => {
    expect(brokerFromSender("dois@x.com", people)?.id).toBe("b2");
    expect(brokerFromSender("gestor@ancorasaude.com.br", people)).toBeNull();
    expect(brokerFromSender(null, people)).toBeNull();
  });
});

describe("nome do corretor com a palavra repetida (08/12/2026)", () => {
  it("tira o \"corretor\" do começo do nome", () => {
    expect(parseEmailRequest("Adiantamento", "Corretor: corretor Jonas Andrade Ribeiro\nCliente: Maria").brokerName).toBe("Jonas Andrade Ribeiro");
  });
});

describe("código colado no rótulo (08/12/2026)", () => {
  it("lê GPS:10577 como código do corretor", () => {
    const read = parseEmailRequest("Adiantamento Jonas Andrade Ribeiro", "Bom dia!\nsegue produção do corretor corretor Jonas Andrade Ribeiro\nGPS:10577 e solicitação de antecipação total.\n\nHapvida Pj\natt");
    expect(read.brokerName).toBe("Jonas Andrade Ribeiro");
    expect(read.brokerCodes).toEqual(["10577"]);
    expect(read.range).toEqual({ type: "total" });
  });

  it("não lê hora como código", () => {
    expect(parseEmailRequest("Adiantamento", "corretor Maria Souza enviado às 12:44").brokerCodes).toEqual([]);
  });
});
