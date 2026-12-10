"use client";

import { LeadJourneyView } from "@/features/lead-journey/components/lead-journey-view";
import { deriveLeadJourney } from "@/features/lead-journey/journey";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useState, useRef, type ReactNode } from "react";
import { toast } from "@/components/ui/sonner";
import { motion, useReducedMotion } from "motion/react";
import { useDirectorLitePage } from "@/components/arc/use-director-lite-page";
import { conversationDayGroup } from "./conversation-day-group";
import { describeActiveConversationFilters, isUnownedConversation, isBrokerAcquisitionConversation } from "./conversation-filters";
import { createNoReplyReminderAction } from "@/features/leads/task-actions";
import { formatNoReplyReminderDue, noReplyReminderOptions, type NoReplyReminderId } from "@/features/leads/no-reply-reminder";
import { Kbd } from "@/components/ui/kbd";
import { useIncrementalRows } from "./use-incremental-rows";
import styles from "./conversas-lite.module.css";
import ww from "./whatsapp-web.module.css";
import { useOptionalSidebar } from "@/components/ui/sidebar";
import { ConversationsBulkQualificationAction, ConversasHeaderNav } from "./_components/conversas-header-nav";

import { REALTIME_SYNC_BROWSER_EVENT, type RealtimeSyncBrowserDetail } from "@/components/providers/realtime-events";
import { visibleRefreshDelay, type VisibleRefreshTiming } from "@/components/providers/use-visible-realtime-refresh";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Message, MessageAvatar, MessageContent, MessageFooter, MessageGroup, MessageHeader } from "@/components/ui/message";
import { Marker, MarkerContent, MarkerIcon } from "@/components/ui/marker";
import { UserAvatar } from "@/components/ui/user-avatar";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  AiMoveCorrectedNote,
  AiMoveReviewNote,
  ConversationReviewPanel,
  ConversationReviewSheet,
  ConversationTrainButton,
  useConversationReview,
  type ConversationReviewState,
} from "@/features/conversation-intelligence/components/conversation-review";
import { ContextNote } from "@/components/ui/context-note";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { brokerDisplayName, CONTACT_SHORTCUT, contactShortcutMessage, isContactShortcut, isValidContactName } from "./_components/contact-shortcut";
import { LeadTagChips } from "@/features/lead-tags/components/lead-tag-chip";
import { LeadTagsPicker } from "@/features/lead-tags/components/lead-tags-picker";
import { QueueColorDot } from "@/features/lead-distribution/queue-color-tag";
import { LEAD_QUALIFICATION_LABELS, metaBlockedQualificationLabel, type LeadQualificationStatus } from "@/features/leads/qualification-status";
import type { LeadTag } from "@/features/lead-tags/rules";
import { FilterToolbar } from "@/components/ui/filter-toolbar";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { OwnershipContext } from "@/components/ownership-context";
import { LeadOriginSection } from "@/features/broker-workspace/components/light-lead-detail/lead-origin-section";
import { BrokerProfileLink } from "@/components/broker-profile-link";
import {
  ArrowLeft,
  ArrowSquareOut,
  ChatCircleText,
  Check,
  Copy,
  CheckCircle,
  Clock,
  FileArrowDown,
  FileText,
  Flame,
  LinkSimple,
  MagnifyingGlass,
  PanelLeftIcon,
  Phone,
  UserList,
  WhatsappLogo,
  PaperPlaneTilt,
  RotateCcw,
  SlidersHorizontal,
  Sparkle,
  SunDim,
  ThermometerCold,
  WarningCircle,
  Trash,
  X,
} from "@/components/huge-icons";
import { EmptyState } from "@/components/empty-state";
import { LEAD_STATUS_LABELS } from "@/features/leads/lead-status-constants";
import { Sparkles, RefreshCw, PanelRightClose, PanelRightOpen, ChevronDown, UserCheck, Bot, MoreHorizontal, Keyboard as KeyboardIcon, Menu, Hourglass, Timer, MessageSquare, Headset, Tag, ArrowRight, GraduationCap } from "@/components/icons";
import { AvatarStack, IconTile, LivePill, ResizeHandle, RowChevron, SegmentedIndicator, StatusDot, useSlidingUnderline, VivoStrip, type StatusTone, type VivoStatItem } from "@/components/lite/vivo";
import { brokersInConversationNow, medianResponseMs, splitDuration, waitingSince } from "./conversation-pulse";
import { startAutoSaleFromConversationAction } from "@/features/auto-sale/actions";
import { isAutoSaleTemperature } from "@/features/auto-sale/eligibility";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  takeoverConversationAction,
  closeConversationAction,
  resetAiConversationAction,
  resumeAiQualificationAction,
  syncSingleLeadConversationAction,
} from "@/features/ai-agent/actions";
import { sendLeadMessageAction } from "@/features/leads/actions/send-lead-message";
import { manuallyChangeQualificationStageAction } from "@/features/leads/qualification-tab-actions";
import { ManualQualificationDialog } from "../leads/_components/manual-qualification-dialog";
import { QuickResponsesPopover, SlashQuickReplyMenu, useTeamQuickReplies, type TeamQuickReply } from "@/features/conversations/components/quick-responses-popover";
import { fillTeamQuickReply, filterTeamQuickReplies, slashQuery } from "@/features/message-library/team-quick-replies";
import { deleteConversationHistoryAction } from "@/features/conversations/actions";
import {
  MediaBubble,
  MediaUnavailable,
  formatMediaSize,
  isMediaKindSupported,
  type MediaBubbleData,
} from "@/features/conversations/components/media-bubble";
import { MediaAttachButton } from "@/features/conversations/components/media-attach-button";
import { mediaPlaceholderLabel } from "@/features/conversations/media-kinds";
import { OPEN_THREAD_MESSAGE_LIMIT } from "@/features/conversations/message-window";
import {
  conversationDeltaResponseAction,
  handleConversationRealtimeSignal,
  mergeConversationIncrementalUpdates,
  shouldRefreshAfterConversationNetworkError,
  shouldRefreshConversationServer,
  type ConversationIncrementalPatch,
} from "@/features/conversations/incremental-sync";

export type ConversationMessage = {
  id: string;
  leadId: string | null;
  body: string;
  direction: string;
  sentAt: string;
  senderRole?: string | null;
  /** Divider for a change of broker (direction "transition"), not a message. */
  transition?: string | null;
  providerStatus?: string | null;
  /** Number that received or sent it ("7276", "WAHA"); only when the tenant has more than one. */
  channelLabel?: string | null;
  providerFailure?: {
    code: string;
    title: string;
    message: string;
  } | null;
  /** DEC-098: official conversation media metadata; binaries stream via the authenticated route. */
  media?: {
    kind: string;
    mimeType: string | null;
    filename: string | null;
    sizeBytes: number | null;
    url: string | null;
  } | null;
};

export type AiConversationData = {
  id: string;
  status: "NEW" | "AI_ACTIVE" | "WAITING_CUSTOMER" | "WAITING_HUMAN" | "HUMAN_ACTIVE" | "CLOSED" | "FAILED";
  aiModel: string | null;
  transferReason: string | null;
  qualificationSummary: string | null;
  assignedUserId: string | null;
};

export type ConversationItem = {
  id: string;
  nome: string;
  telefone: string;
  email: string | null;
  status: string;
  /** Documentação or Em análise, owner not a director (same rule as Negociações). */
  inClosing?: boolean;
  qualificationStatus?: string | null;
  origem: string;
  branchId: string | null;
  queueName: string | null;
  corretorId: string | null;
  corretorNome: string | null;
  branchName: string | null;
  consentimentoLgpd: boolean;
  createdAt: string;
  stageEnteredAt: string;
  planName: string | null;
  carrierName: string | null;
  /** Structured private context captured by the qualification assistant. */
  privateNotes?: string | null;
  /** The customer's latest inbound number is offline, so the CRM cannot safely reply. */
  replyBlockedMessage?: string | null;
  latestMessage: Pick<ConversationMessage, "body" | "direction" | "sentAt"> | null;
  /** Só as últimas da conversa na lista; o histórico completo vem quando ela é aberta (?leadId=). */
  messages: ConversationMessage[];
  /** Total de mensagens da conversa, contado no servidor (a lista não carrega todas). */
  messageCount?: number;
  /** Se a conversa tem mensagem recebida (filtro Atendente Virtual), contado no servidor. */
  hasIncoming?: boolean;
  documents: {
    id: string;
    filename: string;
    fileUrl: string;
    status: string;
    requirementName: string | null;
    createdAt: string;
  }[];
  aiConversation?: AiConversationData | null;
  /** Tags the team put on this lead's conversation. */
  tags?: LeadTag[];
};

type ViewFilter = "all" | "awaiting" | "unowned" | "acquisition" | "qualified" | "closing" | "converted" | "ai_active" | "human_active" | "with_messages" | "without_messages";

/** Esperando resposta: a última mensagem foi do cliente (inbox de CRM, 20/11). */
export function isAwaitingReply(conversation: Pick<ConversationItem, "latestMessage">) {
  const direction = conversation.latestMessage?.direction;
  return direction === "incoming" || direction === "inbound";
}

/** Largura da lista no computador largo (Conversas vivo): 360px por padrão, entre 300 e 480, guardada no navegador. */
const LIST_WIDTH_DEFAULT = 360;
const LIST_WIDTH_MIN = 300;
const LIST_WIDTH_MAX = 480;
const LIST_WIDTH_KEY = "ancorahub:conversas:list-width";

/** Relógio de minuto para os números vivos; nulo no servidor e no primeiro desenho (sem divergência de hidratação). */
function useMinuteClock() {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

// Signals are coalesced before asking the incremental endpoint; no signal refreshes the full page.
const CONVERSATIONS_REFRESH_TIMING: VisibleRefreshTiming = { coalesceMs: 3_000, maxWaitMs: 10_000, minGapMs: 20_000 };

export function ConversationsWorkspace({
  role,
  branches,
  conversations: initialConversations,
  initialSyncCursor,
  initialLeadId,
  userId,
  tenantId,
  leadTags = [],
  canManageTags = false,
  canSeeBrokerTab = false,
  currentTab = "leads",
  coexLabel,
}: {
  role: string;
  branches: { id: string; name: string }[];
  conversations: ConversationItem[];
  initialSyncCursor: { sentAt: string; id: string };
  initialLeadId?: string;
  userId?: string;
  tenantId?: string;
  /** The tenant's tag list (names and colors). */
  leadTags?: LeadTag[];
  /** Directors and managers create, rename and recolor tags. */
  canManageTags?: boolean;
  canSeeBrokerTab?: boolean;
  currentTab?: "leads" | "distribuidos" | "corretores" | "coex";
  coexLabel?: string | null;
}) {
  const directorSkinEnabled = useDirectorLitePage();
  const router = useRouter();
  const [allTags, setAllTags] = useState(leadTags);
  const [tagFilter, setTagFilter] = useState<string>("all");
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [conversations, setConversations] = useState(initialConversations);
  const conversationsRef = useRef(conversations);
  conversationsRef.current = conversations;
  const cursorRef = useRef(initialSyncCursor);
  const [selectedId, setSelectedId] = useState<string | null>(
    // 03/11 (egress): só abre a conversa pedida na URL. Sem ela, a tela espera o clique.
    initialLeadId && initialConversations.some((item) => item.id === initialLeadId) ? initialLeadId : null,
  );
  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;
  const [mobileView, setMobileView] = useState<"list" | "chat">(
    initialLeadId ? "chat" : "list",
  );

  // Server data becomes authoritative after the authenticated shell refreshes.
  // Conversation content is never streamed as raw database rows to the browser.
  useEffect(() => {
    const sync = window.setTimeout(() => setConversations(initialConversations), 0);
    return () => window.clearTimeout(sync);
  }, [initialConversations]);
  useEffect(() => {
    cursorRef.current = initialSyncCursor;
  }, [initialSyncCursor]);

  // Realtime message signals now read only scoped message deltas. A full server
  // refresh remains the safety net for non-message changes and stale cursors.
  useEffect(() => {
    let timer: number | null = null;
    let fallbackTimer: number | null = null;
    let firstAt = 0;
    let lastSyncAt = 0;
    let lastFullRefreshAt = Date.now();
    let lastConversationSignalAt = Date.now();
    let lastNetworkErrorRefreshAt: number | null = null;
    let inFlight = false;
    let pending = false;
    let pendingWhileHidden = false;
    let hiddenAt: number | null = null;

    const fullRefresh = () => {
      lastFullRefreshAt = Date.now();
      router.refresh();
    };
    const refreshAfterNetworkError = () => {
      const now = Date.now();
      if (!shouldRefreshAfterConversationNetworkError(lastNetworkErrorRefreshAt, now)) return;
      lastNetworkErrorRefreshAt = now;
      fullRefresh();
    };

    const sync = async () => {
      timer = null;
      if (document.visibilityState !== "visible") {
        pendingWhileHidden = true;
        return;
      }
      if (inFlight) {
        pending = true;
        return;
      }
      const current = conversationsRef.current;
      const currentIds = current.map((conversation) => conversation.id);
      const selectedId = selectedIdRef.current;
      const conversationIds = [
        ...(selectedId ? [selectedId] : []),
        ...currentIds.filter((id) => id !== selectedId),
      ].slice(0, 800);
      if (!conversationIds.length) return;
      inFlight = true;
      lastSyncAt = Date.now();
      try {
        const response = await fetch("/api/conversations/incremental", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
          body: JSON.stringify({
            cursor: cursorRef.current,
            conversationIds,
            openConversationId: selectedId,
          }),
        });
        const payload = await response.json().catch(() => null) as {
          requiresFullRefresh?: boolean;
          nextCursor?: { sentAt: string; id: string };
          updates?: ConversationIncrementalPatch<ConversationMessage>[];
        } | null;
        const responseAction = conversationDeltaResponseAction({
          status: response.status,
          ok: response.ok,
          validPayload: Boolean(payload?.nextCursor && Array.isArray(payload.updates)),
          requiresFullRefresh: Boolean(payload?.requiresFullRefresh),
        });
        if (responseAction === "full_refresh") {
          fullRefresh();
          return;
        }
        if (responseAction === "throttled_refresh") {
          refreshAfterNetworkError();
          return;
        }
        if (!payload?.nextCursor || !Array.isArray(payload.updates)) return;
        cursorRef.current = payload.nextCursor;
        const merged = mergeConversationIncrementalUpdates(
          conversationsRef.current,
          payload.updates,
          { openConversationId: selectedIdRef.current, messageLimit: OPEN_THREAD_MESSAGE_LIMIT },
        );
        if (merged.missingIds.length) {
          fullRefresh();
          return;
        }
        setConversations(merged.conversations);
      } catch {
        // A transport error also falls back to the authorized server snapshot.
        refreshAfterNetworkError();
      } finally {
        inFlight = false;
        if (pending) {
          pending = false;
          schedule();
        }
      }
    };

    const schedule = () => {
      if (document.visibilityState !== "visible") {
        pendingWhileHidden = true;
        return;
      }
      const now = Date.now();
      if (timer === null) firstAt = now;
      else window.clearTimeout(timer);
      timer = window.setTimeout(
        () => void sync(),
        visibleRefreshDelay(CONVERSATIONS_REFRESH_TIMING, firstAt, lastSyncAt, now),
      );
    };
    const onSignal = (event: Event) => {
      handleConversationRealtimeSignal(
        (event as CustomEvent<RealtimeSyncBrowserDetail>).detail,
        () => {
          lastConversationSignalAt = Date.now();
          schedule();
        },
      );
    };
    const onVisibility = () => {
      if (document.visibilityState !== "visible") {
        hiddenAt = Date.now();
        return;
      }
      const now = Date.now();
      const longHidden = hiddenAt !== null && now - hiddenAt >= 120_000;
      const realtimeLive = document.documentElement.dataset.realtimeLive === "1";
      if (longHidden && shouldRefreshConversationServer({
        realtimeLive,
        lastFullRefreshAt,
        lastSignalAt: lastConversationSignalAt,
        now,
      })) fullRefresh();
      else if (pendingWhileHidden) schedule();
      hiddenAt = null;
      pendingWhileHidden = false;
    };

    window.addEventListener(REALTIME_SYNC_BROWSER_EVENT, onSignal);
    document.addEventListener("visibilitychange", onVisibility);
    fallbackTimer = window.setInterval(() => {
      const now = Date.now();
      if (document.visibilityState === "visible" && shouldRefreshConversationServer({
        realtimeLive: document.documentElement.dataset.realtimeLive === "1",
        lastFullRefreshAt,
        lastSignalAt: lastConversationSignalAt,
        now,
      })) fullRefresh();
    }, 10_000);
    return () => {
      window.removeEventListener(REALTIME_SYNC_BROWSER_EVENT, onSignal);
      document.removeEventListener("visibilitychange", onVisibility);
      if (timer !== null) window.clearTimeout(timer);
      if (fallbackTimer !== null) window.clearInterval(fallbackTimer);
    };
  }, [router, currentTab]);

  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<ViewFilter>("all");
  const [branchFilter, setBranchFilter] = useState<string>("all");
  // Filtro Corretor (03/12): só a gestão; as opções são os corretores com conversa na lista (da unidade escolhida).
  const [brokerFilter, setBrokerFilter] = useState<string>("all");
  const [profileOpen, setProfileOpen] = useState(true);
  const searchRef = useRef<HTMLInputElement>(null);
  const [profileSheetOpen, setProfileSheetOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  // Treinar a IA na conversa (07/12/2026): painel no lugar do perfil (computador) ou gaveta (celular).
  const [trainOpen, setTrainOpen] = useState(false);
  const [trainSheetOpen, setTrainSheetOpen] = useState(false);
  const reduceMotion = useReducedMotion();

  const selected = conversations.find((conversation) => conversation.id === selectedId) ?? null;
  // Sem conversa aberta, a coluna do perfil ficaria vazia: ela só aparece com uma conversa selecionada (20/11).
  const conversationReview = useConversationReview(selected?.id ?? null, directorSkinEnabled && (role === "director" || role === "manager"));
  const profileVisible = (profileOpen || trainOpen) && Boolean(selected);
  const openTrain = () => {
    void conversationReview.openReview();
    if (typeof window !== "undefined" && window.matchMedia("(min-width: 1280px)").matches) setTrainOpen(true);
    else setTrainSheetOpen(true);
  };
  const messagesWithHistory = useMemo(
    () => conversations.filter((conversation) => (conversation.messageCount ?? conversation.messages.length) > 0).length,
    [conversations],
  );
  const filtered = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase("pt-BR");

    return conversations.filter((conversation) => {
      const matchesQuery =
        !normalized ||
        [conversation.nome, conversation.telefone, conversation.email ?? ""].some((value) =>
          value.toLocaleLowerCase("pt-BR").includes(normalized),
        );
      const matchesFilter =
        filter === "all" ||
        (filter === "awaiting" ? isAwaitingReply(conversation) : filter === "unowned" ? isUnownedConversation(conversation) : filter === "acquisition" ? isBrokerAcquisitionConversation(conversation) : filter === "closing" ? conversation.inClosing === true : filter === "converted" ? conversation.status === "converted" : filter === "qualified"
          ? conversation.status === "distributed" ||
            conversation.aiConversation?.status === "CLOSED" ||
            ["hot", "warm", "cold", "qualified", "disqualified"].includes(conversation.status)
          : filter === "ai_active"
            ? Boolean(conversation.aiConversation) && (conversation.hasIncoming ?? conversation.messages.some((m) => m.direction === "incoming" || m.direction === "inbound" || (m.direction !== "outgoing" && m.direction !== "outbound")))
            : filter === "human_active"
              ? conversation.aiConversation?.status === "HUMAN_ACTIVE" || conversation.aiConversation?.status === "WAITING_HUMAN"
              : filter === "with_messages"
                ? (conversation.messageCount ?? conversation.messages.length) > 0
                : (conversation.messageCount ?? conversation.messages.length) === 0);
      const matchesBranch = branchFilter === "all" || conversation.branchId === branchFilter;
      const matchesTag = tagFilter === "all" || Boolean(conversation.tags?.some((tag) => tag.id === tagFilter));
      const matchesBroker = brokerFilter === "all" || conversation.corretorId === brokerFilter;

      return matchesQuery && matchesFilter && matchesBranch && matchesTag && matchesBroker;
    });
  }, [branchFilter, brokerFilter, conversations, filter, query, tagFilter]);
  const brokerOptions = useMemo(() => {
    const byId = new Map<string, string>();
    for (const conversation of conversations) {
      if (!conversation.corretorId || byId.has(conversation.corretorId)) continue;
      if (branchFilter !== "all" && conversation.branchId !== branchFilter) continue;
      byId.set(conversation.corretorId, brokerDisplayName(conversation.corretorNome) || "Corretor");
    }
    return [...byId].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  }, [branchFilter, conversations]);
  const listRows = useIncrementalRows(filtered.length, `${query}|${filter}|${branchFilter}|${brokerFilter}|${tagFilter}`);
  const visibleRows = filtered.slice(0, listRows.count);

  function updateSelectedLeadInUrl(leadId: string | null) {
    const params = new URLSearchParams(searchParams.toString());
    if (leadId) params.set("leadId", leadId);
    else params.delete("leadId");
    const suffix = params.toString();
    router.replace(suffix ? `${pathname}?${suffix}` : pathname, { scroll: false });
  }

  function selectConversation(id: string) {
    setSelectedId(id);
    setMobileView("chat");
    updateSelectedLeadInUrl(id);
  }

  // Atalhos de quem atende o dia todo (20/11, skill interface-enxuta): "/" busca, ↑/↓ troca de conversa.
  const filteredRef = useRef<ConversationItem[]>([]);
  filteredRef.current = filtered;
  useEffect(() => {
    if (!directorSkinEnabled) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target instanceof Element ? event.target : null;
      const typing = Boolean(target?.closest("input, textarea, select, [contenteditable='true'], [role='dialog'], [role='listbox'], [role='menu']"));
      if (event.key === "/" && !typing) {
        event.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (event.key === "?" && !typing) {
        event.preventDefault();
        setShortcutsOpen(true);
        return;
      }
      if ((event.key === "ArrowDown" || event.key === "ArrowUp") && !typing) {
        const list = filteredRef.current;
        if (!list.length) return;
        event.preventDefault();
        const index = list.findIndex((item) => item.id === selectedIdRef.current);
        const next = event.key === "ArrowDown" ? Math.min(list.length - 1, index + 1) : Math.max(0, index < 0 ? 0 : index - 1);
        const nextId = list[next]?.id;
        if (nextId && nextId !== selectedIdRef.current) selectConversation(nextId);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // selectConversation lê só refs e setters estáveis.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [directorSkinEnabled]);

  function returnToList() {
    setSelectedId(null);
    setMobileView("list");
    updateSelectedLeadInUrl(null);
  }

  function handleUpdateConversation(leadId: string, updates: Partial<ConversationItem>) {
    setConversations((prev) =>
      prev.map((item) => {
        if (item.id === leadId) {
          const nextAi = updates.aiConversation
            ? { ...item.aiConversation, ...updates.aiConversation }
            : item.aiConversation;
          return { ...item, ...updates, aiConversation: nextAi as any };
        }
        return item;
      })
    );
  }

  const awaitingCount = useMemo(() => conversations.filter(isAwaitingReply).length, [conversations]);
  const unownedCount = useMemo(() => conversations.filter(isUnownedConversation).length, [conversations]);
  const acquisitionCount = useMemo(() => conversations.filter(isBrokerAcquisitionConversation).length, [conversations]);
  const statusFilters: { value: ViewFilter; label: string; count: number }[] = [
    { value: "all", label: "Todos", count: conversations.length },
    { value: "awaiting", label: "Esperando resposta", count: awaitingCount },
    // Sem dono (Inbox do DeskComm, 25/11): sem corretor responsável. Vem do corretorId que a lista já traz.
    { value: "unowned", label: "Sem dono", count: unownedCount },
    // Fila Aquisição Corretores (26/11/2026): só para a gestão.
    ...(role === "broker" ? [] : [{ value: "acquisition" as const, label: "Aquisição de corretores", count: acquisitionCount }]),
    { value: "qualified", label: "Qualificados", count: conversations.filter((c) => c.status === "distributed" || c.aiConversation?.status === "CLOSED" || ["hot", "warm", "cold", "qualified"].includes(c.status)).length },
    { value: "closing", label: "Fechamento", count: conversations.filter((c) => c.inClosing === true).length },
    { value: "converted", label: "Convertidos", count: conversations.filter((c) => c.status === "converted").length },
    { value: "ai_active", label: "Atendente Virtual", count: conversations.filter((c) => Boolean(c.aiConversation) && (c.hasIncoming ?? c.messages.some((m) => m.direction === "incoming" || m.direction === "inbound" || (m.direction !== "outgoing" && m.direction !== "outbound")))).length },
    { value: "human_active", label: "Atendimento Humano", count: conversations.filter((c) => c.aiConversation?.status === "HUMAN_ACTIVE" || c.aiConversation?.status === "WAITING_HUMAN").length },
  ];

  // Conversas vivo (29/11/2026): pulso da lista, sublinhado das abas e a largura da lista (arrastável a partir de 1280px).
  const now = useMinuteClock();
  const brokersNow = useMemo(() => (now === null ? [] : brokersInConversationNow(conversations, now)), [conversations, now]);
  const listTabs = useSlidingUnderline(filter);
  const [listWidth, setListWidth] = useState(LIST_WIDTH_DEFAULT);
  useEffect(() => {
    try {
      const saved = Number(window.localStorage.getItem(LIST_WIDTH_KEY));
      if (Number.isFinite(saved) && saved >= LIST_WIDTH_MIN && saved <= LIST_WIDTH_MAX) setListWidth(saved);
    } catch {
      // Sem armazenamento (janela privada): fica a largura padrão.
    }
  }, []);
  const saveListWidth = (width: number) => {
    try { window.localStorage.setItem(LIST_WIDTH_KEY, String(width)); } catch { /* fica só nesta visita */ }
  };

  const filterContent = (
    <>
      <h2 className="sr-only">Filtros dos atendimentos</h2>
      {role === "director" && branches.length > 0 ? (
        <Select
          className="w-auto shrink-0"
          labels={{ all: directorSkinEnabled ? "Unidade" : "Todas as unidades", ...Object.fromEntries(branches.map((branch) => [branch.id, branch.name])) }}
          onValueChange={(value) => { setBranchFilter(value ?? "all"); setBrokerFilter("all"); }}
          value={branchFilter}
        >
          <SelectTrigger aria-label="Filtrar atendimentos por unidade" className={directorSkinEnabled ? "w-auto min-w-28 shrink-0" : "w-auto min-w-[140px] shrink-0"} size="sm">
            <SelectValue placeholder="Todas as unidades">
              {(value) => value === "all" && directorSkinEnabled
                ? "Unidade"
                : value === "all"
                  ? "Todas as unidades"
                  : branches.find((branch) => branch.id === value)?.name ?? "Unidade"}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todas as unidades</SelectItem>
            {branches.map((branch) => (
              <SelectItem key={branch.id} value={branch.id}>
                {branch.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}

      {directorSkinEnabled && role !== "broker" && (brokerOptions.length > 0 || brokerFilter !== "all") ? (
        <Select
          className="w-auto shrink-0"
          labels={{ all: "Todos os corretores", ...Object.fromEntries(brokerOptions.map((broker) => [broker.id, broker.name])) }}
          onValueChange={(value) => setBrokerFilter(value ?? "all")}
          value={brokerFilter}
        >
          <SelectTrigger aria-label="Filtrar atendimentos por corretor" className="w-auto min-w-[130px] shrink-0" size="sm">
            <SelectValue placeholder="Todos os corretores" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos os corretores</SelectItem>
            {brokerOptions.map((broker) => (
              <SelectItem key={broker.id} value={broker.id}>{broker.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}

      {allTags.length > 0 ? (
        <Select
          className="w-auto shrink-0"
          labels={{ all: "Todas as tags", ...Object.fromEntries(allTags.map((tag) => [tag.id, tag.name])) }}
          onValueChange={(value) => setTagFilter(value ?? "all")}
          value={tagFilter}
        >
          <SelectTrigger aria-label="Filtrar atendimentos por tag" className="w-auto min-w-[130px] shrink-0" size="sm">
            <SelectValue placeholder="Todas as tags" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todas as tags</SelectItem>
            {allTags.map((tag) => (
              <SelectItem key={tag.id} value={tag.id}>
                <span className="inline-flex items-center gap-1.5"><QueueColorDot hue={tag.colorHue} />{tag.name}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}

      {directorSkinEnabled ? (
        // Lite: the four status chips become one compact select, so the filters fit the list width (28/10).
        <Select
          className="w-auto shrink-0"
          labels={Object.fromEntries(statusFilters.map((option) => [option.value, option.label]))}
          onValueChange={(value) => setFilter((value as ViewFilter | null) ?? "all")}
          value={filter}
        >
          <SelectTrigger aria-label="Filtrar atendimentos por situação" className="w-auto min-w-28 shrink-0" data-conversations-part="filters" size="sm">
            <SelectValue>
              {(value) => {
                const option = statusFilters.find((item) => item.value === value) ?? statusFilters[0];
                return `${option.label} · ${option.count}`;
              }}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {statusFilters.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label} · {option.count}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <div className="flex max-w-full items-center gap-1.5 overflow-x-auto py-0.5 no-scrollbar">
          {statusFilters.map((option) => (
            <FilterChip key={option.value} directorSkinEnabled={directorSkinEnabled} active={filter === option.value} count={option.count} label={option.label} onClick={() => setFilter(option.value)} />
          ))}
        </div>
      )}
    </>
  );

  const selectedTagPicker = selected && !selected.id.startsWith("unassigned-") ? (
    <LeadTagsPicker
      leadId={selected.id}
      allTags={allTags}
      selected={selected.tags ?? []}
      canManage={canManageTags}
      onSelectedChange={(tags) => handleUpdateConversation(selected.id, { tags })}
      onAllTagsChange={(tags) => {
        setAllTags(tags);
        setConversations((prev) => prev.map((item) => ({ ...item, tags: item.tags?.flatMap((tag) => tags.filter((next) => next.id === tag.id)) })));
      }}
    />
  ) : null;
  const activeFilterCount = [filter !== "all", branchFilter !== "all", brokerFilter !== "all", tagFilter !== "all"].filter(Boolean).length;
  function clearListFilters() {
    setFilter("all");
    setBranchFilter("all");
    setBrokerFilter("all");
    setTagFilter("all");
  }
  // Vazio por filtro (Inbox do DeskComm, 25/11): diz o que está filtrando e limpa tudo, busca inclusive.
  const activeFilterLabels = describeActiveConversationFilters({
    query,
    branchName: branchFilter === "all" ? null : branches.find((branch) => branch.id === branchFilter)?.name ?? null,
    brokerName: brokerFilter === "all" ? null : brokerOptions.find((broker) => broker.id === brokerFilter)?.name ?? null,
    tagName: tagFilter === "all" ? null : allTags.find((tag) => tag.id === tagFilter)?.name ?? null,
    situationLabel: filter === "all" ? null : statusFilters.find((option) => option.value === filter)?.label ?? null,
  });
  // Lite (07/11): views and filters live in one floating menu next to the search (bulk qualification is
  // the icon beside it),
  // so the list starts right under it instead of below four rows of controls.
  const directorFiltersMenu = (
    <Popover>
      <PopoverTrigger
        render={(
          <Button
            aria-label={`Filtros${activeFilterCount ? `, ${activeFilterCount} filtro(s) ativo(s)` : ""}`}
            className="h-10 shrink-0 gap-1.5 px-3"
            data-conversations-part="filters-trigger"
            size="sm"
            variant="outline"
          />
        )}
      >
        <SlidersHorizontal aria-hidden="true" className="size-4" />
        <span className={directorSkinEnabled ? "sr-only" : "max-w-24 truncate text-xs"}>Filtros</span>
        {activeFilterCount ? <Badge className="px-1.5 py-0 text-[10px]" variant="secondary">{activeFilterCount}</Badge> : null}
      </PopoverTrigger>
      <PopoverContent align="end" className="grid w-80 gap-4" data-conversations-part="filters-menu">
        <div className="grid gap-2">
          <p className="text-xs font-medium text-muted-foreground">Filtrar</p>
          <div data-conversations-part="filter-controls" className="grid gap-2 [&_[data-slot=select-trigger]]:w-full">
            {filterContent}
          </div>
          {activeFilterCount ? (
            <Button
              className="justify-self-start px-0 text-xs"
              onClick={clearListFilters}
              size="sm"
              variant="link"
            >
              Limpar filtros
            </Button>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  );

  return (
    <section
      aria-label="Central de conversas"
      data-mobile-conversation-active={mobileView === "chat" && selected ? "true" : undefined}
      data-lite={directorSkinEnabled ? undefined : "workspace"}
      data-conversations-part={directorSkinEnabled ? "workspace" : undefined}
      className="flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden bg-card"
    >
      {!directorSkinEnabled ? (
        <FilterToolbar
          data-lite="toolbar"
          aria-label="Filtros dos atendimentos"
          className="shrink-0 rounded-none border-x-0 border-t-0 px-4 py-2.5 sm:px-5"
          filters={filterContent}
          results={`${filtered.length} de ${conversations.length} atendimentos`}
        />
      ) : null}

      <div
        data-lite={directorSkinEnabled ? undefined : "panes"}
        data-conversations-part={directorSkinEnabled ? "panes" : undefined}
        data-profile-open={directorSkinEnabled ? String(profileVisible) : undefined}
        style={directorSkinEnabled ? ({ "--conv-list-w": `${listWidth}px` } as React.CSSProperties) : undefined}
        className={cn(
          "grid min-h-0 flex-1 grid-cols-1 grid-rows-1 lg:grid-cols-[minmax(16rem,0.68fr)_minmax(0,1.65fr)]",
          profileVisible && "lg:grid-cols-[minmax(16rem,0.68fr)_minmax(0,1.65fr)_20rem]",
        )}
      >
        <section
          aria-label="Lista de atendimentos"
          data-lite={directorSkinEnabled ? undefined : "pane"}
          data-conversations-part={directorSkinEnabled ? "pane" : undefined}
          className={cn(directorSkinEnabled && "relative", "flex min-h-0 flex-col border-r border-border bg-card", mobileView === "chat" && selected && "max-lg:hidden")}
        >
          {directorSkinEnabled ? (
            <ResizeHandle
              className={ww.resizeWide}
              label="Largura da lista de conversas"
              value={listWidth}
              min={LIST_WIDTH_MIN}
              max={LIST_WIDTH_MAX}
              onChange={setListWidth}
              onCommit={saveListWidth}
            />
          ) : null}
          {directorSkinEnabled ? (
            // Topo da lista copiado do artifact (27/11/2026): título, visões, busca e abas que rolam.
            <div className={ww.ww}>
              <div className={ww.head}>
                <WwMenuButton />
                <h1 className={ww.title}>Conversas</h1>
                <span className={ww.headSlot}>{directorFiltersMenu}</span>
                {canSeeBrokerTab ? <span className={ww.headSlot}><ConversationsBulkQualificationAction compact /></span> : null}
                <button type="button" className={ww.iconbtn} aria-label="Atalhos do teclado" title="Atalhos (?)" onClick={() => setShortcutsOpen(true)}>
                  <KeyboardIcon aria-hidden="true" />
                </button>
              </div>
              {/* Pulso da lista (Conversas vivo, 29/11/2026): a lista se atualiza sozinha; a pilha é quem conversou nos últimos 15 min. */}
              <div className={ww.pulse}>
                <LivePill />
                {brokersNow.length ? (
                  <>
                    <AvatarStack names={brokersNow} size="sm" />
                    <span className={ww.num} title="Corretores com conversa que teve mensagem nos últimos 15 minutos">
                      {brokersNow.length} {brokersNow.length === 1 ? "corretor" : "corretores"} em conversa agora
                    </span>
                  </>
                ) : null}
              </div>
              {canSeeBrokerTab ? (
                <div className={ww.views}>
                  <SegmentedIndicator
                    label="Ver conversas de"
                    className={ww.segVivo}
                    active={currentTab}
                    options={[
                      { value: "leads", label: "Leads", href: "/conversas" },
                      { value: "distribuidos", label: "Distribuídos", href: "/conversas?tab=distribuidos" },
                      { value: "corretores", label: "Corretores", href: "/conversas?tab=corretores" },
                      ...(coexLabel ? [{ value: "coex", label: <span title={coexLabel}>Coex</span>, href: "/conversas?tab=coex" }] : []),
                    ]}
                  />
                </div>
              ) : null}
              <div className={ww.searchWrap}>
                <label className={ww.search}>
                  <MagnifyingGlass aria-hidden="true" />
                  <span className="sr-only">Buscar atendimento por nome, telefone ou e-mail</span>
                  <input ref={searchRef} type="search" aria-keyshortcuts="/" placeholder="Buscar conversa" value={query} onChange={(event) => setQuery(event.target.value)} />
                  <kbd className={ww.kbd} aria-hidden="true">/</kbd>
                </label>
              </div>
              <div ref={listTabs.listRef} className={ww.tabs} role="group" aria-label="Filtrar a lista">
                {(role === "broker" ? (["all", "awaiting", "unowned"] as const) : (["all", "awaiting", "unowned", "acquisition"] as const)).map((value) => {
                  const option = statusFilters.find((item) => item.value === value)!;
                  return (
                    <button key={value} type="button" className={ww.tab} aria-pressed={filter === value} onClick={() => setFilter(value)} title={value === "acquisition" ? option.label : undefined}>
                      {value === "acquisition" ? "Aquisição" : option.label} <span className={ww.chipcount}>{option.count}</span>
                    </button>
                  );
                })}
                <span ref={listTabs.barRef} className={listTabs.barClassName} aria-hidden="true" />
              </div>
              {query.trim() ? (
                <p className={ww.searchNote} role="status">
                  {filtered.length} {filtered.length === 1 ? "conversa" : "conversas"} para “{query.trim()}” · <button type="button" onClick={() => setQuery("")}>Limpar busca</button>
                </p>
              ) : null}
            </div>
          ) : (
            <div className="border-b border-border px-3 py-2.5">
              <div className="relative" data-lite="search">
                <MagnifyingGlass aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  ref={searchRef}
                  aria-label="Buscar atendimento por nome, telefone ou e-mail"
                  className="h-10 pl-8 text-xs"
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Buscar por nome, telefone ou e-mail"
                  value={query}
                />
              </div>
            </div>
          )}
          <ScrollArea className="min-h-0 flex-1">
            <div className={directorSkinEnabled ? cn(ww.ww, ww.list) : "p-2"}>
              {visibleRows.map((conversation, index) => (
                <Fragment key={conversation.id}>
                {directorSkinEnabled ? (() => {
                  // Grupos por data como no demo (estilo Accordee, 21/11/2026): o rótulo aparece quando muda.
                  const label = conversationDayGroup(conversation.latestMessage?.sentAt ?? conversation.stageEnteredAt);
                  const previous = index > 0 ? filtered[index - 1] : null;
                  const previousLabel = previous ? conversationDayGroup(previous.latestMessage?.sentAt ?? previous.stageEnteredAt) : null;
                  return label && label !== previousLabel ? <p className={ww.daylabel}>{label}</p> : null;
                })() : null}
                <motion.div
                  // The first rows come in one after the other; the rest just appear.
                  initial={directorSkinEnabled || reduceMotion || index > 14 ? false : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.24, delay: index * 0.02, ease: LITE_EASE }}
                >
                  {directorSkinEnabled ? (
                    <WwRow active={conversation.id === selected?.id} conversation={conversation} now={now} onClick={() => selectConversation(conversation.id)} />
                  ) : <ConversationRow
                    viewerRole={role}
                    directorSkinEnabled={directorSkinEnabled}
                    active={conversation.id === selected?.id}
                    conversation={conversation}
                    onClick={() => selectConversation(conversation.id)}
                  />}
                </motion.div>
                </Fragment>
              ))}
              {listRows.hasMore ? <div ref={listRows.sentinelRef} aria-hidden="true" className="h-px" /> : null}
              {!filtered.length && activeFilterLabels.length ? (
                <FilteredEmptyConversationList
                  activeFilters={activeFilterLabels}
                  onClear={() => { clearListFilters(); setQuery(""); }}
                />
              ) : null}
              {!filtered.length && !activeFilterLabels.length ? <EmptyConversationList hasQuery={false} /> : null}
            </div>
          </ScrollArea>
        </section>

        <section aria-live="polite" data-lite={directorSkinEnabled ? undefined : "pane"} data-conversations-part={directorSkinEnabled ? "pane" : undefined} className={cn("flex min-h-0 flex-col bg-muted/15", (mobileView !== "chat" || !selected) && "max-lg:hidden")}>
          {selected ? (
            <>
              <ConversationHeader
                client={selected}
                onBack={returnToList}
                onOpenProfile={() => setProfileSheetOpen(true)}
                onToggleProfile={() => {
                  if (trainOpen) { setTrainOpen(false); setProfileOpen(true); }
                  else setProfileOpen((open) => !open);
                }}
                review={conversationReview}
                trainOpen={trainOpen}
                onTrain={() => (trainOpen ? setTrainOpen(false) : openTrain())}
                onUpdateConversation={handleUpdateConversation}
                profileOpen={profileOpen && !trainOpen}
                userId={userId}
                tenantId={tenantId}
                role={role}
                tagControl={undefined}
              />
              {!directorSkinEnabled && !selected.id.startsWith("unassigned-") ? (
                <div className="flex shrink-0 items-center gap-2 border-b border-border bg-card px-4 py-1.5 sm:px-5">
                  <LeadTagChips tags={selected.tags} max={6} className="flex-1" />
                  {!selected.tags?.length ? <span className="flex-1 text-[11px] text-muted-foreground">Sem tags</span> : null}
                  {selectedTagPicker}
                </div>
              ) : null}
              {/* O servidor só manda o histórico completo da conversa da URL (?leadId=). Até ele
                  chegar, a lista tem só a prévia: mostra o carregamento em vez de meia conversa. */}
              {selected.id === initialLeadId ? (
                directorSkinEnabled ? <WwHistory client={selected} reviewNote={conversationReview.note ? { ...conversationReview.note, onReview: openTrain } : null} /> : <ConversationHistory client={selected} directorSkinEnabled={directorSkinEnabled} />
              ) : (
                <ConversationHistoryLoading key={selected.id} onRetry={() => updateSelectedLeadInUrl(selected.id)} />
              )}
              <div className={directorSkinEnabled ? cn(ww.ww, ww.wall, ww.composerWrap) : "contents"}>
              <ChatInput
                leadId={selected.id}
                leadName={selected.nome}
                brokerName={brokerDisplayName(selected.corretorNome)}
                phone={selected.telefone}
                replyBlockedMessage={selected.replyBlockedMessage}
                onMediaSent={(msg) => {
                  setConversations((prev) =>
                    prev.map((item) =>
                      item.id === selected.id
                        ? {
                            ...item,
                            latestMessage: { body: msg.body, direction: msg.direction, sentAt: msg.sentAt.toISOString() },
                            messages: [...item.messages, { ...msg, sentAt: msg.sentAt.toISOString(), leadId: selected.id }],
                          }
                        : item,
                    ),
                  );
                }}
                onMessageSent={(msg) => {
                  setConversations((prev) =>
                    prev.map((item) =>
                      item.id === selected.id
                        ? {
                            ...item,
                            latestMessage: { body: msg.body, direction: msg.direction, sentAt: msg.sentAt },
                            messages: [...item.messages, msg],
                          }
                        : item,
                    ),
                  );                    }}
                  />
              </div>
                </>
              ) : (
                <EmptyConversation />
          )}
        </section>

        <aside
          aria-label="Perfil do cliente"
          data-lite={directorSkinEnabled ? undefined : "pane"}
          data-conversations-part={directorSkinEnabled ? "pane" : undefined}
          className={cn(
            "hidden min-h-0 overflow-y-auto border-l border-border bg-card",
            directorSkinEnabled ? "min-[1280px]:flex min-[1280px]:flex-col" : "lg:flex lg:flex-col",
            !profileVisible && (directorSkinEnabled ? "min-[1280px]:hidden" : "lg:hidden"),
          )}
        >
          {selected && trainOpen ? (
            <ConversationReviewPanel review={conversationReview} onClose={() => setTrainOpen(false)} />
          ) : selected && profileOpen ? (
            <motion.div
              key={selected.id}
              initial={directorSkinEnabled || reduceMotion ? false : { opacity: 0, x: 12 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.28, ease: LITE_EASE }}
            >
              <WwOrClientProfile lite={directorSkinEnabled} client={selected} onUpdateConversation={handleUpdateConversation} hideOrigin={role === "broker"} viewerRole={role} tagsSlot={directorSkinEnabled && selectedTagPicker ? (
                <div data-conversations-part="profile-tags" className="flex min-w-0 flex-wrap items-center gap-2">
                  <LeadTagChips tags={selected.tags} max={8} className="min-w-0 flex-1" />
                  {selectedTagPicker}
                </div>
              ) : undefined} />
            </motion.div>
          ) : null}
        </aside>
      </div>

      <Sheet onOpenChange={setProfileSheetOpen} open={profileSheetOpen}>
        <SheetContent className={cn("gap-0 p-0", directorSkinEnabled ? "min-[1280px]:hidden" : "lg:hidden")} side="right">
          {selected ? (
            <>
              <SheetHeader>
                <SheetTitle>Perfil do atendimento</SheetTitle>
                <SheetDescription>Contexto e ações disponíveis para {selected.nome}.</SheetDescription>
              </SheetHeader>
              <WwOrClientProfile lite={directorSkinEnabled} client={selected} onUpdateConversation={handleUpdateConversation} hideOrigin={role === "broker"} viewerRole={role} tagsSlot={directorSkinEnabled && selectedTagPicker ? (
                <div data-conversations-part="profile-tags" className="flex min-w-0 flex-wrap items-center gap-2">
                  <LeadTagChips tags={selected.tags} max={8} className="min-w-0 flex-1" />
                  {selectedTagPicker}
                </div>
              ) : undefined} />
            </>
          ) : null}
        </SheetContent>
      </Sheet>
      {directorSkinEnabled ? <ConversationShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} /> : null}
      {conversationReview.allowed ? <ConversationReviewSheet review={conversationReview} open={trainSheetOpen} onOpenChange={setTrainSheetOpen} /> : null}
    </section>
  );
}

// Atalhos que a central já tem (Inbox do DeskComm, 25/11): "?" abre esta lista.
const CONVERSATION_SHORTCUTS: { keys: string[]; label: string }[] = [
  { keys: ["/"], label: "Buscar conversa" },
  { keys: ["↑", "↓"], label: "Conversa anterior ou próxima" },
  { keys: ["Enter"], label: "Enviar a mensagem" },
  { keys: ["Shift", "Enter"], label: "Quebrar linha na mensagem" },
  { keys: ["/"], label: "No início da mensagem, abre as respostas rápidas" },
  { keys: ["Esc"], label: "Fechar menu ou janela" },
  { keys: ["?"], label: "Mostrar estes atalhos" },
];

function ConversationShortcutsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup data-conversations-part="shortcuts-dialog">
        <DialogPanel>
          <DialogHeader>
            <DialogTitle className="font-medium">Atalhos</DialogTitle>
            <DialogDescription>Funcionam fora do campo de texto, exceto os da mensagem.</DialogDescription>
          </DialogHeader>
          <ul className="grid gap-1">
            {CONVERSATION_SHORTCUTS.map((shortcut) => (
              <li key={shortcut.label} className="flex min-h-11 items-center justify-between gap-3 border-b border-border py-2 text-sm last:border-b-0">
                <span className="text-foreground">{shortcut.label}</span>
                <span className="flex shrink-0 items-center gap-1">
                  {shortcut.keys.map((key) => <Kbd key={key}>{key}</Kbd>)}
                </span>
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Fechar</Button>
          </DialogFooter>
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}

function ConversationHeader({
  client,
  onBack,
  onOpenProfile,
  onToggleProfile,
  onUpdateConversation,
  tagControl,
  profileOpen,
  userId,
  tenantId,
  role,
  review,
  trainOpen = false,
  onTrain,
}: {
  review?: ConversationReviewState;
  trainOpen?: boolean;
  onTrain?: () => void;
  client: ConversationItem;
  onBack: () => void;
  onOpenProfile: () => void;
  onToggleProfile: () => void;
  onUpdateConversation?: (leadId: string, updates: Partial<ConversationItem>) => void;
  tagControl?: ReactNode;
  profileOpen: boolean;
  userId?: string;
  tenantId?: string;
  role?: string;
}) {
  const directorSkinEnabled = useDirectorLitePage();
  const [isPending, setIsPending] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const router = useRouter();

  const aiStatus = client.aiConversation?.status ?? "NEW";
  const isHumanActive = aiStatus === "HUMAN_ACTIVE";
  const isWaitingHuman = aiStatus === "WAITING_HUMAN";
  const isAiActive = aiStatus === "AI_ACTIVE" || aiStatus === "WAITING_CUSTOMER";
  const isAssignedToMe = client.aiConversation?.assignedUserId === userId;
  const canDeleteHistory =
    role === "director" || (role === "manager" && client.id.startsWith("unassigned-"));
  const displayBrokerName = brokerDisplayName(client.corretorNome);

  async function handleDeleteConversationHistory() {
    setIsPending(true);
    const toastId = toast.loading("Excluindo histórico da conversa...");
    try {
      const result = await deleteConversationHistoryAction(client.telefone);
      if (!result.success) {
        toast.error(result.error, { id: toastId });
        return;
      }
      setDeleteDialogOpen(false);
      toast.success("Conversa excluída da caixa de entrada.", { id: toastId });
      router.replace("/conversas");
      router.refresh();
    } catch {
      toast.error("Não foi possível excluir a conversa agora.", { id: toastId });
    } finally {
      setIsPending(false);
    }
  }

  // Venda Automatizada (13/11): diretor ou gestor passa a conversa em qualificação (ou quente) para a venda, que começa na hora.
  const canStartAutoSale = (role === "director" || role === "manager") && !client.id.startsWith("unassigned-") && !client.corretorId && isAutoSaleTemperature(client.qualificationStatus ?? null);

  async function handleStartAutoSale() {
    setIsPending(true);
    const toastId = toast.loading("Passando para a Venda Automatizada...");
    try {
      const result = await startAutoSaleFromConversationAction(client.id);
      if (!result.ok) { toast.error(result.error, { id: toastId }); return; }
      toast.success(result.data.mode === "autopilot"
        ? "A Venda Automatizada assumiu esta conversa e já mandou a primeira mensagem."
        : "A Venda Automatizada assumiu esta conversa em Copiloto. Aprove a primeira mensagem em Vendas › Venda Automatizada.", {
        id: toastId,
        action: { label: "Acompanhar", onClick: () => router.push("/vendas/automatizada") },
      });
      router.refresh();
    } catch {
      toast.error("Não foi possível passar para a Venda Automatizada agora.", { id: toastId });
    } finally {
      setIsPending(false);
    }
  }

  async function handleTakeover() {
    if (!client.aiConversation?.id) return;
    onUpdateConversation?.(client.id, {
      aiConversation: { ...client.aiConversation, status: "HUMAN_ACTIVE" },
    });
    setIsPending(true);
    await takeoverConversationAction(client.aiConversation.id);
    setIsPending(false);
    router.refresh();
  }

  async function handleResetChat() {
    if (!client.aiConversation?.id) return;
    if (!confirm("Tem certeza que deseja resetar a qualificação da inteligência artificial e limpar a memória deste lead? O robô de IA iniciará a conversa do zero.")) return;
    onUpdateConversation?.(client.id, {
      messages: [],
      aiConversation: { ...client.aiConversation, status: "AI_ACTIVE" },
    });
    setIsPending(true);
    const toastId = toast.loading("Resetando qualificação da IA...");
    try {
      const res = await resetAiConversationAction(client.aiConversation.id);
      if (res.success) {
        toast.success("Conversa e memória da IA resetadas com sucesso!", { id: toastId });
        router.refresh();
      } else {
        toast.error(res.error ?? "Erro ao resetar conversa.", { id: toastId });
      }
    } catch {
      toast.error("Erro inesperado ao resetar conversa.", { id: toastId });
    } finally {
      setIsPending(false);
    }
  }

  async function handleResumeAi() {
    setIsPending(true);
    const toastId = toast.loading("Retomando o atendimento da IA...");
    try {
      const result = await resumeAiQualificationAction(client.id);
      if (!result.success) {
        toast.error(result.error ?? "Erro ao iniciar qualificação da IA.", { id: toastId });
      } else {
        // Lead com corretor: a IA só pergunta se o corretor entrou em contato; a conversa não volta para a qualificação.
        if (result.mode !== "broker_check" && client.aiConversation) {
          onUpdateConversation?.(client.id, {
            aiConversation: { ...client.aiConversation, status: "AI_ACTIVE" },
          });
        }
        toast.success(result.message ?? "Qualificação por IA iniciada! Primeira mensagem enviada.", { id: toastId });
        router.refresh();
      }
    } catch {
      toast.error("Erro inesperado ao iniciar atendimento da IA.", { id: toastId });
    } finally {
      setIsPending(false);
    }
  }

  async function handleSyncChat() {
    setIsPending(true);
    const toastId = toast.loading("Sincronizando histórico do chat...");
    try {
      const result = await syncSingleLeadConversationAction(client.id);
      if (!result.success) {
        toast.error(result.error ?? "Erro ao sincronizar histórico.", { id: toastId });
      } else {
        toast.success(`Chat sincronizado com sucesso! (${result.messagesCount ?? 0} mensagens)`, { id: toastId });
        router.refresh();
      }
    } catch {
      toast.error("Erro inesperado ao sincronizar chat.", { id: toastId });
    } finally {
      setIsPending(false);
    }
  }

  async function handleCopyLeadLink() {
    const url = `${window.location.origin}/conversas?leadId=${client.id}`;
    await navigator.clipboard.writeText(url);
    toast.success("Link da conversa copiado para a área de transferência!");
  }

  function handleCallClient() {
    window.location.assign(`tel:${client.telefone.replace(/\D/g, "")}`);
  }

  // Leads only (a contact without a lead has nothing to export); the server re-checks role and scope.
  const canExportThisConversation = (role === "director" || role === "manager" || role === "supervisor") && !client.id.startsWith("unassigned-");
  const [isExporting, setIsExporting] = useState(false);

  // Lembrar se não responder (Inbox do DeskComm, 25/11): tarefa do lead para quem pediu; vai para /tarefas e agenda.
  const canRemindNoReply = !client.id.startsWith("unassigned-");
  const [isReminding, setIsReminding] = useState(false);

  async function handleNoReplyReminder(option: NoReplyReminderId) {
    setIsReminding(true);
    const toastId = toast.loading("Criando o lembrete...");
    try {
      const result = await createNoReplyReminderAction(client.id, option);
      if (!result.success || !result.dueAt) {
        toast.error(result.error ?? "Não foi possível criar o lembrete.", {
          id: toastId,
          action: { label: "Tentar de novo", onClick: () => void handleNoReplyReminder(option) },
        });
        return;
      }
      toast.success(`Lembrete criado para ${formatNoReplyReminderDue(new Date(result.dueAt))}. Está em Tarefas.`, {
        id: toastId,
        action: { label: "Ver tarefas", onClick: () => router.push("/tarefas") },
      });
    } catch {
      toast.error("Não foi possível criar o lembrete. A conversa continua como estava.", {
        id: toastId,
        action: { label: "Tentar de novo", onClick: () => void handleNoReplyReminder(option) },
      });
    } finally {
      setIsReminding(false);
    }
  }

  async function handleExportConversation() {
    setIsExporting(true);
    const toastId = toast.loading("Gerando o PDF da conversa...");
    try {
      const response = await fetch(`/api/conversations/${encodeURIComponent(client.id)}/export`, { cache: "no-store" });
      if (!response.ok) {
        const payload = await response.json().catch(() => null) as { error?: string } | null;
        toast.error(payload?.error ?? "Não foi possível gerar o arquivo da conversa.", { id: toastId });
        return;
      }
      const fileName = response.headers.get("Content-Disposition")?.match(/filename="([^"]+)"/)?.[1] ?? "conversa.pdf";
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName;
      link.click();
      URL.revokeObjectURL(url);
      toast.success("Conversa exportada.", { id: toastId });
    } catch {
      toast.error("Não foi possível gerar o arquivo da conversa.", { id: toastId });
    } finally {
      setIsExporting(false);
    }
  }

  const actionsMenu = (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            aria-label="Ações do atendimento"
            size="sm"
            data-conversations-part={directorSkinEnabled ? "chat-more" : undefined}
            className={directorSkinEnabled
              ? "size-11 shrink-0 rounded-full border-0 bg-transparent p-0 text-foreground shadow-none hover:bg-muted"
              : "h-10 px-3 max-[559px]:px-2.5 text-xs font-semibold gap-1.5 bg-primary text-primary-foreground hover:bg-primary/90 shadow-none shrink-0"}
            disabled={isPending}
            variant={directorSkinEnabled ? "outline" : "default"}
          >
            {directorSkinEnabled ? (
              <MoreHorizontal className="size-5 rotate-90" />
            ) : (
              <>
                <Sparkles className="size-3.5 text-amber-300" />
                <span className="hidden sm:inline">Ações do Atendimento</span>
                <span className="sm:hidden">Ações</span>
                <ChevronDown className="size-3.5 opacity-70 ml-0.5 hidden sm:inline-block" />
              </>
            )}
          </Button>
        }
      />
      <DropdownMenuContent align="end" className="w-64 p-1.5 space-y-0.5">
        <DropdownMenuLabel className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase px-2 py-1">
          Ações & Automações por IA
        </DropdownMenuLabel>

        {/* CONTINUAR ATENDIMENTO IA */}
        <DropdownMenuItem
          onClick={handleResumeAi}
          disabled={isPending}
          className="flex items-start gap-2.5 text-xs font-medium px-2.5 py-2 cursor-pointer rounded-[var(--radius-card)] text-emerald-700 dark:text-emerald-300 focus:bg-emerald-500/10"
        >
          <Sparkles className="size-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          <div className="flex flex-col">
            <span className="font-semibold text-emerald-800 dark:text-emerald-200">Continuar Atendimento IA</span>
            <span className="text-[10px] text-muted-foreground">Retoma a qualificação automática por IA</span>
          </div>
        </DropdownMenuItem>

        {/* VENDA AUTOMATIZADA */}
        {canStartAutoSale ? (
          <DropdownMenuItem
            onClick={() => void handleStartAutoSale()}
            disabled={isPending}
            className="flex items-start gap-2.5 text-xs font-medium px-2.5 py-2 cursor-pointer rounded-[var(--radius-card)] focus:bg-muted"
          >
            <Flame className="size-4 shrink-0 text-primary mt-0.5" />
            <div className="flex flex-col">
              <span className="font-semibold text-foreground">Passar para a Venda Automatizada</span>
              <span className="text-[10px] text-muted-foreground">A assistente de vendas assume e responde já</span>
            </div>
          </DropdownMenuItem>
        ) : null}

        {/* TREINAR A IA (07/12/2026): a última decisão da IA nesta conversa */}
        {review?.allowed && onTrain ? (
          <DropdownMenuItem
            onClick={onTrain}
            className="flex items-start gap-2.5 text-xs font-medium px-2.5 py-2 cursor-pointer rounded-[var(--radius-card)] focus:bg-muted"
          >
            <GraduationCap className="size-4 shrink-0 mt-0.5" />
            <div className="flex flex-col">
              <span className="font-semibold text-foreground">Treinar a IA</span>
              <span className="text-[10px] text-muted-foreground">{review.waiting ? "1 decisão para revisar" : "Ver a última decisão da IA"}</span>
            </div>
          </DropdownMenuItem>
        ) : null}

        {/* ASSUMIR E PAUSAR AUTOMAÇÃO */}
        {client.aiConversation?.id && (
          <DropdownMenuItem
            onClick={handleTakeover}
            disabled={isPending}
            className="flex items-start gap-2.5 text-xs font-medium px-2.5 py-2 cursor-pointer rounded-[var(--radius-card)] text-blue-700 dark:text-blue-300 focus:bg-blue-500/10"
          >
            <UserCheck className="size-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
            <div className="flex flex-col">
              <span className="font-semibold text-blue-800 dark:text-blue-200">Assumir e Pausar Automação</span>
              <span className="text-[10px] text-muted-foreground">Pausa o robô e assume para atendimento humano</span>
            </div>
          </DropdownMenuItem>
        )}

        {/* SINCRONIZAR HISTÓRICO CHAT */}
        <DropdownMenuItem
          onClick={handleSyncChat}
          disabled={isPending}
          className="flex items-start gap-2.5 text-xs font-medium px-2.5 py-2 cursor-pointer rounded-[var(--radius-card)] focus:bg-muted"
        >
          <RefreshCw className={cn("size-4 shrink-0 text-muted-foreground mt-0.5", isPending && "animate-spin")} />
          <div className="flex flex-col">
            <span className="font-medium text-foreground">Sincronizar Histórico Chat</span>
            <span className="text-[10px] text-muted-foreground">Atualiza mensagens recentes do WhatsApp</span>
          </div>
        </DropdownMenuItem>

        {directorSkinEnabled ? (
          <>
            <DropdownMenuItem
              render={<Link href={`/leads/${client.id}`} />}
              className="flex items-start gap-2.5 rounded-[var(--radius-card)] px-2.5 py-2 text-xs font-medium"
            >
              <ArrowSquareOut className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <span>Abrir lead completo</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              render={<a href={getWhatsAppUrl(client.telefone)} rel="noreferrer" target="_blank" />}
              className="flex items-start gap-2.5 rounded-[var(--radius-card)] px-2.5 py-2 text-xs font-medium"
            >
              <WhatsappLogo data-conversations-brand="whatsapp" className="mt-0.5 size-4 shrink-0 text-emerald-600" />
              <span>Abrir no WhatsApp</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => void handleCopyLeadLink()}
              className="flex items-start gap-2.5 rounded-[var(--radius-card)] px-2.5 py-2 text-xs font-medium"
            >
              <LinkSimple className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <span>Copiar link da conversa</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={handleCallClient}
              className="flex items-start gap-2.5 rounded-[var(--radius-card)] px-2.5 py-2 text-xs font-medium"
            >
              <Phone className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <span>Ligar para cliente</span>
            </DropdownMenuItem>
          </>
        ) : null}

        {canRemindNoReply ? (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger
              data-conversations-part="no-reply-reminder"
              disabled={isReminding}
              className="flex items-start gap-2.5 rounded-[var(--radius-card)] px-2.5 py-2 text-xs font-medium"
            >
              <Clock className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <span className="flex flex-col gap-0.5">
                <span>Lembrar se não responder</span>
                <span className="text-[10px] text-muted-foreground">Cria uma tarefa para você</span>
              </span>
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-56 p-1.5">
              {noReplyReminderOptions().map((option) => (
                <DropdownMenuItem
                  key={option.id}
                  onClick={() => void handleNoReplyReminder(option.id)}
                  disabled={isReminding}
                  className="flex flex-col items-start gap-0.5 rounded-[var(--radius-card)] px-2.5 py-2 text-xs font-medium"
                >
                  <span>{option.label}</span>
                  <span className="text-[10px] tabular-nums text-muted-foreground">{option.hint}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        ) : null}

        {canExportThisConversation ? (
          <DropdownMenuItem
            onClick={() => void handleExportConversation()}
            disabled={isExporting}
            className="flex items-start gap-2.5 rounded-[var(--radius-card)] px-2.5 py-2 text-xs font-medium"
          >
            <FileArrowDown className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <span className="flex flex-col gap-0.5">
              <span>Exportar conversa</span>
              <span className="text-[10px] text-muted-foreground">PDF com mensagens, lead e corretor</span>
            </span>
          </DropdownMenuItem>
        ) : null}

        {/* RESETAR CHAT IA (DIRETORES) */}
        {role === "director" && client.aiConversation?.id && (
          <>
            <DropdownMenuSeparator className="my-1" />
            <DropdownMenuItem
              onClick={handleResetChat}
              disabled={isPending}
              className="flex items-start gap-2.5 text-xs font-medium px-2.5 py-2 cursor-pointer rounded-[var(--radius-card)] text-destructive focus:bg-destructive/10"
            >
              <RotateCcw className="size-4 text-destructive shrink-0 mt-0.5" />
              <div className="flex flex-col">
                <span className="font-semibold text-destructive">Resetar Chat IA</span>
                <span className="text-[10px] text-muted-foreground">Limpa a memória para retestar a qualificação</span>
              </div>
            </DropdownMenuItem>
          </>
        )}
        {canDeleteHistory ? (
          <>
            <DropdownMenuSeparator className="my-1" />
            <DropdownMenuItem
              onClick={() => setDeleteDialogOpen(true)}
              disabled={isPending}
              className="flex cursor-pointer items-start gap-2.5 rounded-[var(--radius-card)] px-2.5 py-2 text-xs font-medium text-destructive focus:bg-destructive/10"
            >
              <Trash className="mt-0.5 size-4 shrink-0 text-destructive" />
              <div className="flex flex-col">
                <span className="font-semibold text-destructive">Excluir conversa</span>
                <span className="text-[10px] text-muted-foreground">
                  {role === "director" ? "Remove o histórico deste contato no CRM" : "Remove apenas este contato avulso do CRM"}
                </span>
              </div>
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
  const deleteDialog = (
    <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
      <DialogPopup>
        <DialogPanel>
          <DialogHeader>
            <DialogTitle>Excluir o histórico desta conversa?</DialogTitle>
            <DialogDescription>
              {role === "director"
                ? "Todas as mensagens desta conversa serão removidas do CRM. O cadastro do lead, cliente ou membro da equipe será preservado. Esta ação não pode ser desfeita."
                : "As mensagens serão removidas da caixa de entrada do CRM. Conversas vinculadas a leads, clientes ou integrantes da equipe continuam protegidas para Gestores."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleteDialogOpen(false)} disabled={isPending}>
              Cancelar
            </Button>
            <Button type="button" variant="destructive" onClick={() => void handleDeleteConversationHistory()} disabled={isPending}>
              {isPending ? "Excluindo..." : "Excluir conversa"}
            </Button>
          </DialogFooter>
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
  if (directorSkinEnabled) {
    const toggleProfile = () => {
      if (typeof window !== "undefined" && window.matchMedia("(min-width: 1280px)").matches) onToggleProfile();
      else onOpenProfile();
    };
    return (
      <header className={cn(ww.ww, ww.chatHead, "shrink-0")}>
        <button type="button" className={cn(ww.iconbtn, ww.back)} aria-label="Voltar para lista de atendimentos" onClick={onBack}><ArrowLeft /></button>
        <button type="button" className={ww.identity} onClick={toggleProfile} aria-label={`Abrir o perfil de ${client.nome}`}>
          <span className={ww.avatar}><ContactAvatar name={client.nome} photoUrl={contactPhotoUrl(client)} /></span>
          <span className={ww.idText}>
            <span className={ww.idLine}>
              <span className={ww.idName}>{client.nome}</span>
              <span className={cn(ww.stage, ww.wideOnly)}>{getConversationStatusLabel(client.status, client.qualificationStatus)}</span>
            </span>
            <span className={cn(ww.idSub, ww.narrowOnly)}>
              {getConversationStatusLabel(client.status, client.qualificationStatus)} · {client.corretorId ? `com ${displayBrokerName ?? "corretor"}` : "Sem dono"}
            </span>
            <span className={cn(ww.idSub, ww.wideOnly)}>
              {[client.telefone, client.corretorId ? `com ${displayBrokerName ?? "corretor"}` : "Sem dono", client.queueName].filter(Boolean).join(" · ")}
            </span>
          </span>
        </button>
        <a className={ww.iconbtn} href={`tel:${client.telefone.replace(/\D/g, "")}`} aria-label="Ligar para cliente" title="Ligar"><Phone /></a>
        {review && onTrain ? <ConversationTrainButton review={review} pressed={trainOpen} onClick={onTrain} className={cn(ww.iconbtn, ww.wideOnly)} /> : null}
        <button type="button" className={cn(ww.iconbtn, ww.wideOnly)} aria-label="Perfil do atendimento" aria-pressed={profileOpen} onClick={toggleProfile} title="Perfil do atendimento">
          {profileOpen ? <PanelRightClose /> : <PanelRightOpen />}
        </button>
        <span className={ww.menuSlot}>{actionsMenu}</span>
        {deleteDialog}
      </header>
    );
  }
  return (
    <header data-conversations-part={directorSkinEnabled ? "chat-header" : undefined} className="shrink-0 border-b border-border bg-card px-4 py-3 sm:px-5">
      <div data-conversations-part={directorSkinEnabled ? "chat-header-layout" : undefined} className="flex items-center justify-between gap-3">
        <div data-conversations-part={directorSkinEnabled ? "chat-header-identity" : undefined} className="flex items-center gap-3 min-w-0 flex-1">
          <Button
            aria-label="Voltar para lista de atendimentos"
            className="lg:hidden shrink-0"
            onClick={onBack}
            size="icon-sm"
            type="button"
            variant="ghost"
          >
            <ArrowLeft className="size-4" />
          </Button>

          <ContactAvatar name={client.nome} className={cn("shrink-0", directorSkinEnabled && "max-[559px]:hidden")} photoUrl={contactPhotoUrl(client)} />
          <div data-conversations-part={directorSkinEnabled ? "chat-header-details" : undefined} className="min-w-0 flex-1">
            <div data-conversations-part={directorSkinEnabled ? "chat-header-title" : undefined} className="flex items-center gap-2 min-w-0">
              <h2 className="flex min-w-0 items-baseline gap-1 text-sm font-semibold tracking-tight text-foreground" title={displayBrokerName ? `${client.nome} · ${displayBrokerName}` : client.nome}>
                <span className="min-w-0 truncate">{client.nome}</span>
                {displayBrokerName ? (
                  <span data-conversations-part={directorSkinEnabled ? "header-owner-name" : undefined} className="min-w-0 max-w-32 truncate text-xs font-normal text-muted-foreground">
                    · <BrokerProfileLink brokerId={client.corretorId} name={displayBrokerName} viewerRole={role} />
                  </span>
                ) : null}
              </h2>
              <Badge className="hidden shrink-0 md:inline-flex" variant="outline">
                {directorSkinEnabled
                  ? getConversationStatusLabel(client.status, client.qualificationStatus)
                  : LEAD_STATUS_LABELS[client.status] ?? client.status}
              </Badge>
              {isAiActive ? (
                <Badge className="hidden shrink-0 bg-primary/8 text-primary border-primary/25 sm:inline-flex" variant="outline">
                  Atendente Virtual
                </Badge>
              ) : isWaitingHuman ? (
                <Badge className="hidden shrink-0 bg-warning/15 text-warning border-warning/30 font-semibold sm:inline-flex" variant="outline">
                  Aguardando Humano
                </Badge>
              ) : isHumanActive ? (
                <Badge className="hidden shrink-0 bg-success/15 text-success border-success/30 font-semibold sm:inline-flex" variant="outline">
                  Atendimento Humano
                </Badge>
              ) : null}
            </div>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              {directorSkinEnabled
                ? [client.telefone, client.corretorId ? `com ${displayBrokerName ?? "corretor"}` : "Sem dono", client.queueName].filter(Boolean).join(" · ")
                : client.telefone}
            </p>
          </div>
        </div>

        <div data-conversations-part={directorSkinEnabled ? "chat-header-actions" : undefined} className="flex items-center gap-1.5 shrink-0 sm:gap-2">
          {actionsMenu}

          <div className="flex items-center gap-1 border-l border-border/60 pl-1.5 sm:pl-2">
            <Tooltip>
              <TooltipTrigger render={<Button aria-label="Copiar link direto da conversa" onClick={() => void handleCopyLeadLink()} className={directorSkinEnabled ? "hidden" : undefined} size="icon-sm" type="button" variant="ghost"><LinkSimple className="size-3.5" /></Button>} />
              <TooltipContent>Copiar link da conversa</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger render={<a href={`tel:${client.telefone.replace(/\D/g, "")}`} aria-label="Ligar para cliente" className={cn(buttonVariants({ variant: "ghost", size: "icon-sm" }))}><Phone className="size-3.5" /></a>} />
              <TooltipContent>Ligar</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger render={<a href={getWhatsAppUrl(client.telefone)} rel="noreferrer" target="_blank" aria-label="Abrir WhatsApp do cliente" className={cn(buttonVariants({ variant: "ghost", size: "icon-sm" }), directorSkinEnabled && "hidden")}><WhatsappLogo data-conversations-brand={directorSkinEnabled ? "whatsapp" : undefined} className="size-3.5" /></a>} />
              <TooltipContent>Abrir WhatsApp</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger render={<Button aria-label="Abrir perfil do atendimento" className="lg:hidden" onClick={onOpenProfile} size="icon-sm" type="button" variant="ghost"><UserList className="size-3.5" /></Button>} />
              <TooltipContent>Ver perfil</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger render={<Link href={`/leads/${client.id}`} aria-label="Abrir lead completo" className={cn(buttonVariants({ variant: "ghost", size: "icon-sm" }), directorSkinEnabled ? "hidden" : "max-[559px]:hidden")}><ArrowSquareOut className="size-3.5" /></Link>} />
              <TooltipContent>Abrir lead</TooltipContent>
            </Tooltip>
            <div className="hidden border-l border-border/60 pl-1 lg:block">
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      aria-label={profileOpen ? "Recolher painel lateral" : "Expandir painel lateral"}
                      onClick={onToggleProfile}
                      size="icon-sm"
                      type="button"
                      variant="ghost"
                    >
                      {profileOpen ? (
                        <PanelRightClose className="size-4 text-muted-foreground hover:text-foreground" />
                      ) : (
                        <PanelRightOpen className="size-4 text-muted-foreground hover:text-foreground" />
                      )}
                    </Button>
                  }
                />
                <TooltipContent>{profileOpen ? "Recolher painel" : "Expandir painel"}</TooltipContent>
              </Tooltip>
            </div>
          </div>
        </div>
      </div>
      {tagControl}
      {deleteDialog}
    </header>
  );
}

/** Lite motion curve (--ease-enter of venancor-scope.css). */
const LITE_EASE = [0.16, 1, 0.3, 1] as const;

/** A filter tab: the white pill slides to the chosen one (Lite), with the count beside the label. */
function FilterChip({ active, count, label, onClick, directorSkinEnabled }: { active: boolean; count: number; label: string; onClick: () => void; directorSkinEnabled: boolean }) {
  const reduceMotion = useReducedMotion();
  return (
    <button
      aria-pressed={active}
      className={cn(
        "relative inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50",
        active ? "text-foreground" : "text-muted-foreground hover:text-foreground",
      )}
      onClick={onClick}
      type="button"
    >
      {active ? (
        <motion.span
          aria-hidden="true"
          layoutId="conversas-filter-pill"
          className="absolute inset-0 rounded-full bg-card shadow-[var(--shadow-resting)]"
          transition={reduceMotion ? { duration: 0 } : { type: "spring", bounce: 0.15, duration: 0.45 }}
        />
      ) : null}
      <span className="relative">{label}</span>
      <span className="relative" data-lite={directorSkinEnabled ? undefined : "chip-count"} data-conversations-part={directorSkinEnabled ? "chip-count" : undefined}>{count}</span>
    </button>
  );
}

function ConversationHistory({ client, directorSkinEnabled }: { client: ConversationItem; directorSkinEnabled: boolean }) {
  const viewportRef = useRef<HTMLDivElement>(null);

  // Chronological order: oldest first, newest at bottom ("o mais recente no fim")
  const sortedMessages = useMemo(() => {
    return [...client.messages].sort(
      (a, b) => new Date(a.sentAt).getTime() - new Date(b.sentAt).getTime()
    );
  }, [client.messages]);

  // Group messages by Date ("Hoje", "Ontem", "15 de Agosto de 2026")
  const messagesByDate = useMemo(() => {
    const map = new Map<string, ConversationMessage[]>();
    for (const msg of sortedMessages) {
      const dateKey = formatDateDivider(msg.sentAt);
      const list = map.get(dateKey) ?? [];
      list.push(msg);
      map.set(dateKey, list);
    }
    return Array.from(map.entries());
  }, [sortedMessages]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (viewport) viewport.scrollTop = viewport.scrollHeight;
  }, [sortedMessages.length, client.id]);

  const reduceMotion = useReducedMotion();
  const recentIds = useMemo(() => new Set(sortedMessages.slice(-3).map((message) => message.id)), [sortedMessages]);

  if (!sortedMessages.some((message) => !message.transition)) {
    return <HistoryEmptyState client={client} />;
  }

  const getGroupKey = (message: ConversationMessage) => {
    if (message.transition) return "transition";
    return message.direction === "outgoing" || message.direction === "outbound" ? "system" : "client";
  };

  return (
    <ScrollArea
      data-conversations-part={directorSkinEnabled ? "message-history" : undefined}
      className="min-h-0 flex-1"
      viewportRef={viewportRef}
    >
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-5 sm:px-6">
        {messagesByDate.map(([dateLabel, msgs], dateIdx) => {
          const grouped = msgs.reduce<{ type: "system" | "client" | "transition"; messages: ConversationMessage[] }[]>(
            (acc, msg) => {
              const type = getGroupKey(msg);
              const last = acc[acc.length - 1];
              if (last && last.type === type && type !== "transition") {
                last.messages.push(msg);
              } else {
                acc.push({ type, messages: [msg] });
              }
              return acc;
            },
            [],
          );

          return (
            <div key={dateLabel || dateIdx} className="flex flex-col gap-3">
              {/* Date Separator Pill */}
              <div className="my-2 flex items-center justify-center gap-3">
                <div className="h-[1px] flex-1 bg-border/50" />
                <span className="rounded-full bg-muted/90 px-3 py-1 text-[11px] font-semibold text-muted-foreground shadow-none border border-border/60">
                  {dateLabel}
                </span>
                <div className="h-[1px] flex-1 bg-border/50" />
              </div>

              {grouped.map((group, gi) => group.type === "transition" ? (
                <div key={gi} className="flex items-center justify-center gap-3" role="note">
                  <div className="h-px flex-1 bg-border/50" />
                  <span className="rounded-full border border-border px-3 py-1 text-[11px] font-medium text-muted-foreground">
                    {group.messages[0].transition} · {formatTime(group.messages[0].sentAt)}
                  </span>
                  <div className="h-px flex-1 bg-border/50" />
                </div>
              ) : (
                // Diretor (sem balão): o grupo diz quem falou, para o CSS separar cliente de equipe/IA.
                <MessageGroup
                  key={gi}
                  data-sender-group={directorSkinEnabled ? group.type : undefined}
                  // Fala da equipe: IA ou pessoa. Com o lead já com corretor, a fala da pessoa ganha o tom do corretor.
                  data-sender-kind={directorSkinEnabled && group.type === "system" ? (group.messages[0].senderRole === "assistant" || group.messages[0].direction === "outbound" ? "ai" : client.corretorId ? "broker" : "team") : undefined}
                >
                  {group.messages.map((message, mi) => (
                    <motion.div
                      key={message.id}
                      // Only the newest messages slide in; opening a long history stays still.
                      initial={directorSkinEnabled || reduceMotion || !recentIds.has(message.id) ? false : { opacity: 0, y: 8, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      transition={{ duration: 0.26, ease: LITE_EASE }}
                    >
                      <MessageRow
                        clientName={client.nome}
                        message={message}
                        // Diretor (sem balão): o avatar acompanha o rótulo, na primeira mensagem do grupo.
                        showAvatar={directorSkinEnabled ? mi === 0 : mi === group.messages.length - 1}
                        showHeader={mi === 0}
                        teamAvatar={directorSkinEnabled}
                      />
                    </motion.div>
                  ))}
                </MessageGroup>
              ))}
            </div>
          );
        })}
      </div>
    </ScrollArea>
  );
}

function ChatInput({
  leadId,
  leadName,
  brokerName,
  phone,
  replyBlockedMessage,
  onMessageSent,
  onMediaSent,
}: {
  leadId: string;
  /** Nome do lead: preenche {{nome}} e {{primeiro_nome}} das respostas rápidas. */
  leadName?: string | null;
  /** Client phone: on mobile, a visible "Abrir no WhatsApp" stays available even with the in-app chat connected. */
  phone?: string | null;
  /** The lead's broker, suggested in the /contato shortcut. */
  brokerName?: string;
  replyBlockedMessage?: string | null;
  onMessageSent: (msg: ConversationMessage) => void;
  onMediaSent?: (msg: {
    id: string;
    body: string;
    direction: string;
    sentAt: Date;
    media: { kind: string; mimeType: string; filename: string | null; sizeBytes: number; url: string };
  }) => void;
}) {
  const directorSkinEnabled = useDirectorLitePage();
  const replyBlocked = Boolean(replyBlockedMessage);
  const [text, setText] = useState("");
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [contactOpen, setContactOpen] = useState(false);
  const [contactName, setContactName] = useState("");
  const messageInputRef = useRef<HTMLTextAreaElement>(null);
  const quickReplies = useTeamQuickReplies();
  // Celular (27/11/2026, artifact): só "Mensagem", o atalho "/" não cabe numa linha.
  const [narrowComposer, setNarrowComposer] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(max-width: 1023px)");
    const update = () => setNarrowComposer(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  const [slashDismissedFor, setSlashDismissedFor] = useState<string | null>(null);
  const [slashIndex, setSlashIndex] = useState(0);
  const slashText = slashQuery(text);
  const slashMatches = slashText === null || slashDismissedFor === text ? [] : filterTeamQuickReplies(quickReplies.replies, slashText);
  const slashOpen = slashMatches.length > 0 && !replyBlocked && !isPending;
  const slashActive = Math.min(slashIndex, Math.max(slashMatches.length - 1, 0));
  const slashMenuId = `quick-replies-${leadId}`;

  useLayoutEffect(() => {
    if (!directorSkinEnabled) return;
    const input = messageInputRef.current;
    if (!input) return;
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, 112)}px`;
  }, [directorSkinEnabled, text]);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || isPending || replyBlocked) return;
    // "/contato": asks which broker will call, then sends the message with the name.
    if (isContactShortcut(trimmed)) {
      setContactName(brokerName ?? "");
      setContactOpen(true);
      return;
    }
    await sendText(trimmed);
  }

  async function handleSendContact(e: React.FormEvent) {
    e.preventDefault();
    if (!isValidContactName(contactName) || isPending || replyBlocked) return;
    const sent = await sendText(contactShortcutMessage(contactName));
    if (sent) setContactOpen(false);
  }

  async function sendText(trimmed: string) {
    if (replyBlocked) {
      setError(replyBlockedMessage ?? "O canal de origem está desconectado.");
      return false;
    }
    setIsPending(true);
    setError(null);
    try {
      const res = await sendLeadMessageAction(leadId, trimmed);
      if (res.success && res.message) {
        setText("");
        onMessageSent({
          id: res.message.id,
          leadId,
          body: res.message.body,
          direction: res.message.direction,
          sentAt: res.message.sentAt.toISOString(),
        });
        return true;
      }
      setError(res.error ?? "Erro ao enviar mensagem.");
    } catch (err) {
      setError("Erro de rede ou permissão ao enviar mensagem.");
    } finally {
      setIsPending(false);
    }
    return false;
  }

  function focusComposerEnd() {
    requestAnimationFrame(() => {
      const input = messageInputRef.current;
      if (!input) return;
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    });
  }

  /** Botão: soma ao que já está escrito; um "/busca" no campo é trocado pela resposta. */
  function handleAppendQuickResponse(reply: TeamQuickReply) {
    const filled = fillTeamQuickReply(reply.text, leadName);
    setText((prev) => (!prev.trim() || slashQuery(prev) !== null ? filled : `${prev}\n${filled}`));
    focusComposerEnd();
  }

  function insertSlashReply(reply: TeamQuickReply) {
    setText(fillTeamQuickReply(reply.text, leadName));
    setSlashIndex(0);
    focusComposerEnd();
  }

  /** Teclas da lista do "/". Devolve true quando a tecla foi usada pela lista. */
  function handleSlashKey(event: React.KeyboardEvent<HTMLElement>) {
    if (!slashOpen || event.nativeEvent.isComposing) return false;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setSlashIndex((slashActive + step + slashMatches.length) % slashMatches.length);
      return true;
    }
    if ((event.key === "Enter" && !event.shiftKey) || event.key === "Tab") {
      event.preventDefault();
      const reply = slashMatches[slashActive];
      if (reply) insertSlashReply(reply);
      return true;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setSlashDismissedFor(text);
      return true;
    }
    return false;
  }

  return (
    <div className={directorSkinEnabled ? undefined : "border-t border-border bg-card px-4 py-3 sm:px-5"}>
      {replyBlockedMessage ? <p role="alert" className="mb-2 text-sm text-destructive">{replyBlockedMessage}</p> : null}
      {phone && !directorSkinEnabled ? (
        <a
          href={getWhatsAppUrl(phone)}
          rel="noreferrer"
          target="_blank"
          className={cn(buttonVariants({ variant: "outline", size: "sm" }), "mb-2 w-full gap-2 lg:hidden")}
        >
          <WhatsappLogo data-conversations-brand={directorSkinEnabled ? "whatsapp" : undefined} className="size-4 text-emerald-600" />
          Abrir no WhatsApp
        </a>
      ) : null}
      <form onSubmit={handleSend} className={cn("relative flex gap-2 items-center", directorSkinEnabled && "items-end")}>
        {slashOpen ? (
          <SlashQuickReplyMenu
            id={slashMenuId}
            items={slashMatches}
            activeIndex={slashActive}
            onHover={setSlashIndex}
            onPick={insertSlashReply}
          />
        ) : null}
        <MediaAttachButton leadId={leadId} onMediaSent={onMediaSent} disabled={replyBlocked || isPending} />
        <QuickResponsesPopover
          replies={quickReplies.replies}
          status={quickReplies.status}
          onRetry={quickReplies.retry}
          onSelectResponse={handleAppendQuickResponse}
          disabled={replyBlocked || isPending}
        />
        <div className="relative flex-1">
          {directorSkinEnabled ? (
            <Textarea
              ref={messageInputRef}
              rows={1}
              value={text}
              onChange={(e) => { setText(e.target.value); setSlashIndex(0); }}
              aria-controls={slashOpen ? slashMenuId : undefined}
              aria-activedescendant={slashOpen ? `${slashMenuId}-${slashActive}` : undefined}
              onKeyDown={(event) => {
                if (handleSlashKey(event)) return;
                if (event.key === "Enter" && !event.shiftKey && !event.altKey && !event.metaKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
              placeholder={narrowComposer ? "Mensagem" : "Mensagem   ( / para respostas rápidas )"}
              aria-label="Escreva uma mensagem"
              disabled={isPending || replyBlocked}
              className={ww.composerInput}
            />
          ) : (
            <Input
              value={text}
              onChange={(e) => { setText(e.target.value); setSlashIndex(0); }}
              onKeyDown={(event) => { handleSlashKey(event); }}
              placeholder={`Digite sua mensagem para o cliente (ou ${CONTACT_SHORTCUT} para avisar quem vai ligar)...`}
              disabled={isPending || replyBlocked}
              className="h-10 text-sm"
            />
          )}
          {error && (
            <p className="absolute -top-6 left-1 text-[11px] font-medium text-destructive truncate max-w-full">
              {error}
            </p>
          )}
        </div>
        <Button
          type="submit"
          disabled={isPending || replyBlocked || !text.trim()}
          size="icon-sm"
          className="h-10 w-10 shrink-0"
        >
          <PaperPlaneTilt className={cn("size-4", isPending && "animate-pulse")} />
        </Button>
      </form>

      <Dialog open={contactOpen} onOpenChange={setContactOpen}>
        <DialogPopup>
          <form onSubmit={handleSendContact}>
            <DialogPanel>
              <DialogHeader>
                <DialogTitle>Quem vai entrar em contato?</DialogTitle>
                <DialogDescription>
                  O cliente recebe: “{contactShortcutMessage(contactName.trim() || "…")}”
                </DialogDescription>
              </DialogHeader>
              <div className="grid gap-2 py-2">
                <Label htmlFor="contact-broker-name">Nome do corretor</Label>
                <Input
                  id="contact-broker-name"
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  placeholder="Ex.: Raiana Nunes"
                  autoFocus
                  disabled={isPending}
                />
                {error && <p className="text-xs font-medium text-destructive">{error}</p>}
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setContactOpen(false)} disabled={isPending}>
                  Cancelar
                </Button>
                <Button type="submit" disabled={isPending || !isValidContactName(contactName)}>
                  {isPending ? "Enviando..." : "Enviar mensagem"}
                </Button>
              </DialogFooter>
            </DialogPanel>
          </form>
        </DialogPopup>
      </Dialog>
    </div>
  );
}

function MessageSenderBadge({
  direction,
  senderRole,
}: {
  direction: string;
  senderRole?: string | null;
}) {
  const isOutbound = direction === "outgoing" || direction === "outbound";

  if (isOutbound) {
    if (senderRole === "assistant" || direction === "outbound") {
      return (
        <span className="inline-flex items-center gap-1 rounded-[var(--radius-card)] bg-primary/[0.08] px-1.5 py-0.5 text-[10px] font-semibold tracking-tight text-primary">
          <Sparkles className="size-2.5" />
          IA Assistente
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-[var(--radius-card)] bg-muted px-1.5 py-0.5 text-[10px] font-semibold tracking-tight text-foreground">
        Atendente Humano
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
      <span aria-hidden="true" className="size-1 rounded-full bg-muted-foreground/40" />
      Cliente
    </span>
  );
}

function MessageStatusIndicator({
  status,
  direction,
  failure,
}: {
  status?: string | null;
  direction: string;
  failure?: ConversationMessage["providerFailure"];
}) {
  const isOutbound = direction === "outgoing" || direction === "outbound";
  if (!isOutbound) return null;

  switch (status) {
    case "read":
      return (
        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-success" title="Mensagem lida pelo cliente (WhatsApp)">
          <span aria-hidden="true" className="inline-flex -space-x-1">
            <Check className="size-3" />
            <Check className="size-3" />
          </span>
          Lida
        </span>
      );
    case "delivered":
      return (
        <span className="inline-flex items-center gap-1 text-[10px] font-medium text-muted-foreground" title="Entregue no WhatsApp do cliente">
          <span aria-hidden="true" className="inline-flex -space-x-1">
            <Check className="size-3" />
            <Check className="size-3" />
          </span>
          Entregue
        </span>
      );
    case "failed":
      return (
        <span
          className="inline-flex items-center gap-1 text-[10px] font-semibold text-destructive"
          title={failure ? `${failure.title} (${failure.code})` : "Falha ao entregar mensagem"}
        >
          <WarningCircle aria-hidden="true" className="size-3 shrink-0" />
          {failure ? `Falha: ${failure.title}` : "Falha"}
        </span>
      );
    case "queued":
    case "sending":
      return (
        <Marker className="min-h-0 w-auto gap-1.5 text-[10px] font-medium text-muted-foreground" role="status">
          <MarkerIcon>
            <Clock className="size-2.5 animate-spin" />
          </MarkerIcon>
          <MarkerContent>Enviando...</MarkerContent>
        </Marker>
      );
    case "sent":
    default:
      return (
        <span className="inline-flex items-center gap-1 text-[10px] font-medium text-muted-foreground" title="Enviada ao servidor Meta">
          <Check aria-hidden="true" className="size-3" />
          Enviada
        </span>
      );
  }
}

function MessageRow({
  message,
  clientName,
  showAvatar,
  showHeader,
  teamAvatar = false,
}: {
  message: ConversationMessage;
  clientName: string;
  showAvatar: boolean;
  showHeader: boolean;
  /** Modo diretor (estilo Accordee, 21/11/2026): mensagens sem balão, então as enviadas ganham um avatar da equipe ou da IA para ler quem falou sem ler o rótulo. */
  teamAvatar?: boolean;
}) {
  const isOutbound = message.direction === "outgoing" || message.direction === "outbound";
  const mediaData = message.media ?? null;
  const [fullscreenMedia, setFullscreenMedia] = useState<MediaBubbleData | null>(null);

  return (
    <Message align={isOutbound ? "end" : "start"} className="ct-reveal-fast">
      {isOutbound ? (
        teamAvatar ? (
          <MessageAvatar aria-hidden="true" className={cn(!showAvatar && "invisible")} data-conversations-part="team-avatar" data-sender={message.senderRole === "assistant" || message.direction === "outbound" ? "ai" : "team"}>
            {showAvatar ? (
              <span className="grid size-8 place-items-center rounded-full border border-border bg-muted text-muted-foreground">
                {message.senderRole === "assistant" || message.direction === "outbound" ? <Sparkles className="size-4" /> : <UserCheck className="size-4" />}
              </span>
            ) : null}
          </MessageAvatar>
        ) : null
      ) : (
        <MessageAvatar aria-hidden={!showAvatar} className={cn(!showAvatar && "invisible")}>
          {showAvatar ? <ContactAvatar className="size-8" name={clientName} /> : null}
        </MessageAvatar>
      )}

      <MessageContent>
        {showHeader ? (
          <MessageHeader>
            <MessageSenderBadge direction={message.direction} senderRole={message.senderRole} />
          </MessageHeader>
        ) : null}

        <Bubble align={isOutbound ? "end" : "start"} variant={isOutbound ? "default" : "outline"}>
          <BubbleContent
            className={cn(
              "max-w-lg text-xs leading-relaxed",
              isOutbound ? "bg-primary text-primary-foreground" : "bg-card",
            )}
          >
            {mediaData && mediaData.url ? (
              <MediaBubble
                media={{
                  kind: mediaData.kind,
                  mimeType: mediaData.mimeType,
                  filename: mediaData.filename,
                  sizeBytes: mediaData.sizeBytes,
                  url: mediaData.url,
                  caption: message.body?.startsWith("[") && message.body?.endsWith("]") ? null : message.body,
                }}
                // Sem balão (diretor), a mídia enviada usa as cores neutras: as do balão azul ficavam brancas no fundo claro.
                isOutbound={teamAvatar ? false : isOutbound}
                onOpenFullscreen={setFullscreenMedia}
              />
            ) : mediaData && !mediaData.url ? (
              <MediaUnavailable isOutbound={teamAvatar ? false : isOutbound} />
            ) : mediaPlaceholderLabel(message.body) ? (
              <p className="whitespace-pre-wrap leading-5 italic opacity-80">{mediaPlaceholderLabel(message.body)}</p>
            ) : teamAvatar ? (
              <p className="whitespace-pre-wrap leading-5">{linkifiedBody(message.body)}</p>
            ) : (
              <p className="whitespace-pre-wrap leading-5">{message.body}</p>
            )}
          </BubbleContent>
        </Bubble>

        <MessageFooter>
          <time dateTime={message.sentAt} className="tabular-nums">
            {formatTime(message.sentAt)}
          </time>
          {message.channelLabel ? (
            <span
              className="rounded-full border border-border px-1.5 text-[10px] leading-4 text-muted-foreground"
              title={isOutbound ? `Enviada pelo número ${message.channelLabel}` : `Recebida no número ${message.channelLabel}`}
            >
              via {message.channelLabel}
            </span>
          ) : null}
          {isOutbound ? (
            <>
              <span aria-hidden="true" className="opacity-60">•</span>
              <MessageStatusIndicator
                status={message.providerStatus}
                direction={message.direction}
                failure={message.providerFailure}
              />
            </>
          ) : null}
        </MessageFooter>
        {isOutbound && message.providerStatus === "failed" && message.providerFailure ? (
          <p className="mt-1 max-w-80 text-right text-xs leading-5 text-destructive" role="status">
            <span className="font-semibold">Motivo ({message.providerFailure.code}): </span>
            {message.providerFailure.message}
          </p>
        ) : null}
      </MessageContent>
      {fullscreenMedia ? (
        <MediaLightbox media={fullscreenMedia} onClose={() => setFullscreenMedia(null)} />
      ) : null}
    </Message>
  );
}

/**
 * Diretor (sem balão, 21/11/2026): endereços na mensagem viram link clicável numa linha só, com reticências e o endereço
 * completo no título, no lugar de um texto longo que quebrava no meio ou vazava do painel.
 */
function linkifiedBody(body: string | null | undefined): ReactNode {
  if (!body) return body;
  const parts = body.split(/(https?:\/\/[^\s]+)/g);
  if (parts.length === 1) return body;
  return parts.map((part, index) =>
    /^https?:\/\//.test(part) ? (
      <a key={index} href={part} target="_blank" rel="noreferrer noopener" title={part} data-conversations-part="message-link" className="block max-w-full truncate text-primary underline underline-offset-2">
        {part}
      </a>
    ) : (
      <Fragment key={index}>{part}</Fragment>
    ),
  );
}

function MediaLightbox({ media, onClose }: { media: MediaBubbleData; onClose: () => void }) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={media.caption || media.filename || "Visualização de mídia"}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
      onClick={onClose}
    >
      <button
        type="button"
        aria-label="Fechar visualização"
        className="absolute right-4 top-4 rounded-full bg-white/10 p-2 text-white hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
        onClick={onClose}
      >
        <X className="size-5" />
      </button>
      <figure className="flex max-h-full max-w-4xl flex-col gap-2" onClick={(event) => event.stopPropagation()}>
        {/* eslint-disable-next-line @next/next/no-img-element -- authenticated one-off blob from private storage */}
        <img
          src={media.url}
          alt={media.caption || media.filename || "Mídia da conversa"}
          className="max-h-[80vh] w-auto rounded-[var(--radius-card)] object-contain"
        />
        <figcaption className="text-center text-xs text-white/80">
          {media.caption || media.filename || ""} {formatMediaSize(media.sizeBytes)}
        </figcaption>
      </figure>
    </div>
  );
}

function HistoryEmptyState({ client }: { client: ConversationItem }) {
  const router = useRouter();
  const [isPending, setIsPending] = useState(false);
  const isAi = client.aiConversation?.status === "AI_ACTIVE" || client.aiConversation?.status === "WAITING_CUSTOMER";
  const summary = client.aiConversation?.qualificationSummary;

  async function handleStartAi() {
    setIsPending(true);
    const toastId = toast.loading("Iniciando qualificação por IA...");
    try {
      const result = await resumeAiQualificationAction(client.id);
      if (!result.success) {
        toast.error(result.error ?? "Erro ao iniciar qualificação.", { id: toastId });
      } else {
        toast.success(result.message ?? "Qualificação por IA iniciada! Primeira mensagem enviada.", { id: toastId });
        router.refresh();
      }
    } catch {
      toast.error("Erro inesperado ao iniciar qualificação.", { id: toastId });
    } finally {
      setIsPending(false);
    }
  }

  async function handleSync() {
    setIsPending(true);
    const toastId = toast.loading("Sincronizando histórico do chat...");
    try {
      const result = await syncSingleLeadConversationAction(client.id);
      if (!result.success) {
        toast.error(result.error ?? "Erro ao sincronizar.", { id: toastId });
      } else {
        toast.success(`Chat sincronizado! (${result.messagesCount ?? 0} mensagens)`, { id: toastId });
        router.refresh();
      }
    } catch {
      toast.error("Erro inesperado ao sincronizar chat.", { id: toastId });
    } finally {
      setIsPending(false);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center p-5 sm:p-8">
      <div className="w-full max-w-md space-y-4 text-center">
        <EmptyState
          animated
          icon={ChatCircleText}
          title={isAi ? "Qualificação por IA em andamento" : "Aguardando histórico de mensagens"}
          description={
            summary
              ? `Resumo da qualificação: ${summary}`
              : isAi
                ? "A Inteligência Artificial está qualificando o lead via WhatsApp. Caso envie uma mensagem abaixo, você assumirá a conversa."
                : "Este atendimento ainda não possui histórico sincronizado. Você pode forçar a sincronização ou iniciar o atendimento por IA."
          }
          action={
            <div className="flex flex-wrap items-center justify-center gap-2 mt-2">
              <Button
                className="bg-emerald-600 text-white hover:bg-emerald-700 font-semibold"
                disabled={isPending}
                onClick={handleStartAi}
                size="sm"
                type="button"
              >
                <Sparkles className="size-4" />
                {isAi ? "Continuar Qualificação IA" : "Iniciar Qualificação por IA"}
              </Button>
              <Button
                disabled={isPending}
                onClick={handleSync}
                size="sm"
                type="button"
                variant="outline"
              >
                <RefreshCw className={cn("size-4", isPending && "animate-spin")} />
                Sincronizar Chat
              </Button>
              <Button render={<a href={getWhatsAppUrl(client.telefone)} rel="noreferrer" target="_blank" />} size="sm" variant="ghost">
                <WhatsappLogo className="size-4" />
                Abrir WhatsApp
                <ArrowSquareOut className="size-4" />
              </Button>
            </div>
          }
        />
        {client.aiConversation?.transferReason && (
          <div className="rounded-[var(--radius-card)] border border-border bg-card p-3 text-xs text-muted-foreground text-left">
            <strong>Contexto do Atendimento Virtual:</strong> {client.aiConversation.transferReason}
          </div>
        )}
      </div>
    </div>
  );
}

function ConversationChannelNotice({ phone }: { phone: string }) {
  return (
    <div className="border-t border-border bg-card px-4 py-3 sm:px-5">
      <ContextNote className="bg-muted/80 border-border/70" title="Envio no chat interno ainda indisponível" variant="warning">
        Use o WhatsApp para enviar novas mensagens. O histórico exibido aqui é somente leitura nesta etapa.
        <Button className="ml-2 align-middle" render={<a href={getWhatsAppUrl(phone)} rel="noreferrer" target="_blank" />} size="xs" variant="outline">
          <WhatsappLogo className="size-3.5" />
          Abrir WhatsApp
        </Button>
      </ContextNote>
    </div>
  );
}

function EmptyConversationList({ hasQuery }: { hasQuery: boolean }) {
  return (
    <EmptyState
      animated
      icon={MagnifyingGlass}
      title="Nenhum atendimento encontrado"
      description={hasQuery ? "Ajuste a busca ou os filtros para encontrar outro atendimento." : "Os atendimentos disponíveis no seu escopo aparecerão aqui."}
      className="px-5 py-12"
    />
  );
}

function FilteredEmptyConversationList({ activeFilters, onClear }: { activeFilters: string[]; onClear: () => void }) {
  return (
    <div role="status" data-conversations-part="filtered-empty" className="flex flex-col items-center gap-3 px-5 py-12 text-center">
      <p className="text-sm font-medium text-foreground">Nenhuma conversa com esses filtros</p>
      <ul aria-label="Filtros ativos" className="flex flex-wrap justify-center gap-1.5">
        {activeFilters.map((label) => (
          <li key={label} className="max-w-full truncate rounded-full bg-muted px-2.5 py-1 text-xs text-muted-foreground">{label}</li>
        ))}
      </ul>
      <Button type="button" variant="outline" size="sm" className="min-h-11" onClick={onClear}>Limpar filtros</Button>
    </div>
  );
}

function ConversationHistoryLoading({ onRetry }: { onRetry: () => void }) {
  // Se o servidor não responder em 15 s, troca o carregamento por um aviso com "Tentar de novo".
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (slow) return;
    const timer = window.setTimeout(() => setSlow(true), 15_000);
    return () => window.clearTimeout(timer);
  }, [slow]);

  if (slow) {
    return (
      <div role="alert" className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-sm text-muted-foreground">Não foi possível carregar a conversa agora.</p>
        <Button type="button" variant="outline" size="sm" onClick={() => { setSlow(false); onRetry(); }}>
          Tentar de novo
        </Button>
      </div>
    );
  }

  return (
    <div role="status" aria-live="polite" aria-label="Carregando a conversa" className="flex min-h-0 flex-1 flex-col justify-end gap-3 overflow-hidden p-4">
      <Skeleton className="h-14 w-3/5 self-start rounded-2xl" />
      <Skeleton className="h-10 w-2/5 self-end rounded-2xl" />
      <Skeleton className="h-20 w-2/3 self-start rounded-2xl" />
      <Skeleton className="h-12 w-1/2 self-end rounded-2xl" />
      <p className="flex items-center justify-center gap-2 pt-2 text-xs text-muted-foreground">
        <RefreshCw className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
        Carregando a conversa
      </p>
    </div>
  );
}

function EmptyConversation() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center p-6">
      <EmptyState
        animated
        variant="ghost"
        icon={ChatCircleText}
        title="Selecione um atendimento"
        description="Escolha um contato na lista para consultar o histórico, o contexto do lead e as próximas ações."
      />
    </div>
  );
}

function renderRowQualificationBadge(conversation: ConversationItem) {
  const qualStatus = (conversation.qualificationStatus || "").toLowerCase();
  const leadStatus = (conversation.status || "").toLowerCase();
  const isDistributedOrQualified =
    leadStatus === "distributed" ||
    conversation.aiConversation?.status === "CLOSED" ||
    Boolean(qualStatus && qualStatus !== "pending" && qualStatus !== "qualifying");

  if (isDistributedOrQualified) {
    const targetStatus = qualStatus || leadStatus;
    const metaBlockedLabel = metaBlockedQualificationLabel(targetStatus);
    if (metaBlockedLabel) {
      return (
        <Badge variant="outline" className="max-w-32 truncate px-1.5 text-[10px] border-gray-500/30 bg-gray-500/10 text-muted-foreground font-medium">
          {metaBlockedLabel}
        </Badge>
      );
    }
    if (targetStatus.includes("hot") || targetStatus.includes("quente")) {
      return (
        <Badge variant="outline" className="max-w-32 gap-1 truncate px-1.5 text-[10px] border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400 font-semibold">
          <Flame aria-hidden="true" className="size-3 shrink-0" />
          Quente
        </Badge>
      );
    }
    if (targetStatus.includes("warm") || targetStatus.includes("morno")) {
      return (
        <Badge variant="outline" className="max-w-32 gap-1 truncate px-1.5 text-[10px] border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400 font-semibold">
          <SunDim aria-hidden="true" className="size-3 shrink-0" />
          Morno
        </Badge>
      );
    }
    if (targetStatus.includes("cold") || targetStatus.includes("frio")) {
      return (
        <Badge variant="outline" className="max-w-32 gap-1 truncate px-1.5 text-[10px] border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-400 font-medium">
          <ThermometerCold aria-hidden="true" className="size-3 shrink-0" />
          Frio
        </Badge>
      );
    }
    if (targetStatus.includes("disqualified") || targetStatus.includes("desqualificado") || targetStatus.includes("wrong") || targetStatus.includes("opt")) {
      return (
        <Badge variant="outline" className="max-w-32 truncate px-1.5 text-[10px] border-gray-500/30 bg-gray-500/10 text-muted-foreground font-medium">
          Desqualificado
        </Badge>
      );
    }
    return (
      <Badge variant="outline" className="max-w-32 gap-1 truncate px-1.5 text-[10px] border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-semibold">
        <CheckCircle aria-hidden="true" className="size-3 shrink-0" />
        Qualificado
      </Badge>
    );
  }

  return (
    <Badge className="max-w-32 truncate px-1.5 text-[10px]" variant="outline">
      {LEAD_STATUS_LABELS[conversation.status] ?? conversation.status}
    </Badge>
  );
}

function getConversationStatusLabel(status: string, qualificationStatus?: string | null) {
  const normalized = (qualificationStatus || status).toLowerCase() as LeadQualificationStatus;
  return LEAD_STATUS_LABELS[status] ?? LEAD_QUALIFICATION_LABELS[normalized] ?? status;
}

function ConversationRow({ active, conversation, onClick, directorSkinEnabled, viewerRole }: { active: boolean; conversation: ConversationItem; onClick: () => void; directorSkinEnabled: boolean; viewerRole?: string }) {
  const hasHistory = (conversation.messageCount ?? conversation.messages.length) > 0;
  const visibleMessageCount = conversation.messageCount ?? conversation.messages.filter((message) => !message.transition).length;
  const preview = conversation.latestMessage?.body ?? "Nenhuma mensagem sincronizada.";
  const displayBrokerName = brokerDisplayName(conversation.corretorNome);
  const title = displayBrokerName ? `${conversation.nome} · ${displayBrokerName}` : conversation.nome;
  const detailsId = useId();

  // Linha em "botão esticado": o <button> cobre a linha toda e o link do corretor fica irmão dele (por cima, z-10),
  // nunca dentro de um role="button" (leitor de tela trata os filhos de botão como texto e perde o link).
  return (
    <div
      data-active={active ? "true" : undefined}
      data-lite={directorSkinEnabled ? undefined : "row"}
      data-conversations-part={directorSkinEnabled ? "row" : undefined}
      // Lead já com corretor (21/11/2026): a linha ganha o tom do corretor, o mesmo do bloco dele no chat.
      data-has-broker={directorSkinEnabled && conversation.corretorId ? "true" : undefined}
      className={cn(
        "group relative flex w-full cursor-pointer items-start gap-3 rounded-full px-3 py-3 text-left",
        active ? "bg-muted/80" : "hover:bg-muted/65",
      )}
    >
      <button
        type="button"
        aria-label={`Abrir conversa com ${conversation.nome}`}
        aria-describedby={detailsId}
        aria-current={active ? "page" : undefined}
        data-conversations-part="row-open"
        title={title}
        className="absolute inset-0 z-[1] cursor-pointer rounded-[inherit] outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        onClick={onClick}
      />
      {directorSkinEnabled ? (
        // Selo do canal no avatar (27/11/2026, desenho "WhatsApp Web"): toda conversa daqui é WhatsApp.
        <span data-conversations-part="row-avatar" className="relative mt-0.5 shrink-0">
          <ContactAvatar name={conversation.nome} photoUrl={contactPhotoUrl(conversation)} photoWhenVisible />
          <span data-conversations-part="row-channel" data-conversations-brand="whatsapp" className="bg-emerald-600 text-white" title="WhatsApp" aria-hidden="true">
            <WhatsappLogo className="size-3" />
          </span>
        </span>
      ) : (
        <ContactAvatar className="mt-0.5 shrink-0" name={conversation.nome} photoUrl={contactPhotoUrl(conversation)} photoWhenVisible />
      )}
      <span id={detailsId} className="grid min-w-0 flex-1 gap-1">
        <span className="flex min-w-0 items-center justify-between gap-3" title={title}>
          <span className="flex min-w-0 flex-1 items-center gap-1.5">
            <span className="min-w-0 truncate text-sm font-medium">{conversation.nome}</span>
            {displayBrokerName ? (
              <span data-conversations-part={directorSkinEnabled ? "row-owner-name" : undefined} className="min-w-0 max-w-32 truncate text-xs text-muted-foreground">
                · <BrokerProfileLink brokerId={conversation.corretorId} name={displayBrokerName} viewerRole={viewerRole} className="relative z-10" />
              </span>
            ) : null}
          </span>
          <span data-conversations-part={directorSkinEnabled ? "row-time" : undefined} className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
            {formatRelative(conversation.latestMessage?.sentAt ?? conversation.stageEnteredAt)}
          </span>
          {directorSkinEnabled ? <ConversationRowActions conversation={conversation} onOpen={onClick} /> : null}
        </span>
        <span className="truncate text-xs leading-5 text-muted-foreground">
          {conversation.latestMessage?.direction === "outgoing" || conversation.latestMessage?.direction === "outbound" ? "Você: " : ""}
          {preview}
        </span>
        {conversation.tags?.length ? <LeadTagChips tags={conversation.tags} className="pt-0.5" /> : null}
        <span className="flex items-center gap-2 pt-0.5">
          {renderRowQualificationBadge(conversation)}
          {directorSkinEnabled ? (
            // Desenho "WhatsApp Web" (27/11/2026): etapa e com quem está, numa linha só.
            <span data-conversations-part="row-owner-line" className="min-w-0 truncate text-xs text-muted-foreground">
              {conversation.corretorId ? `com ${displayBrokerName ?? "corretor"}` : hasHistory ? "Sem dono" : "Aguardando histórico"}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
              <Clock aria-hidden="true" className="size-3" />
              {hasHistory ? `${visibleMessageCount} mensagens` : "Aguardando histórico"}
            </span>
          )}
        </span>
      </span>
    </div>
  );
}

/**
 * Menu "⋯" da linha (estilo Accordee, 21/11/2026): com mouse, aparece no lugar da hora ao passar o mouse ou focar a
 * linha. Só ações que a linha já sabe fazer, sem buscar nada no servidor. Abrir é nível 0 do FEEDBACK.md; copiar
 * confirma com um aviso curto (nível 1) e, se falhar, diz o motivo.
 */
function ConversationRowActions({ conversation, onOpen }: { conversation: ConversationItem; onOpen: () => void }) {
  const isLead = !conversation.id.startsWith("unassigned-");
  const digits = conversation.telefone.replace(/\D/g, "");
  async function copy(text: string, done: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(done);
    } catch {
      toast.error("Não foi possível copiar: o navegador bloqueou a área de transferência.");
    }
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            aria-label={`Ações da conversa com ${conversation.nome}`}
            data-conversations-part="row-actions"
            className="relative z-10 -my-0.5 inline-grid size-5 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-background hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
          />
        }
      >
        <MoreHorizontal aria-hidden="true" className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56 p-1">
        <DropdownMenuLabel className="truncate px-2 py-1 text-xs font-normal text-muted-foreground">{conversation.nome}</DropdownMenuLabel>
        <DropdownMenuItem onClick={onOpen} className="gap-2 text-sm">
          <ChatCircleText className="size-4 shrink-0 text-muted-foreground" />Abrir conversa
        </DropdownMenuItem>
        {isLead ? (
          <DropdownMenuItem render={<Link href={`/leads/${conversation.id}`} />} className="gap-2 text-sm">
            <ArrowSquareOut className="size-4 shrink-0 text-muted-foreground" />Abrir lead
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuSeparator className="my-1" />
        <DropdownMenuItem render={<a href={getWhatsAppUrl(conversation.telefone)} rel="noreferrer" target="_blank" />} className="gap-2 text-sm">
          <WhatsappLogo className="size-4 shrink-0 text-muted-foreground" />Abrir no WhatsApp
        </DropdownMenuItem>
        <DropdownMenuItem render={<a href={`tel:${digits}`} />} className="gap-2 text-sm">
          <Phone className="size-4 shrink-0 text-muted-foreground" />Ligar
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => void copy(conversation.telefone, "Telefone copiado.")} className="gap-2 text-sm">
          <Copy className="size-4 shrink-0 text-muted-foreground" />Copiar telefone
        </DropdownMenuItem>
        {isLead ? (
          <DropdownMenuItem onClick={() => void copy(`${window.location.origin}/conversas?leadId=${conversation.id}`, "Link da conversa copiado.")} className="gap-2 text-sm">
            <LinkSimple className="size-4 shrink-0 text-muted-foreground" />Copiar link da conversa
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function formatDateDivider(value: string) {
  const date = new Date(value);
  const now = new Date();
  const isToday = date.toDateString() === now.toDateString();
  if (isToday) return "Hoje";

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday = date.toDateString() === yesterday.toDateString();
  if (isYesterday) return "Ontem";

  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "long", year: "numeric" }).format(date);
}

function renderQualificationRatingBadge(status: string, qualStatus?: string | null) {
  const norm = (qualStatus || status || "").toLowerCase();
  const metaBlockedLabel = metaBlockedQualificationLabel(norm);
  if (metaBlockedLabel) {
    return (
      <Badge variant="outline" className="border-gray-500/30 bg-gray-500/10 text-muted-foreground font-medium text-xs gap-1">
        {metaBlockedLabel}
      </Badge>
    );
  }
  if (norm.includes("hot") || norm.includes("quente")) {
    return (
      <Badge variant="outline" className="border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400 font-semibold text-xs gap-1">
        <Flame aria-hidden="true" className="size-3.5 shrink-0" />
        Quente (Alta Prioridade)
      </Badge>
    );
  }
  if (norm.includes("warm") || norm.includes("morno")) {
    return (
      <Badge variant="outline" className="border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400 font-semibold text-xs gap-1">
        <SunDim aria-hidden="true" className="size-3.5 shrink-0" />
        Morno (Interessado)
      </Badge>
    );
  }
  if (norm.includes("cold") || norm.includes("frio")) {
    return (
      <Badge variant="outline" className="border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-400 font-medium text-xs gap-1">
        <ThermometerCold aria-hidden="true" className="size-3.5 shrink-0" />
        Frio / Sem Resposta
      </Badge>
    );
  }
  if (norm.includes("disqualified") || norm.includes("wrong") || norm.includes("opt")) {
    return (
      <Badge variant="outline" className="border-gray-500/30 bg-gray-500/10 text-muted-foreground font-medium text-xs gap-1">
        Desqualificado
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-semibold text-xs gap-1">
      <CheckCircle aria-hidden="true" className="size-3.5 shrink-0" />
      Lead Qualificado
    </Badge>
  );
}

function ClientProfile({
  client,
  onUpdateConversation,
  hideOrigin = false,
  viewerRole,
  tagsSlot,
}: {
  client: ConversationItem;
  /** Tags do lead (27/11/2026): no Lite saem do topo da conversa e ficam aqui, num cartão próprio. */
  tagsSlot?: ReactNode;
  onUpdateConversation?: (leadId: string, updates: Partial<ConversationItem>) => void;
  /** Brokers do not see where the lead came from. */
  hideOrigin?: boolean;
  /** Papel de quem vê: diretor, gestor e supervisor abrem o perfil do corretor pelo nome. */
  viewerRole?: string;
}) {
  const directorSkinEnabled = useDirectorLitePage();
  const approvedDocuments = client.documents.filter((document) => document.status === "approved").length;
  const pendingDocuments = client.documents.filter((document) => document.status === "pending").length;
  const sharedMedia = getSharedMedia(client.messages);

  const [openQualifyDialog, setOpenQualifyDialog] = useState(false);
  const [isReverting, setIsReverting] = useState(false);
  const router = useRouter();

  const isQualified =
    client.status === "distributed" ||
    client.aiConversation?.status === "CLOSED" ||
    ["hot", "warm", "cold", "qualified", "disqualified"].includes(client.status);

  async function handleRevertToQualifying() {
    onUpdateConversation?.(client.id, {
      status: "new",
      qualificationStatus: "pending",
      aiConversation: client.aiConversation ? { ...client.aiConversation, status: "AI_ACTIVE" } : null,
    });
    setIsReverting(true);
    const res = await manuallyChangeQualificationStageAction({
      leadId: client.id,
      targetStage: "qualificacoes",
    });
    setIsReverting(false);
    if (res.success) {
      toast.success("Lead movido de volta para a fila de qualificação!");
      router.refresh();
    } else {
      toast.error(res.error ?? "Erro ao mover lead para qualificação.");
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="border-b border-border px-5 py-5">
        <div className="flex items-start gap-3">
          <ContactAvatar className="size-11 text-sm" name={client.nome} photoUrl={contactPhotoUrl(client)} />
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="truncate text-sm font-semibold tracking-tight">{client.nome}</h2>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">{client.telefone}</p>
              </div>
              <Badge className="shrink-0" variant="outline">
                {directorSkinEnabled
                  ? getConversationStatusLabel(client.status, client.qualificationStatus)
                  : LEAD_STATUS_LABELS[client.status] ?? client.status}
              </Badge>
            </div>
            <p className="mt-2 text-xs leading-5 text-muted-foreground">
              <OwnershipContext brokerName={client.corretorNome} branchName={client.branchName} brokerId={client.corretorId} viewerRole={viewerRole} />
            </p>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-3 gap-2">
          <ProfileAction label="Ligar" render={<a href={`tel:${client.telefone.replace(/\D/g, "")}`} />}><Phone className="size-4" /></ProfileAction>
          <ProfileAction label="WhatsApp" render={<a href={getWhatsAppUrl(client.telefone)} rel="noreferrer" target="_blank" />}><WhatsappLogo className="size-4" /></ProfileAction>
          <ProfileAction label="Abrir lead" render={<Link href={`/leads/${client.id}`} />}><ArrowSquareOut className="size-4" /></ProfileAction>
        </div>
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <div className="space-y-5 p-4">
          {tagsSlot ? <ProfileSection title="Tags">{tagsSlot}</ProfileSection> : null}
          <ProfileSection title="Etapa do lead">
            <LeadJourneyView journey={conversationJourney(client)} />
          </ProfileSection>
          {isQualified ? (
            <ProfileSection title="Status de Qualificação">
              <div className="rounded-[var(--radius-card)] border border-border/80 bg-card p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-muted-foreground font-medium">Classificação</span>
                  {renderQualificationRatingBadge(client.status, client.qualificationStatus)}
                </div>
                <div className="pt-2 flex items-center justify-between border-t border-border/40">
                  <span className="text-[11px] text-muted-foreground">Fila de Atendimento</span>
                  <span className="text-xs font-semibold text-foreground">{client.queueName ?? "Sem fila configurada"}</span>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="w-full h-10 text-[11px] text-muted-foreground hover:text-foreground gap-1 justify-center mt-1"
                  disabled={isReverting}
                  onClick={handleRevertToQualifying}
                >
                  <RotateCcw className="size-3 text-amber-500 shrink-0" />
                  <span>{isReverting ? "Revertendo..." : "Reabrir Qualificação por IA"}</span>
                </Button>
              </div>
            </ProfileSection>
          ) : (
            <ProfileSection title="Estágio & Qualificação">
              <div className="rounded-[var(--radius-card)] border border-border/80 bg-card p-3 space-y-2">
                <p className="text-xs text-muted-foreground">
                  Altere manualmente a etapa de qualificação do lead.
                </p>
                <div className="flex flex-col gap-2 pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="w-full h-10 text-xs gap-1.5 justify-center"
                    disabled={isReverting}
                    onClick={handleRevertToQualifying}
                  >
                    <RotateCcw className="size-3.5 text-amber-500 shrink-0" />
                    <span>{isReverting ? "Movendo..." : "Mover p/ Qualificação"}</span>
                  </Button>

                  <Button
                    type="button"
                    variant="default"
                    size="sm"
                    className="w-full h-10 text-xs gap-1.5 justify-center font-medium"
                    onClick={() => setOpenQualifyDialog(true)}
                  >
                    <Sparkle className="size-3.5 shrink-0" />
                    <span>Qualificar Lead</span>
                  </Button>
                </div>
              </div>
            </ProfileSection>
          )}

          <ManualQualificationDialog
            open={openQualifyDialog}
            onOpenChange={setOpenQualifyDialog}
            leadId={client.id}
            leadName={client.nome}
          />

          <LeadNotesSection key={client.id} leadId={client.id} initialNote={client.privateNotes} />

          {client.aiConversation ? (
            <ProfileSection title="Atendimento Virtual">
              <div className="rounded-[var(--radius-card)] border border-border/80 bg-muted/20 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-foreground">Status</span>
                  <Badge variant="outline" className="text-[11px] font-medium">
                    {client.aiConversation.status === "HUMAN_ACTIVE"
                      ? "Humano Assumiu"
                      : client.aiConversation.status === "WAITING_HUMAN"
                        ? "Aguardando Humano"
                        : "IA Ativa"}
                  </Badge>
                </div>
                {client.aiConversation.transferReason ? (
                  <div>
                    <p className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">Motivo da Transferência</p>
                    <p className="text-xs text-foreground mt-0.5">{client.aiConversation.transferReason}</p>
                  </div>
                ) : null}
                <div>
                  <p className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">Modelo</p>
                  <p className="text-xs text-muted-foreground font-mono mt-0.5">{client.aiConversation.aiModel || "openrouter/auto"}</p>
                </div>
              </div>
            </ProfileSection>
          ) : null}

          {/* Exibe tarefas e documentos apenas para leads em fases comerciais avançadas */}
          {["documentation_pending", "under_analysis", "converted", "negotiation"].includes(client.status) ? (
            <>
              <ProfileSection title="Próximas ações">
                <div className="flex flex-col gap-2">
                  <Button className="w-full justify-start gap-2" render={<Link href={`/leads/${client.id}`} />} size="sm" variant="outline">
                    <FileText className="size-4 shrink-0" />
                    <span className="truncate">Ver tarefas e documentos</span>
                  </Button>
                  <Button className="w-full justify-start gap-2" render={<Link href={`/leads/${client.id}#documentos`} />} size="sm" variant="outline">
                    <FileText className="size-4 shrink-0" />
                    <span className="truncate">Adicionar documento</span>
                  </Button>
                </div>
              </ProfileSection>

              <ProfileSection action={<Link className="text-xs font-medium text-primary hover:underline" href={`/leads/${client.id}`}>Ver todos</Link>} title="Documentos">
                <div className="grid grid-cols-2 gap-2">
                  <ProfileMetric label="Aprovados" value={approvedDocuments} />
                  <ProfileMetric label="Em análise" tone="warning" value={pendingDocuments} />
                </div>
                {client.documents.length ? (
                  <div className="mt-3 space-y-1.5">
                    {client.documents.slice(0, 3).map((document) => (
                      <a className="flex items-center gap-2 rounded-[var(--radius-card)] px-2 py-2 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring" href={document.fileUrl} key={document.id} rel="noreferrer" target="_blank">
                        <span className="grid size-7 shrink-0 place-items-center rounded-[var(--radius-card)] bg-primary/[0.08] text-primary"><FileText className="size-3.5" /></span>
                        <span className="min-w-0 flex-1"><span className="block truncate text-xs font-medium">{document.requirementName ?? document.filename}</span><span className="block truncate text-[11px] text-muted-foreground">{document.requirementName ? document.filename : documentStatusLabel(document.status)}</span></span>
                        <ArrowSquareOut className="size-3.5 shrink-0 text-muted-foreground" />
                      </a>
                    ))}
                  </div>
                ) : <EmptyState variant="inline" icon={FileText} title="Nenhum documento importado." />}
              </ProfileSection>
            </>
          ) : null}

          {sharedMedia.length ? (
            <ProfileSection action={<span className="text-xs tabular-nums text-muted-foreground">{sharedMedia.length}</span>} title="Links compartilhados">
              <div className="space-y-1.5">
                {sharedMedia.slice(0, 3).map((media) => (
                  <a className="flex items-center gap-2 rounded-[var(--radius-card)] px-2 py-2 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring" href={media.url} key={media.url} rel="noreferrer" target="_blank">
                    <span className="grid size-7 shrink-0 place-items-center rounded-[var(--radius-card)] bg-muted text-muted-foreground"><LinkSimple className="size-3.5" /></span>
                    <span className="min-w-0 flex-1"><span className="block truncate text-xs font-medium">{media.label}</span><span className="block truncate text-[11px] text-muted-foreground">Compartilhado {formatRelative(media.sentAt)}</span></span>
                    <ArrowSquareOut className="size-3.5 shrink-0 text-muted-foreground" />
                  </a>
                ))}
              </div>
            </ProfileSection>
          ) : null}

          <ProfileSection title="Resumo do atendimento">
            <dl className="grid grid-cols-2 gap-2">
              {hideOrigin ? null : <ProfileTag label="Origem" value={client.origem} />}
              <ProfileTag label="Plano" value={client.planName ?? "Não informado"} />
              {client.carrierName ? <ProfileTag label="Operadora" value={client.carrierName} /> : null}
              <ProfileTag label="Consentimento" tone={client.consentimentoLgpd ? "success" : "warning"} value={client.consentimentoLgpd ? "Registrado" : "Não registrado"} />
            </dl>
          </ProfileSection>
        </div>
      </ScrollArea>
    </div>
  );
}

/**
 * Etapa do lead no painel lateral (plano de recuperação §8.1). Usa só o que a conversa já carregou: as mensagens
 * recentes dizem se o cliente respondeu e quando a IA falou por último.
 */
function conversationJourney(client: ConversationItem) {
  const messages = client.messages.filter((message) => !message.transition);
  const inbound = messages.filter((message) => message.direction === "incoming" || message.direction === "inbound");
  const ai = messages.filter((message) => message.direction !== "incoming" && message.direction !== "inbound" && message.senderRole === "assistant");
  const latest = (list: ConversationMessage[]) => list.reduce<string | null>((max, message) => (!max || message.sentAt > max ? message.sentAt : max), null);
  const earliest = ai.reduce<string | null>((min, message) => (!min || message.sentAt < min ? message.sentAt : min), null);
  return deriveLeadJourney({
    status: client.status,
    qualificationStatus: client.qualificationStatus ?? null,
    corretorId: client.corretorId,
    inboundCount: client.hasIncoming && !inbound.length ? 1 : inbound.length,
    lastInboundAt: latest(inbound),
    lastAiMessageAt: latest(ai),
    aiFirstContactAt: earliest,
  });
}

function ProfileSection({ action, children, title }: { action?: ReactNode; children: ReactNode; title: string }) {
  return <section><div className="flex items-center justify-between gap-2"><h3 className="text-xs font-semibold text-foreground">{title}</h3>{action}</div><div className="mt-2.5">{children}</div></section>;
}

function ProfileAction({ children, label, render }: { children: ReactNode; label: string; render: React.ReactElement<any> }) {
  return <Button className="h-auto min-h-14 flex-col gap-1 px-2 py-2 text-[11px]" render={render} size="sm" variant="outline">{children}<span className="truncate">{label}</span></Button>;
}

function ProfileMetric({ label, tone, value }: { label: string; tone?: "warning"; value: number }) {
  return <div className={cn("min-w-0 rounded-[var(--radius-card)] border border-border px-2.5 py-2", tone === "warning" && "border-warning/25 bg-accent/[0.06]")}><p className="truncate text-[11px] text-muted-foreground">{label}</p><p className={cn("mt-1 text-lg font-semibold tabular-nums", tone === "warning" && "text-warning")}>{value}</p></div>;
}

function ProfileTag({ label, tone, value }: { label: string; tone?: "success" | "warning"; value: string }) {
  return <div className="min-w-0 rounded-[var(--radius-card)] border border-border bg-muted/25 px-2.5 py-2"><dt className="truncate text-[10px] font-medium uppercase tracking-[0.06em] text-muted-foreground">{label}</dt><dd className={cn("mt-1 truncate text-xs font-medium", tone === "success" && "text-success", tone === "warning" && "text-warning")}>{value}</dd></div>;
}

function ContactAvatar({ className, name, photoUrl, photoWhenVisible }: { className?: string; name: string; photoUrl?: string | null; photoWhenVisible?: boolean }) {
  return <UserAvatar seed={name} name={name} className={className} photoUrl={photoUrl} photoWhenVisible={photoWhenVisible} />;
}

/** The contact's WhatsApp picture (read through the company number); the list asks for it only near the screen. */
function contactPhotoUrl(conversation: Pick<ConversationItem, "id" | "telefone">) {
  if (!conversation.id.startsWith("unassigned-")) return `/api/contacts/avatar?lead=${encodeURIComponent(conversation.id)}`;
  const digits = conversation.telefone.replace(/\D/g, "");
  return digits.length >= 10 ? `/api/contacts/avatar?phone=${digits}` : null;
}

function documentStatusLabel(status: string) {
  return status === "approved" ? "Aprovado" : status === "pending" ? "Em análise" : status === "rejected" ? "Rejeitado" : status;
}

function getSharedMedia(messages: ConversationMessage[]) {
  const found = new Map<string, { url: string; label: string; sentAt: string }>();
  for (const message of messages) {
    for (const match of message.body.matchAll(/https?:\/\/[^\s<]+/g)) {
      const url = match[0].replace(/[),.!?]+$/, "");
      if (found.has(url)) continue;
      try {
        found.set(url, { url, label: new URL(url).hostname.replace(/^www\./, ""), sentAt: message.sentAt });
      } catch {
        // Ignore malformed URLs found in message text.
      }
    }
  }
  return [...found.values()];
}

function initials(name: string) {
  return name.split(/\s+/).map((part) => part.match(/[\p{L}\p{N}]/u)?.[0]).filter(Boolean).slice(0, 2).join("").toUpperCase();
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

function formatMessageDateTime(value: string) {
  const date = new Date(value);
  const now = new Date();
  const isToday = date.toDateString() === now.toDateString();
  return isToday ? formatTime(value) : new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(date);
}

/** "12 nov" (faixa viva da ficha). */
function formatShortDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "o início";
  const parts = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short" }).formatToParts(date);
  const day = parts.find((part) => part.type === "day")?.value ?? "";
  const month = (parts.find((part) => part.type === "month")?.value ?? "").replace(".", "");
  return `${day} ${month}`.trim();
}

function formatRelative(value: string) {
  const date = new Date(value);
  const diff = Date.now() - date.getTime();
  if (diff < 60 * 60 * 1000) return `${Math.max(1, Math.round(diff / 60_000))} min`;
  if (diff < 24 * 60 * 60 * 1000) return formatTime(value);
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit" }).format(date);
}

function getWhatsAppUrl(phone: string) {
  return `https://wa.me/${phone.replace(/\D/g, "")}`;
}

function LeadNotesSection({ leadId, initialNote }: { leadId: string; initialNote?: string | null }) {
  const storageKey = `ancora_lead_note_${leadId}`;
  const [note, setNote] = useState(() => {
    if (typeof window === "undefined") return "";
    return localStorage.getItem(storageKey) ?? initialNote ?? "";
  });
  const [saved, setSaved] = useState(false);

  function handleChange(val: string) {
    setNote(val);
    localStorage.setItem(storageKey, val);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  return (
    <ProfileSection
      action={saved ? (
        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-500">
          <CheckCircle aria-hidden="true" className="size-3" />
          Salvo
        </span>
      ) : undefined}
      title="Anotações Privadas"
    >
      <textarea
        value={note}
        onChange={(e) => handleChange(e.target.value)}
        placeholder="Anote preferências do cliente (ex: busca plano sem coparticipação, 2 dependentes)..."
        className="w-full min-h-[70px] text-xs p-2 rounded-full border border-border bg-card text-foreground resize-none focus:outline-none focus:ring-1 focus:ring-primary/50"
      />
    </ProfileSection>
  );
}

/* ------------------------------------------------------------------ desenho "WhatsApp Web" (27/11/2026)
 * Marcação copiada 1:1 do artifact "Conversas da gestão no estilo WhatsApp Web" para o Lite: linha da lista e
 * conversa. Os dados e as ações são os mesmos da tela antiga.
 */
/** Etapa com ponto (Conversas vivo): Convertido em verde, Perdido em vermelho, em andamento em azul, o resto neutro. */
function stageTone(status: string): StatusTone {
  if (status === "converted") return "success";
  if (status === "lost") return "danger";
  if (["distributed", "in_contact", "contacted", "quote_sent", "negotiation", "documentation_pending", "under_analysis", "awaiting_reply"].includes(status)) return "info";
  return "neutral";
}

function WwRow({ active, conversation, onClick, now }: { active: boolean; conversation: ConversationItem; onClick: () => void; now: number | null }) {
  const outgoing = conversation.latestMessage?.direction === "outgoing" || conversation.latestMessage?.direction === "outbound";
  const preview = conversation.latestMessage?.body ?? "Nenhuma mensagem sincronizada.";
  const broker = brokerDisplayName(conversation.corretorNome);
  const hasHistory = (conversation.messageCount ?? conversation.messages.length) > 0;
  const owner = conversation.corretorId ? `com ${broker ?? "corretor"}` : hasHistory ? "Sem dono" : "Aguardando histórico";
  // Última mensagem do cliente há menos de 24 h: o horário vira o tempo de espera, em âmbar ("12 min", "3 h").
  // Espera mais antiga volta à data, para a lista não virar uma coluna inteira de âmbar.
  const waitingAt = now !== null && conversation.latestMessage && isAwaitingReply(conversation) ? new Date(conversation.latestMessage.sentAt).getTime() : NaN;
  const waiting = Number.isFinite(waitingAt) && now !== null && now - waitingAt < 24 * 3_600_000 ? splitDuration(now - waitingAt) : null;
  return (
    <button type="button" className={ww.row} aria-current={active ? "true" : undefined} onClick={onClick} aria-label={`Abrir conversa com ${conversation.nome}`}>
      <span className={ww.avatar}>
        <ContactAvatar name={conversation.nome} photoUrl={contactPhotoUrl(conversation)} photoWhenVisible />
        <span className={cn(ww.chan, "bg-emerald-600 text-white")} data-conversations-brand="whatsapp" title="WhatsApp" aria-hidden="true">
          <WhatsappLogo />
        </span>
      </span>
      <span className={ww.rowText}>
        <span className={ww.rowLine}>
          <span className={ww.rowName}>{conversation.nome}</span>
          {waiting ? (
            <span className={cn(ww.rowTime, ww.rowWait)} title="Esperando resposta">{waiting.value} {waiting.unit}</span>
          ) : (
            <span className={ww.rowTime}>{formatRelative(conversation.latestMessage?.sentAt ?? conversation.stageEnteredAt)}</span>
          )}
        </span>
        <span className={ww.rowLine}>
          <span className={ww.rowPreview}>{outgoing ? "Você: " : ""}{preview}</span>
        </span>
        <span className={ww.rowMeta}>
          <StatusDot tone={stageTone(conversation.status)} className={ww.stageDot}>{getConversationStatusLabel(conversation.status, conversation.qualificationStatus)}</StatusDot>
          <span className={ww.owner}>{owner}</span>
        </span>
      </span>
      <RowChevron className={ww.rowChev} />
    </button>
  );
}

function wwAuthor(message: ConversationMessage, client: ConversationItem) {
  if (message.senderRole === "assistant" || message.direction === "outbound") return "Atendente Virtual";
  return brokerDisplayName(client.corretorNome) ?? "Equipe";
}

function WwHistory({ client, reviewNote }: { client: ConversationItem; reviewNote?: { label: string; at: string; backLabel?: string | null; backAt?: string | null; onReview: () => void } | null }) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [fullscreenMedia, setFullscreenMedia] = useState<MediaBubbleData | null>(null);
  const sorted = useMemo(() => [...client.messages].sort((a, b) => new Date(a.sentAt).getTime() - new Date(b.sentAt).getTime()), [client.messages]);
  useEffect(() => {
    const viewport = viewportRef.current;
    if (viewport) viewport.scrollTop = viewport.scrollHeight;
  }, [sorted.length, client.id]);
  if (!sorted.some((message) => !message.transition)) return <HistoryEmptyState client={client} />;

  let lastDay = "";
  let lastSide = "";
  const noteAt = reviewNote ? Date.parse(reviewNote.at) : NaN;
  const noteIndex = Number.isFinite(noteAt) ? sorted.findIndex((message) => Date.parse(message.sentAt) > noteAt) : -1;
  // A mudança foi desfeita depois (reavaliação, corretor): o segundo aviso fica no ponto da volta.
  const backAt = reviewNote?.backLabel && reviewNote.backAt ? Math.max(Date.parse(reviewNote.backAt), noteAt) : NaN;
  const backIndex = reviewNote?.backLabel ? (Number.isFinite(backAt) ? sorted.findIndex((message) => Date.parse(message.sentAt) > backAt) : -1) : -2;
  const backNote = reviewNote?.backLabel ? <AiMoveCorrectedNote label={reviewNote.backLabel} /> : null;
  return (
    <div ref={viewportRef} className={cn(ww.ww, ww.wall, "min-h-0 flex-1 overflow-y-auto")}>
      <div className={ww.thread}>
        {sorted.map((message, index) => <Fragment key={`w-${message.id}`}>{reviewNote && index === noteIndex ? <AiMoveReviewNote label={reviewNote.label} onReview={reviewNote.onReview} /> : null}{index === backIndex ? backNote : null}{((message) => {
          const day = formatDateDivider(message.sentAt);
          const dayNode = day !== lastDay ? <span key={`d-${message.id}`} className={ww.sysnote}>{day}</span> : null;
          lastDay = day;
          if (message.transition) {
            lastSide = "";
            return (
              <Fragment key={message.id}>
                {dayNode}
                <span className={ww.sysnote} role="note">
                  <Clock aria-hidden="true" />
                  {message.transition} · {formatTime(message.sentAt)}
                </span>
              </Fragment>
            );
          }
          const out = message.direction === "outgoing" || message.direction === "outbound";
          const side = out ? `out:${wwAuthor(message, client)}` : "in";
          const showAuthor = out && side !== lastSide;
          lastSide = side;
          const media = message.media ?? null;
          return (
            <Fragment key={message.id}>
              {dayNode}
              <div className={ww.msg}>
                <div className={cn(ww.bubble, out ? ww.bOut : ww.bIn)}>
                  {showAuthor ? <p className={ww.author}>{wwAuthor(message, client)}</p> : null}
                  {media && media.url ? (
                    <MediaBubble
                      media={{ kind: media.kind, mimeType: media.mimeType, filename: media.filename, sizeBytes: media.sizeBytes, url: media.url, caption: message.body?.startsWith("[") && message.body?.endsWith("]") ? null : message.body }}
                      isOutbound={false}
                      onOpenFullscreen={setFullscreenMedia}
                    />
                  ) : media && !media.url ? (
                    <MediaUnavailable isOutbound={false} />
                  ) : mediaPlaceholderLabel(message.body) ? (
                    <p className={cn(ww.body, "italic opacity-80")}>{mediaPlaceholderLabel(message.body)}</p>
                  ) : (
                    <p className={ww.body}>{linkifiedBody(message.body)}</p>
                  )}
                  <span className={ww.meta}>
                    {message.channelLabel ? <span>via {message.channelLabel} ·</span> : null}
                    <time dateTime={message.sentAt} className={ww.num}>{formatTime(message.sentAt)}</time>
                    {out ? <MessageStatusIndicator status={message.providerStatus} direction={message.direction} failure={message.providerFailure} /> : null}
                  </span>
                </div>
                {out && message.providerStatus === "failed" && message.providerFailure ? (
                  <p className={ww.fail} role="status"><strong>Motivo ({message.providerFailure.code}): </strong>{message.providerFailure.message}</p>
                ) : null}
              </div>
            </Fragment>
          );
        })(message)}</Fragment>)}
        {reviewNote && noteIndex === -1 ? <AiMoveReviewNote label={reviewNote.label} onReview={reviewNote.onReview} /> : null}
        {backIndex === -1 ? backNote : null}
      </div>
      {fullscreenMedia ? <MediaLightbox media={fullscreenMedia} onClose={() => setFullscreenMedia(null)} /> : null}
    </div>
  );
}

const WW_TEMPERATURE: Record<string, string> = { hot: "Quente", warm: "Morno", cold: "Frio" };
const WW_AI_STATUS: Record<string, string> = { HUMAN_ACTIVE: "Humano assumiu", WAITING_HUMAN: "Aguardando humano", CLOSED: "Encerrou e passou", FAILED: "Falhou" };

/** Perfil copiado do artifact: cartão de identidade e cartões Atendimento, Tags, Qualificação, Próxima ação e Anotações. */
function WwProfile({ client, viewerRole, tagsSlot }: { client: ConversationItem; viewerRole?: string; tagsSlot?: ReactNode }) {
  const broker = brokerDisplayName(client.corretorNome);
  const temperature = WW_TEMPERATURE[client.status];
  const ai = client.aiConversation;
  // Qualificação manual de volta ao perfil (27/11/2026): qualifica, classifica ou desqualifica sem esperar a IA.
  const [qualifyOpen, setQualifyOpen] = useState(false);
  // Números vivos da conversa aberta (Conversas vivo, 29/11/2026): só o que o histórico carregado mostra.
  const now = useMinuteClock();
  const pulse = useMemo(() => {
    const since = waitingSince(client.messages);
    const response = medianResponseMs(client.messages);
    const total = client.messageCount ?? client.messages.filter((message) => !message.transition).length;
    const items: VivoStatItem[] = [];
    if (since !== null && now !== null) {
      const wait = splitDuration(now - since);
      items.push({ label: "Esperando há", value: wait.value, unit: wait.unit, detail: "última foi do cliente", tone: "amber", icon: <Hourglass />, valueTone: "warning" });
    }
    if (response !== null) {
      const time = splitDuration(response);
      items.push({ label: "Tempo de resposta", value: time.value, unit: time.unit, detail: "mediana na conversa", tone: "blue", icon: <Timer /> });
    }
    items.push({ label: "Mensagens", value: total.toLocaleString("pt-BR"), detail: `desde ${formatShortDate(client.createdAt)}`, tone: "violet", icon: <MessageSquare /> });
    return items;
  }, [client.messages, client.messageCount, client.createdAt, now]);
  return (
    <div className={cn(ww.ww, ww.profile)}>
      <div className={cn(ww.card, ww.idCard)}>
        <span className={cn(ww.avatar, ww.avatarXl)}><ContactAvatar name={client.nome} photoUrl={contactPhotoUrl(client)} /></span>
        <p className={ww.idCardName}>{client.nome}</p>
        <p className={cn(ww.idCardPhone, ww.num)}>{client.telefone}</p>
        <Link className={ww.pillQuiet} href={`/leads/${client.id}`}>Abrir lead completo</Link>
      </div>
      <VivoStrip size="sm" label="Números da conversa" items={pulse} className={ww.pulseStrip} />
      <div className={cn(ww.card, ww.cardBody)}>
        <p className={ww.cardTitle}><IconTile tone="blue" size="sm"><Headset /></IconTile>Atendimento</p>
        <div className={ww.kv}><span>Etapa</span><span><StatusDot tone={stageTone(client.status)}>{getConversationStatusLabel(client.status, client.qualificationStatus)}</StatusDot></span></div>
        <div className={ww.kv}><span>Corretor</span><span>{client.corretorId && broker ? <BrokerProfileLink brokerId={client.corretorId} name={broker} viewerRole={viewerRole} /> : "Sem dono"}</span></div>
        {client.branchName ? <div className={ww.kv}><span>Unidade</span><span>{client.branchName}</span></div> : null}
        <div className={ww.kv}><span>Fila</span><span>{client.queueName ?? "Sem fila"}</span></div>
        {temperature ? (
          <div className={ww.kv}><span>Temperatura</span><span className={ww.temp}><span aria-hidden="true" className={ww.tempDot} data-temp={client.status} />{temperature}</span></div>
        ) : null}
        <div className={ww.kv}><span>Entrou</span><span className={ww.num}>{formatMessageDateTime(client.createdAt)}</span></div>
      </div>
      {tagsSlot ? (
        <div className={cn(ww.card, ww.cardBody)}>
          <p className={ww.cardTitle}><IconTile tone="pink" size="sm"><Tag /></IconTile>Tags</p>
          {tagsSlot}
        </div>
      ) : null}
      <div className={cn(ww.card, ww.cardBody)}>
        <p className={ww.cardTitle}><IconTile tone="violet" size="sm"><Sparkles /></IconTile>Qualificação</p>
        {client.planName ? <div className={ww.kv}><span>Plano</span><span>{client.planName}</span></div> : null}
        {client.carrierName ? <div className={ww.kv}><span>Operadora</span><span>{client.carrierName}</span></div> : null}
        <div className={ww.kv}><span>Atendente Virtual</span><span>{ai ? WW_AI_STATUS[ai.status] ?? "Conversando agora" : "Ainda não falou"}</span></div>
        {ai?.transferReason ? <div className={ww.kv}><span>Motivo</span><span>{ai.transferReason}</span></div> : null}
        {ai?.qualificationSummary ? <p className={ww.cardText}>{ai.qualificationSummary}</p> : null}
        <button type="button" className={ww.pillQuiet} onClick={() => setQualifyOpen(true)}>Qualificar manualmente</button>
        <ManualQualificationDialog open={qualifyOpen} onOpenChange={setQualifyOpen} leadId={client.id} leadName={client.nome} />
      </div>
      <div className={cn(ww.card, ww.cardBody)}>
        <p className={ww.cardTitle}><IconTile tone="amber" size="sm"><ArrowRight /></IconTile>Próxima ação</p>
        <Link className={ww.cardLink} href={`/leads/${client.id}`}>Ver tarefas e documentos</Link>
      </div>
      <div className={cn(ww.card, ww.cardBody, ww.notes)}>
        <LeadNotesSection key={client.id} leadId={client.id} initialNote={client.privateNotes} />
      </div>
      {viewerRole && viewerRole !== "broker" ? <LeadOriginSection leadId={client.id} hide={["queue"]} /> : null}
      <p className={ww.profileFoot}>Documentos, links e resumo do atendimento ficam no lead completo.</p>
    </div>
  );
}

function WwOrClientProfile({ lite, ...props }: { lite: boolean } & React.ComponentProps<typeof ClientProfile>) {
  return lite ? <WwProfile client={props.client} viewerRole={props.viewerRole} tagsSlot={props.tagsSlot} /> : <ClientProfile {...props} />;
}

/** Celular: sem a faixa de topo, o menu principal abre por aqui (27/11/2026). */
function WwMenuButton() {
  const sidebar = useOptionalSidebar();
  if (!sidebar) return null;
  const open = sidebar.setOpenMobile;
  return (
    <button type="button" data-mobile-nav className={cn(ww.iconbtn, ww.narrowOnly)} aria-label="Abrir menu principal" onClick={() => open(true)}>
      <Menu aria-hidden="true" />
    </button>
  );
}
