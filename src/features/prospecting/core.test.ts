import { describe, expect, it } from "vitest";

import { canProspect, cepOf, companyFromBrasilApi, nameSimilarity, eligibilityOf, estimateCampaign, estimateLives, isValidCnpj, parseProspectingPrompt, readSite, scoreTarget, tabOfStage } from "./core";

const now = new Date("2026-12-10T12:00:00Z");
const company = (over: Partial<ReturnType<typeof companyFromBrasilApi>> = {}) => ({
  ...companyFromBrasilApi({ razao_social: "Clínica Sorriso Ltda", municipio: "RIO DE JANEIRO", porte: "EMPRESA DE PEQUENO PORTE", data_inicio_atividade: "2014-03-01", descricao_situacao_cadastral: "ATIVA", qsa: [{ nome_socio: "Ana Souza", qualificacao_socio: "Sócio-Administrador" }, { nome_socio: "Rui", qualificacao_socio: "Sócio" }] }),
  ...over,
});

describe("prospecção", () => {
  it("só diretor e gestor fora do financeiro prospectam", () => {
    expect(canProspect("director", "director")).toBe(true);
    expect(canProspect("manager", "manager")).toBe(true);
    expect(canProspect("manager", "finance")).toBe(false);
    expect(canProspect("broker", "broker")).toBe(false);
  });

  it("entende ramo, bairro e tamanho do pedido", () => {
    const parsed = parseProspectingPrompt("Clínicas odontológicas na Barra e no Recreio, até 9 funcionários");
    expect(parsed.bairros).toEqual(expect.arrayContaining(["Barra da Tijuca", "Recreio dos Bandeirantes"]));
    expect(parsed.bairros).not.toContain("Tijuca");
    expect(parsed.ramos.length).toBeGreaterThan(0);
    expect(parsed.size).toBe("up_to_9");
    expect(parseProspectingPrompt("fisioterapia no Recreio").ramos).toEqual(["Fisioterapia"]);
  });

  it("previsão respeita o limite de créditos", () => {
    const filters = { ramos: ["a", "b"], bairros: ["x", "y", "z"], size: "all" as const, onlyEligible: true };
    expect(estimateCampaign(filters, 800)).toEqual({ queries: 6, companies: 102, credits: 126 });
    expect(estimateCampaign(filters, 100).credits).toBe(100);
  });

  it("valida CNPJ e lê o site", () => {
    expect(isValidCnpj("11.222.333/0001-81")).toBe(true);
    expect(isValidCnpj("11.111.111/1111-11")).toBe(false);
    const site = readSite("CNPJ 11.222.333/0001-81 · fale no wa.me/5521987654321 · Trabalhe conosco");
    expect(site.cnpjs).toContain("11222333000181");
    expect(site.hiring).toBe(true);
  });

  it("elegibilidade para plano PME", () => {
    expect(eligibilityOf(company(), now)).toBe("eligible");
    expect(eligibilityOf(company({ openedAt: "2026-10-01" }), now)).toBe("young");
    expect(eligibilityOf(company({ mei: true }), now)).toBe("mei");
    expect(eligibilityOf(company({ situation: "BAIXADA" }), now)).toBe("inactive");
    expect(eligibilityOf(null, now)).toBe("unknown");
  });

  it("vidas pela faixa de porte e sócios", () => {
    expect(estimateLives(company())).toEqual({ holdersMin: 10, holdersMax: 49, livesMin: 16, livesMax: 78 });
  });

  it("nota alta com CNPJ, decisor e WhatsApp; sem CNPJ nunca passa de revisar", () => {
    const site = { cnpjs: [], whatsapp: ["21987654321"], emails: [], planBenefit: false, hiring: true };
    const good = scoreTarget({ phone: null, reviewCount: 120, site, company: company() }, now);
    expect(good.band).toBe("abordar");
    expect(good.score).toBeGreaterThanOrEqual(70);
    const noCnpj = scoreTarget({ phone: "+5521987654321", reviewCount: 500, site, company: null }, now);
    expect(noCnpj.band).not.toBe("abordar");
  });

  it("acha o CEP do endereço e casa nomes sem as palavras do ramo", () => {
    expect(cepOf("R. do Ouvidor, 50 - Centro, Rio de Janeiro - RJ, 20040-030")).toBe("20040030");
    expect(cepOf("Rua sem CEP")).toBeNull();
    expect(nameSimilarity("Restaurante Vamo", "VAMO RESTAURANTE LTDA")).toBe(1);
    expect(nameSimilarity("Restaurante Vamo", "Restaurante Sabor")).toBe(0);
  });

  it("etapa vira aba", () => {
    expect(tabOfStage("approved")).toBe("conversation");
    expect(tabOfStage("in_conversation")).toBe("conversation");
    expect(tabOfStage("closed")).toBe("closed");
  });
});
