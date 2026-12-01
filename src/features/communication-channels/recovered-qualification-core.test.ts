import { describe, expect, it } from "vitest";

import { isPlaceholderLeadName, profileNameToReplace, recoveredFirstTouch, recoveredQualificationText, templateGreetingName } from "./recovered-qualification-core";

const now = new Date("2026-12-01T15:00:00Z");
const hoursAgo = (hours: number) => new Date(now.getTime() - hours * 60 * 60_000);

describe("qualificar leads recuperados", () => {
  it("mensagem livre só dentro das 24 h", () => {
    expect(recoveredFirstTouch(hoursAgo(2), now)).toBe("free");
    expect(recoveredFirstTouch(hoursAgo(23.5), now)).toBe("free");
    expect(recoveredFirstTouch(hoursAgo(23.9), now)).toBe("template");
    expect(recoveredFirstTouch(hoursAgo(60), now)).toBe("template");
    expect(recoveredFirstTouch(null, now)).toBe("template");
  });

  it("troca só o nome provisório", () => {
    expect(isPlaceholderLeadName("Lead WhatsApp anúncio (7276)")).toBe(true);
    expect(isPlaceholderLeadName("Maria")).toBe(false);
    expect(profileNameToReplace("Lead WhatsApp anúncio (7276)", "  Maria  Souza ")).toBe("Maria Souza");
    expect(profileNameToReplace("Lead WhatsApp anúncio (7276)", "😀")).toBeNull();
    expect(profileNameToReplace("Maria", "Outra")).toBeNull();
  });

  it("nunca cumprimenta pelo nome provisório", () => {
    expect(templateGreetingName("Lead WhatsApp anúncio (7276)")).toBe("Cliente");
    expect(templateGreetingName("Maria Souza")).toBe("Maria");
  });

  it("escreve o resultado", () => {
    expect(recoveredQualificationText({ free: 12, template: 28, failed: 1, skipped: 3 })).toBe("A IA começou com 40 leads: 12 por mensagem livre, 28 por template. 1 não aceitou o envio e foi para distribuição. 3 já estavam em atendimento e ficaram com o corretor.");
  });
});
