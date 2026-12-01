import { describe, expect, it } from "vitest";

import { isPlaceholderLeadName, profileNameToReplace, recoveredFirstTouch, recoveredQualificationText, templateGreetingName } from "./recovered-qualification-core";

const now = new Date("2026-12-01T15:00:00Z");
const hoursAgo = (hours: number) => new Date(now.getTime() - hours * 60 * 60_000);

describe("qualificar leads recuperados", () => {
  it("mensagem livre só dentro das 24 h e com o número conectado", () => {
    const connected = hoursAgo(30);
    expect(recoveredFirstTouch(hoursAgo(2), now, connected)).toBe("free");
    expect(recoveredFirstTouch(hoursAgo(23.5), now, connected)).toBe("free");
    expect(recoveredFirstTouch(hoursAgo(23.9), now, connected)).toBe("template");
    expect(recoveredFirstTouch(hoursAgo(60), now, connected)).toBe("template");
    expect(recoveredFirstTouch(null, now, connected)).toBe("template");
  });

  it("mensagem que veio pelo histórico (número fora) não abre a janela", () => {
    // Conectou há 1 h; o cliente escreveu há 2 h, com o número fora do CRM.
    expect(recoveredFirstTouch(hoursAgo(2), now, hoursAgo(1))).toBe("template");
    expect(recoveredFirstTouch(hoursAgo(2), now, null)).toBe("template");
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
