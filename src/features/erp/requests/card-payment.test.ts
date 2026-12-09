import { describe, expect, it } from "vitest";

import { paidByCreditCard } from "./extract";

describe("paidByCreditCard", () => {
  it("reconhece cartão de crédito", () => {
    expect(paidByCreditCard("Cartão de crédito")).toBe(true);
    expect(paidByCreditCard("CARTAO DE CREDITO")).toBe(true);
  });
  it("boleto, PIX e vazio não são cartão", () => {
    expect(paidByCreditCard("Boleto")).toBe(false);
    expect(paidByCreditCard("PIX")).toBe(false);
    expect(paidByCreditCard(null)).toBe(false);
  });
});
