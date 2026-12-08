import { describe, expect, it } from "vitest";

import { isPreRegistrationEmail, preRegistrationEmail, preRegistrationName } from "./pre-registration-core";

describe("cadastro inicial do corretor", () => {
  it("põe o código no fim do nome e usa Corretor sem nome", () => {
    expect(preRegistrationName("Quenia  Barreto", "12580")).toBe("Quenia Barreto 12580");
    expect(preRegistrationName("Rafael 86", "12580")).toBe("Rafael 86");
    expect(preRegistrationName(null, "12580")).toBe("Corretor 12580");
  });
  it("usa um e-mail interno que nunca recebe mensagem", () => {
    const email = preRegistrationEmail("ten-ant_1", "12580");
    expect(email).toBe("corretor-12580-tenant1@pre-cadastro.ancora.invalid");
    expect(isPreRegistrationEmail(email.toUpperCase())).toBe(true);
    expect(isPreRegistrationEmail("rafa@ancorasaude.com.br")).toBe(false);
  });
});
