import { describe, expect, it } from "vitest";
import { directorReading } from "./negotiations-dashboard";

describe("directorReading", () => {
  const base = { directorAttention: null, directorAction: null, directorBrief: null, summary: null };
  it("mostra a ação da direção quando a IA pede atenção", () => {
    expect(directorReading({ ...base, directorAttention: "ACT", directorAction: "Cobrar o corretor", directorBrief: "Venda parada" })).toBe("Cobrar o corretor");
  });
  it("sem ação, mostra a leitura para a direção e depois o resumo", () => {
    expect(directorReading({ ...base, directorAttention: "NONE", directorAction: "x", directorBrief: "Venda bem encaminhada" })).toBe("Venda bem encaminhada");
    expect(directorReading({ ...base, summary: "Cliente mandou documentos" })).toBe("Cliente mandou documentos");
    expect(directorReading(base)).toBe("A IA ainda não leu esta conversa.");
  });
});
