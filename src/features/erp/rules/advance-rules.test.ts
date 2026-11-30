import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/shared/db", () => ({ getDatabase: vi.fn(), schema: {} }));
vi.mock("@/features/system-settings/queries", () => ({ getSystemSetting: vi.fn(), setSystemSetting: vi.fn() }));
vi.mock("@/features/post-sale/conversation-sale-queries", () => ({ loadSaleCatalog: vi.fn() }));
vi.mock("@/features/operator-catalog/queries", () => ({ listCarriersForSelect: vi.fn() }));

import {
  avaliarAdiantamento,
  decidirPreparoAdiantamento,
  descreverLimite,
  limiteAdiantamento,
  normalizarExcecao,
  parseAdvanceRules,
  parseBond,
  resolverRegraAdiantamento,
  upsertAdvanceRule,
  type AdvanceRule,
} from "./advance-rules";
import { getBrokerBond, isBrokerBondReady, resetBrokerBondCacheForTests } from "./advance-rules-server";

function rule(partial: Partial<AdvanceRule>): AdvanceRule {
  return {
    id: crypto.randomUUID(),
    carrierId: "op-a",
    carrierName: "Operadora A",
    planId: null,
    planName: null,
    audience: "todos",
    effect: "total",
    updatedAt: "2026-11-30T10:00:00.000Z",
    updatedBy: null,
    ...partial,
  };
}

const sale = { carrierId: "op-a", planId: "plano-1" };
const parcelas = [{ monthNumber: 1, amountCents: 48_000 }, { monthNumber: 2, amountCents: 30_000 }, { monthNumber: 3, amountCents: 22_000 }];

describe("resolverRegraAdiantamento", () => {
  it("sem regra da operadora: livre", () => {
    expect(resolverRegraAdiantamento([rule({ carrierId: "op-b" })], sale, "externo")).toBeNull();
    expect(resolverRegraAdiantamento([rule({})], { carrierId: null, planId: null }, null)).toBeNull();
  });

  it("plano vence operadora", () => {
    const operadora = rule({ effect: "nenhum" });
    const plano = rule({ planId: "plano-1", planName: "Essencial", effect: "primeira" });
    expect(resolverRegraAdiantamento([operadora, plano], sale, null)?.id).toBe(plano.id);
    // Outro plano da mesma operadora: vale a regra da operadora.
    expect(resolverRegraAdiantamento([operadora, plano], { carrierId: "op-a", planId: "plano-2" }, null)?.id).toBe(operadora.id);
  });

  it("interno/externo vence todos; sem vínculo só pega todos", () => {
    const todos = rule({ effect: "total" });
    const externos = rule({ audience: "externo", effect: "primeira" });
    const internos = rule({ audience: "interno", effect: "nenhum" });
    const rules = [todos, externos, internos];
    expect(resolverRegraAdiantamento(rules, sale, "externo")?.id).toBe(externos.id);
    expect(resolverRegraAdiantamento(rules, sale, "interno")?.id).toBe(internos.id);
    expect(resolverRegraAdiantamento(rules, sale, null)?.id).toBe(todos.id);
    // Só existe regra de externos: interno e sem vínculo ficam livres.
    expect(resolverRegraAdiantamento([externos], sale, "interno")).toBeNull();
    expect(resolverRegraAdiantamento([externos], sale, null)).toBeNull();
  });

  it("plano + todos vence operadora + externos (plano pesa mais)", () => {
    const planoTodos = rule({ planId: "plano-1", effect: "total" });
    const operadoraExternos = rule({ audience: "externo", effect: "nenhum" });
    expect(resolverRegraAdiantamento([planoTodos, operadoraExternos], sale, "externo")?.id).toBe(planoTodos.id);
  });

  it("empate: a mais recente", () => {
    const antiga = rule({ updatedAt: "2026-11-01T00:00:00.000Z" });
    const nova = rule({ updatedAt: "2026-11-30T00:00:00.000Z" });
    expect(resolverRegraAdiantamento([antiga, nova], sale, null)?.id).toBe(nova.id);
  });
});

describe("limiteAdiantamento e avaliarAdiantamento", () => {
  it("total soma as parcelas; primeira pega a 1ª", () => {
    expect(limiteAdiantamento(rule({ effect: "total" }), parcelas)).toEqual({ kind: "limite", cents: 100_000, basis: "total" });
    expect(limiteAdiantamento(rule({ effect: "primeira" }), [...parcelas].reverse())).toEqual({ kind: "limite", cents: 48_000, basis: "primeira" });
  });

  it("nenhum e sem parcelas", () => {
    expect(limiteAdiantamento(rule({ effect: "nenhum" }), parcelas)).toEqual({ kind: "nenhum" });
    expect(limiteAdiantamento(rule({ effect: "total" }), [])).toEqual({ kind: "sem_parcelas", basis: "total" });
    expect(limiteAdiantamento(null, parcelas)).toEqual({ kind: "livre" });
  });

  it("dentro, acima, nenhum e sem parcelas", () => {
    const limite = limiteAdiantamento(rule({ effect: "primeira" }), parcelas);
    expect(avaliarAdiantamento(limite, 48_000)).toEqual({ status: "dentro", limitCents: 48_000 });
    expect(avaliarAdiantamento(limite, 48_001)).toEqual({ status: "bloqueado", motivo: "acima", limitCents: 48_000 });
    expect(avaliarAdiantamento(limite, null)).toEqual({ status: "dentro", limitCents: 48_000 });
    expect(avaliarAdiantamento({ kind: "nenhum" }, 100)).toMatchObject({ status: "bloqueado", motivo: "nenhum" });
    expect(avaliarAdiantamento({ kind: "sem_parcelas", basis: "total" }, 100)).toMatchObject({ status: "bloqueado", motivo: "sem_parcelas" });
    expect(avaliarAdiantamento({ kind: "livre" }, 9_999_999)).toEqual({ status: "livre" });
  });

  it("descreve o limite como o formulário mostra", () => {
    const r = rule({ planId: "plano-1", planName: "Essencial", audience: "externo", effect: "primeira" });
    // Intl usa espaço não separável depois do R$.
    expect(descreverLimite(r, limiteAdiantamento(r, parcelas)).replace(/\s/g, " ")).toBe("Até R$ 480,00 · 1ª parcela · regra Operadora A · Essencial · externos");
    expect(descreverLimite(null, { kind: "livre" })).toContain("livre");
  });
});

describe("decidirPreparoAdiantamento (servidor ao preparar)", () => {
  const acima = { status: "bloqueado" as const, motivo: "acima" as const, limitCents: 48_000 };

  it("livre e dentro seguem sem exceção", () => {
    expect(decidirPreparoAdiantamento({ check: { status: "livre" }, director: false, exception: null })).toEqual({ ok: true, exception: null });
    expect(decidirPreparoAdiantamento({ check: { status: "dentro", limitCents: 1 }, director: false, exception: "qualquer" })).toEqual({ ok: true, exception: null });
  });

  it("bloqueado: quem não é diretor não libera, nem com motivo", () => {
    const result = decidirPreparoAdiantamento({ check: acima, director: false, exception: "motivo bem explicado" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain("Só o diretor");
  });

  it("bloqueado: diretor precisa escrever o motivo", () => {
    const semMotivo = decidirPreparoAdiantamento({ check: acima, director: true, exception: "  ok " });
    expect(semMotivo.ok).toBe(false);
    if (!semMotivo.ok) expect(semMotivo.message).toContain("Escreva o motivo");
    expect(decidirPreparoAdiantamento({ check: acima, director: true, exception: "  Combinado   com a direção " })).toEqual({ ok: true, exception: "Combinado com a direção" });
  });

  it("regra sem adiantamento também bloqueia", () => {
    const result = decidirPreparoAdiantamento({ check: { status: "bloqueado", motivo: "nenhum", limitCents: 0 }, director: false, exception: null });
    expect(result).toMatchObject({ ok: false });
  });
});

describe("guardar regras e vínculo", () => {
  it("lê o JSON guardado sem quebrar e troca a regra de mesmo alvo", () => {
    const a = rule({ effect: "total" });
    expect(parseAdvanceRules("não é json")).toEqual([]);
    expect(parseAdvanceRules(JSON.stringify([a, { id: "ruim" }, a]))).toEqual([a]);
    const b = rule({ effect: "nenhum" });
    expect(upsertAdvanceRule([a], b)).toEqual([b]);
    const outra = rule({ audience: "externo" });
    expect(upsertAdvanceRule([a], outra)).toEqual([a, outra]);
  });

  it("vínculo só interno ou externo; motivo curto não vale", () => {
    expect(parseBond("interno")).toBe("interno");
    expect(parseBond("INTERNO")).toBeNull();
    expect(parseBond(null)).toBeNull();
    expect(normalizarExcecao("abc")).toBeNull();
  });

  it("sem a coluna (migração não rodou): vínculo null, sem consultar broker_profiles", async () => {
    resetBrokerBondCacheForTests();
    const execute = vi.fn(async () => [{ ready: false }]);
    const db = { execute } as never;
    expect(await isBrokerBondReady(db)).toBe(false);
    expect(await getBrokerBond(db, "tenant", "user")).toBeNull();
    // Só as consultas de existência da coluna; nenhuma leitura do vínculo.
    expect(execute).toHaveBeenCalledTimes(2);
  });

  it("consulta de existência falhando também vira null", async () => {
    resetBrokerBondCacheForTests();
    const db = { execute: vi.fn(async () => { throw new Error("boom"); }) } as never;
    expect(await getBrokerBond(db, "tenant", "user")).toBeNull();
  });

  it("com a coluna: lê o vínculo", async () => {
    resetBrokerBondCacheForTests();
    const execute = vi.fn()
      .mockResolvedValueOnce([{ ready: true }])
      .mockResolvedValueOnce([{ vinculo: "externo" }]);
    expect(await getBrokerBond({ execute } as never, "tenant", "user")).toBe("externo");
    resetBrokerBondCacheForTests();
  });
});
