import { describe, expect, it, vi } from "vitest";

vi.mock("@/shared/db", () => ({ getDatabase: () => ({}) }));

import { agentsRepoSafe, isAgentsSchemaMissing } from "./repo";

describe("código antes da migration 0249", () => {
  it("relação ou coluna inexistente vira 'falta atualizar o banco'", async () => {
    expect(isAgentsSchemaMissing({ code: "42P01" })).toBe(true);
    expect(isAgentsSchemaMissing({ cause: { code: "42703" } })).toBe(true);
    expect(isAgentsSchemaMissing(new Error("x"))).toBe(false);
    expect(await agentsRepoSafe(async () => { throw Object.assign(new Error("no table"), { code: "42P01" }); })).toEqual({ ready: false });
    expect(await agentsRepoSafe(async () => 7)).toEqual({ ready: true, value: 7 });
  });
  it("outro erro continua subindo (a ação mostra a causa)", async () => {
    await expect(agentsRepoSafe(async () => { throw new Error("db fora"); })).rejects.toThrow("db fora");
  });
});
