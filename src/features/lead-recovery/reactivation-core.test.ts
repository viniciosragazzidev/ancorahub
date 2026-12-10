import { describe, expect, it } from "vitest";
import {
  decideReactivation,
  isReactivationControl,
  parseReactivationSettings,
  REACTIVATION_DEFAULTS,
  REACTIVATION_TEMPLATES,
  reactivationSettingsSchema,
  recoverableLossReason,
  summarizeReactivation,
  type ReactivationCandidate,
} from "./reactivation-core";

const now = new Date("2026-12-10T14:00:00Z");
const settings = { ...REACTIVATION_DEFAULTS, enabled: true, controlPct: 0 };
const candidate = (patch: Partial<ReactivationCandidate> = {}): ReactivationCandidate => ({
  leadId: "lead-1", group: "coldQualification", touches: 0, lastTouchAt: null, notNowAt: null, optedOut: false, wrongNumber: false, openConversation: false, inNurture: false, recentCadence: false, ...patch,
});

describe("configuração", () => {
  it("nasce desligada e volta ao padrão com valor inválido", () => {
    expect(parseReactivationSettings(null).enabled).toBe(false);
    expect(parseReactivationSettings(JSON.stringify({ intervalDays: 7 })).intervalDays).toBe(30);
    expect(parseReactivationSettings(JSON.stringify({ maxTouches: 2, groups: { stalledWithBroker: false } }))).toMatchObject({ maxTouches: 2, groups: { stalledWithBroker: false, coldQualification: true } });
  });
  it("nunca menos de 30 dias nem mais de 3 toques", () => {
    expect(reactivationSettingsSchema.safeParse({ ...REACTIVATION_DEFAULTS, intervalDays: 15 }).success).toBe(false);
    expect(reactivationSettingsSchema.safeParse({ ...REACTIVATION_DEFAULTS, maxTouches: 4 }).success).toBe(false);
  });
});

describe("quem recebe", () => {
  it("passa quem está livre", () => {
    expect(decideReactivation(candidate(), settings, now)).toEqual({ ok: true });
  });
  it("barra opt-out, número errado, nutrição, outra cadência e conversa aberta", () => {
    expect(decideReactivation(candidate({ optedOut: true }), settings, now)).toEqual({ ok: false, reason: "opted_out" });
    expect(decideReactivation(candidate({ wrongNumber: true }), settings, now)).toEqual({ ok: false, reason: "wrong_number" });
    expect(decideReactivation(candidate({ inNurture: true }), settings, now)).toEqual({ ok: false, reason: "in_nurture" });
    expect(decideReactivation(candidate({ recentCadence: true }), settings, now)).toEqual({ ok: false, reason: "recent_cadence" });
    expect(decideReactivation(candidate({ openConversation: true }), settings, now)).toEqual({ ok: false, reason: "open_conversation" });
  });
  it("respeita intervalo, máximo de toques, agora não e grupo desligado", () => {
    expect(decideReactivation(candidate({ touches: 1, lastTouchAt: new Date("2026-11-20T14:00:00Z") }), settings, now)).toEqual({ ok: false, reason: "interval" });
    expect(decideReactivation(candidate({ touches: 1, lastTouchAt: new Date("2026-11-01T14:00:00Z") }), settings, now)).toEqual({ ok: true });
    expect(decideReactivation(candidate({ touches: 3 }), settings, now)).toEqual({ ok: false, reason: "max_touches" });
    expect(decideReactivation(candidate({ notNowAt: new Date("2026-10-01T14:00:00Z") }), settings, now)).toEqual({ ok: false, reason: "not_now" });
    expect(decideReactivation(candidate(), { ...settings, groups: { ...settings.groups, coldQualification: false } }, now)).toEqual({ ok: false, reason: "group_off" });
  });
  it("grupo de controle fixo por lead e perto da porcentagem", () => {
    expect(isReactivationControl("lead-x", 10)).toBe(isReactivationControl("lead-x", 10));
    const share = Array.from({ length: 2000 }, (_, index) => isReactivationControl(`lead-${index}`, 10)).filter(Boolean).length / 2000;
    expect(share).toBeGreaterThan(0.06);
    expect(share).toBeLessThan(0.14);
  });
});

describe("motivo de perda que tem solução", () => {
  it("aceita preço, rede, coparticipação e ainda pesquisando", () => {
    expect(recoverableLossReason("price", null)).toBe("price");
    expect(recoverableLossReason(null, "achou caro")).toBe("price");
    expect(recoverableLossReason(null, "rede não cobre o hospital dela")).toBe("coverage");
    expect(recoverableLossReason(null, "não quis coparticipação")).toBe("copart");
    expect(recoverableLossReason(null, "ainda pesquisando")).toBe("still_researching");
  });
  it("recusa número errado, pediu para não contatar e já tem plano", () => {
    expect(recoverableLossReason(null, "número errado")).toBeNull();
    expect(recoverableLossReason(null, "pediu para não ser contatado")).toBeNull();
    expect(recoverableLossReason("has_plan", null)).toBeNull();
    expect(recoverableLossReason(null, "fechou com outra corretora")).toBeNull();
  });
});

describe("prévia e modelos", () => {
  it("conta por grupo, motivos e limite do dia", () => {
    const preview = summarizeReactivation([candidate(), candidate({ leadId: "b", group: "lostRecoverable" }), candidate({ leadId: "c", optedOut: true })], { ...settings, dailyLimit: 1 }, now);
    expect(preview).toMatchObject({ eligible: 2, wouldSend: 1, byGroup: { coldQualification: { candidates: 2, eligible: 1 }, lostRecoverable: { candidates: 1, eligible: 1 } } });
    expect(preview.excluded).toEqual([{ reason: "opted_out", label: "pediu para não receber", count: 1 }]);
  });
  it("todo modelo tem a saída e uma pergunta só, sem travessão", () => {
    for (const template of Object.values(REACTIVATION_TEMPLATES)) {
      expect(template.body).toContain("responda SAIR");
      expect(template.body.split("?").length - 1).toBe(1);
      expect(template.body).not.toContain("—");
    }
  });
});

import { classifyReactivationReply, reactivationSecondValue, renderReactivationText, REACTIVATION_TEMPLATE_NAMES } from "./reactivation-core";
import { RECOVERY_MARKETING_TEMPLATES } from "./marketing-exception";
import { RECOMMENDED_TEMPLATES, templateVariableOrder } from "@/features/qualification-turbo/templates-pack";

describe("envio e respostas", () => {
  it("lê botões e texto livre", () => {
    expect(classifyReactivationReply("SAIR")).toBe("opt_out");
    expect(classifyReactivationReply("não quero mais receber")).toBe("opt_out");
    expect(classifyReactivationReply("Agora não")).toBe("not_now");
    expect(classifyReactivationReply("Já resolvi")).toBe("resolved");
    expect(classifyReactivationReply("já contratei com outra")).toBe("resolved");
    expect(classifyReactivationReply("Quero ver opções")).toBe("wants_help");
    expect(classifyReactivationReply("qual o valor pra 2 pessoas?")).toBe("wants_help");
  });
  it("monta o texto com o corretor ou o motivo", () => {
    expect(reactivationSecondValue("stalledWithBroker", { brokerName: "Rafael Souza", reason: null })).toBe("Rafael");
    expect(reactivationSecondValue("lostRecoverable", { brokerName: null, reason: "copart" })).toBe("a coparticipação");
    expect(renderReactivationText("lostRecoverable", { nome: "Ana", motivo: "o valor" })).toContain("Da última vez, o valor pesou na sua decisão.");
    expect(renderReactivationText("coldQualification", { nome: "Ana" })).not.toContain("{{");
  });
  it("os 4 modelos estão no pacote da Meta e na exceção da DEC-190", () => {
    for (const name of REACTIVATION_TEMPLATE_NAMES) {
      expect(RECOVERY_MARKETING_TEMPLATES.has(name)).toBe(true);
      const template = RECOMMENDED_TEMPLATES.find((item) => item.name === name)!;
      expect(template.category).toBe("MARKETING");
      expect(templateVariableOrder(template.body)[0]).toBe("nome");
      for (const variable of templateVariableOrder(template.body)) expect(template.examples[variable]).toBeTruthy();
      for (const button of template.buttons) expect(button.length).toBeLessThanOrEqual(25);
    }
  });
});
