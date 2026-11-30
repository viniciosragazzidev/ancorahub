import { describe, expect, it, vi } from "vitest";

vi.mock("@/features/system-settings/queries", () => ({ getSystemSetting: vi.fn(async () => undefined) }));

import { aiAgentsEnabledKey, isAiAgentsEnabled, overlayIfEnabled } from "./hot";

const on = async () => "true";
const off = async () => undefined;

describe("chave dos Agentes (ausente = desligada)", () => {
  it("lê a chave da empresa e só liga com 'true'", async () => {
    expect(aiAgentsEnabledKey("t1")).toBe("ai_agents_enabled_t1");
    expect(await isAiAgentsEnabled("t1", off)).toBe(false);
    expect(await isAiAgentsEnabled("t1", async () => "false")).toBe(false);
    expect(await isAiAgentsEnabled("t1", async () => " TRUE ")).toBe(true);
    expect(await isAiAgentsEnabled("t1", async () => { throw new Error("db fora"); })).toBe(false);
  });
  it("sem a chave no banco (padrão de produção), fica desligada", async () => {
    expect(await isAiAgentsEnabled("t1")).toBe(false);
  });
});

describe("overlayIfEnabled: à prova de falha no caminho quente", () => {
  const fallback = { texto: "o de hoje" };

  it("desligada: devolve o valor de hoje e nem chama o encaixe (nenhum import novo)", async () => {
    const run = vi.fn(async () => ({ texto: "outro" }));
    expect(await overlayIfEnabled("t1", fallback, run, { label: "x", read: off })).toBe(fallback);
    expect(run).not.toHaveBeenCalled();
  });

  it("ligada: o encaixe lança → valor de hoje", async () => {
    const result = await overlayIfEnabled("t1", fallback, async () => { throw new Error("boom"); }, { label: "x", read: on });
    expect(result).toBe(fallback);
  });

  it("ligada: o encaixe demora mais que o teto → valor de hoje, sem esperar", async () => {
    const started = Date.now();
    const result = await overlayIfEnabled("t1", fallback, () => new Promise((resolve) => setTimeout(() => resolve({ texto: "tarde" }), 2_000)), { label: "x", read: on, timeoutMs: 30 });
    expect(result).toBe(fallback);
    expect(Date.now() - started).toBeLessThan(1_000);
  });

  it("ligada: o encaixe devolve lixo → valor de hoje", async () => {
    const accept = (value: unknown) => typeof (value as { texto?: unknown } | null)?.texto === "string";
    expect(await overlayIfEnabled("t1", fallback, async () => null as never, { label: "x", read: on, accept })).toBe(fallback);
    expect(await overlayIfEnabled("t1", fallback, async () => 42 as never, { label: "x", read: on, accept })).toBe(fallback);
    expect(await overlayIfEnabled("t1", fallback, async () => ({ texto: 7 }) as never, { label: "x", read: on, accept })).toBe(fallback);
  });

  it("ligada e tudo certo: usa o valor do encaixe", async () => {
    expect(await overlayIfEnabled("t1", fallback, async () => ({ texto: "do agente" }), { label: "x", read: on })).toEqual({ texto: "do agente" });
  });
});
