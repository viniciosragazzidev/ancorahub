import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const execute = vi.fn();
vi.mock("@/shared/db", () => ({ getDatabase: () => ({ execute }) }));

import { countFromResult, INTERNAL_CHAT_TABLES, isInternalChatReady, resetInternalChatReadinessForTests } from "./readiness";

describe("chat interno: tabelas no banco (SQL 0247)", () => {
  beforeEach(() => {
    execute.mockReset();
    resetInternalChatReadinessForTests();
  });

  it("lê a contagem nos dois formatos de resultado do driver", () => {
    expect(countFromResult([{ total: 4 }])).toBe(4);
    expect(countFromResult({ rows: [{ total: "2" }] })).toBe(2);
    expect(countFromResult(null)).toBe(0);
  });

  it("sem as quatro tabelas, o chat fica desligado e não pergunta de novo no mesmo minuto", async () => {
    execute.mockResolvedValueOnce([{ total: 0 }]);
    expect(await isInternalChatReady()).toBe(false);
    expect(await isInternalChatReady()).toBe(false);
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it("com as quatro tabelas, liga e guarda o sim", async () => {
    execute.mockResolvedValueOnce([{ total: INTERNAL_CHAT_TABLES.length }]);
    expect(await isInternalChatReady()).toBe(true);
    expect(await isInternalChatReady()).toBe(true);
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it("consulta que falha conta como não pronto (nunca derruba a página)", async () => {
    execute.mockRejectedValueOnce(new Error("relation does not exist"));
    expect(await isInternalChatReady()).toBe(false);
  });
});
