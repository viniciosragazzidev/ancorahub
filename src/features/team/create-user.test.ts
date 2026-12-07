import { describe, expect, it } from "vitest";

import { createUserInput } from "./create-user";
import { classifyExistingTeamIdentity } from "./identity-reuse-policy";

const validInput = {
  name: "Pessoa Corretora",
  phone: "5521999999999",
  role: "broker",
  jobTitle: "broker",
  branchId: "00000000-0000-4000-8000-000000000001",
};

describe("createUserInput", () => {
  it("aceita cadastro manual sem e-mail e normaliza o campo para null", () => {
    const parsed = createUserInput.parse({ ...validInput, email: "" });

    expect(parsed.email).toBeNull();
  });

  it("normaliza e-mail informado e rejeita valor inválido", () => {
    expect(createUserInput.parse({ ...validInput, email: "  PESSOA@EXAMPLE.COM " }).email)
      .toBe("pessoa@example.com");
    expect(createUserInput.safeParse({ ...validInput, email: "email-invalido" }).success)
      .toBe(false);
  });

  it("aceita e preserva o código informado para um corretor", () => {
    expect(createUserInput.parse({ ...validInput, email: "", brokerCode: " 086 " }).brokerCode)
      .toBe("86");
    expect(createUserInput.parse({ ...validInput, email: "", brokerCode: "86" }).name).toBe("Pessoa Corretora 86");
    expect(createUserInput.parse({ ...validInput, name: "Pessoa 12", email: "", brokerCode: "86" }).name).toBe("Pessoa 12");
    expect(createUserInput.safeParse({ ...validInput, email: "", brokerCode: "COR-001" }).success)
      .toBe(false);
    expect(createUserInput.safeParse({ ...validInput, email: "", brokerCode: "código inválido" }).success)
      .toBe(false);
  });

  it("Plantão, Financeiro e Adm definem o perfil de acesso pelo cargo", () => {
    expect(createUserInput.parse({ ...validInput, email: "", jobTitle: "plantao" }).role).toBe("director");
    expect(createUserInput.parse({ ...validInput, email: "", jobTitle: "finance" }).role).toBe("manager");
    expect(createUserInput.parse({ ...validInput, email: "", jobTitle: "admin_manager" }).role).toBe("manager");
    expect(createUserInput.parse({ ...validInput, email: "", jobTitle: "marketing", role: "manager" }).role).toBe("manager");
  });
});

describe("classifyExistingTeamIdentity", () => {
  const identity = { id: "user-1", active: true, status: "active" as const };

  it("permite ativar somente a identidade pendente vinculada ao perfil convidado", () => {
    const pending = { ...identity, active: false, status: "pending" as const };
    expect(classifyExistingTeamIdentity(pending, { id: "membership-1" }, pending.id))
      .toEqual({ kind: "reactivate", userId: pending.id });
    expect(classifyExistingTeamIdentity(pending, { id: "membership-1" }, "other-user").kind)
      .toBe("tenant-conflict");
    expect(classifyExistingTeamIdentity(identity, { id: "membership-1" }, identity.id).kind)
      .toBe("tenant-conflict");
  });

  it("permite reutilizar uma identidade ativa sem vínculo no tenant", () => {
    expect(classifyExistingTeamIdentity(identity, null)).toEqual({ kind: "reuse", userId: "user-1" });
  });

  it("mantém o bloqueio quando o e-mail já possui vínculo no tenant", () => {
    expect(classifyExistingTeamIdentity(identity, { id: "membership-1" })).toEqual({ kind: "tenant-conflict" });
  });

  it("marca uma identidade desativada para reativação durante o novo onboarding", () => {
    expect(classifyExistingTeamIdentity({ ...identity, active: false }, null)).toEqual({ kind: "reactivate", userId: "user-1" });
    expect(classifyExistingTeamIdentity({ ...identity, status: "disabled" }, null)).toEqual({ kind: "reactivate", userId: "user-1" });
  });
});
