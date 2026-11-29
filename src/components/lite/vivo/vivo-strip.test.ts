import { describe, expect, it } from "vitest";

import { splitMoney } from "./vivo";

describe("splitMoney (faixa viva)", () => {
  it("separa R$ e a unidade do número", () => {
    expect(splitMoney("R$ 61,4 mil")).toEqual({ prefix: "R$", main: "61,4", suffix: "mil" });
    expect(splitMoney("R$ 1.234,56")).toEqual({ prefix: "R$", main: "1.234,56", suffix: undefined });
    expect(splitMoney("-R$ 20,00")).toEqual({ prefix: "R$", main: "-20,00", suffix: undefined });
  });

  it("deixa o resto como está", () => {
    expect(splitMoney("12")).toEqual({ main: "12" });
    expect(splitMoney(7)).toEqual({ main: 7 });
    expect(splitMoney("Nenhum")).toEqual({ main: "Nenhum" });
  });
});
