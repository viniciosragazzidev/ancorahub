import { describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";

vi.mock("server-only", () => ({}));

import type { TenantContext } from "@/shared/auth/types";
import { buildLeadScopeWhere } from "./lead-authorization";
import { coldLeadSql, managerLeadVisibility, managerUnitsSql } from "./manager-lead-visibility";

const compile = (condition: Parameters<PgDialect["sqlToQuery"]>[0]) => new PgDialect().sqlToQuery(condition);

const manager: TenantContext = {
  userId: "manager-1", tenantId: "tenant-a", role: "manager", jobTitle: "manager", branchId: "unit-a",
};

describe("gestor vê leads da unidade sem os frios", () => {
  it("junta as unidades do gestor (várias) com a do vínculo", () => {
    const query = compile(managerUnitsSql("tenant-a", "manager-1"));
    expect(query.sql).toContain("system_settings");
    expect(query.params).toEqual(["tenant-a", "manager-1", "manager_units:tenant-a:manager-1"]);
  });

  it("fila da unidade mostra tudo; fila geral só corretor da unidade e não frio", () => {
    const query = compile(managerLeadVisibility(managerUnitsSql("tenant-a", "manager-1")));
    expect(query.sql).toContain("uq.branch_id in");
    expect(query.sql).toContain("tenant_memberships tm");
    expect(query.sql).toMatch(/or \(\("leads"."corretor_id" is not null and exists .* and not \(/);
  });

  it("frio é qualificação cold ou fila de leads frios", () => {
    const query = compile(coldLeadSql());
    expect(query.params).toContain("cold");
    expect(query.params.some((param) => String(param).includes("frios?"))).toBe(true);
  });

  it("o escopo de leads do gestor usa a regra nova, não a unidade do lead", () => {
    const query = compile(buildLeadScopeWhere(manager));
    expect(query.sql).toContain("uq.branch_id in");
    expect(query.sql).not.toContain('"leads"."branch_id" in');
    expect(query.params).toContain("unit-a");
  });

  it("em Todas as unidades usa as unidades do gestor, resolvidas no banco", () => {
    const query = compile(buildLeadScopeWhere({ ...manager, branchIds: ["unit-a", "unit-b"] }));
    expect(query.sql).toContain("system_settings");
    expect(query.params).toContain("manager-1");
  });

  it("filtro de unidade só vale se a unidade for do gestor", () => {
    const query = compile(buildLeadScopeWhere(manager, { requestedBranchId: "unit-b" }));
    expect(query.sql).toMatch(/select \$\d+::text where \$\d+::text in/);
    expect(query.params).toContain("unit-b");
  });
});
