"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { toast } from "@/components/ui/sonner";

import {
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  arrayMove,
  horizontalListSortingStrategy,
} from "@dnd-kit/sortable";
import { restrictToHorizontalAxis } from "@dnd-kit/modifiers";
import { CSS } from "@dnd-kit/utilities";
import { ArrowLeft, ArrowUpRight, ArrowsClockwise, Calculator, ChatCircleText, FileText, ListChecks, Phone, SlidersHorizontal, Sparkle, SquaresFour, Target, UserList, UserSwitch, WhatsappLogo, X, XCircle } from "@/components/huge-icons";
import { NegotiationsRadarTab } from "@/features/conversation-intelligence/components/negotiations-radar-tab";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { SelectionToolbar } from "@/components/ui/selection-toolbar";
import { BulkStatusDialog } from "@/components/ui/bulk-status-dialog";
import { BulkReassignDialog } from "@/components/ui/bulk-reassign-dialog";
import { hasPermission } from "@/shared/auth/permissions";
import { cn } from "@/lib/utils";
import { useMultiSelect } from "@/hooks/use-multi-select";
import { bulkChangeLeadStatusAction } from "./status-actions";
import { distributeAllUnassignedLeadsAction } from "@/features/lead-distribution/actions";
import { QueueColorDot, QueueColorTag } from "@/features/lead-distribution/queue-color-tag";
import { LeadDrawerManagementActions } from "./_components/lead-drawer-management-actions";
import { LeadDistributionRemovedTag } from "./_components/lead-distribution-removal";
import { LeadAssignmentHistory } from "./_components/lead-assignment-history";
import { StartQualificationButton } from "./_components/qualifying-lead-actions";
import { LeadsFilters } from "./_components/leads-filters";
import type { LeadsFiltersProps } from "./_components/use-lead-filters";
import { LeadsListSwitch, QualifyingLeadsListSwitch } from "./leads-lite-list";
import { LeadsLiteKanban } from "./leads-lite-kanban";
import type { LeadsLiteForecastData } from "./leads-lite-forecast";
import { LeadsLiteCooling } from "./leads-lite-cooling";
import { LeadsLiteWaiting } from "./leads-lite-waiting";
import type { ResponseGuardSettings } from "@/features/customer-waiting/response-guard-settings";
import { CoolingActionPanel, CoolingDrawerActions, type CoolingActionCommit } from "./leads-lite-cooling-actions";
import { classifyCooling } from "@/features/leads/cooling-radar";
import { coolingActionsFor, NUDGE_TASK_DUE_MS, type CoolingActionId } from "@/features/leads/cooling-lead-actions-rules";
import type { BulkLeadTagMode, LeadTag } from "@/features/lead-tags/rules";
import { stageActorFor } from "./lead-card-stage";
import a1 from "./leads-1a1.module.css";
import { LeadsColumnsMenu1a1 } from "./_components/leads-1a1-columns-menu";
import { computeSlaInfo, type SlaInfo } from "./lead-sla";
import { useDirectorLitePage } from "@/components/arc/use-director-lite-page";
import { UserAvatar } from "@/components/ui/user-avatar";
import { EmptyState } from "@/components/empty-state";
import { LeadQualificationBadge, LeadStatusBadge } from "@/components/status-badges";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DetailDrawer } from "@/components/foundations/detail-drawer";
import {
  SheetBody,
  SheetSection,
  SheetSectionHeader,
} from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea, ScrollBar } from "@/components/ui/scroll-area";
import { LEAD_STATUS_LABELS } from "@/features/leads/lead-status-constants";
import { maskPhone, maskName, formatDate } from "@/features/quotes/utils";
import { OwnershipContext } from "@/components/ownership-context";
import { BrokerProfileViewerProvider } from "@/components/broker-profile-link";
import { LeadHealthBadge, computeLeadHealth } from "@/features/leads/components/lead-health-badge";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { LeadQuickNote } from "@/features/leads/components/lead-quick-note";
import { LeadReminder } from "@/features/leads/components/lead-reminder";
import { getLeadProductLabel, readMetaLeadDisplayDetails } from "@/features/leads/meta-lead-display";
import { leadsViewRequiresServerData } from "./leads-view-navigation";
import { MarkLeadInServiceButton } from "@/features/leads/components/mark-lead-in-service-button";
import { canDirectorMarkLeadInService } from "@/features/leads/director-service-start";
import { buildPostSaleAudienceHref } from "@/features/post-sale-audit/bulk-navigation";
import type { LeadWorkspaceItem } from "@/features/leads/components/lead-workspace-types";
import { LeadDetailsDrawer } from "@/features/leads/components/lead-details-drawer";
import { PageToolbar } from "@/components/ui/page-toolbar";
import { formatLeadCommercialTotals, sumLeadCommercialValues } from "@/features/leads/commercial-values";
export type { LeadWorkspaceItem } from "@/features/leads/components/lead-workspace-types";

export type QualifyingLeadItem = {
  id: string;
  nome: string;
  telefone: string;
  email: string | null;
  status: string;
  qualificationStatus: string;
  qualificationState: string;
  qualificationScore: number;
  qualificationDetails?: Record<string, unknown> | null;
  origem: string;
  sourceChannel?: string | null;
  sourceCampaign?: string | null;
  sourceMetadata?: unknown;
  tags?: { id: string; name: string; colorHue: number }[];
  tipo: string;
  queueId?: string | null;
  queueName?: string | null;
  queueColorHue?: number | null;
  branchId?: string | null;
  branchName?: string | null;
  createdAt: string;
};

const KANBAN_STORAGE_KEY = "ancorahub_kanban_config";

// One view of the server-enforced lead state machine. The terminal "lost" stage
// stays out of the operational board and remains available through filters/history.
const kanbanStatuses = ["new", "distributed", "in_contact", "contacted", "quote_sent", "negotiation", "documentation_pending", "under_analysis", "awaiting_reply", "converted"];

function loadKanbanConfig(): { ordered: string[]; hidden: string[] } | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(KANBAN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { ordered?: string[]; hidden?: string[] };
    if (!Array.isArray(parsed.ordered) || !Array.isArray(parsed.hidden)) return null;
    // Validate that all items are valid statuses
    const valid = parsed.ordered.every((s: string) => kanbanStatuses.includes(s));
    const validHidden = parsed.hidden.every((s: string) => kanbanStatuses.includes(s));
    if (!valid || !validHidden) return null;
    // Etapa nova (ex.: "Entrei em contato", 24/11) entra logo depois da etapa que vem antes dela no funil.
    const ordered = [...parsed.ordered];
    kanbanStatuses.forEach((status, index) => {
      if (ordered.includes(status)) return;
      const previous = kanbanStatuses[index - 1];
      const at = previous ? ordered.indexOf(previous) : -1;
      ordered.splice(at + 1, 0, status);
    });
    return { ordered, hidden: parsed.hidden };
  } catch {
    return null;
  }
}

function saveKanbanConfig(ordered: string[], hidden: string[]) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(
      KANBAN_STORAGE_KEY,
      JSON.stringify({ ordered, hidden }),
    );
  } catch {
    // localStorage may be full or unavailable
  }
}

const kanbanTone: Record<string, { dot: string; column: string; count: string }> = {
  new: {
    dot: "bg-sky-500",
    column: "border-sky-500/20 bg-sky-500/[0.035]",
    count: "border-sky-500/25 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  },
  distributed: {
    dot: "bg-blue-500",
    column: "border-blue-500/20 bg-blue-500/[0.035]",
    count: "border-blue-500/25 bg-blue-500/10 text-blue-700 dark:text-blue-300",
  },
  in_contact: {
    dot: "bg-violet-500",
    column: "border-violet-500/20 bg-violet-500/[0.035]",
    count: "border-violet-500/25 bg-violet-500/10 text-violet-700 dark:text-violet-300",
  },
  contacted: {
    dot: "bg-violet-500",
    column: "border-violet-500/20 bg-violet-500/[0.035]",
    count: "border-violet-500/25 bg-violet-500/10 text-violet-700 dark:text-violet-300",
  },
  quote_sent: {
    dot: "bg-amber-500",
    column: "border-amber-500/20 bg-amber-500/[0.035]",
    count: "border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  },
  negotiation: {
    dot: "bg-orange-500",
    column: "border-orange-500/20 bg-orange-500/[0.035]",
    count: "border-orange-500/25 bg-orange-500/10 text-orange-700 dark:text-orange-300",
  },
  documentation_pending: {
    dot: "bg-rose-500",
    column: "border-rose-500/20 bg-rose-500/[0.035]",
    count: "border-rose-500/25 bg-rose-500/10 text-rose-700 dark:text-rose-300",
  },
  under_analysis: {
    dot: "bg-cyan-500",
    column: "border-cyan-500/20 bg-cyan-500/[0.035]",
    count: "border-cyan-500/25 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300",
  },
  awaiting_reply: {
    dot: "bg-muted-foreground",
    column: "border-border bg-muted/30",
    count: "border-border bg-muted text-muted-foreground",
  },
  converted: {
    dot: "bg-emerald-500",
    column: "border-emerald-500/20 bg-emerald-500/[0.035]",
    count: "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  },
};

/** True for brokers: cards must not show when the lead reached the brokerage. */
const HideLeadArrivalContext = createContext(false);

export function LeadsWorkspace({
  leads,
  qualifyingLeads = [],
  queues = [],
  contextRole,
  postSaleEnabled = false,
  showUnassignedFilter = false,
  initialView,
  contextJobTitle,
  contextBranchId,
  slaFirstContactMinutes = 15,
  slaStagnantDays = 3,
  brokers = [],
  branches = [],
  manualAssignmentChoiceEnabled = true,
  commercialValuesEnabled = false,
  quotePlans = [],
  pageSize = 20,
  pagination,
  unassignedLeads = [],
  unassignedPagination,
  queueTabs,
  liteFilters,
  classicFilters,
  coolingLeads,
  waitingLeads,
  waitingSettings,
  contextUserId,
  tags = [],
  forecast = null,
}: {
  /** Previsão do mês no topo do kanban Lite (já no escopo de quem vê). */
  forecast?: LeadsLiteForecastData | null;
  leads: LeadWorkspaceItem[];
  qualifyingLeads?: QualifyingLeadItem[];
  queues?: Array<{ id: string; name: string; branchId: string | null }>;
  contextRole: string;
  postSaleEnabled?: boolean;
  showUnassignedFilter?: boolean;
  initialView?: string;
  contextJobTitle?: string | null;
  contextBranchId?: string | null;
  slaFirstContactMinutes?: number;
  slaStagnantDays?: number;
  brokers?: Array<{ id: string; name: string; branchId: string | null }>;
  branches?: Array<{ id: string; name: string; status?: string; acceptingLeads?: boolean; isDistributionHub?: boolean }>;
  manualAssignmentChoiceEnabled?: boolean;
  commercialValuesEnabled?: boolean;
  quotePlans?: Array<{ id: string; name: string }>;
  pageSize?: number;
  pagination?: {
    currentPage: number;
    pageSize: number;
    totalItems: number;
    totalPages: number;
  };
  unassignedLeads?: LeadWorkspaceItem[];
  unassignedPagination?: {
    currentPage: number;
    pageSize: number;
    totalItems: number;
    totalPages: number;
  };
  /** Queue tabs, shown right under the view tabs in the same area. */
  queueTabs?: React.ReactNode;
  /**
   * Chave do diretor: os filtros Lite entram na mesma barra das visões (busca, filtros e lista/kanban numa linha).
   * São as props do LeadsFilters, não um elemento: o workspace é client e recebe isto do Server Component; um
   * elemento vindo do RSC pode chegar como lazy (módulo client ainda carregando) e `cloneElement` nele vira tipo
   * undefined (React #130 em produção).
   */
  liteFilters?: Omit<LeadsFiltersProps, "trailing">;
  /** Filtros do modo normal, renderizados embaixo das abas (anatomia de página). */
  classicFilters?: React.ReactNode;
  /** Visão "Esfriando" (?view=esfriando): carregada no servidor só quando a visão está aberta. */
  coolingLeads?: LeadWorkspaceItem[] | null;
  /** Visão "Esperando resposta" (?view=esperando): carregada no servidor só quando a visão está aberta, já ordenada. */
  waitingLeads?: LeadWorkspaceItem[] | null;
  /** Tempos do vigia "Ninguém fica sem resposta" da empresa, para o selo e o "Redistribui em". */
  waitingSettings?: ResponseGuardSettings | null;
  /** Quem está vendo: decide as ações do ⋯ na visão Esfriando (Assumir some quando o lead já é seu). */
  contextUserId?: string;
  /** Etiquetas da empresa, para o "Etiquetar" da barra de lote. */
  tags?: LeadTag[];
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  // Chave do diretor: a lista Lite traz a própria barra de lote, com as mesmas ações de `selectionActions`.
  const directorLite = useDirectorLitePage();
  const [workspaceLeads, setWorkspaceLeads] = useState<LeadWorkspaceItem[]>(leads);
  const [selectedLead, setSelectedLead] = useState<LeadWorkspaceItem | null>(null);
  const [quoteLeadId, setQuoteLeadId] = useState<string | null>(null);
  const openQuoteForLead = useCallback((lead: LeadWorkspaceItem) => {
    setQuoteLeadId(lead.id);
    setSelectedLead(lead);
  }, []);
  const selectedMetaDetails = selectedLead
    ? readMetaLeadDisplayDetails(selectedLead.sourceChannel, selectedLead.sourceMetadata)
    : null;
  const drawerOptimisticSnapshots = useRef(new Map<string, LeadWorkspaceItem>());
  // Sem ?view=, abre sempre em "Todos os leads" (26/11/2026); antes abria em Qualificação IA quando havia lead qualificando.
  const [activeTab, setActiveTab] = useState<string>(() => initialView ?? "list");
  const kanbanRef = useRef<HTMLDivElement>(null);
  const [showScrollButton, setShowScrollButton] = useState(false);
  const [isDistributingAll, startDistribution] = useTransition();
  const [, startViewTransition] = useTransition();

  const [orderedStatuses, setOrderedStatuses] = useState<string[]>(() => {
    const saved = loadKanbanConfig();
    return saved?.ordered ?? kanbanStatuses;
  });
  const [hiddenStatuses, setHiddenStatuses] = useState<string[]>(() => {
    const saved = loadKanbanConfig();
    return saved?.hidden ?? [];
  });
  const [activeDragId, setActiveDragId] = useState<string | null>(null);

  // The next Server Component payload remains authoritative. This mirror only
  // bridges a committed action response so the workspace never looks stale
  // while the next navigation or realtime reconciliation is pending.
  useEffect(() => {
    setWorkspaceLeads(leads);
    // The open drawer holds its own copy; keep it in step with the fresh payload.
    setSelectedLead((current) => current ? leads.find((lead) => lead.id === current.id) ?? current : current);
  }, [leads]);

  const visibleStatuses = useMemo(
    () => orderedStatuses.filter((s) => !hiddenStatuses.includes(s)),
    [orderedStatuses, hiddenStatuses],
  );

  useEffect(() => {
    saveKanbanConfig(orderedStatuses, hiddenStatuses);
  }, [orderedStatuses, hiddenStatuses]);

  function toggleStatusVisibility(status: string) {
    setHiddenStatuses((current) =>
      current.includes(status)
        ? current.filter((s) => s !== status)
        : [...current, status],
    );
  }

  const handleViewChange = useCallback((view: string) => {
    setActiveTab(view);
    const currentQuery = typeof window === "undefined" ? searchParams.toString() : window.location.search;
    const currentView = new URLSearchParams(currentQuery).get("view");
    const requiresServerData = leadsViewRequiresServerData(view, currentView);
    const params = new URLSearchParams(currentQuery);
    params.delete("page");
    if (view === "list") params.delete("view");
    else params.set("view", view);
    const query = params.toString();
    const target = `/leads${query ? `?${query}` : ""}`;

    // List, Kanban, qualification, radar and lost views all use the data that
    // is already in this payload. Updating only the address bar keeps those
    // tabs instant instead of re-running the full /leads server loader.
    if (!requiresServerData) {
      window.history.replaceState(window.history.state, "", target);
      return;
    }

    window.history.replaceState(window.history.state, "", target);
    startViewTransition(() => {
      router.replace(target, { scroll: false });
    });
  }, [router, searchParams]);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 8 },
    }),
  );

  useEffect(() => {
    const el = kanbanRef.current;
    if (!el) return;
    const viewport = el.parentElement;
    if (!viewport) return;

    const checkScroll = () => {
      setShowScrollButton(viewport.scrollLeft > 20);
    };

    checkScroll();
    viewport.addEventListener("scroll", checkScroll, { passive: true });
    return () => viewport.removeEventListener("scroll", checkScroll);
  }, []);

  const scrollToStart = useCallback(() => {
    const el = kanbanRef.current;
    if (!el) return;
    const viewport = el.parentElement;
    if (!viewport) return;
    viewport.scrollTo({ left: 0, behavior: "smooth" });
  }, []);

  const activeLeadIds = useMemo(
    () => (activeTab === "sem-atribuicao" ? unassignedLeads : workspaceLeads).map((lead) => lead.id),
    [activeTab, unassignedLeads, workspaceLeads],
  );
  const multiSelect = useMultiSelect(activeLeadIds);
  const isMarketing = contextJobTitle === "marketing";
  const shouldMask = (lead: LeadWorkspaceItem) => {
    return isMarketing && lead.branchId !== contextBranchId;
  };
  const groupedLeads = useMemo(
    () =>
      Object.fromEntries(
        kanbanStatuses.map((status) => [status, workspaceLeads.filter((lead) => lead.status === status)]),
      ),
    [workspaceLeads],
  );
  const filteredBrokers = useMemo(() => {
    if (!selectedLead || !brokers) return [];
    return brokers.filter((b) => b.branchId === selectedLead.branchId);
  }, [selectedLead, brokers]);

  const unassignedCount = unassignedPagination?.totalItems ?? unassignedLeads.length;
  const leadCount = pagination?.totalItems ?? workspaceLeads.length;
  const canCall =
    selectedLead && !(contextRole === "broker" && selectedLead.status === "distributed");

  const handleDistributeAll = useCallback(() => {
    startDistribution(async () => {
      const result = await distributeAllUnassignedLeadsAction();
      if (result.error) {
        toast.error("Não foi possível distribuir os leads", {
          description: result.error,
        });
        return;
      }

      toast.success("Distribuição iniciada", {
        description: result.message,
      });
      router.refresh();
    });
  }, [router]);

  const applyLeadPatch = useCallback((leadIds: string[], patch: (lead: LeadWorkspaceItem) => LeadWorkspaceItem) => {
    const changedIds = new Set(leadIds);
    setWorkspaceLeads((current) => current.map((lead) => changedIds.has(lead.id) ? patch(lead) : lead));
    setSelectedLead((current) => current && changedIds.has(current.id) ? patch(current) : current);
    multiSelect.clear();
  }, [multiSelect.clear]);

  // "Etiquetar" em lote: as etiquetas mudam na hora nas linhas, e a seleção continua para outra etiqueta.
  const handleBulkTagCommitted = useCallback(({ leadIds: changedLeadIds, tag, mode }: { leadIds: string[]; tag: LeadTag; mode: BulkLeadTagMode }) => {
    const changedIds = new Set(changedLeadIds);
    const patch = (lead: LeadWorkspaceItem): LeadWorkspaceItem => {
      const current = lead.tags ?? [];
      const next = mode === "add"
        ? (current.some((item) => item.id === tag.id) ? current : [...current, tag].sort((a, b) => a.name.localeCompare(b.name, "pt-BR")))
        : current.filter((item) => item.id !== tag.id);
      return { ...lead, tags: next };
    };
    setWorkspaceLeads((current) => current.map((lead) => changedIds.has(lead.id) ? patch(lead) : lead));
    setSelectedLead((current) => current && changedIds.has(current.id) ? patch(current) : current);
  }, []);

  // Esfriando: o que já mudou aqui some ou muda na lista antes do servidor atualizar a página.
  const [coolingTarget, setCoolingTarget] = useState<{ lead: LeadWorkspaceItem; action: CoolingActionId; idleMs: number | null } | null>(null);
  const [coolingChanges, setCoolingChanges] = useState<{ removed: string[]; nudged: Record<string, string> }>({ removed: [], nudged: {} });
  const coolingList = useMemo(() => coolingLeads
    ? coolingLeads
      .filter((lead) => !coolingChanges.removed.includes(lead.id))
      .map((lead) => coolingChanges.nudged[lead.id] ? { ...lead, nextOpenTaskDueAt: coolingChanges.nudged[lead.id] } : lead)
    : null, [coolingLeads, coolingChanges]);
  const hideAiQualification = contextRole === "manager" || contextRole === "supervisor";
  const coolingActor = contextUserId ? { role: contextRole, userId: contextUserId } : undefined;
  // Esperando resposta: Assumir e Redistribuir tiram o lead da lista na hora; a página atualiza depois.
  const [waitingTarget, setWaitingTarget] = useState<{ lead: LeadWorkspaceItem; action: CoolingActionId; idleMs: number | null } | null>(null);
  const [waitingRemoved, setWaitingRemoved] = useState<string[]>([]);
  const waitingList = useMemo(() => waitingLeads ? waitingLeads.filter((lead) => !waitingRemoved.includes(lead.id)) : null, [waitingLeads, waitingRemoved]);
  const handleCoolingCommitted = useCallback((commit: CoolingActionCommit) => {
    if (commit.action === "nudge") {
      const due = new Date(Date.now() + NUDGE_TASK_DUE_MS).toISOString();
      setCoolingChanges((current) => ({ ...current, nudged: { ...current.nudged, [commit.leadId]: due } }));
    } else {
      // Assumir e Redistribuir recomeçam o atendimento: o lead sai do radar.
      setCoolingChanges((current) => ({ ...current, removed: [...current.removed, commit.leadId] }));
      const patch = (lead: LeadWorkspaceItem): LeadWorkspaceItem => ({
        ...lead,
        corretorId: commit.corretorId ?? lead.corretorId,
        corretorNome: commit.action === "assume" ? "Você" : commit.corretorNome ?? lead.corretorNome,
        assignedAt: new Date().toISOString(),
      });
      setWorkspaceLeads((current) => current.map((lead) => lead.id === commit.leadId ? patch(lead) : lead));
      setSelectedLead((current) => current && current.id === commit.leadId ? patch(current) : current);
    }
    router.refresh();
  }, [router]);

  const handleBulkStatusCommitted = useCallback(({ leadIds: changedLeadIds, newStatus }: { leadIds: string[]; newStatus: string }) => {
    const stageEnteredAt = new Date().toISOString();
    applyLeadPatch(changedLeadIds, (lead) => ({ ...lead, status: newStatus, stageEnteredAt }));
  }, [applyLeadPatch]);

  const handleBulkReassignCommitted = useCallback(({ leadIds: changedLeadIds, brokerId }: { leadIds: string[]; brokerId: string }) => {
    const broker = brokers.find((item) => item.id === brokerId);
    applyLeadPatch(changedLeadIds, (lead) => ({
      ...lead,
      corretorId: brokerId,
      corretorNome: broker?.name ?? lead.corretorNome,
      assignedAt: new Date().toISOString(),
      distributionStatus: "assigned",
    }));
  }, [applyLeadPatch, brokers]);

  const handleBulkBranchCommitted = useCallback(({ leadIds: changedLeadIds, branchId }: { leadIds: string[]; branchId: string }) => {
    const branch = branches.find((item) => item.id === branchId);
    applyLeadPatch(changedLeadIds, (lead) => ({
      ...lead,
      branchId,
      branchName: branch?.name ?? lead.branchName,
      corretorId: null,
      corretorNome: null,
      status: "new",
      distributionStatus: "unassigned",
    }));
    router.refresh();
  }, [applyLeadPatch, branches, router]);

  const handleBulkRevertCommitted = useCallback(({ leadIds: changedLeadIds }: { leadIds: string[] }) => {
    applyLeadPatch(changedLeadIds, (lead) => ({
      ...lead,
      qualificationStatus: "qualifying",
      corretorId: null,
      corretorNome: null,
      status: "new",
      distributionStatus: "unassigned",
    }));
    router.refresh();
  }, [applyLeadPatch, router]);

  const handleDrawerManagementCommitted = useCallback((result: {
    entity?: { leadId: string; branchId?: string | null; corretorId?: string | null; status?: string; distributionStatus?: string; distributionRemovalReason?: string | null; distributionRemovalNote?: string | null };
  }) => {
    const entity = result.entity;
    if (entity) drawerOptimisticSnapshots.current.delete(entity.leadId);
    if (entity) {
      const broker = entity.corretorId ? brokers.find((item) => item.id === entity.corretorId) : null;
      applyLeadPatch([entity.leadId], (lead) => ({
        ...lead,
        branchId: entity.branchId ?? lead.branchId,
        corretorId: entity.corretorId === undefined ? lead.corretorId : entity.corretorId,
        corretorNome: entity.corretorId === undefined ? lead.corretorNome : broker?.name ?? null,
        status: entity.status ?? lead.status,
        assignedAt: entity.corretorId ? new Date().toISOString() : lead.assignedAt,
        distributionStatus: entity.distributionStatus ?? (entity.corretorId ? "assigned" : lead.distributionStatus),
        // A manual assignment clears the removal; the removal action sets it.
        distributionRemovalReason: entity.corretorId ? null : entity.distributionRemovalReason === undefined ? lead.distributionRemovalReason : entity.distributionRemovalReason,
        distributionRemovalNote: entity.corretorId ? null : entity.distributionRemovalNote === undefined ? lead.distributionRemovalNote : entity.distributionRemovalNote,
      }));
    }
    setSelectedLead(null);
  }, [applyLeadPatch, brokers]);

  const handleDrawerReassignOptimistic = useCallback((brokerId: string) => {
    const broker = brokers.find((item) => item.id === brokerId);
    const now = new Date().toISOString();
    setWorkspaceLeads((current) => current.map((lead) => {
      if (lead.id !== selectedLead?.id) return lead;
      drawerOptimisticSnapshots.current.set(lead.id, lead);
      return {
        ...lead,
        corretorId: brokerId,
        corretorNome: broker?.name ?? lead.corretorNome,
        status: "distributed",
        distributionStatus: "assigned",
        assignedAt: now,
      };
    }));
    setSelectedLead((current) => current && current.id === selectedLead?.id ? {
      ...current,
      corretorId: brokerId,
      corretorNome: broker?.name ?? current.corretorNome,
      status: "distributed",
      distributionStatus: "assigned",
      assignedAt: now,
    } : current);
  }, [brokers, selectedLead?.id]);

  const handleDrawerReassignRollback = useCallback(() => {
    const snapshots = new Map(drawerOptimisticSnapshots.current);
    if (!snapshots.size) return;
    setWorkspaceLeads((current) => current.map((lead) => snapshots.get(lead.id) ?? lead));
    setSelectedLead((current) => current ? snapshots.get(current.id) ?? current : current);
    drawerOptimisticSnapshots.current.clear();
  }, []);

  const selectionActions = useMemo(() => (
    <>
      {(contextRole === "director" || contextRole === "manager") && (
        <>
          <BulkStatusDialog
            leadIds={multiSelect.selectedIds}
            role={contextRole}
            bulkStatusAction={bulkChangeLeadStatusAction}
            onCommitted={handleBulkStatusCommitted}
          />
          <BulkReassignDialog
            leadIds={multiSelect.selectedIds}
            brokers={brokers}
            branches={branches}
            role={contextRole}
            onCommitted={handleBulkReassignCommitted}
            onBranchCommitted={handleBulkBranchCommitted}
            onRevertCommitted={handleBulkRevertCommitted}
          />
          {postSaleEnabled ? <Button type="button" size="sm" variant="outline" disabled={!buildPostSaleAudienceHref(multiSelect.selectedIds)} onClick={() => {
            const href = buildPostSaleAudienceHref(multiSelect.selectedIds);
            if (href) router.push(href);
          }}>Enviar pós-venda</Button> : null}
        </>
      )}
    </>
  ), [contextRole, multiSelect.selectedIds, multiSelect.count, brokers, branches, postSaleEnabled, router, handleBulkReassignCommitted, handleBulkBranchCommitted, handleBulkRevertCommitted, handleBulkStatusCommitted]);


  const activeCount = useMemo(() => workspaceLeads.filter((l) => l.status === "in_contact" || l.status === "contacted" || l.status === "negotiation").length, [workspaceLeads]);
  const convertedCount = useMemo(() => workspaceLeads.filter((l) => l.status === "converted").length, [workspaceLeads]);
  const leadsTrend = useMemo(() => {
    return Array.from({ length: 7 }, (_, index) => {
      const date = new Date();
      date.setDate(date.getDate() - (6 - index));
      date.setHours(0, 0, 0, 0);
      const dayStart = date.getTime();
      const dayEnd = dayStart + 24 * 60 * 60 * 1000;

      const dayLeads = workspaceLeads.filter((lead) => {
        const createdAt = new Date(lead.createdAt).getTime();
        return createdAt >= dayStart && createdAt < dayEnd;
      });

      return {
        unassigned: dayLeads.filter((lead) => !lead.corretorId).length,
        active: dayLeads.filter((lead) => lead.status === "in_contact" || lead.status === "contacted" || lead.status === "negotiation").length,
        converted: dayLeads.filter((lead) => lead.status === "converted").length,
      };
    });
  }, [workspaceLeads]);

  function handleDragStart(event: DragStartEvent) {
    setActiveDragId(String(event.active.id));
  }

  // Reordena as colunas do kanban (mouse e teclado no Lite usam a mesma regra).
  function moveKanbanColumn(activeId: string, overId: string) {
    setOrderedStatuses((current) => {
      const oldIndex = current.indexOf(activeId);
      const newIndex = current.indexOf(overId);
      if (oldIndex === -1 || newIndex === -1) return current;
      return arrayMove(current, oldIndex, newIndex);
    });
  }

  function handleDragEnd(event: DragEndEvent) {
    setActiveDragId(null);
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    moveKanbanColumn(String(active.id), String(over.id));
  }

  // Abas de visão e menu de colunas: na tela atual ficam na própria linha; com a chave, entram na barra dos filtros.
  const viewTabs = (
    <TabsList aria-label="Visualização de leads" className="min-w-0 flex-1">
      <TabsTrigger value="list" className="text-xs gap-1.5">
        <UserList className="size-4" />
        <span className="hidden sm:inline">Todos os Leads</span>
        <span className="sm:hidden">Lista</span>
        {leadCount > 0 ? (
          <Badge variant="secondary" className="ml-1 rounded-full px-1.5 py-0 text-[10px]">
            {leadCount}
          </Badge>
        ) : null}
      </TabsTrigger>
      <TabsTrigger value="kanban" className="text-xs gap-1.5">
        <SquaresFour className="size-4" />
        <span className="hidden sm:inline">Kanban do Funil</span>
        <span className="sm:hidden">Kanban</span>
      </TabsTrigger>
      {hideAiQualification ? null : <TabsTrigger value="qualificacoes" className="text-xs gap-1.5">
        <Target className="size-4 text-primary" />
        <span className="hidden sm:inline">Qualificação IA</span>
        <span className="sm:hidden">Qualificação</span>
        {qualifyingLeads.length > 0 ? (
          <Badge variant="secondary" className="ml-1 rounded-full px-1.5 py-0 text-[10px]">
            {qualifyingLeads.length}
          </Badge>
        ) : null}
      </TabsTrigger>}
      <TabsTrigger value="radar" className="text-xs gap-1.5">
        <Sparkle className="size-4 text-primary" />
        <span className="hidden sm:inline">Radar de Negociações (IA)</span>
        <span className="sm:hidden">Radar IA</span>
      </TabsTrigger>
      <TabsTrigger value="perdidos" className="text-xs gap-1.5 text-muted-foreground data-[state=active]:text-destructive">
        <XCircle className="size-4 text-destructive" />
        <span className="hidden sm:inline">Perdidos & Inativos</span>
        <span className="sm:hidden">Perdidos</span>
        {workspaceLeads.filter((l) => l.status === "lost").length > 0 ? (
          <Badge variant="destructive" className="ml-1 rounded-full px-1.5 py-0 text-[10px]">
            {workspaceLeads.filter((l) => l.status === "lost").length}
          </Badge>
        ) : null}
      </TabsTrigger>
      {showUnassignedFilter ? (
        <TabsTrigger value="sem-atribuicao" className="text-xs gap-1.5">
          <UserSwitch className="size-4 text-warning" />
          <span className="hidden sm:inline">Sem Atribuição</span>
          <span className="sm:hidden">Sem atrib.</span>
          {unassignedCount > 0 ? (
            <Badge variant="warning" className="ml-1 rounded-full px-1.5 py-0 text-[10px]">
              {unassignedCount}
            </Badge>
          ) : null}
        </TabsTrigger>
      ) : null}
    </TabsList>
  );
  // Visões no Lite: as mesmas abas, em sentence case e rótulos curtos, com as contagens de hoje.
  const lostCount = workspaceLeads.filter((l) => l.status === "lost").length;
  // Visões no Lite (27/11/2026, artifact "Leads da gestão" 1:1): pílula cinza com a visão escolhida em branco.
  const liteViews: { value: string; label: string; count?: number }[] = [
    { value: "list", label: "Todos os leads", count: leadCount },
    { value: "kanban", label: "Kanban" },
    { value: "esperando", label: "Esperando resposta", count: waitingList?.length },
    { value: "esfriando", label: "Esfriando", count: coolingLeads?.length },
    // Gestor e supervisor (01/12/2026): sem a visão Qualificação IA.
    ...(hideAiQualification ? [] : [{ value: "qualificacoes", label: "Qualificação IA", count: qualifyingLeads.length }]),
    { value: "radar", label: "Radar IA" },
    { value: "perdidos", label: "Perdidos", count: lostCount },
    ...(showUnassignedFilter ? [{ value: "sem-atribuicao", label: "Sem atribuição", count: unassignedCount }] : []),
  ];
  const liteViewTabs = (
    <nav className={a1.views} aria-label="Visões dos leads">
      {liteViews.map((view) => (
        <button key={view.value} type="button" className={a1.viewbtn} aria-current={activeTab === view.value ? "page" : undefined} onClick={() => handleViewChange(view.value)}>
          {view.label}
          {view.count ? <span className={a1.count}>{view.count.toLocaleString("pt-BR")}</span> : null}
        </button>
      ))}
    </nav>
  );
  const liteColumnsMenu = (
    <LeadsColumnsMenu1a1
      columns={kanbanStatuses.map((status) => ({ id: status, label: statusLabel(status), visible: !hiddenStatuses.includes(status) }))}
      onToggle={toggleStatusVisibility}
    />
  );
  const columnsMenu = (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button size="sm" variant="outline" className="shrink-0 gap-1.5 text-xs" />}>
        <SlidersHorizontal className="size-3.5" />
        <span className="hidden sm:inline">Colunas</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuLabel className="text-xs">Colunas do Kanban</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {kanbanStatuses.map((status) => (
          <DropdownMenuCheckboxItem
            key={status}
            className="text-xs"
            checked={!hiddenStatuses.includes(status)}
            onCheckedChange={() => toggleStatusVisibility(status)}
          >
            {statusLabel(status)}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <HideLeadArrivalContext.Provider value={contextRole === "broker"}>
    <BrokerProfileViewerProvider viewerRole={contextRole}>
    <div className={directorLite ? `operational-workspace ${a1.stack}` : "operational-workspace flex min-h-0 flex-1 flex-col gap-4"}>
      {/* ─── 4. TABS E CONTEÚDO PRINCIPAL ─── */}
      <Tabs value={activeTab} onValueChange={handleViewChange} className={directorLite ? a1.stack : "flex min-h-0 flex-1 flex-col"}>
        {directorLite ? (
          <div className={a1.stack}>
            {/* Uma linha de visões (rola dentro dela) e, embaixo, a barra de busca, filtros, etapa, fila e período. */}
            <div className={a1.viewsRow}>
              {liteViewTabs}
              {activeTab === "kanban" && !forecast ? liteColumnsMenu : null}
            </div>
            {liteFilters ? <LeadsFilters {...liteFilters} /> : null}
            {queueTabs}
          </div>
        ) : (
        // Anatomia de página (skill interface-enxuta): abas com contagem primeiro, depois filas e filtros.
        <PageToolbar
          tabs={<div className="flex items-center gap-2">{viewTabs}{columnsMenu}</div>}
          below={queueTabs || classicFilters ? <>{queueTabs}{classicFilters}</> : undefined}
        />
        )}

        {/* ─── TAB 1: LISTA PRINCIPAL (TABELA) ─── */}
        <TabsContent value="list" className={directorLite ? a1.region : "mt-4"}>
          <div className="space-y-4">
            {directorLite ? null : (
              <SelectionToolbar
                selectedCount={multiSelect.count}
                totalCount={workspaceLeads.length}
                onClear={multiSelect.clear}
              >
                {selectionActions}
              </SelectionToolbar>
            )}
            <div className="w-full">
              <LeadsListSwitch
                leads={workspaceLeads}
                contextRole={contextRole}
                shouldMask={shouldMask}
                slaFirstContactMinutes={slaFirstContactMinutes}
                slaStagnantDays={slaStagnantDays}
                pageSize={pageSize}
                pagination={pagination}
                selectedIds={multiSelect.selectedIds}
                isAllSelected={multiSelect.isAllSelected}
                onToggleRow={multiSelect.toggle}
                onSelectAll={(checked: boolean) => {
                  if (checked) multiSelect.setSelected(workspaceLeads.map((lead) => lead.id));
                  else multiSelect.clear();
                }}
                onRowClick={setSelectedLead}
                liteBulk={directorLite ? {
                  role: contextRole,
                  postSaleEnabled,
                  brokers,
                  branches,
                  tags,
                  onTagCommitted: handleBulkTagCommitted,
                  onStatusCommitted: handleBulkStatusCommitted,
                  onReassignCommitted: handleBulkReassignCommitted,
                  onBranchCommitted: handleBulkBranchCommitted,
                  onRevertCommitted: handleBulkRevertCommitted,
                } : undefined}
              />
            </div>
          </div>
        </TabsContent>

        {/* ─── TAB 2: KANBAN DO FUNIL ─── */}
        <TabsContent value="kanban" className={directorLite ? a1.region : "relative mt-4 min-h-0 min-w-0 flex-1 overflow-hidden max-h-[80vh]"}>
          {directorLite ? (
            <LeadsLiteKanban
              statuses={visibleStatuses}
              groupedLeads={groupedLeads}
              onMoveColumn={moveKanbanColumn}
              onOpen={setSelectedLead}
              onQuote={openQuoteForLead}
              commercialValuesEnabled={commercialValuesEnabled}
              isSelected={multiSelect.isSelected}
              onToggle={multiSelect.toggle}
              selectedIds={multiSelect.selectedIds}
              onClearSelection={multiSelect.clear}
              bulk={{
                role: contextRole,
                postSaleEnabled,
                brokers,
                branches,
                tags,
                onTagCommitted: handleBulkTagCommitted,
                onStatusCommitted: handleBulkStatusCommitted,
                onReassignCommitted: handleBulkReassignCommitted,
                onBranchCommitted: handleBulkBranchCommitted,
                onRevertCommitted: handleBulkRevertCommitted,
              }}
              hideArrival={contextRole === "broker"}
              slaFirstContactMinutes={slaFirstContactMinutes}
              slaStagnantDays={slaStagnantDays}
              stageActor={(lead) => stageActorFor(contextRole, lead, { branchId: contextBranchId })}
              onStageCommitted={handleBulkStatusCommitted}
              forecast={forecast}
              columnsMenu={liteColumnsMenu}
            />
          ) : (
          <>
          <SelectionToolbar
            selectedCount={multiSelect.count}
            totalCount={workspaceLeads.length}
            onClear={multiSelect.clear}
          >
            {selectionActions}
          </SelectionToolbar>
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
            modifiers={[restrictToHorizontalAxis]}
          >
            <ScrollArea className="h-full w-full" aria-label="Funil de leads em Kanban">
              <div ref={kanbanRef} className="flex min-w-max items-start gap-4 pr-4">
                <SortableContext items={visibleStatuses} strategy={horizontalListSortingStrategy}>
                  {visibleStatuses.map((status) => (
                    <SortableKanbanColumn
                      key={status}
                      status={status}
                      leads={groupedLeads[status] ?? []}
                      onOpen={setSelectedLead}
                      onQuote={openQuoteForLead}
                      commercialValuesEnabled={commercialValuesEnabled}
                      isSelected={multiSelect.isSelected}
                      onToggle={multiSelect.toggle}
                      slaFirstContactMinutes={slaFirstContactMinutes}
                      slaStagnantDays={slaStagnantDays}
                    />
                  ))}
                </SortableContext>
              </div>
              <ScrollBar orientation="horizontal" />
            </ScrollArea>
          </DndContext>
          <DragOverlay dropAnimation={null}>
            {activeDragId ? (
              <div className="w-72 sm:w-80 opacity-90">
                <KanbanColumn
                  status={activeDragId}
                  leads={groupedLeads[activeDragId] ?? []}
                  onOpen={() => {}}
                  onQuote={() => {}}
                  commercialValuesEnabled={false}
                  isSelected={() => false}
                  onToggle={() => {}}
                  slaFirstContactMinutes={slaFirstContactMinutes}
                  slaStagnantDays={slaStagnantDays}
                />
              </div>
            ) : null}
          </DragOverlay>
          {showScrollButton && (
            <button
              onClick={scrollToStart}
              className="absolute bottom-12 left-3 z-10 flex items-center gap-1.5 rounded-full border border-border/80 bg-background/90 px-3 py-1.5 text-xs font-medium text-muted-foreground shadow-none backdrop-blur-sm transition-all duration-[var(--duration-quick)] ease-[var(--ease-smooth-out)] hover:bg-background hover:text-foreground hover:shadow-none active:scale-95"
            >
              <ArrowLeft className="size-3.5" />
              Início
            </button>
          )}
          <p className="mt-3 text-xs text-muted-foreground">
            Arraste as colunas para reordenar. Use o botão &quot;Colunas&quot; para exibir/ocultar etapas.
          </p>
          </>
          )}
        </TabsContent>

        {/* ─── ESPERANDO RESPOSTA (cliente esperando uma pessoa da equipe) ─── */}
        <TabsContent value="esperando" className={directorLite ? a1.region : "mt-4"}>
          {waitingList && waitingSettings ? (
            <>
              <LeadsLiteWaiting
                leads={waitingList}
                settings={waitingSettings}
                onOpen={setSelectedLead}
                actor={coolingActor}
                onAction={(lead, action) => setWaitingTarget({ lead, action, idleMs: null })}
              />
              <CoolingActionPanel
                target={waitingTarget}
                onClose={() => setWaitingTarget(null)}
                onCommitted={(commit) => {
                  if (commit.action !== "nudge") setWaitingRemoved((current) => [...current, commit.leadId]);
                  handleCoolingCommitted(commit);
                }}
              />
            </>
          ) : (
            <p className="text-sm text-muted-foreground" role="status">Carregando clientes esperando…</p>
          )}
        </TabsContent>

        {/* ─── ESFRIANDO (radar de leads parados) ─── */}
        <TabsContent value="esfriando" className={directorLite ? a1.region : "mt-4"}>
          {coolingList ? (
            <>
              <LeadsLiteCooling
                leads={coolingList}
                onOpen={setSelectedLead}
                actor={coolingActor}
                onAction={(lead, action, idleMs) => setCoolingTarget({ lead, action, idleMs })}
              />
              <CoolingActionPanel target={coolingTarget} onClose={() => setCoolingTarget(null)} onCommitted={handleCoolingCommitted} />
            </>
          ) : (
            <p className="text-sm text-muted-foreground" role="status">Carregando leads parados…</p>
          )}
        </TabsContent>

        {/* ─── TAB 3: QUALIFICAÇÃO IA ─── */}
        <TabsContent value="qualificacoes" className={directorLite ? a1.region : "mt-4"}>
          {qualifyingLeads.length === 0 ? (
            <EmptyState
              variant="ghost"
              icon={Target}
              title="Nenhum lead em qualificação no momento"
              description="Os contatos recebidos via webhook, WhatsApp ou CSV com qualificação ativa aparecerão aqui enquanto o assistente realiza a triagem."
            />
          ) : (
            <div className="w-full">
              <QualifyingLeadsListSwitch
                leads={qualifyingLeads}
                contextRole={contextRole}
                queues={queues}
                pageSize={pageSize}
                onOpen={(lead) => setSelectedLead(lead as unknown as LeadWorkspaceItem)}
              />
            </div>
          )}
        </TabsContent>

        {/* ─── TAB 4: RADAR DE NEGOCIAÇÕES (IA) ─── */}
        <TabsContent value="radar" className={directorLite ? a1.region : "mt-4"}>
          <NegotiationsRadarTab
            leads={workspaceLeads}
            branches={branches}
            brokers={brokers}
            contextRole={contextRole}
          />
        </TabsContent>

        {/* ─── TAB 5: PERDIDOS & INATIVOS ─── */}
        <TabsContent value="perdidos" className={directorLite ? a1.region : "mt-4"}>
          <div className="space-y-4">
            <div className="w-full">
              <LeadsListSwitch
                leads={workspaceLeads.filter((l) => l.status === "lost")}
                contextRole={contextRole}
                shouldMask={shouldMask}
                slaFirstContactMinutes={slaFirstContactMinutes}
                slaStagnantDays={slaStagnantDays}
                pageSize={pageSize}
                pagination={pagination}
                selectedIds={multiSelect.selectedIds}
                isAllSelected={false}
                onToggleRow={multiSelect.toggle}
                // In Lite this callback is the bulk bar's "clear selection"; the legacy table keeps its no-op.
                onSelectAll={directorLite ? multiSelect.clear : () => {}}
                onRowClick={setSelectedLead}
                liteBulk={directorLite ? { brokers: [], branches: [] } : undefined}
              />
            </div>
          </div>
        </TabsContent>

        {/* ─── TAB 6: SEM ATRIBUIÇÃO (DIREÇÃO) ─── */}
        {showUnassignedFilter ? (
          <TabsContent value="sem-atribuicao" className={directorLite ? a1.region : "mt-4"}>
            {unassignedLeads.length === 0 ? (
              <EmptyState
                variant="ghost"
                icon={UserSwitch}
                title="Nenhum lead sem atribuição"
                description="Todos os leads operacionais possuem um corretor responsável no momento."
              />
            ) : (
              <div className={directorLite ? a1.stack : "space-y-4"}>
                {directorLite ? (
                  // Cartão do artifact "Leads da gestão" (27/11/2026): título, quantos esperam e "Distribuir todos".
                  <div className={`${a1.gx} ${a1.card} ${a1.recover}`}>
                    <div>
                      <p className={a1.recoverTitle}>Recuperar leads sem corretor</p>
                      <p className={a1.recoverText}>
                        {unassignedCount === 1 ? "1 lead esperando um corretor." : `${unassignedCount.toLocaleString("pt-BR")} leads esperando um corretor.`} Reenvia todos os elegíveis para as ofertas automáticas da fila.
                      </p>
                    </div>
                    <button type="button" className={`${a1.pill} ${a1.pillPrimary}`} disabled={isDistributingAll} onClick={handleDistributeAll}>
                      {isDistributingAll ? "Distribuindo…" : "Distribuir todos"}
                    </button>
                  </div>
                ) : (
                <div className={"flex flex-col gap-3 rounded-[var(--radius-card)] border border-border/70 bg-muted/20 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"}>
                  <div>
                    <p className="text-sm font-medium text-foreground">Recuperar leads sem corretor</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Reenvia todos os leads elegíveis para as ofertas automáticas da fila.
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    className="shrink-0"
                    disabled={isDistributingAll}
                    onClick={handleDistributeAll}
                  >
                    <ArrowsClockwise className="size-4" />
                    {isDistributingAll ? "Distribuindo..." : "Distribuir todos"}
                  </Button>
                </div>
                )}
                {directorLite ? null : (
                  <SelectionToolbar
                    selectedCount={multiSelect.count}
                    totalCount={unassignedLeads.length}
                    onClear={multiSelect.clear}
                  >
                    {selectionActions}
                  </SelectionToolbar>
                )}
                <div className="w-full">
                  <LeadsListSwitch
                    leads={unassignedLeads}
                    contextRole={contextRole}
                    shouldMask={shouldMask}
                    slaFirstContactMinutes={slaFirstContactMinutes}
                    slaStagnantDays={slaStagnantDays}
                    pageSize={unassignedPagination?.pageSize ?? pageSize}
                    pagination={unassignedPagination ?? pagination}
                    selectedIds={multiSelect.selectedIds}
                    isAllSelected={unassignedLeads.every((lead) => multiSelect.isSelected(lead.id))}
                    onToggleRow={multiSelect.toggle}
                    onSelectAll={(checked: boolean) => {
                      if (checked) multiSelect.setSelected(unassignedLeads.map((lead) => lead.id));
                      else multiSelect.clear();
                    }}
                    onRowClick={setSelectedLead}
                    liteBulk={directorLite ? {
                      role: contextRole,
                      postSaleEnabled,
                      brokers,
                      branches,
                      onStatusCommitted: handleBulkStatusCommitted,
                      onReassignCommitted: handleBulkReassignCommitted,
                      onBranchCommitted: handleBulkBranchCommitted,
                      onRevertCommitted: handleBulkRevertCommitted,
                    } : undefined}
                  />
                </div>
              </div>
            )}
          </TabsContent>
        ) : null}
      </Tabs>

      {/* ─── QUICK VIEW DETAIL DRAWER ─── */}
      {selectedLead ? <LeadDetailsDrawer
        lead={selectedLead}
        skin1a1={directorLite}
        contextRole={contextRole}
        contextJobTitle={contextJobTitle}
        contextBranchId={contextBranchId}
        brokers={brokers}
        branches={branches}
        manualAssignmentChoiceEnabled={manualAssignmentChoiceEnabled}
        commercialValuesEnabled={commercialValuesEnabled}
        quotePlans={quotePlans}
        initialQuoteOpen={quoteLeadId === selectedLead.id}
        slaFirstContactMinutes={slaFirstContactMinutes}
        slaStagnantDays={slaStagnantDays}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedLead(null);
            setQuoteLeadId(null);
          }
        }}
        onManagementCommitted={handleDrawerManagementCommitted}
        onReassignOptimistic={handleDrawerReassignOptimistic}
        onReassignRollback={handleDrawerReassignRollback}
        onLeadPatch={(patch) => applyLeadPatch([selectedLead.id], (lead) => ({ ...lead, ...patch }))}
        topSlot={activeTab === "esfriando" && coolingActor && coolingLeads?.some((lead) => lead.id === selectedLead.id) ? (
          <CoolingDrawerActions
            key={selectedLead.id}
            lead={selectedLead}
            actions={coolingActionsFor(coolingActor, selectedLead)}
            idleMs={classifyCooling(selectedLead)?.idleMs ?? null}
            onCommitted={handleCoolingCommitted}
          />
        ) : null}
      /> : null}
    </div>
    </BrokerProfileViewerProvider>
    </HideLeadArrivalContext.Provider>
  );
}

function SortableKanbanColumn({
  status,
  leads,
  onOpen,
  onQuote,
  commercialValuesEnabled,
  isSelected,
  onToggle,
  slaFirstContactMinutes = 15,
  slaStagnantDays = 3,
}: {
  status: string;
  leads: LeadWorkspaceItem[];
  onOpen: (lead: LeadWorkspaceItem) => void;
  onQuote: (lead: LeadWorkspaceItem) => void;
  commercialValuesEnabled: boolean;
  isSelected: (id: string) => boolean;
  onToggle: (id: string) => void;
  slaFirstContactMinutes?: number;
  slaStagnantDays?: number;
}) {
  // role "group" em vez do "button" padrão do dnd-kit: a coluna arrastável contém cartões com botões e links,
  // e filhos de role="button" viram texto para o leitor de tela. Teclado e arrastar seguem iguais.
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: status,
    attributes: { role: "group" },
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
    cursor: "grab",
  } as const;

  return (
    <div ref={setNodeRef} style={style} {...attributes} {...listeners}>
      <KanbanColumn
        leads={leads}
        onOpen={onOpen}
        onQuote={onQuote}
        commercialValuesEnabled={commercialValuesEnabled}
        status={status}
        isSelected={isSelected}
        onToggle={onToggle}
        slaFirstContactMinutes={slaFirstContactMinutes}
        slaStagnantDays={slaStagnantDays}
      />
    </div>
  );
}

function KanbanColumn({
  leads,
  onOpen,
  onQuote,
  commercialValuesEnabled,
  status,
  isSelected,
  onToggle,
  slaFirstContactMinutes = 15,
  slaStagnantDays = 3,
}: {
  leads: LeadWorkspaceItem[];
  onOpen: (lead: LeadWorkspaceItem) => void;
  onQuote: (lead: LeadWorkspaceItem) => void;
  commercialValuesEnabled: boolean;
  status: string;
  isSelected: (id: string) => boolean;
  onToggle: (id: string) => void;
  slaFirstContactMinutes?: number;
  slaStagnantDays?: number;
}) {
  const tone = kanbanTone[status] ?? kanbanTone.new;

  return (
    <section
      className={`w-72 shrink-0 rounded-[var(--radius-card)] border p-3 sm:w-80 ${tone.column}`}
      aria-labelledby={`kanban-${status}`}
    >
      <div className="flex min-w-0 items-center gap-2 border-b border-border/70 pb-3">
        <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${tone.dot}`} />
        <h2 id={`kanban-${status}`} className="min-w-0 flex-1 truncate text-sm font-semibold">
          {statusLabel(status)}
        </h2>
        <Badge variant="outline" className={`shrink-0 ${tone.count}`}>
          {leads.length}
        </Badge>
      </div>
      <p className="mt-2 text-xs text-muted-foreground tabular-nums">
        {leads.length === 1 ? "1 oportunidade nesta etapa" : `${leads.length} oportunidades nesta etapa`}
      </p>

      <div className="mt-3 space-y-3 overflow-y-auto" style={{ maxHeight: "calc(80vh - 7rem)" }}>
        {leads.map((lead) => (
          <KanbanLeadCard key={lead.id} lead={lead} onOpen={onOpen} onQuote={onQuote} commercialValuesEnabled={commercialValuesEnabled} isSelected={isSelected} onToggle={onToggle} slaFirstContactMinutes={slaFirstContactMinutes} slaStagnantDays={slaStagnantDays} />
        ))}
        {!leads.length ? (
          <div className="rounded-[var(--radius-card)] border border-dashed border-border bg-background/40 px-4 py-8 text-center">
            <p className="text-xs font-medium text-muted-foreground">Nenhum lead nesta etapa</p>
            <p className="mt-1 text-xs text-muted-foreground">Arraste as colunas para organizar sua visão.</p>
          </div>
        ) : null}
      </div>
      {commercialValuesEnabled ? <footer className="mt-3 border-t border-border/70 pt-3 text-xs font-medium tabular-nums text-muted-foreground">{formatLeadCommercialTotals(sumLeadCommercialValues(leads))}</footer> : null}
    </section>
  );
}

function KanbanLeadCard({
  lead,
  onOpen,
  onQuote,
  commercialValuesEnabled,
  isSelected,
  onToggle,
  slaFirstContactMinutes = 15,
  slaStagnantDays = 3,
}: {
  lead: LeadWorkspaceItem;
  onOpen: (lead: LeadWorkspaceItem) => void;
  onQuote: (lead: LeadWorkspaceItem) => void;
  commercialValuesEnabled: boolean;
  isSelected: (id: string) => boolean;
  onToggle: (id: string) => void;
  slaFirstContactMinutes?: number;
  slaStagnantDays?: number;
}) {
  const hideArrival = useContext(HideLeadArrivalContext);
  const selected = isSelected(lead.id);
  const sla = useMemo(() => computeSlaInfo(lead, slaFirstContactMinutes, slaStagnantDays), [lead, slaFirstContactMinutes, slaStagnantDays]);
  const phoneDigits = lead.telefone ? lead.telefone.replace(/\D/g, "") : "";
  const detailsId = useId();

  return (
    <Card
      variant="kanban"
      className={`group w-full text-left outline-none transition-all duration-200 ${
        selected
          ? "border-primary/40 bg-primary/[0.03] ring-1 ring-primary/20"
          : lead.isManagementInvestigation
          ? "border-violet-500/35 bg-violet-500/[0.06] hover:border-violet-500/55 hover:bg-violet-500/[0.1]"
          : "border-border/80 hover:border-primary/40 hover:shadow-none hover:bg-card/80"
      }`}
    >
      {/* Checkbox row */}
      <div className="flex items-center justify-between gap-2 border-b border-border/40 px-3 py-1.5">
        <Checkbox
          aria-label={`Selecionar ${lead.nome}`}
          checked={selected}
          onCheckedChange={() => onToggle(lead.id)}
          onClick={(event) => event.stopPropagation()}
        />
        <div className="flex items-center gap-1.5">
          {phoneDigits && (
            <a
              href={`https://wa.me/55${phoneDigits}`}
              target="_blank"
              rel="noreferrer"
              onClick={(e) => e.stopPropagation()}
              title="Abrir WhatsApp"
              className="text-muted-foreground hover:text-emerald-500 transition-colors"
            >
              <WhatsappLogo className="size-3.5" weight="fill" />
            </a>
          )}
          <ArrowUpRight className="size-3 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
        </div>
      </div>

      {/* SLA bar */}
      {sla && <SlaBar sla={sla} />}

      {/* Corpo em "botão esticado": o <button> cobre o corpo (abre o lead) e o link do corretor fica irmão dele, por cima
          (relative z-10). Nunca dentro de role="button": o leitor de tela trata os filhos de botão como texto e perde o link. */}
      <div className="relative w-full cursor-pointer p-3.5 pt-2.5 text-left">
        <button
          type="button"
          aria-label={`Abrir ${lead.nome}`}
          aria-describedby={detailsId}
          className="absolute inset-0 z-[1] w-full cursor-pointer focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset focus-visible:outline-none"
          onClick={() => onOpen(lead)}
        />
        <div className="flex items-center gap-2.5">
          <UserAvatar
            seed={lead.nome}
            name={lead.nome}
            className="size-7 rounded-[var(--radius-card)] shrink-0 border border-border/60 text-[10px] font-semibold"
          />
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold text-xs text-foreground group-hover:text-primary transition-colors">
              {lead.nome}
            </p>
            <p className="truncate text-[11px] text-muted-foreground font-mono tabular-nums">
              {lead.telefone}
            </p>
          </div>
          {lead.queueName ? (
            <span title={`Fila: ${lead.queueName}`}>
              <QueueColorDot hue={lead.queueColorHue} />
            </span>
          ) : null}
        </div>

        <p id={detailsId} className="mt-2 truncate text-[11px] text-muted-foreground [&_a]:relative [&_a]:z-10">
          <OwnershipContext brokerName={lead.corretorNome} branchName={lead.branchName} brokerId={lead.corretorId} className="text-[11px]" />
        </p>

        <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-border/50 pt-2 text-[11px]">
          <div className="flex items-center gap-1.5 flex-wrap">
            <LeadStatusBadge status={lead.status} />
            {lead.isManagementInvestigation ? <Badge variant="secondary" size="sm">Investigação da gestão</Badge> : null}
            <span className={`inline-flex items-center rounded-full px-1.5 py-0.2 text-[10px] font-semibold ring-1 ring-inset ${lead.tipo === "PME" ? "bg-indigo-400/10 text-indigo-400 ring-indigo-400/20" : "bg-sky-400/10 text-sky-400 ring-sky-400/20"}`}>
              {lead.tipo}
            </span>
            <LeadHealthBadge health={computeLeadHealth(lead, slaFirstContactMinutes, slaStagnantDays)} />
          </div>
          {hideArrival ? null : <span className="shrink-0 font-mono text-[10px] text-muted-foreground">{formatDate(lead.createdAt, { day: "2-digit", month: "short" })}</span>}
        </div>
      </div>
      {commercialValuesEnabled ? (
        <Button type="button" variant="outline" className="mx-3 mb-3 min-h-11 w-[calc(100%-1.5rem)] justify-center gap-2" onClick={() => onQuote(lead)}>
          <Calculator aria-hidden="true" /> Fazer cotação
        </Button>
      ) : null}
    </Card>
  );
}

function SlaBar({ sla }: { sla: NonNullable<SlaInfo> }) {
  const pct = Math.min(100, Math.max(0, sla.ratio * 100));
  const barColor =
    sla.ratio >= 1 ? "bg-red-500"
    : sla.ratio >= 0.7 ? "bg-amber-500"
    : sla.ratio >= 0.4 ? "bg-yellow-500"
    : "bg-emerald-500";
  const textColor = sla.ratio >= 1 ? "text-red-500" : sla.ratio >= 0.7 ? "text-amber-500" : "text-muted-foreground";

  return (
    <Tooltip>
      <TooltipTrigger render={
        <div className="flex items-center gap-2 px-3 py-1.5 cursor-default">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
            <div
              className={`h-full rounded-full transition-[width] duration-[var(--duration-medium)] ease-[var(--ease-smooth-out)] ${barColor}`}
              style={{ width: `${pct}%` }}
            />
          </div>
          <span className={`shrink-0 text-[10px] font-medium tabular-nums ${textColor}`}>
            {sla.label}
          </span>
        </div>
      } />
      <TooltipContent side="top" className="max-w-56">
        <div className="space-y-1">
          <p className="font-semibold">{sla.title}</p>
          <p>{sla.deadline}</p>
          <p className={`text-[11px] ${textColor}`}>{sla.label}</p>
        </div>
      </TooltipContent>
    </Tooltip>
  );
}

function LeadOverviewMetric({
  label,
  value,
  description,
}: {
  label: string;
  value: number;
  description: string;
}) {
  return (
    <div className="min-w-0 px-4 py-3.5 sm:px-5">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums text-foreground">{value}</p>
      <p className="mt-1 truncate text-xs text-muted-foreground">{description}</p>
    </div>
  );
}

function DetailRow({ label, value }: { label: string; value: string | ReactNode }) {
  return (
    <div className="flex min-w-0 items-center justify-between gap-4">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <div className="min-w-0 text-right font-medium break-words">
        {value}
      </div>
    </div>
  );
}

function OperationalDetail({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 border-b border-border/70 px-4 py-3 last:border-b-0 sm:[&:nth-last-child(-n+2)]:border-b-0 sm:[&:nth-child(odd)]:border-r sm:[&:nth-child(odd)]:border-border/70">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="mt-1 truncate text-sm font-medium text-foreground" title={value}>{value}</dd>
    </div>
  );
}

function statusLabel(status: string) {
  return (LEAD_STATUS_LABELS as Record<string, string>)[status] ?? status;
}
