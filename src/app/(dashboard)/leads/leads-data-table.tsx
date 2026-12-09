"use client";

import * as React from "react";
import { formatShowingRange } from "@/components/ui/page-footer-summary";
import { DataTable } from "@/components/data-table/data-table";
import { useDataTable } from "@/hooks/use-data-table";
import { getLeadsColumns } from "./leads-table-columns";
import type { LeadRow } from "./leads-table-config";
import type { LeadWorkspaceItem, QualifyingLeadItem } from "./leads-workspace";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getLeadProductLabel, readMetaLeadDisplayDetails } from "@/features/leads/meta-lead-display";
import { useExportSelectedLeads } from "./use-export-selected-leads";

export interface LeadsDataTableProps {
  leads: LeadWorkspaceItem[];
  contextRole?: string;
  shouldMask?: boolean | ((lead: LeadWorkspaceItem) => boolean);
  slaFirstContactMinutes?: number;
  slaStagnantDays?: number;
  pageSize?: number;
  pagination?: {
    currentPage?: number;
    pageSize?: number;
    totalItems?: number;
    totalPages?: number;
  };
  selectedIds?: any;
  isAllSelected?: boolean;
  onToggleRow?: any;
  onSelectAll?: any;
  onRowClick?: (lead: LeadWorkspaceItem) => void;
}

/** Data mais recente entre as informadas (último movimento do lead no hover card). */
function latestDate(...values: Array<string | null | undefined>): Date | null {
  let latest: Date | null = null;
  for (const value of values) {
    if (!value) continue;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) continue;
    if (!latest || date > latest) latest = date;
  }
  return latest;
}

function readWhatsappEntry(item: { sourceChannel?: string | null; sourceMetadata?: unknown }) {
  const details = readMetaLeadDisplayDetails(item.sourceChannel, item.sourceMetadata);
  return details.entry === "whatsapp" ? { label: details.adsLabel } : null;
}

export function LeadsDataTable({
  leads,
  pagination,
  onRowClick,
  contextRole,
}: LeadsDataTableProps) {
  const hideOrigin = contextRole === "broker";
  const tableData: LeadRow[] = React.useMemo(() => {
    return leads.map((item) => ({
      id: item.id,
      name: item.nome,
      phone: item.telefone,
      email: null,
      status: item.status,
      source: item.origem,
      whatsappEntry: hideOrigin ? null : readWhatsappEntry(item),
      tags: item.tags,
      planType: getLeadProductLabel({ tipo: item.tipo, sourceChannel: item.sourceChannel, sourceMetadata: item.sourceMetadata }),
      lives: 1,
      city: item.branchName ?? null,
      state: null,
      assignedBrokerName: item.corretorNome ?? null,
      assignedBrokerId: item.corretorId ?? null,
      isPlantaoAtivo: item.isPlantaoAtivo ?? false,
      returnedUnaccepted: item.returnedUnaccepted ?? false,
      isManagementInvestigation: item.isManagementInvestigation ?? false,
      isCallAncora: item.isCallAncora ?? false,
      branchName: item.branchName ?? null,
      qualificationStatus: item.qualificationStatus ?? null,
      queueName: item.queueName ?? null,
      queueColorHue: item.queueColorHue ?? null,
      createdAt: new Date(item.createdAt),
      updatedAt: new Date(item.createdAt),
      monthlyValue: item.monthlyValue ?? null,
      livesCount: item.livesCount ?? null,
      lastActivityAt: latestDate(item.stageEnteredAt, item.firstContactAt, item.assignedAt),
    }));
  }, [leads]);

  const columns = React.useMemo(
    () =>
      getLeadsColumns((row) => {
        const original = leads.find((l) => l.id === row.id);
        if (original && onRowClick) {
          onRowClick(original);
        }
      }, { hideOrigin }),
    [leads, onRowClick, hideOrigin]
  );

  const handleRowClick = React.useCallback((row: LeadRow) => {
    const original = leads.find((lead) => lead.id === row.id);
    if (original) onRowClick?.(original);
  }, [leads, onRowClick]);

  const pageCount = pagination?.totalPages ?? 1;

  const { table, isPending } = useDataTable({
    data: tableData,
    columns,
    pageCount,
    queryHistory: "replace",
    meta: {
      onRowClick: (row: LeadRow) => {
        const original = leads.find((l) => l.id === row.id);
        if (original && onRowClick) {
          onRowClick(original);
        }
      },
    },
    initialState: {
      sorting: [{ id: "createdAt", desc: true }],
      columnPinning: { left: ["select", "name"], right: ["actions"] },
    },
    getRowId: (row) => row.id,
  });

  const selectedRows = table.getFilteredSelectedRowModel().rows;
  const { exporting, exportLeads } = useExportSelectedLeads();

  return (
    <DataTable
      table={table}
      onRowClick={onRowClick ? handleRowClick : undefined}
      footerSummary={pagination?.totalItems != null ? formatShowingRange({ page: pagination.currentPage ?? 1, pageSize: pagination.pageSize ?? table.getState().pagination.pageSize, total: pagination.totalItems, noun: "leads" }) : undefined}
      getRowClassName={(row) => row.isManagementInvestigation
        ? "bg-violet-500/[0.07] hover:bg-violet-500/[0.12]"
        : row.returnedUnaccepted
        ? "bg-warning/10 hover:bg-warning/15"
        : undefined}
      isPending={isPending}
      actionBar={
        selectedRows.length > 0 ? (
          <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 px-4 py-2.5 bg-card/95 backdrop-blur-md border border-border shadow-none rounded-full animate-in fade-in slide-in-from-bottom-4">
            <Badge variant="default" className="text-xs px-2 py-0.5">
              {selectedRows.length} selecionado(s)
            </Badge>
            <div className="h-4 w-px bg-border" />
            <Button
              variant="outline"
              size="xs"
              className="text-xs"
              disabled={exporting}
              aria-busy={exporting}
              onClick={() => {
                void exportLeads(selectedRows.map((row) => row.original.id));
              }}
            >
              {exporting ? "Exportando…" : "Exportar CSV"}
            </Button>
            <Button
              variant="ghost"
              size="xs"
              className="text-xs text-muted-foreground hover:text-foreground"
              onClick={() => table.toggleAllRowsSelected(false)}
            >
              Desmarcar todos
            </Button>
          </div>
        ) : null
      }
    />
  );
}

export interface QualifyingLeadsDataTableProps {
  leads: QualifyingLeadItem[];
  queues?: any[];
  pageSize?: number;
  onOpen?: (lead: QualifyingLeadItem) => void;
}

export function QualifyingLeadsDataTable({
  leads,
  onOpen,
}: QualifyingLeadsDataTableProps) {
  const tableData: LeadRow[] = React.useMemo(() => {
    return leads.map((item) => ({
      id: item.id,
      name: item.nome,
      phone: item.telefone,
      email: item.email ?? null,
      status: item.status,
      source: item.origem,
      whatsappEntry: readWhatsappEntry(item),
      tags: item.tags,
      planType: getLeadProductLabel({ tipo: item.tipo, sourceChannel: item.sourceChannel, sourceMetadata: item.sourceMetadata }),
      lives: 1,
      city: item.branchName ?? null,
      state: null,
      assignedBrokerName: null,
      isPlantaoAtivo: false,
      branchName: item.branchName ?? null,
      qualificationStatus: item.qualificationStatus,
      queueName: item.queueName ?? null,
      queueColorHue: item.queueColorHue ?? null,
      createdAt: new Date(item.createdAt),
      updatedAt: new Date(item.createdAt),
    }));
  }, [leads]);

  const columns = React.useMemo(
    () =>
      getLeadsColumns((row) => {
        const original = leads.find((l) => l.id === row.id);
        if (original && onOpen) {
          onOpen(original);
        }
      }),
    [leads, onOpen]
  );

  const handleRowClick = React.useCallback((row: LeadRow) => {
    const original = leads.find((lead) => lead.id === row.id);
    if (original) onOpen?.(original);
  }, [leads, onOpen]);

  const { table, isPending } = useDataTable({
    data: tableData,
    columns,
    pageCount: 1,
    meta: {
      onRowClick: (row: LeadRow) => {
        const original = leads.find((l) => l.id === row.id);
        if (original && onOpen) {
          onOpen(original);
        }
      },
    },
    initialState: {
      sorting: [{ id: "createdAt", desc: true }],
    },
    getRowId: (row) => row.id,
  });

  return (
    <DataTable
      table={table}
      onRowClick={onOpen ? handleRowClick : undefined}
      getRowClassName={(row) => (row.returnedUnaccepted ? "bg-warning/10 hover:bg-warning/15" : undefined)}
      isPending={isPending}
    />
  );
}
