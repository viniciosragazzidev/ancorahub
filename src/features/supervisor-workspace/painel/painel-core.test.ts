import { describe, expect, it } from "vitest";
import {
  buildFunnel,
  businessDaysOfMonth,
  formatMinutes,
  funnelHeadline,
  headerSentence,
  hiddenAlertChips,
  projectMonth,
  sortAlerts,
  type PainelAlert,
} from "./painel-core";

function alert(id: string, kind: PainelAlert["kind"], severity: PainelAlert["severity"], ageMinutes: number): PainelAlert {
  return { id, kind, severity, title: id, since: "", meta: "", quote: null, actions: [], ageMinutes };
}

describe("sortAlerts", () => {
  it("põe urgentes primeiro e, dentro da gravidade, quem espera há mais tempo", () => {
    const sorted = sortAlerts([
      alert("a", "stalled", "attention", 900),
      alert("b", "waiting", "urgent", 12),
      alert("c", "waiting", "urgent", 40),
      alert("d", "offer", "attention", 5),
    ]);
    expect(sorted.map((item) => item.id)).toEqual(["c", "b", "a", "d"]);
  });
});

describe("hiddenAlertChips", () => {
  it("conta por tipo só o que passou dos 5 visíveis", () => {
    const alerts = [
      ...Array.from({ length: 5 }, (_, i) => alert(`v${i}`, "waiting", "urgent", 10)),
      alert("h1", "waiting", "urgent", 5),
      alert("h2", "waiting", "urgent", 4),
      alert("h3", "stalled", "attention", 3),
    ];
    expect(hiddenAlertChips(alerts, [{ label: "sem dono", count: 0 }, { label: "fora do prazo", count: 2 }])).toEqual([
      "2 clientes esperando",
      "1 proposta parada",
      "2 fora do prazo",
    ]);
  });
});

describe("formatMinutes", () => {
  it("formata minutos e horas", () => {
    expect(formatMinutes(7.4)).toBe("7 min");
    expect(formatMinutes(60)).toBe("1h");
    expect(formatMinutes(95)).toBe("1h35");
  });
});

describe("buildFunnel", () => {
  it("conta cada lead até a etapa dele e marca a pior passagem", () => {
    const view = buildFunnel([
      { status: "new", total: 10 },
      { status: "in_contact", total: 20 },
      { status: "quote_sent", total: 20 },
      { status: "negotiation", total: 10 },
      { status: "converted", total: 10 },
      { status: "lost", total: 30 },
    ]);
    expect(view.steps.map((step) => step.count)).toEqual([100, 60, 40, 20, 10, 10, 10]);
    expect(view.steps[3]!.kept).toBe(50);
    expect(view.worstIndex).toBe(3);
    expect(funnelHeadline(view)).toBe("Metade das cotações não vira negociação");
  });

  it("sem dado suficiente não marca pior passagem", () => {
    const view = buildFunnel([]);
    expect(view.worstIndex).toBeNull();
    expect(funnelHeadline(view)).toBe("Funil do mês");
  });
});

describe("projeção do mês", () => {
  const now = new Date("2026-12-08T15:00:00Z");

  it("conta dias úteis de dezembro de 2026", () => {
    expect(businessDaysOfMonth(now)).toEqual({ total: 23, elapsed: 6 });
  });

  it("projeta no ritmo atual", () => {
    expect(projectMonth(12, now)).toEqual({ projected: 46, remainingDays: 17 });
  });
});

describe("headerSentence", () => {
  it("diz quantas coisas precisam do supervisor", () => {
    expect(headerSentence(0).strong).toBe("Nada precisa de você agora.");
    expect(headerSentence(4).strong).toBe("4 coisas precisam de você agora.");
  });
});
