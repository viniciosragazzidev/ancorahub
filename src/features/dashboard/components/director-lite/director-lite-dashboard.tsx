"use client";

/** Aba "Visão da operação" no visual Lite: painel essencial no estilo do Desempenho Lite (2026-10-26). */
import type { EssentialDashboard } from "@/features/dashboard/essential/essential-data";
import type { OverviewPeriod } from "@/features/dashboard/overview-filter";

import { DirectorLiteChrome, type DashboardBranch, type DirectorLiteTab } from "./director-lite-chrome";
import type { WhatsAppDoPlantao } from "@/features/whatsapp-equipe/plantao-hoje";

import { OperationView } from "./operation-view";
import { AttentionDrawerButton } from "./attention-drawer";
import { attentionItems } from "./attention";
import { customRangeLabel, type CustomRange } from "./custom-range";
import type { EntriesByTurn } from "@/features/dashboard/entries/entries-by-turn-core";

export type { DashboardBranch };

export function DirectorLiteDashboard({ data, period, branchId, branches, now, availableTabs, canOpenConversations = true, queues, queueId = null, entries = null, customRange = null, dutyWhatsApp = null, showQueues = true, teamDuty = null, queueAllLabel, queueLabel }: {
  /** Supervisor (01/12/2026): o seletor do topo é Leads Empresa x Leads Listagens. */
  queueAllLabel?: string;
  queueLabel?: string;
  data: EssentialDashboard;
  period: OverviewPeriod;
  /** Unidade escolhida já validada contra as unidades do tenant; null = todas. */
  branchId: string | null;
  branches: DashboardBranch[];
  now: Date;
  /** Abas que o papel abre hoje (Qualidade e Funil dependem da central de qualidade). Sem isto, as três. */
  availableTabs?: readonly DirectorLiteTab[];
  /** Sem acesso às Conversas, os nomes dos corretores ficam sem link (a tela levaria a acesso negado). */
  canOpenConversations?: boolean;
  /** Filtro por fila (20/11/2026): intervalo e fila no topo em todas as abas do Painel. */
  queues?: DashboardBranch[];
  queueId?: string | null;
  /** Entradas por turno, WhatsApp x formulário. */
  entries?: EntriesByTurn | null;
  /** Intervalo personalizado ativo (data e hora). */
  customRange?: CustomRange | null;
  /** WhatsApp do plantão de hoje (30/11/2026): escalados, conectados e sem WhatsApp. Null quando o papel não vê. */
  dutyWhatsApp?: WhatsAppDoPlantao | null;
  /** Supervisor (1/12/2026): sem o cartão "Leads por fila" (as filas são da empresa, não da equipe). */
  showQueues?: boolean;
  /** Supervisor (1/12/2026): plantões da equipe e links para o Plantão da equipe. */
  teamDuty?: { scheduleNames: readonly string[] } | null;
}) {
  // "Todos os leads" do supervisor não entra na frase ("entraram 344 leads em Todos os leads").
  const queueName = queueId === "todos" ? null : queues?.find((queue) => queue.id === queueId)?.name ?? null;
  const attention = attentionItems(data, { supervisor: Boolean(teamDuty) });
  // Uma frase com a situação (27/11/2026): quantos entraram no recorte e quantas coisas pedem decisão.
  const arrived = data.queues.totals.arrived;
  const when = customRange ? `Entre ${customRangeLabel(customRange)}` : period === "today" ? "Hoje" : period === "7d" ? "Nos últimos 7 dias" : "Nos últimos 30 dias";
  const leadsText = `${when} ${arrived === 1 ? "entrou 1 lead" : `entraram ${arrived.toLocaleString("pt-BR")} leads`}${queueName ? ` em ${queueName}` : ""}.`;
  const headline = `${leadsText} ${attention.length === 0 ? "Nada pedindo você agora." : attention.length === 1 ? "1 coisa pede você agora." : `${attention.length} coisas pedem você agora.`}`;
  return (
    <DirectorLiteChrome now={now} tab="overview" period={period} branchId={branchId} branches={branches} firstName={data.firstName} availableTabs={availableTabs} queues={queues} queueId={queueId} customRange={customRange} allowCustomRange queueAllLabel={queueAllLabel} queueLabel={queueLabel} headline={headline} action={<AttentionDrawerButton items={attention} />}>
      {/* Cópia 1:1 do artifact (27/11/2026): "Entradas por hora" (WhatsApp x formulário) fica dentro da visão; a
          antiga tabela por turno saiu da tela. `entries` segue aceito para não mudar a página. */}
      <OperationView data={data} canOpenConversations={canOpenConversations} period={period} current={!customRange} now={now} dutyWhatsApp={dutyWhatsApp} showQueues={showQueues} teamDuty={teamDuty} />
    </DirectorLiteChrome>
  );
}
