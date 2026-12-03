import { describe, expect, it } from "vitest";
import { managerUnitsSettingKey, parseManagerUnits } from "./manager-units";

describe("outras unidades do gestor", () => {
  it("chave por empresa e pessoa", () => {
    expect(managerUnitsSettingKey("t1", "u1")).toBe("manager_units:t1:u1");
  });
  it("lê a lista e ignora lixo", () => {
    expect(parseManagerUnits('["a","b","a",3,""]')).toEqual(["a", "b"]);
    expect(parseManagerUnits("nada")).toEqual([]);
    expect(parseManagerUnits(null)).toEqual([]);
  });
});
