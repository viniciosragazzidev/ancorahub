import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/shared/db", () => ({ getDatabase: vi.fn(), schema: {} }));

import type { TenantContext } from "@/shared/auth/types";
import { canSeeAgencyBooks, decideErpAccess, type ErpBase } from "./access";
import { entryFailureText } from "./requests/entry-failure";


// Caso real (03/12/2026): Financeiro Teste, cargo embutido Financeiro, sem cargo personalizado.
const financeiro: TenantContext = { tenantId: "tenant-a", userId: "fin-a", role: "manager", jobTitle: "finance", branchId: "branch-a" };
const base = (context: TenantContext) => ({
  context, platform: { enabled: true, modules: ["finance"] },
  settings: [{ moduleKey: "finance", enabled: true, roles: ["director", "finance"], params: {} }],
  access: { capabilities: new Set(["erp_view_finance", "erp_prepare_finance"]) },
  cargo: { tenantWide: false, ownership: "SCOPED", unitIds: ["branch-a"] }, supervisedIds: [],
}) as unknown as ErpBase;

describe("cargo embutido Financeiro no ERP", () => {
  it("prepara o lançamento da solicitação para a empresa toda, sem cargo personalizado", () => {
    expect(canSeeAgencyBooks(financeiro)).toBe(true);
    expect(decideErpAccess(base(financeiro), "finance", "erp_prepare_finance").scope).toEqual({ mode: "tenant" });
  });

  it("cargo personalizado continua com o escopo que ele define", () => {
    const custom = { ...financeiro, customRoleId: "role-x", customRoleScope: "own" } as TenantContext;
    expect(canSeeAgencyBooks(custom)).toBe(false);
    expect(() => decideErpAccess(base(custom), "finance", "erp_prepare_finance")).toThrow();
  });

  it("o gestor comum continua sem os livros da agência", () => {
    const gestor = { ...financeiro, jobTitle: "manager" } as TenantContext;
    expect(canSeeAgencyBooks(gestor)).toBe(false);
  });

  it("o aviso diz o motivo e o próximo passo, sem termo técnico", () => {
    expect(entryFailureText(new Error("A operação financeira exige um cargo delegado para a unidade ou empresa."))).toBe("Lançamento não criado: seu cargo não lança no ERP financeiro desta empresa. O diretor ajusta o seu cargo em Equipe.");
    expect(entryFailureText(new Error("Este módulo não está liberado para seu perfil nesta empresa."))).toMatch(/O diretor libera em Administração, Módulos\.$/);
  });

  it("falha do banco nunca mostra SQL", () => {
    const failed = (code?: string) => Object.assign(new Error(`Failed query: select "id", "request_id" from "erp_financial_entries" where (tenant_id = $1)\nparams: x`), code ? { cause: Object.assign(new Error("boom"), { code }) } : {});
    for (const code of ["25P02", "42501", "42P01", "40P01", "XX000", undefined]) {
      const text = entryFailureText(failed(code));
      expect(text).toMatch(/^Lançamento não criado: /);
      expect(text).not.toMatch(/select|erp_financial_entries|params|\$1/i);
    }
    expect(entryFailureText(failed("42501"))).toMatch(/Avise o diretor/);
    expect(entryFailureText(failed("25P02"))).toMatch(/Tente de novo/);
  });
});
