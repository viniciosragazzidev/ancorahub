import { describe, expect, it } from "vitest";

import { chaveAvisoPlantaoSemWhatsapp, plantonistasDeHoje, resumirWhatsAppDoPlantao, type EscalaHojeLinha } from "./plantao-hoje";

// 30/11/2026 é segunda-feira (dia 1).
const HOJE = "2026-11-30";

function linha(parcial: Partial<EscalaHojeLinha>): EscalaHojeLinha {
  return {
    id: parcial.id ?? `a-${Math.random()}`,
    scheduleId: "manha",
    scheduleName: "Plantão manhã",
    scheduleTimezone: "America/Sao_Paulo",
    scheduleValidFrom: new Date("2026-01-01T00:00:00Z"),
    scheduleValidUntil: null,
    brokerId: "b1",
    brokerName: "Ana Souza",
    dayOfWeek: 1,
    startsAt: "09:00",
    endsAt: "13:00",
    validFrom: new Date("2026-01-01T00:00:00Z"),
    validUntil: null,
    dutyDate: null,
    pausedAt: null,
    status: "active",
    ...parcial,
  };
}

describe("plantonistasDeHoje", () => {
  it("conta uma vez quem está em dois plantões e junta os nomes", () => {
    const resultado = plantonistasDeHoje([
      linha({ id: "1" }),
      linha({ id: "2", scheduleId: "tarde", scheduleName: "Plantão tarde", startsAt: "13:00", endsAt: "18:00" }),
      linha({ id: "3", brokerId: "b2", brokerName: "Bruno Lima" }),
    ], HOJE, null);
    expect(resultado).toHaveLength(2);
    expect(resultado.find((item) => item.corretorId === "b1")?.plantoes).toEqual(["Plantão manhã", "Plantão tarde"]);
  });

  it("deixa de fora pausado, inativo, outro dia da semana e escala vencida", () => {
    const resultado = plantonistasDeHoje([
      linha({ id: "1", pausedAt: new Date() }),
      linha({ id: "2", brokerId: "b2", status: "inactive" }),
      linha({ id: "3", brokerId: "b3", dayOfWeek: 2 }),
      linha({ id: "4", brokerId: "b4", validUntil: new Date("2026-11-01T00:00:00Z") }),
      linha({ id: "5", brokerId: "b5", scheduleValidUntil: new Date("2026-11-15T00:00:00Z") }),
    ], HOJE, null);
    expect(resultado).toEqual([]);
  });

  it("com escala publicada no dia, a linha datada vale e a semanal do mesmo corretor não duplica", () => {
    const resultado = plantonistasDeHoje([
      linha({ id: "semanal" }),
      linha({ id: "publicada", dutyDate: HOJE }),
      linha({ id: "so-publicada", brokerId: "b9", brokerName: "Carla Dias", dutyDate: HOJE }),
    ], HOJE, new Set(["manha"]));
    expect(resultado.map((item) => item.corretorId).sort()).toEqual(["b1", "b9"]);
  });

  it("sem escala mensal ligada, linha datada não entra", () => {
    expect(plantonistasDeHoje([linha({ id: "x", dutyDate: HOJE })], HOJE, null)).toEqual([]);
  });
});

describe("resumirWhatsAppDoPlantao", () => {
  it("separa conectados e sem WhatsApp com o motivo, e quem caiu vem primeiro", () => {
    const plantonistas = [
      { corretorId: "b1", nome: "Ana", plantoes: ["Manhã"] },
      { corretorId: "b2", nome: "Bruno", plantoes: ["Manhã"] },
      { corretorId: "b3", nome: "Carla", plantoes: ["Tarde"] },
      { corretorId: "b4", nome: "Davi", plantoes: ["Tarde"] },
    ];
    const conexoes = new Map([
      ["b1", { status: "ready", connectedAt: new Date(), updatedAt: new Date() }],
      ["b2", { status: "initializing", connectedAt: null, updatedAt: new Date() }],
      ["b3", { status: "disconnected", connectedAt: new Date("2026-11-20T00:00:00Z"), updatedAt: new Date() }],
    ]);
    const resumo = resumirWhatsAppDoPlantao(HOJE, plantonistas, conexoes);
    expect(resumo.total).toBe(4);
    expect(resumo.conectados.map((item) => item.corretorId)).toEqual(["b1"]);
    expect(resumo.semWhatsApp.map((item) => [item.corretorId, item.situacao])).toEqual([["b3", "caiu"], ["b2", "qr"], ["b4", "nunca"]]);
  });
});

describe("chaveAvisoPlantaoSemWhatsapp", () => {
  it("é a mesma dentro de 15 minutos e muda depois", () => {
    const base = new Date("2026-11-30T12:00:00Z");
    expect(chaveAvisoPlantaoSemWhatsapp("b1", base)).toBe(chaveAvisoPlantaoSemWhatsapp("b1", new Date(base.getTime() + 14 * 60_000)));
    expect(chaveAvisoPlantaoSemWhatsapp("b1", base)).not.toBe(chaveAvisoPlantaoSemWhatsapp("b1", new Date(base.getTime() + 15 * 60_000)));
  });
});
