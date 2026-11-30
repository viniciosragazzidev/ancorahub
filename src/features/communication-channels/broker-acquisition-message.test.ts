import { describe, expect, it } from "vitest";

import { detectBrokerRecruitment, isBrokerPartnershipMessage, isBrokerRecruitmentMessage } from "./broker-acquisition-message";

describe("partnership ad message (Aquisição Corretores)", () => {
  it("recognizes the ad's ready message and small variations", () => {
    expect(isBrokerPartnershipMessage("Sou corretor(a) e quero conhecer a parceria da Âncora.")).toBe(true);
    expect(isBrokerPartnershipMessage("sou corretora e quero conhecer a parceria da ancora")).toBe(true);
    expect(isBrokerPartnershipMessage("Olá! Sou corretor e quero saber da parceria")).toBe(true);
  });

  it("leaves customers and other messages alone", () => {
    expect(isBrokerPartnershipMessage("Gostaria de receber uma cotação de plano de saúde empresarial")).toBe(false);
    expect(isBrokerPartnershipMessage("Quero falar com um corretor sobre plano")).toBe(false);
    expect(isBrokerPartnershipMessage("Vocês têm parceria com a Amil?")).toBe(false);
    expect(isBrokerPartnershipMessage("")).toBe(false);
    expect(isBrokerPartnershipMessage(null)).toBe(false);
  });
});

describe("pedido de vaga ou parceria em qualquer mensagem (30/11)", () => {
  it("o texto exato do Adriano vai para a Aquisição", () => {
    const adriano = "Bom dia!!\nEntão.\nEu não sou corretor mas já trabalhei vendendo planos de saúde.\nVocê tem vaga para vendedor externo?";
    expect(detectBrokerRecruitment(adriano)).toEqual({ match: true, signal: "job_opening" });
  });

  it.each([
    "Quero ser corretor, como faço?",
    "Tenho interesse em ser corretora de vocês",
    "Gostaria de trabalhar com vocês",
    "Vocês estão contratando?",
    "Tem vaga de emprego?",
    "Queria saber se tem alguma vaga pra consultor",
    "Posso mandar meu currículo?",
    "Como faço pra vender os planos de vocês?",
    "Quero me credenciar como corretor",
    "Quero ser representante comercial",
    "Sou corretora autônoma e quero trabalhar com a Âncora",
    "Sou corretor, qual a comissão pra vender os planos?",
    "Tenho uma proposta de parceria de vendas",
    "Qual a comissão para vender plano com vocês?",
  ])("reconhece: %s", (text) => {
    expect(isBrokerRecruitmentMessage(text)).toBe(true);
  });

  it.each([
    "Meu corretor sumiu e não me respondeu",
    "O corretor me ligou ontem",
    "Vocês dão comissão?",
    "Quero cotação de plano familiar",
    "Quero falar com um corretor",
    "A rede credenciada tem o hospital Copa D'Or?",
    "Trabalho como vendedor autônomo e quero um plano MEI",
    "Sou corretor de imóveis e quero um plano pra minha família",
    "Não sou de SP, moro em Niterói",
    "Tem vaga no hospital pra internação?",
    "Vocês têm parceria com a Bradesco?",
    "⚠️ O cliente mandou uma mensagem que a Meta não entrega pelo sistema (erro 131060). Veja o conteúdo no celular do número.",
  ])("não reconhece cliente: %s", (text) => {
    expect(isBrokerRecruitmentMessage(text)).toBe(false);
  });
});
