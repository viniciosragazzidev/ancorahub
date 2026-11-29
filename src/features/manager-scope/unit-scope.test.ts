import { readFileSync } from "node:fs";
import path from "node:path";

import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { resolveBrokerSummaryBranch } from "@/features/lead-distribution/broker-summary-branch";

import { canOpenArchivedLeads, canSeeUnlinkedConversations, managerBranchListScope, managerUnitLeadScope } from "./unit-scope";

const dialect = new PgDialect();
const render = (condition: SQL) => dialect.sqlToQuery(condition);

const director = { role: "director", jobTitle: "director", branchId: null, tenantId: "tenant-1" };
const gestor = { role: "manager", jobTitle: "manager", branchId: "branch-1", tenantId: "tenant-1" };
const gestorSemUnidade = { ...gestor, branchId: null };
const marketing = { role: "manager", jobTitle: "marketing", branchId: null, tenantId: "tenant-1" };

describe("escopo por consulta do gestor de unidade (28/11)", () => {
  it("leads (arquivados, contagem e última distribuição do Resumo): diretor sem recorte, gestor só a unidade", () => {
    expect(managerUnitLeadScope(director)).toBeUndefined();
    const scoped = render(managerUnitLeadScope(gestor)!);
    expect(scoped.sql).toContain('"leads"."branch_id" = $1');
    expect(scoped.params).toEqual(["branch-1"]);
  });

  it("gestor sem unidade não vê nada (fail closed)", () => {
    expect(render(managerUnitLeadScope(gestorSemUnidade)!).sql).toBe("false");
    expect(render(managerBranchListScope(gestorSemUnidade)).sql).toBe("false");
    expect(() => resolveBrokerSummaryBranch(gestorSemUnidade, "branch-2")).toThrow();
  });

  it("seletor de unidade de /clientes: o gestor vê só o nome da própria unidade", () => {
    const own = render(managerBranchListScope(gestor));
    expect(own.sql).toContain('"branches"."tenant_id" = $1 and "branches"."id" = $2');
    expect(own.params).toEqual(["tenant-1", "branch-1"]);
    const all = render(managerBranchListScope(director));
    expect(all.sql).not.toContain('"branches"."id"');
  });

  it("Resumo da distribuição: o gestor não troca a unidade pela query; o diretor escolhe", () => {
    expect(resolveBrokerSummaryBranch(gestor, "branch-2")).toBe("branch-1");
    expect(resolveBrokerSummaryBranch(gestor, null)).toBe("branch-1");
    expect(resolveBrokerSummaryBranch(director, "branch-2")).toBe("branch-2");
    expect(resolveBrokerSummaryBranch(director, null)).toBeUndefined();
  });

  it("arquivados: diretor e gestor de unidade abrem; marketing (papel manager), supervisor e corretor não", () => {
    expect(canOpenArchivedLeads(director)).toBe(true);
    expect(canOpenArchivedLeads(gestor)).toBe(true);
    expect(canOpenArchivedLeads(marketing)).toBe(false);
    expect(canOpenArchivedLeads({ role: "supervisor" })).toBe(false);
    expect(canOpenArchivedLeads({ role: "broker" })).toBe(false);
  });

  it("conversas sem lead (sem unidade) ficam fora do gestor de unidade", () => {
    expect(canSeeUnlinkedConversations(gestor)).toBe(false);
    expect(canSeeUnlinkedConversations(director)).toBe(true);
  });
});

/** As páginas liberadas usam o recorte no servidor, não só no menu. */
describe("telas abertas ao gestor aplicam o recorte da unidade no servidor (28/11)", () => {
  const read = (file: string) => readFileSync(path.join(process.cwd(), "src/app/(dashboard)", file), "utf8");

  it("cada área aberta tem o layout que barra endereços fora da lista", () => {
    for (const area of ["vendas", "propostas", "negociacoes", "clientes", "documentos", "noc", "conversas", "leads/arquivados", "relatorios/(legado)"]) {
      expect(read(`${area}/layout.tsx`), area).toContain("redirectManagerOutsideAllowedRoutes()");
    }
    expect(read("leads/distribuicao/layout.tsx")).toContain("redirectManagerOutsideAllowedRoutes()");
    expect(read("leads/distribuicao/plantao/layout.tsx")).toContain("redirectManagerAway()");
    expect(read("vendas/automatizada/layout.tsx")).toContain("redirectManagerAway()");
  });

  it("arquivados, Resumo, clientes e conversas passam pelo recorte", () => {
    expect(read("leads/arquivados/page.tsx")).toMatch(/isNull\(schema\.leads\.deletedAt\),\s*managerUnitLeadScope\(context\)/);
    const distribuicao = read("leads/distribuicao/page.tsx");
    expect(distribuicao).toContain("? MANAGER_DISTRIBUTION_VIEW");
    expect(distribuicao).toContain("const canAssign = !unitManager");
    expect(distribuicao.match(/managerUnitLeadScope\(context\)/g)?.length).toBe(2);
    expect(read("clientes/page.tsx")).toContain(".where(managerBranchListScope(context))");
    const conversas = read("conversas/page.tsx");
    expect(conversas).toContain("|| !unlinkedAllowed;");
    expect(conversas).toContain("unlinkedAllowed ? { leadId: null");
  });

  it("a lista de leads não manda mais o gestor de volta para a equipe", () => {
    expect(read("leads/page.tsx")).not.toContain("redirect(MANAGER_HOME_PATH)");
  });
});
