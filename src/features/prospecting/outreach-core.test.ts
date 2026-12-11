import { describe, expect, it } from "vitest";

import { coldGapMs, defaultOutreach, FIRST_VARIANTS, reminderMessage, variantOf, firstOutreachMessage, freeSlots, inSendWindow, isOptOut, nextSendText, outreachDestination, slotLong, slotShort, slotSpoken } from "./outreach-core";

// Quinta, 10/12/2026, 10h em São Paulo (13h UTC).
const thursday10 = new Date("2026-12-10T13:00:00Z");

describe("abordagem da Sasá", () => {
  it("só manda dentro da janela, no horário de São Paulo", () => {
    expect(inSendWindow("weekdays_9_18", thursday10)).toBe(true);
    expect(inSendWindow("weekdays_9_18", new Date("2026-12-10T21:30:00Z"))).toBe(false); // 18h30
    expect(inSendWindow("weekdays_9_18", new Date("2026-12-12T13:00:00Z"))).toBe(false); // sábado
    expect(inSendWindow("mon_sat_9_18", new Date("2026-12-12T13:00:00Z"))).toBe(true);
  });

  it("diz quando a próxima mensagem sai", () => {
    expect(nextSendText("weekdays_9_18", thursday10)).toBe("Sai hoje até 18h");
    expect(nextSendText("weekdays_9_18", new Date("2026-12-10T22:00:00Z"))).toBe("Sai amanhã a partir das 9h");
    expect(nextSendText("weekdays_9_18", new Date("2026-12-11T22:00:00Z"))).toBe("Sai segunda a partir das 9h");
    expect(nextSendText("weekdays_9_18", new Date("2026-12-10T10:00:00Z"))).toBe("Sai hoje a partir das 9h"); // 7h
  });

  it("oferece só horários livres, 3 h depois de agora, sem repetir o marcado", () => {
    const slots = defaultOutreach("n1").slots;
    const free = freeSlots(slots, [new Date("2026-12-10T17:00:00Z")], thursday10, 4);
    // 10h: a partir das 13h; 14h está marcado; sobram 15h e 16h de quinta, depois sexta 10h e 11h.
    expect(free.map((d) => slotShort(d))).toEqual(["Qui 10 dez, 15h", "Qui 10 dez, 16h", "Sex 11 dez, 10h", "Sex 11 dez, 11h"]);
    const noFriday = freeSlots({ ...slots, "5": null }, [], new Date("2026-12-10T21:00:00Z"), 1);
    expect(slotShort(noFriday[0])).toBe("Seg 14 dez, 10h");
  });

  it("escreve o horário como a Sasá fala", () => {
    expect(slotLong("2026-12-10T17:00:00Z")).toBe("quinta, 10 dez, 14h");
    expect(slotSpoken("2026-12-10T17:00:00Z")).toBe("quinta às 14h");
  });

  it("reconhece quem pede para sair, sem pegar conversa normal", () => {
    expect(isOptOut("SAIR")).toBe(true);
    expect(isOptOut("parar.")).toBe(true);
    expect(isOptOut("Não quero receber essas mensagens")).toBe(true);
    expect(isOptOut("pode tirar meu número")).toBe(false);
    expect(isOptOut("tira meu numero daí")).toBe(true);
    expect(isOptOut("Vou sair agora, falo depois")).toBe(false);
  });

  it("acha o WhatsApp e se apresenta como consultora, com saída fácil", () => {
    expect(outreachDestination({ whatsapp: "(21) 98765-4321", phone: null })).toBe("5521987654321");
    expect(outreachDestination({ whatsapp: null, phone: "+55 21 3333-4444" })).toBeNull();
    expect(outreachDestination({ whatsapp: null, phone: "123" })).toBeNull();
    const morning = new Date("2026-12-11T13:00:00Z");
    const text = firstOutreachMessage("Restaurante Vamo", { variant: 0, now: morning });
    expect(text.startsWith("Bom dia, tudo bem? 😊 É do Restaurante Vamo?")).toBe(true);
    expect(text).toContain("Meu nome é Camila, sou representante da Corretora Âncora Saúde");
    expect(text.split("\n\n").length).toBe(6);
    for (let v = 0; v < FIRST_VARIANTS; v += 1) {
      const variant = firstOutreachMessage("Restaurante Vamo", { variant: v, signer: "Juliana", now: new Date("2026-12-11T19:00:00Z") });
      expect(variant).toContain("Juliana");
      expect(variant).toContain("Corretora Âncora Saúde");
      expect(variant.startsWith("Boa tarde")).toBe(true);
      expect(variant).not.toMatch(/assistente|virtual|robô|Sasá|—/i);
      expect(variant).toMatch(/não (quiser|queira) receber|preferir não receber/);
    }
    expect(new Set(Array.from({ length: FIRST_VARIANTS }, (_, v) => firstOutreachMessage("X", { variant: v })))).toHaveProperty("size", FIRST_VARIANTS);
    expect(reminderMessage({ variant: 1, signer: "Juliana" })).toContain("Juliana da Corretora Âncora Saúde");
    expect(variantOf("abc", 4)).toBe(variantOf("abc", 4));
    
  });

  it("sorteia a espera entre mensagens frias dentro da faixa, variando de um envio para outro", () => {
    expect(coldGapMs("5_10", null)).toBe(5 * 60_000);
    const gaps = Array.from({ length: 50 }, (_, i) => coldGapMs("5_10", new Date(Date.UTC(2026, 11, 11, 13, i * 7, i * 13))));
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(5 * 60_000);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(10 * 60_000);
    expect(new Set(gaps).size).toBeGreaterThan(30);
    const at = new Date("2026-12-11T14:03:11Z");
    expect(coldGapMs("10_20", at)).toBe(coldGapMs("10_20", at));
    expect(coldGapMs(undefined, at)).toBe(coldGapMs("5_10", at));
  });
});

describe("áudio para a empresa", () => {
  it("roteiro leva o nome da empresa e quem assina, sem travessão e dentro do limite", async () => {
    const { audioScript, AUDIO_MAX_CHARS } = await import("./outreach-core");
    const text = audioScript("Restaurante Vamo", "Camila");
    expect(text).toContain("Restaurante Vamo");
    expect(text).toContain("Camila, da Corretora Âncora Saúde");
    expect(text).not.toContain("—");
    expect(text.length).toBeLessThanOrEqual(AUDIO_MAX_CHARS);
  });
  it("estima segundos e formata o relógio", async () => {
    const { audioSeconds, clockOf } = await import("./outreach-core");
    expect(audioSeconds(400)).toBe(25);
    expect(clockOf(25)).toBe("0:25");
    expect(clockOf(71.4)).toBe("1:11");
  });
  it("só aceita OGG com Opus", async () => {
    const { isOggOpus } = await import("./outreach-core");
    const ogg = new Uint8Array(128);
    ogg.set([..."OggS"].map((c) => c.charCodeAt(0)), 0);
    ogg.set([..."OpusHead"].map((c) => c.charCodeAt(0)), 28);
    expect(isOggOpus(ogg)).toBe(true);
    const mp3 = new Uint8Array(128);
    mp3.set([0x49, 0x44, 0x33], 0);
    expect(isOggOpus(mp3)).toBe(false);
  });
  it("vozes: femininas em português; sem nenhuma em português, as femininas", async () => {
    const { prospectingVoices } = await import("./outreach-core");
    const voices = [
      { id: "1", name: "Rafael", gender: "male", language: "pt-BR" },
      { id: "2", name: "Lia", gender: "female", language: "pt-BR" },
      { id: "3", name: "Rachel", gender: "female", language: "en" },
    ];
    expect(prospectingVoices(voices).map((v) => v.id)).toEqual(["2"]);
    expect(prospectingVoices(voices.filter((v) => v.id !== "2")).map((v) => v.id)).toEqual(["3"]);
  });
});

describe("nome falado da empresa", () => {
  it("tira a forma jurídica e acerta o artigo", async () => {
    const { ofCompany } = await import("./outreach-core");
    expect(ofCompany("Grupo Epicus Outlier Clínica Integrada Ltda.")).toBe("do Grupo Epicus Outlier Clínica Integrada");
    expect(ofCompany("Clínica Bem Estar LTDA")).toBe("da Clínica Bem Estar");
    expect(ofCompany("Restaurante Vamo")).toBe("do Restaurante Vamo");
  });
});

describe("primeira mensagem com artigo certo", () => {
  it("do Bistrô, da Pizzaria", async () => {
    const { firstOutreachMessage } = await import("./outreach-core");
    for (let v = 0; v < 4; v += 1) {
      expect(firstOutreachMessage("Bistrô Ouvidor", { variant: v })).toContain("do Bistrô Ouvidor?");
      expect(firstOutreachMessage("Pizzaria Bella Ltda", { variant: v })).toContain("da Pizzaria Bella?");
    }
  });
});

describe("só empresa com celular", () => {
  it("reconhece celular e escolhe o número da Sasá", async () => {
    const { isMobile, pickMobile, readSite } = await import("./core");
    expect(isMobile("(21) 2286-5435")).toBe(false);
    expect(isMobile("+55 21 99385-7417")).toBe(true);
    expect(pickMobile({ whatsapp: null, phone: "(21) 2286-5435" })).toBeNull();
    expect(pickMobile({ whatsapp: null, phone: "(21) 2286-5435", siteMobiles: ["5521987654321"] })).toBe("5521987654321");
    expect(pickMobile({ whatsapp: "552136138103", phone: "(21) 3613-8103" })).toBe("552136138103");
    expect(readSite("Contato: (21) 98765-4321 | Tel (21) 2286-5435").mobiles).toEqual(["5521987654321"]);
  });
  it("fixo não vira destino", async () => {
    const { outreachDestination } = await import("./outreach-core");
    expect(outreachDestination({ whatsapp: null, phone: "(21) 2286-5435" })).toBeNull();
    expect(outreachDestination({ whatsapp: null, phone: "(21) 99385-7417" })).toBe("5521993857417");
  });
});
