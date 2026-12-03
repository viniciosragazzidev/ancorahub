import { describe, expect, it } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import { leads } from "@/shared/db/schema";
import { contextUnitIds, inContextUnit, isContextUnit } from "./unit-scope";

const sqlOf = (value: Parameters<PgDialect["sqlToQuery"]>[0]) => new PgDialect().sqlToQuery(value);

describe("unidade da sessão", () => {
  it("sem lista é igual à comparação antiga", () => {
    const one = { branchId: "a" };
    expect(contextUnitIds(one)).toEqual(["a"]);
    expect(sqlOf(inContextUnit(leads.branchId, one)).sql).toContain("= $1");
    expect(isContextUnit(one, "a")).toBe(true);
    expect(isContextUnit(one, "b")).toBe(false);
    expect(isContextUnit({ branchId: null }, null)).toBe(true);
  });
  it("gestor em todas as unidades usa a lista", () => {
    const all = { branchId: "a", branchIds: ["a", "b"] };
    const query = sqlOf(inContextUnit(leads.branchId, all));
    expect(query.sql).toContain(" in ");
    expect(query.params).toEqual(["a", "b"]);
    expect(isContextUnit(all, "b")).toBe(true);
    expect(isContextUnit(all, "c")).toBe(false);
    expect(isContextUnit(all, null)).toBe(false);
  });
});
