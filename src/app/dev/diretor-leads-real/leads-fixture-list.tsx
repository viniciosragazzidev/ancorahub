"use client";

/**
 * Lado cliente da rota de fixtures: os filtros Lite reais (LeadsFilters), a lista com seleção, lote e paginação
 * (LeadsListSwitch) e o kanban Lite (LeadsLiteKanban), com dados de exemplo. `?view=kanban` mostra o kanban.
 * Funções não podem vir de servidor, por isso a seleção e a ordem das colunas moram aqui.
 */
import { arrayMove } from "@dnd-kit/sortable";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";

import type { LeadWorkspaceItem } from "@/features/leads/components/lead-workspace-types";
import { LeadsFilters } from "@/app/(dashboard)/leads/_components/leads-filters";
import { LeadsLiteKanban } from "@/app/(dashboard)/leads/leads-lite-kanban";
import { computeMonthlyForecast, defaultForecastChances } from "@/features/leads/monthly-forecast";

/** Previsão de exemplo (Leads vivo): bruto por etapa em centavos. */
const FORECAST = {
  ...computeMonthlyForecast([
    { status: "in_contact", total: 96, withValue: 90, grossCents: 6_000_000 },
    { status: "contacted", total: 40, withValue: 38, grossCents: 3_800_000 },
    { status: "quote_sent", total: 42, withValue: 41, grossCents: 4_500_000 },
    { status: "awaiting_reply", total: 30, withValue: 30, grossCents: 4_000_000 },
    { status: "negotiation", total: 18, withValue: 18, grossCents: 4_000_000 },
    { status: "documentation_pending", total: 9, withValue: 9, grossCents: 2_000_000 },
    { status: "under_analysis", total: 5, withValue: 5, grossCents: 1_100_000 },
  ]),
  chances: defaultForecastChances(),
  scopeLabel: "Leads abertos da empresa",
  canConfigure: true,
};
import { LeadsListSwitch } from "@/app/(dashboard)/leads/leads-lite-list";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import pageStyles from "@/app/(dashboard)/leads/leads-lite-page.module.css";

const BRANCHES = [
  { id: "branch-centro", name: "Centro" },
  { id: "branch-barra", name: "Barra da Tijuca" },
  { id: "branch-ni", name: "Niterói 1" },
];

const BROKERS = [
  { id: "b1", name: "Ana Souza", branchId: "branch-centro" },
  { id: "b2", name: "Bruno Lima", branchId: "branch-barra" },
  { id: "b3", name: "Carla Dias", branchId: "branch-ni" },
];

const TAGS = [
  { id: "t1", name: "VIP", colorHue: 280 },
  { id: "t2", name: "Retorno", colorHue: 30 },
];

const STATUSES = ["new", "distributed", "in_contact", "contacted", "quote_sent", "negotiation", "documentation_pending", "under_analysis", "converted"];

export function LeadsFixtureList({ leads }: { leads: LeadWorkspaceItem[] }) {
  const [selected, setSelected] = useState<string[]>([]);
  const [order, setOrder] = useState(STATUSES);
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const view = params.get("view") === "kanban" ? "kanban" : "list";
  const grouped = useMemo(() => Object.fromEntries(STATUSES.map((status) => [status, leads.filter((lead) => lead.status === status)])), [leads]);
  const toggle = (id: string) => setSelected((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  const changeView = (next: "list" | "kanban") => {
    const query = new URLSearchParams(window.location.search);
    if (next === "list") query.delete("view"); else query.set("view", next);
    router.replace(`${pathname}?${query.toString()}`, { scroll: false });
  };
  const bulk = { role: "director", brokers: BROKERS, branches: BRANCHES };
  return (
    <Tabs value={view} onValueChange={(next) => changeView(next === "kanban" ? "kanban" : "list")} className="min-w-0">
      <div className={pageStyles.bar} style={{ gap: 24 }}>
      {/* Como no workspace: as abas de visão entram no fim da barra de busca e filtros. */}
      <LeadsFilters
        storageKey="dev:diretor-leads-real:filtros"
        branches={BRANCHES}
        brokers={BROKERS}
        tags={TAGS}
        trailing={(
          <TabsList aria-label="Visualização de leads" className="min-w-0">
            <TabsTrigger value="list">Todos os leads</TabsTrigger>
            <TabsTrigger value="kanban">Kanban do funil</TabsTrigger>
            <TabsTrigger value="qualificacoes">Qualificação IA</TabsTrigger>
          </TabsList>
        )}
      />
      {view === "kanban" ? (
        <LeadsLiteKanban
          statuses={order}
          groupedLeads={grouped}
          onMoveColumn={(activeId, overId) => setOrder((current) => arrayMove(current, current.indexOf(activeId), current.indexOf(overId)))}
          onOpen={() => {}}
          isSelected={(id) => selected.includes(id)}
          onToggle={toggle}
          selectedIds={selected}
          onClearSelection={() => setSelected([])}
          bulk={bulk}
          forecast={FORECAST}
        />
      ) : (
        <LeadsListSwitch
          leads={leads}
          contextRole="director"
          shouldMask={false}
          slaFirstContactMinutes={15}
          slaStagnantDays={3}
          pageSize={6}
          pagination={{ currentPage: Number(params.get("page") ?? 1), pageSize: 6, totalItems: 134, totalPages: 23 }}
          selectedIds={selected}
          isAllSelected={selected.length === leads.length}
          onToggleRow={toggle}
          onSelectAll={(checked: boolean) => setSelected(checked ? leads.map((lead) => lead.id) : [])}
          onRowClick={() => {}}
          liteBulk={bulk}
        />
      )}
      </div>
    </Tabs>
  );
}
