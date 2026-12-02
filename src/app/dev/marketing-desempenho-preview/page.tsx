import "@/components/arc/venancor-scope.css";

import { notFound } from "next/navigation";
import { Suspense } from "react";

import { Desempenho1a1 } from "@/features/marketing-lite/desempenho-1a1";
import { buildPerformance, type PerfLead, type PerfLookup, type PerfSpend } from "@/features/meta-ads/performance/aggregate";
import { parsePeriod, startOfDay } from "@/features/meta-ads/performance/period";
import type { PerformancePage } from "@/features/meta-ads/performance/performance-service";

/**
 * Prévia só em desenvolvimento de Marketing › Desempenho com dados sintéticos, para conferir contra o artifact.
 * /dev/marketing-desempenho-preview?periodo=hoje|7d|30d|mes&cenario=vazio|sem-meta|sem-gasto
 */

const NOW = new Date("2026-12-02T18:00:00Z");
const CAMPAIGNS: Array<[string, string, string, string, number, number, number]> = [
  // id, nome, conta, fila, leads, vendas, gasto
  ["120001", "PME Unimed Novembro", "act_1", "q-pme", 412, 24, 5840],
  ["120002", "PF Amil Rio Zona Oeste", "act_1", "q-tati", 301, 14, 4310],
  ["120003", "PF Sulamérica Recreio", "act_2", "q-rec", 221, 9, 2880],
  ["120004", "Adesão Bradesco Servidores", "act_1", "q-pad", 168, 9, 2960],
  ["120005", "Remarketing formulário site", "act_1", "", 99, 4, 1130],
  ["120006", "PME Porto Seguro Barra", "act_2", "q-pme", 83, 3, 1300],
];
const BROKERS = ["José Maria 8632", "Kelly Neville", "Vinicius Araujo", "Rogerio dos Santos", "Kaio Iavosie", "Ana Paula", "Bruno Lima", "Carla Dias"];
const BRANCHES = ["Matriz 20° Andar", "Matriz 7° Andar", "Matriz 7° Andar", "Nova Iguaçu", "Campo Grande", "Recreio", "Recreio", "Matriz 20° Andar"];

function synth(days: string[]) {
  const leads: PerfLead[] = [];
  const spend: PerfSpend[] = [];
  const scale = days.length / 30;
  let seed = 7;
  const rand = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
  for (const [campaignId, , , queueId, total, sales, money] of CAMPAIGNS) {
    const count = Math.max(1, Math.round(total * scale));
    const sold = Math.round(sales * scale);
    for (let i = 0; i < count; i++) {
      const day = days[Math.floor(rand() * days.length)]!;
      const broker = queueId ? Math.floor(rand() * BROKERS.length) : -1;
      const r = rand();
      const status = i < sold ? "converted" : r < 0.14 ? "lost" : r < 0.2 ? "distributed" : r < 0.33 ? "quote_sent" : "in_contact";
      const answered = status !== "distributed";
      const created = new Date(startOfDay(day).getTime() + (9 + Math.floor(rand() * 10)) * 3_600_000);
      leads.push({
        id: `${campaignId}-${i}`, createdAt: created, campaignId, adId: `${campaignId}-ad${i % 3}`, queueId: queueId ? (i % 10 < 3 ? "q-tati" : i % 10 === 3 ? "q-rec" : queueId) : null,
        corretorId: broker >= 0 ? `b${broker}` : null, status, qualificationStatus: rand() < 0.38 || status === "converted" ? "qualified" : null,
        qualificationState: null, firstContactAt: answered ? new Date(created.getTime() + 300_000) : null,
        firstContactLatencySeconds: answered ? Math.round(180 + rand() * 700) : null,
        lossReason: status === "lost" ? (rand() < 0.6 ? "Cliente não respondeu" : "Preço") : null, revenue: status === "converted" ? 600 + Math.round(rand() * 900) : 0,
      });
    }
    for (const day of days) for (let ad = 0; ad < 3; ad++) spend.push({ campaignId, adId: `${campaignId}-ad${ad}`, date: day, spend: money / 30 / 3 });
  }
  return { leads, spend };
}

const lookup: PerfLookup = {
  campaigns: new Map(CAMPAIGNS.map(([id, name, account]) => [id, { name, accountId: account, accountName: account === "act_1" ? "Âncora Saúde Ads" : "Recreio Ads", status: "ACTIVE" }])),
  ads: new Map<string, { name: string; status: string | null }>(CAMPAIGNS.flatMap(([id]) => [[`${id}-ad0`, { name: "Vídeo depoimento 30s", status: "ACTIVE" }], [`${id}-ad1`, { name: "Carrossel planos", status: "ACTIVE" }], [`${id}-ad2`, { name: "Imagem preço por vida", status: "PAUSED" }]] as Array<[string, { name: string; status: string | null }]>)),
  queues: new Map([["q-pme", "Fila PME"], ["q-tati", "Leads Empresa"], ["q-rec", "Fila Recreio"], ["q-pad", "Fila padrão da distribuição"]]),
  brokers: new Map(BROKERS.map((name, i) => [`b${i}`, { name, branch: BRANCHES[i]! }])),
};

export default async function MarketingDesempenhoPreview({ searchParams }: { searchParams: Promise<{ periodo?: string; cenario?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  const params = await searchParams;
  const period = parsePeriod({ periodo: params.periodo }, NOW);
  const scenario = params.cenario ?? "";
  const { leads, spend } = synth(period.days);
  const base = buildPerformance({
    days: period.days,
    leads: scenario === "vazio" ? [] : leads,
    spend: scenario === "sem-gasto" ? null : spend,
    previous: { leads: Math.round(leads.length / 1.12), spend: scenario === "sem-gasto" ? null : spend.reduce((sum, row) => sum + row.spend, 0) * 1.02 },
    lookup,
  });
  const data: PerformancePage = {
    ...base,
    connected: scenario !== "sem-meta",
    spendUpdatedAt: scenario === "sem-gasto" ? null : new Date(NOW.getTime() - 2 * 3_600_000).toISOString(),
    accounts: [{ id: "act_1", name: "Âncora Saúde Ads" }, { id: "act_2", name: "Recreio Ads" }],
    queueOptions: [...lookup.queues].map(([id, name]) => ({ id, name })),
    topLossLabel: base.funnel.topLossReason,
  };
  return (
    <Suspense>
      <Desempenho1a1 data={data} period={{ key: period.key, from: period.from, to: period.to, days: period.days.length }} accountId="" queueId="" now={NOW.getTime()} />
    </Suspense>
  );
}
