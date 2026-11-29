import { describe, expect, it } from "vitest";

import { DEFAULT_RESPONSE_GUARD_SETTINGS, parseResponseGuardSettings, validateResponseGuardSettings } from "./response-guard-settings";

describe("configuração do vigia de cliente esperando", () => {
  it("sem valor salvo vem ligado com 15, 45, 120 e 240 min", () => {
    expect(parseResponseGuardSettings(null)).toEqual(DEFAULT_RESPONSE_GUARD_SETTINGS);
    expect(DEFAULT_RESPONSE_GUARD_SETTINGS).toMatchObject({ enabled: true, brokerMinutes: 15, teamMinutes: 45, directorMinutes: 120, redistributeMinutes: 240 });
  });

  it("valor parcial completa com os padrões e valor quebrado volta aos padrões", () => {
    expect(parseResponseGuardSettings(JSON.stringify({ autoRedistribute: false }))).toMatchObject({ autoRedistribute: false, brokerMinutes: 15 });
    expect(parseResponseGuardSettings("{quebrado")).toEqual(DEFAULT_RESPONSE_GUARD_SETTINGS);
    expect(parseResponseGuardSettings(JSON.stringify({ brokerMinutes: 60, teamMinutes: 30 }))).toEqual(DEFAULT_RESPONSE_GUARD_SETTINGS);
  });

  it("recusa tempos fora de ordem", () => {
    const result = validateResponseGuardSettings({ ...DEFAULT_RESPONSE_GUARD_SETTINGS, teamMinutes: 10 });
    expect(result).toEqual({ ok: false, error: "Os tempos precisam crescer: corretor, equipe, direção e redistribuição." });
    expect(validateResponseGuardSettings(DEFAULT_RESPONSE_GUARD_SETTINGS).ok).toBe(true);
  });
});
