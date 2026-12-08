import { describe, expect, it } from "vitest";

import { emptyRequestData } from "./contracts";
import { fillMissing } from "./reread-core";

describe("releitura das propostas antigas", () => {
  it("completa só o vazio e nunca troca o que já foi conferido", () => {
    const current = { ...emptyRequestData(), holderName: "Ana Souza", carrierName: "Amil", monthlyValue: 300 };
    const fresh = { ...emptyRequestData(), holderName: "ANA S.", carrierName: "Amil Dental", planName: "Dental K25 Nac R PF", planType: "individual" as const, monthlyValue: 280, coverageStartDate: "2026-12-10" };
    const { data, filled } = fillMissing(current, fresh);
    expect(data.holderName).toBe("Ana Souza");
    expect(data.carrierName).toBe("Amil");
    expect(data.monthlyValue).toBe(300);
    expect(data.planName).toBe("Dental K25 Nac R PF");
    expect(data.planType).toBe("individual");
    expect(data.coverageStartDate).toBe("2026-12-10");
    expect(filled).toEqual(["planName", "planType", "coverageStartDate"]);
  });
});
