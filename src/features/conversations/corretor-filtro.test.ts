import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it, vi } from "vitest";

// Só geração de SQL: nada de conexão. O schema real é importado para montar as colunas.
vi.mock("server-only", () => ({}));
vi.mock("@/shared/db", async () => ({
  getDatabase: () => undefined,
  schema: await import("@/shared/db/schema"),
}));

import { condicaoCorretoresVisiveis } from "./corretor-filtro";
import {
  corretorEscolhidoValido,
  filtroCorretorDisponivel,
  lerParamCorretor,
  mensagemSemConversasDoCorretor,
  opcoesCorretor,
} from "./corretor-filtro-regras";
import type { TenantContext } from "@/shared/auth/types";

const dialect = new PgDialect();
const contexto = (role: TenantContext["role"], extra: Partial<TenantContext> = {}): TenantContext =>
  ({ tenantId: "tenant-1", userId: "user-1", role, branchId: "unidade-1", ...extra }) as TenantContext;

function sqlDe(condicao: ReturnType<typeof condicaoCorretoresVisiveis>) {
  if (!condicao) return null;
  return dialect.sqlToQuery(condicao);
}

describe("escopo do filtro por cargo", () => {
  it("corretor não vê o filtro e nem gera condição", () => {
    expect(filtroCorretorDisponivel("broker")).toBe(false);
    expect(condicaoCorretoresVisiveis(contexto("broker"))).toBeNull();
  });

  it("diretor lista os corretores do tenant inteiro, sem filtro de unidade ou equipe", () => {
    const q = sqlDe(condicaoCorretoresVisiveis(contexto("director")))!;
    expect(q.params).toEqual(["tenant-1", "broker", "active"]);
    expect(q.sql).not.toContain("branch_id");
    expect(q.sql).not.toContain("supervisor_id");
  });

  it("gestor lista só os corretores da própria unidade", () => {
    const q = sqlDe(condicaoCorretoresVisiveis(contexto("manager")))!;
    expect(q.sql).toContain("branch_id");
    expect(q.params).toContain("unidade-1");
    expect(q.sql).not.toContain("supervisor_id");
  });

  it("gestor sem unidade não lista ninguém", () => {
    const q = sqlDe(condicaoCorretoresVisiveis(contexto("manager", { branchId: null })))!;
    expect(q.sql).toBe("false");
  });

  it("supervisor lista só a própria equipe, pelo supervisor_id", () => {
    const q = sqlDe(condicaoCorretoresVisiveis(contexto("supervisor")))!;
    expect(q.sql).toContain("supervisor_id");
    expect(q.params).toContain("user-1");
    expect(q.sql).not.toContain("branch_id");
  });
});

describe("regras do parâmetro e da escolha", () => {
  it("lê corretor e descarta vazio, espaço e valor longo demais", () => {
    expect(lerParamCorretor(" abc ")).toBe("abc");
    expect(lerParamCorretor("   ")).toBeNull();
    expect(lerParamCorretor(undefined)).toBeNull();
    expect(lerParamCorretor("x".repeat(129))).toBeNull();
  });

  it("corretor fora da lista visível não é aceito", () => {
    const lista = [{ id: "a" }, { id: "b" }];
    expect(corretorEscolhidoValido("a", lista)).toBe(true);
    expect(corretorEscolhidoValido("c", lista)).toBe(false);
    expect(corretorEscolhidoValido(null, lista)).toBe(true);
  });

  it("opções começam por 'Todos os corretores' e levam a contagem de conversas", () => {
    const opcoes = opcoesCorretor([{ id: "a", nome: "Ana", conversas: 3 }, { id: "b", nome: "  ", conversas: 0 }]);
    expect(opcoes[0]).toEqual({ value: "", label: "Todos os corretores" });
    expect(opcoes[1]).toEqual({ value: "a", label: "Ana", count: 3 });
    expect(opcoes[2].label).toBe("Corretor sem nome");
  });

  it("estado vazio só aparece com filtro aplicado e nenhuma conversa", () => {
    expect(mensagemSemConversasDoCorretor(0, true)).toBe("Nenhuma conversa deste corretor");
    expect(mensagemSemConversasDoCorretor(0, false)).toBeNull();
    expect(mensagemSemConversasDoCorretor(2, true)).toBeNull();
  });
});
