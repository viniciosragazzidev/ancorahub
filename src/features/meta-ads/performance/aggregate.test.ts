import { describe, expect, it } from "vitest";

import { parseSpendRows, spendWindow } from "../meta-spend-parse";
import { buildPerformance, median, type PerfLead, type PerfLookup } from "./aggregate";
import { endOfDayExclusive, parsePeriod, startOfDay } from "./period";

const lookup: PerfLookup = {
  campaigns: new Map([
    ["111111", { name: "PME Unimed", accountId: "act_1", accountName: "Âncora Ads", status: "ACTIVE" }],
    ["222222", { name: "PF Amil", accountId: "act_1", accountName: "Âncora Ads", status: "ACTIVE" }],
  ]),
  ads: new Map([["900001", { name: "Vídeo", status: "ACTIVE" }]]),
  queues: new Map([["q-pme", "Fila PME"], ["q-tati", "Fila Tatiana"]]),
  brokers: new Map([["b1", { name: "José", branch: "Matriz" }], ["b2", { name: "Kelly", branch: null }]]),
};

const lead = (over: Partial<PerfLead>): PerfLead => ({
  id: Math.random().toString(36), createdAt: new Date("2026-12-01T15:00:00Z"), campaignId: "111111", adId: "900001",
  queueId: "q-pme", corretorId: "b1", status: "in_contact", qualificationStatus: null, qualificationState: null,
  firstContactAt: new Date("2026-12-01T15:05:00Z"), firstContactLatencySeconds: 300, lossReason: null, revenue: 0, ...over,
});

describe("desempenho por campanha e fila", () => {
  const days = ["2026-11-30", "2026-12-01"];
  const leads = [
    lead({ status: "converted", revenue: 900, qualificationStatus: "hot" }),
    lead({ qualificationStatus: "qualified" }),
    lead({ status: "lost", lossReason: "Preço" }),
    lead({ campaignId: "222222", adId: null, queueId: "q-tati", corretorId: "b2", status: "distributed", firstContactAt: null, firstContactLatencySeconds: null }),
    lead({ campaignId: "222222", adId: null, queueId: "q-pme", status: "quote_sent", createdAt: new Date("2026-11-30T12:00:00Z") }),
  ];
  const data = buildPerformance({
    days, leads, previous: { leads: 4, spend: 200 }, lookup,
    spend: [
      { campaignId: "111111", adId: "900001", date: "2026-12-01", spend: 300 },
      { campaignId: "222222", adId: "900002", date: "2026-12-01", spend: 100 },
    ],
  });

  it("soma os totais, o custo por lead e por venda", () => {
    expect(data.totals).toMatchObject({ spend: 400, leads: 5, cpl: 80, sales: 1, costPerSale: 400, revenue: 900, qualified: 2 });
    expect(data.previous).toEqual({ leads: 4, spend: 200, cpl: 50 });
    expect(data.daily).toEqual([1, 4]);
  });

  it("lead como venda sem a venda registrada conta, mas fica pendente de registro (02/12/2026)", () => {
    const withPending = buildPerformance({
      days, lookup, previous: { leads: 0, spend: null }, spend: null,
      leads: [lead({ status: "converted", saleRegistered: true }), lead({ status: "converted", saleRegistered: false }), lead({ status: "converted", saleRegistered: false })],
    });
    expect(withPending.totals).toMatchObject({ sales: 3, pendingSales: 2 });
    expect(data.totals.pendingSales).toBe(0);
  });

  it("monta o funil e o motivo de perda mais comum", () => {
    expect(data.funnel).toEqual({ leads: 5, inService: 4, qualified: 2, proposal: 2, sales: 1, lost: 1, topLossReason: "Preço" });
  });

  it("separa por campanha com anúncios e corretores", () => {
    const pme = data.campaigns.find((row) => row.id === "111111")!;
    expect(pme).toMatchObject({ name: "PME Unimed", leads: 3, spend: 300, cpl: 100, sales: 1, queueNames: ["Fila PME"], firstResponseMin: 5 });
    expect(pme.ads[0]).toMatchObject({ name: "Vídeo", leads: 3, spend: 300 });
    expect(pme.brokers[0]).toMatchObject({ name: "José", leads: 3, sales: 1 });
  });

  it("separa cada campanha por fila", () => {
    const pf = data.campaigns.find((row) => row.id === "222222")!;
    expect(pf.queues.map((q) => [q.name, q.leads, q.spend])).toEqual(expect.arrayContaining([["Fila Tatiana", 1, 50], ["Fila PME", 1, 50]]));
    expect(pf.queues).toHaveLength(2);
  });

  it("divide o gasto da campanha entre as filas pela proporção de leads", () => {
    const pme = data.queues.find((row) => row.id === "q-pme")!;
    const tati = data.queues.find((row) => row.id === "q-tati")!;
    expect(pme.spend).toBe(350);
    expect(tati.spend).toBe(50);
    expect(tati.waitingNow).toBe(1);
    expect(pme.lost).toBe(1);
  });

  it("sem a tabela de gasto, investimento fica sem dado", () => {
    const none = buildPerformance({ days, leads, spend: null, previous: { leads: 0, spend: null }, lookup });
    expect(none.spendAvailable).toBe(false);
    expect(none.totals.spend).toBeNull();
    expect(none.totals.cpl).toBeNull();
    expect(none.queues[0]!.spend).toBeNull();
  });

  it("mediana", () => {
    expect(median([])).toBeNull();
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
  });
});

describe("período", () => {
  const now = new Date("2026-12-02T15:00:00Z");
  it("30 dias por padrão e janela anterior do mesmo tamanho", () => {
    const p = parsePeriod({}, now);
    expect(p).toMatchObject({ key: "30d", from: "2026-11-03", to: "2026-12-02", previousFrom: "2026-10-04", previousTo: "2026-11-02" });
    expect(p.days).toHaveLength(30);
  });
  it("hoje, mês e datas escolhidas", () => {
    expect(parsePeriod({ periodo: "hoje" }, now)).toMatchObject({ from: "2026-12-02", to: "2026-12-02" });
    expect(parsePeriod({ periodo: "mes" }, now)).toMatchObject({ from: "2026-12-01", to: "2026-12-02" });
    expect(parsePeriod({ periodo: "datas", de: "2026-11-20", ate: "2026-11-10" }, now)).toMatchObject({ from: "2026-11-10", to: "2026-11-20" });
    expect(parsePeriod({ periodo: "datas", de: "x", ate: "y" }, now).key).toBe("30d");
  });
  it("limites do dia em São Paulo", () => {
    expect(startOfDay("2026-12-02").toISOString()).toBe("2026-12-02T03:00:00.000Z");
    expect(endOfDayExclusive("2026-12-02").toISOString()).toBe("2026-12-03T03:00:00.000Z");
  });
});

describe("gasto da Meta", () => {
  it("lê só linhas com anúncio, campanha e dia válidos", () => {
    expect(parseSpendRows([
      { campaign_id: "1234567", adset_id: "7654321", ad_id: "5555555", spend: "12.345", impressions: "100", clicks: "4", date_start: "2026-12-01" },
      { campaign_id: "x", ad_id: "5555555", spend: "1", date_start: "2026-12-01" },
      { campaign_id: "1234567", ad_id: "5555555", spend: "-3", date_start: "2026-12-02" },
    ])).toEqual([
      { campaignId: "1234567", adSetId: "7654321", adId: "5555555", date: "2026-12-01", spend: "12.35", impressions: 100, clicks: 4 },
      { campaignId: "1234567", adSetId: null, adId: "5555555", date: "2026-12-02", spend: "0.00", impressions: 0, clicks: 0 },
    ]);
  });
  it("janela termina hoje em São Paulo", () => {
    expect(spendWindow(new Date("2026-12-02T02:00:00Z"), 35)).toEqual({ since: "2026-10-28", until: "2026-12-01" });
  });
});
