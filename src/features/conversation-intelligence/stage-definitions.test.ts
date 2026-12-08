import { describe, expect, it } from "vitest";

import { SECOND_OPINION_SYSTEM_PROMPT, stageDefinitionsText } from "./second-opinion-core";

describe("definições das etapas para a IA", () => {
  it("Em análise é a operadora analisando, não o cliente", () => {
    const text = stageDefinitionsText(["negotiation", "under_analysis"]);
    expect(text).toContain("under_analysis: a proposta nova já foi montada e enviada à operadora");
    expect(text).toContain("O cliente analisar a proposta é Negociação");
  });

  it("a segunda leitura recusa Em análise sem proposta na operadora", () => {
    expect(SECOND_OPINION_SYSTEM_PROMPT).toContain("a etapa é Em análise e não há prova de que a proposta foi enviada à operadora");
    expect(SECOND_OPINION_SYSTEM_PROMPT).toContain("under_analysis:");
  });
});
