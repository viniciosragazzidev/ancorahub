import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/shared/db", () => ({ getDatabase: vi.fn(), schema: {} }));
vi.mock("@/features/system-settings/queries", () => ({ getSystemSetting: vi.fn() }));
vi.mock("./connection-service", () => ({ WAHA_CONNECTIONS_FEATURE: "x" }));
vi.mock("./inbound", () => ({ ingestWahaWebhook: vi.fn() }));
vi.mock("./relay-client", () => ({ getWahaChats: vi.fn(), getWahaMessageHistory: vi.fn() }));

import { syncConnectionOffset } from "./sync";

describe("reconciliação WAHA percorre todas as conexões (03/12)", () => {
  it("com 37 conexões, minuto a minuto alterna entre a primeira e a segunda página", () => {
    const minute = (n: number) => new Date(n * 60_000);
    expect(syncConnectionOffset(37, minute(0))).toBe(0);
    expect(syncConnectionOffset(37, minute(1))).toBe(20);
    expect(syncConnectionOffset(37, minute(2))).toBe(0);
  });

  it("até 20 conexões, sempre do começo", () => {
    expect(syncConnectionOffset(20, new Date(5 * 60_000))).toBe(0);
    expect(syncConnectionOffset(0, new Date())).toBe(0);
  });
});
