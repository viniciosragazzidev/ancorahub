import { describe, expect, it } from "vitest";

import { GUIDE_HINTS, SASA_TIPS, guideSlug } from "./catalog";
import { maxHints, nextSasaDelay, periodicHintDue, placeHint } from "./engine";
import { parseGuidedTips, serializeGuidedTips, withSeen } from "./state";

describe("catálogo das dicas", () => {
  it("tem ids únicos e textos sem travessão", () => {
    const ids = [...Object.values(GUIDE_HINTS).flat(), ...Object.values(SASA_TIPS).flat()].map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    const text = JSON.stringify([GUIDE_HINTS, SASA_TIPS]);
    expect(text).not.toContain("—");
  });

  it("traz as dicas aprovadas por papel", () => {
    expect(SASA_TIPS.supervisor).toHaveLength(14);
    expect(SASA_TIPS.broker).toHaveLength(10);
    expect(SASA_TIPS.manager).toHaveLength(10);
    expect(SASA_TIPS.director).toHaveLength(10);
    expect(SASA_TIPS.supervisor[0]!.go).toEqual({ label: "Ir para Leads Listagens", href: "/leads?fonte=listagem", next: { anchor: "Importar leads", text: "Toque em Importar leads e suba a planilha." } });
  });

  it("usa o primeiro nome da âncora com vírgula e separa o seletor do título", () => {
    const period = GUIDE_HINTS.supervisor.find((hint) => hint.title === "Hoje, Semana, Mês");
    expect(period?.anchor).toBe("Hoje");
    const search = GUIDE_HINTS.supervisor.find((hint) => hint.title === "Busca");
    expect(search?.anchor.startsWith("css:input")).toBe(true);
    expect(guideSlug("Plantão da equipe")).toBe("plantao-da-equipe");
  });
});

describe("regras de quando aparecem", () => {
  it("limita a 4 no computador e 1 no celular, contando a Sasá", () => {
    expect(maxHints(false, false)).toBe(4);
    expect(maxHints(false, true)).toBe(3);
    expect(maxHints(true, false)).toBe(1);
    expect(maxHints(true, true)).toBe(0);
  });

  it("depois da primeira visita, uma a cada 3 telas e 5 minutos", () => {
    expect(periodicHintDue(3, 0, 10 * 60_000)).toBe(true);
    expect(periodicHintDue(4, 0, 10 * 60_000)).toBe(false);
    expect(periodicHintDue(6, 9 * 60_000, 10 * 60_000)).toBe(false);
  });

  it("dá à Sasá o respiro de 5 minutos mais o sorteio", () => {
    expect(nextSasaDelay(0, 10 * 60_000, 0)).toBe(60_000);
    expect(nextSasaDelay(10 * 60_000, 10 * 60_000, 1)).toBe(5 * 60_000 + 10 * 60_000);
  });

  it("põe o balão à direita do menu, abaixo na tela e na largura toda no celular", () => {
    const rail = { top: 100, left: 10, right: 60, bottom: 150, width: 50, height: 50 };
    expect(placeHint(rail, { width: 1440, height: 900 }, true)).toEqual({ side: "l", left: 74, top: 100 });
    const button = { top: 800, left: 1400, right: 1430, bottom: 830, width: 30, height: 30 };
    expect(placeHint(button, { width: 1440, height: 900 }, false)).toEqual({ side: "b", left: 1128, width: undefined, bottom: 112 });
    expect(placeHint(rail, { width: 375, height: 812 }, true)).toEqual({ side: "t", left: 12, width: 351, top: 162 });
  });
});

describe("estado salvo", () => {
  it("lê, junta vistos sem repetir e aguenta lixo", () => {
    expect(parseGuidedTips("x")).toEqual({ seen: [], off: false });
    const state = withSeen(parseGuidedTips('{"seen":["a"],"off":true}'), ["a", "b"]);
    expect(state).toEqual({ seen: ["a", "b"], off: true });
    expect(parseGuidedTips(serializeGuidedTips(state))).toEqual(state);
  });
});
