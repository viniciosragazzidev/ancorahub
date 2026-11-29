import { describe, expect, it } from "vitest";

import { last30Days, shortLinkUrl } from "./links-1a1";

describe("links rastreáveis 1:1 (29/11/2026)", () => {
  it("monta os 30 dias até hoje com zero nos dias sem clique", () => {
    const days = last30Days([{ day: "2026-11-29", clicks: 58 }, { day: "2026-11-01", clicks: 3 }], new Date("2026-11-29T15:00:00-03:00"));
    expect(days).toHaveLength(30);
    expect(days[0]).toEqual({ day: "2026-10-31", clicks: 0 });
    expect(days[1]).toEqual({ day: "2026-11-01", clicks: 3 });
    expect(days.at(-1)).toEqual({ day: "2026-11-29", clicks: 58 });
  });

  it("o link curto usa a base sem barra no fim", () => {
    expect(shortLinkUrl("https://crm.ancorasaude.cloud/", "ig-bio")).toBe("https://crm.ancorasaude.cloud/r/ig-bio");
  });
});
