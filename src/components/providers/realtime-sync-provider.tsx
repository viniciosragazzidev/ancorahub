"use client";

import { startTransition, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { refreshIfSameVersion } from "@/shared/app-version/client";
import { IncomingLeadCard } from "@/components/notifications/incoming-lead-card";
import { DynamicNotice, type DynamicNoticeItem } from "@/components/chat/dynamic-notice";
import { leadNoticeTitle } from "@/components/chat/notice-titles";
import { fireFeedback } from "@/lib/feedback/use-feedback";
import {
  createIncomingLeadQueueState,
  enqueueIncomingLead,
  isAssignedLeadNotification,
  resolveIncomingLead,
  type IncomingLead,
} from "@/components/notifications/incoming-lead-queue";
import {
  dispatchRealtimeSyncEvent,
  type RealtimeSyncBrowserDetail,
} from "@/components/providers/realtime-events";
import { logSupabaseRealtimeDiagnostic } from "@/utils/supabase/client";
import { notifySoundEnabled } from "./notification-alert-prefs";

interface RealtimeSyncProviderProps {
  children: React.ReactNode;
  tenantId: string;
  userId: string;
  role: string;
  syncTopic: string | null;
  /** The person's "Novo lead recebido" pop-up preference (default on). */
  leadToastEnabled?: boolean;
  /** "dynamic": the broker app's iPhone-like notice from the top (2026-10-09); "toast" elsewhere. */
  leadNoticeStyle?: "toast" | "dynamic";
}

type RecentNotification = {
  id?: string;
  title?: string;
  message?: string;
  type?: string;
  readAt?: string | null;
  createdAt?: string;
  leadId?: string | null;
};

const LEADS_REVISION_KEY = "ancorahub:leads-revision";

/**
 * Realtime events are gathered into one server refresh: it runs this long after the last
 * event (24/10: 1.5 s fixed gave a full re-render every 1.5 s on a busy WhatsApp hour)...
 */
export const REFRESH_COALESCE_MS = 3_000;
/** ...but never later than this after the first one, so a steady stream still updates. */
export const REFRESH_MAX_WAIT_MS = 10_000;
/** A click or key press this recent postpones the refresh, so it does not fight a navigation. */
export const INTERACTION_QUIET_MS = 1_500;

export function refreshDelay(firstEventAt: number, now: number) {
  return Math.max(0, Math.min(REFRESH_COALESCE_MS, firstEventAt + REFRESH_MAX_WAIT_MS - now));
}

/**
 * Reconciliation interval: how often to check for missed notifications when the
 * tab is visible. 60s is a safety net; the primary update path is Supabase Realtime.
 */
const RECONCILIATION_MS = 60_000;

/**
 * Supabase can briefly report a channel error while it reconnects. Waiting for
 * this window avoids presenting a false "connection lost" state to the user.
 */
const REALTIME_FAILURE_GRACE_MS = 5_000;

function isPathWithin(pathname: string, route: string) {
  return pathname === route || pathname.startsWith(`${route}/`);
}

const CONVERSATION_DATA_ROUTES = ["/dashboard", "/leads", "/mensagens", "/minha-fila"];
/**
 * /leads sub-areas that show no conversation data. Directors get a conversation
 * signal every 10 s on a busy hour; each one re-read the whole distribution page
 * (3.4k Meta ads, campaigns, queues): Supabase egress, 15/11.
 */
const CONVERSATION_FREE_ROUTES = ["/leads/distribuicao", "/leads/arquivados", "/leads/dashboard"];
/**
 * Summary pages (panel and lead list) follow conversations at most once a minute:
 * they show counters, not the message itself.
 */
const CONVERSATION_SUMMARY_ROUTES = ["/dashboard", "/leads"];
export const CONVERSATION_SUMMARY_REFRESH_MS = 60_000;
const SUMMARY_SIGNAL: RealtimeSyncBrowserDetail = { kind: "domain.invalidated", domain: "conversations" };

/** True when a conversation signal on this page only updates summary counters. */
export function isConversationSummaryRefresh(detail: RealtimeSyncBrowserDetail, pathname: string): boolean {
  return detail.kind === "domain.invalidated"
    && detail.domain === "conversations"
    && CONVERSATION_SUMMARY_ROUTES.includes(pathname);
}

/** Wait before a summary page follows a conversation signal (0 = now). */
export function conversationSummaryDelay(lastRefreshAt: number, now: number): number {
  return Math.max(0, lastRefreshAt + CONVERSATION_SUMMARY_REFRESH_MS - now);
}
const WHATSAPP_CONNECTION_ROUTES = ["/integrations/whatsapp", "/settings"];

/**
 * Conversation workspaces own their refresh listeners. Elsewhere, refresh only
 * routes whose server data includes conversation history or the connection state.
 * Other domain invalidations retain the existing shell fallback.
 */
export function shouldScheduleShellRefresh(detail: RealtimeSyncBrowserDetail, pathname: string): boolean {
  if (detail.kind !== "domain.invalidated") return true;

  if (detail.domain === "conversations") {
    if (isPathWithin(pathname, "/conversas")) return false;
    if (CONVERSATION_FREE_ROUTES.some((route) => isPathWithin(pathname, route))) return false;
    return CONVERSATION_DATA_ROUTES.some((route) => isPathWithin(pathname, route));
  }

  if (detail.domain === "internal_chat") return false;

  if (detail.domain === "whatsapp_connection") {
    return isPathWithin(pathname, "/conversas")
      || WHATSAPP_CONNECTION_ROUTES.some((route) => isPathWithin(pathname, route));
  }

  return true;
}

/**
 * Returning to a tab that stayed hidden this long re-reads the server view:
 * signals may have been missed while the browser throttled the socket.
 */
export const RESUME_REFRESH_AFTER_MS = 15_000;

/**
 * While the realtime channel is down (or disabled), visible pages reconcile on
 * this interval so no one needs F5 to see offers, acceptances or rotations.
 */
export const FALLBACK_REFRESH_MS = 20_000;

export function shouldRefreshOnResume(hiddenAt: number | null, now: number): boolean {
  return hiddenAt !== null && now - hiddenAt >= RESUME_REFRESH_AFTER_MS;
}

export function shouldDelayRealtimeUnavailable(status: string): boolean {
  return status === "CHANNEL_ERROR" || status === "TIMED_OUT";
}

/** Fired by the /notificacoes switch so the open shell follows it without a reload. */
export const LEAD_TOAST_PREFERENCE_EVENT = "ancora:lead-toast-preference";
/** Fired with { active } when a lead offer notice appears or leaves (journey celebrations wait for it). */
export const LEAD_OFFER_STATE_EVENT = "ancora:lead-offer-state";

export function RealtimeSyncProvider({ children, tenantId, userId, role, syncTopic, leadToastEnabled: initialLeadToastEnabled = true, leadNoticeStyle = "toast" }: RealtimeSyncProviderProps) {
  const router = useRouter();
  const localBroadcastRef = useRef<BroadcastChannel | null>(null);
  const refreshTimerRef = useRef<number | null>(null);
  const realtimeFailureTimerRef = useRef<number | null>(null);
  const refreshPendingRef = useRef(false);
  const firstEventAtRef = useRef(0);
  const lastInteractionAtRef = useRef(0);
  const pendingEventsRef = useRef(0);
  const shellStartedAtRef = useRef<number | null>(null);
  const hiddenAtRef = useRef<number | null>(null);
  const hasSubscribedRef = useRef(false);
  const [isRealtimeLive, setIsRealtimeLive] = useState(false);
  const [isOnline, setIsOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [incomingLeads, setIncomingLeads] = useState(createIncomingLeadQueueState);
  const [leadToastEnabled, setLeadToastEnabled] = useState(initialLeadToastEnabled);
  const leadToastEnabledRef = useRef(initialLeadToastEnabled);
  leadToastEnabledRef.current = leadToastEnabled;
  useEffect(() => setLeadToastEnabled(initialLeadToastEnabled), [initialLeadToastEnabled]);
  useEffect(() => {
    const onPreference = (event: Event) => {
      const enabled = (event as CustomEvent<{ enabled: boolean }>).detail?.enabled !== false;
      setLeadToastEnabled(enabled);
      if (!enabled) setIncomingLeads(createIncomingLeadQueueState());
    };
    window.addEventListener(LEAD_TOAST_PREFERENCE_EVENT, onPreference);
    return () => window.removeEventListener(LEAD_TOAST_PREFERENCE_EVENT, onPreference);
  }, []);

  // Os outros avisos na tela (feedback pendente, chat interno) leem esta marca (notification-alert-prefs.ts).
  useEffect(() => {
    document.documentElement.dataset.notifyToast = leadToastEnabled ? "on" : "off";
  }, [leadToastEnabled]);

  const isEligibleForLeadNotifications = role === "director" || role === "manager" || role === "broker";

  useEffect(() => {
    document.documentElement.dataset.realtimeLive = isRealtimeLive ? "1" : "0";
    return () => {
      delete document.documentElement.dataset.realtimeLive;
    };
  }, [isRealtimeLive]);

  /**
   * Coalesced server refresh: events arriving within REFRESH_COALESCE_MS are
   * consolidated into a single router.refresh(). This prevents a burst of 5
   * realtime events from triggering 5 separate server re-renders.
   */
  const scheduleServerRefresh = useCallback(() => {
    if (document.visibilityState !== "visible") {
      refreshPendingRef.current = true;
      return;
    }
    refreshPendingRef.current = false;
    pendingEventsRef.current += 1;

    // Trailing window (24/10): every new event pushes the refresh to REFRESH_COALESCE_MS
    // after it, never past REFRESH_MAX_WAIT_MS from the first one.
    const now = Date.now();
    if (refreshTimerRef.current === null) firstEventAtRef.current = now;
    else window.clearTimeout(refreshTimerRef.current);

    const fire = () => {
      // Someone is clicking or typing: a refresh now would compete with their navigation.
      const sinceInteraction = Date.now() - lastInteractionAtRef.current;
      if (sinceInteraction < INTERACTION_QUIET_MS) {
        refreshTimerRef.current = window.setTimeout(fire, INTERACTION_QUIET_MS - sinceInteraction);
        return;
      }
      refreshTimerRef.current = null;
      pendingEventsRef.current = 0;
      // Deploy no meio (02/12): com outro build no ar o refresh recarregaria a página inteira; só atualiza na mesma versão.
      void refreshIfSameVersion(() => startTransition(() => router.refresh()));
    };
    refreshTimerRef.current = window.setTimeout(fire, refreshDelay(firstEventAtRef.current, now));
  }, [router]);

  useEffect(() => {
    const markInteraction = () => { lastInteractionAtRef.current = Date.now(); };
    window.addEventListener("pointerdown", markInteraction, { capture: true, passive: true });
    window.addEventListener("keydown", markInteraction, { capture: true, passive: true });
    return () => {
      window.removeEventListener("pointerdown", markInteraction, { capture: true });
      window.removeEventListener("keydown", markInteraction, { capture: true });
    };
  }, []);

  /**
   * Client-only state sync: updates the local revision, dispatches browser
   * events, and schedules a coalesced server refresh.
   */
  const summaryRefreshAtRef = useRef(0);
  const summaryTimerRef = useRef<number | null>(null);
  /** Conversation signals on summary pages: one refresh per minute, the last one never lost. */
  const scheduleSummaryRefresh = useCallback(() => {
    if (summaryTimerRef.current !== null) return;
    const wait = conversationSummaryDelay(summaryRefreshAtRef.current, Date.now());
    summaryTimerRef.current = window.setTimeout(() => {
      summaryTimerRef.current = null;
      // Left the summary page meanwhile (e.g. to /leads/distribuicao): that page did not ask for it.
      if (!isConversationSummaryRefresh(SUMMARY_SIGNAL, window.location.pathname)) return;
      summaryRefreshAtRef.current = Date.now();
      scheduleServerRefresh();
    }, wait);
  }, [scheduleServerRefresh]);
  useEffect(() => () => {
    if (summaryTimerRef.current !== null) window.clearTimeout(summaryTimerRef.current);
  }, []);

  const syncClientState = useCallback((detail: RealtimeSyncBrowserDetail, broadcast = true) => {
    setLastSyncedAt(Date.now());
    try {
      window.sessionStorage.setItem(LEADS_REVISION_KEY, String(Date.now()));
    } catch {
      // Browser storage unavailable — the coalesced refresh is still sufficient.
    }
    dispatchRealtimeSyncEvent(detail);
    const pathname = window.location.pathname;
    if (shouldScheduleShellRefresh(detail, pathname)) {
      if (isConversationSummaryRefresh(detail, pathname)) scheduleSummaryRefresh();
      else scheduleServerRefresh();
    }
    if (broadcast) localBroadcastRef.current?.postMessage({ type: "local-first.invalidate", detail });
  }, [scheduleServerRefresh, scheduleSummaryRefresh]);

  const reconcileRecentNotifications = useCallback(async (notificationId?: string) => {
    // Pop-up off: the notification stays unread in the bell, nothing is queued.
    if (!isEligibleForLeadNotifications || !leadToastEnabledRef.current) return;
    try {
      const response = await fetch("/api/internal/unread-count?mode=recent", { cache: "no-store" });
      if (!response.ok) return;
      const payload = await response.json() as { notifications?: RecentNotification[] };
      const graceWindowStart = (shellStartedAtRef.current ?? Date.now()) - 30_000;

      for (const notification of payload.notifications ?? []) {
        const createdAt = notification.createdAt ? Date.parse(notification.createdAt) : NaN;
        if (!notification.id || !notification.leadId || notification.readAt || !Number.isFinite(createdAt)) continue;
        if (notificationId ? notification.id !== notificationId : createdAt < graceWindowStart) continue;
        if (!isAssignedLeadNotification({
          tenant_id: tenantId,
          recipient_user_id: userId,
          type: notification.type,
          lead_id: notification.leadId,
        }, tenantId, userId)) continue;
        const resolvedNotificationId = notification.id;
        const resolvedLeadId = notification.leadId;
        setIncomingLeads((state) => enqueueIncomingLead(state, {
          notificationId: resolvedNotificationId!,
          leadId: resolvedLeadId!,
          title: notification.title ?? "Novo lead recebido",
          message: notification.message ?? "Uma nova oportunidade entrou no sistema.",
          createdAt: notification.createdAt ?? new Date().toISOString(),
        }));
      }
    } catch {
      // The next authenticated reconciliation retries without exposing data to Realtime.
    }
  }, [isEligibleForLeadNotifications, tenantId, userId]);

  const handleRemoteSignal = useCallback((detail: RealtimeSyncBrowserDetail) => {
    syncClientState(detail);
    if (detail.kind === "notification.created") {
      void reconcileRecentNotifications(detail.notificationId);
    }
  }, [reconcileRecentNotifications, syncClientState]);

  useEffect(() => {
    shellStartedAtRef.current = Date.now();
    const resumePendingRefresh = () => {
      if (refreshPendingRef.current) scheduleServerRefresh();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        hiddenAtRef.current = Date.now();
        return;
      }
      const staleAfterHidden = shouldRefreshOnResume(hiddenAtRef.current, Date.now());
      hiddenAtRef.current = null;
      if (staleAfterHidden) scheduleServerRefresh();
      else resumePendingRefresh();
    };
    const onFocusOut = () => window.setTimeout(resumePendingRefresh, 0);
    window.addEventListener("focus", resumePendingRefresh);
    window.addEventListener("focusout", onFocusOut);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("focus", resumePendingRefresh);
      window.removeEventListener("focusout", onFocusOut);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (refreshTimerRef.current !== null) window.clearTimeout(refreshTimerRef.current);
    };
  }, [scheduleServerRefresh]);

  useEffect(() => {
    const onOnline = () => {
      logSupabaseRealtimeDiagnostic({ event: "network_status", status: "ONLINE" });
      setIsOnline(true);
      // Anything that changed while offline was never signalled to this tab.
      scheduleServerRefresh();
    };
    const onOffline = () => {
      logSupabaseRealtimeDiagnostic({ event: "network_status", status: "OFFLINE" });
      setIsOnline(false);
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [scheduleServerRefresh]);

  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel(`ancorahub:local-first:${tenantId}:${userId}`);
    localBroadcastRef.current = channel;
    channel.onmessage = (event: MessageEvent<{ type?: string; detail?: RealtimeSyncBrowserDetail }>) => {
      if (event.data?.type === "local-first.invalidate" && event.data.detail) {
        syncClientState(event.data.detail, false);
      }
    };
    return () => {
      if (localBroadcastRef.current === channel) localBroadcastRef.current = null;
      channel.close();
    };
  }, [syncClientState, tenantId, userId]);

  useEffect(() => {
    if (!syncTopic) return;
    if (typeof EventSource === "undefined") return;
    const clearRealtimeFailureTimer = () => {
      if (realtimeFailureTimerRef.current === null) return;
      window.clearTimeout(realtimeFailureTimerRef.current);
      realtimeFailureTimerRef.current = null;
    };
    const scheduleRealtimeUnavailable = () => {
      if (realtimeFailureTimerRef.current !== null) return;
      realtimeFailureTimerRef.current = window.setTimeout(() => {
        realtimeFailureTimerRef.current = null;
        setIsOnline(false);
      }, REALTIME_FAILURE_GRACE_MS);
    };
    // 25/11: canal próprio (SSE em /api/realtime/stream, pg_notify no servidor), sem o Supabase
    // Realtime. O servidor escolhe o tópico pela sessão; o EventSource reconecta sozinho.
    const source = new EventSource("/api/realtime/stream");
    source.addEventListener("ready", () => {
      logSupabaseRealtimeDiagnostic({ event: "subscription_status", status: "SUBSCRIBED", errorPresent: false });
      clearRealtimeFailureTimer();
      setIsOnline(true);
      setIsRealtimeLive(true);
      setLastSyncedAt(Date.now());
      // Reconectar significa que avisos podem ter se perdido enquanto o canal estava fora.
      if (hasSubscribedRef.current) scheduleServerRefresh();
      hasSubscribedRef.current = true;
    });
    source.addEventListener("refresh", (event) => {
      clearRealtimeFailureTimer();
      let signal: Partial<RealtimeSyncBrowserDetail>;
      try {
        signal = JSON.parse((event as MessageEvent<string>).data) as Partial<RealtimeSyncBrowserDetail>;
      } catch {
        return;
      }
      if (signal.kind === "domain.invalidated") {
        setIsOnline(true);
        handleRemoteSignal({ kind: "domain.invalidated", domain: signal.domain });
        return;
      }
      if (!signal.notificationId || (signal.kind !== "notification.created" && signal.kind !== "notification.read")) return;
      setIsOnline(true);
      handleRemoteSignal({ kind: signal.kind, notificationId: signal.notificationId });
    });
    source.onerror = () => {
      logSupabaseRealtimeDiagnostic({ event: "subscription_status", status: "CHANNEL_ERROR", errorPresent: true });
      setIsRealtimeLive(false);
      scheduleRealtimeUnavailable();
      // 401/204 fecham de vez (CLOSED): fica na conferência periódica, sem insistir.
    };
    logSupabaseRealtimeDiagnostic({ event: "subscribe_requested" });
    return () => {
      clearRealtimeFailureTimer();
      setIsRealtimeLive(false);
      source.close();
    };
  }, [handleRemoteSignal, scheduleServerRefresh, syncTopic]);

  useEffect(() => {
    if (isRealtimeLive) return;
    const interval = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      scheduleServerRefresh();
    }, FALLBACK_REFRESH_MS);
    return () => window.clearInterval(interval);
  }, [isRealtimeLive, scheduleServerRefresh]);

  useEffect(() => {
    if (!isEligibleForLeadNotifications) return;
    const initialReconciliation = window.setTimeout(() => void reconcileRecentNotifications(), 0);
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") void reconcileRecentNotifications();
    }, RECONCILIATION_MS);
    return () => {
      window.clearTimeout(initialReconciliation);
      window.clearInterval(interval);
    };
  }, [isEligibleForLeadNotifications, reconcileRecentNotifications]);

  const resolveIncoming = useCallback((item: IncomingLead) => {
    setIncomingLeads((state) => resolveIncomingLead(state, item.notificationId));
    void fetch("/api/internal/mark-read", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notificationId: item.notificationId }),
    }).catch(() => undefined);
  }, []);

  const currentIncoming = incomingLeads.queue[0] ?? null;

  // The dynamic notice plays the same sound as the toast, once per lead.
  const soundedRef = useRef<string | null>(null);
  useEffect(() => {
    if (leadNoticeStyle !== "dynamic" || !currentIncoming || soundedRef.current === currentIncoming.notificationId) return;
    soundedRef.current = currentIncoming.notificationId;
    if (notifySoundEnabled()) fireFeedback("notify"); // som e vibração de lead novo, conforme as preferências (FEEDBACK.md)
  }, [currentIncoming, leadNoticeStyle]);

  // Journey celebrations wait while an offer is on screen (an offer always wins).
  const offerActive = Boolean(currentIncoming);
  useEffect(() => {
    document.documentElement.dataset.leadOffer = offerActive ? "1" : "0";
    window.dispatchEvent(new CustomEvent(LEAD_OFFER_STATE_EVENT, { detail: { active: offerActive } }));
  }, [offerActive]);

  const noticeItem: DynamicNoticeItem | null = currentIncoming
    ? { id: currentIncoming.notificationId, app: "Leads", title: leadNoticeTitle(currentIncoming.notificationId, currentIncoming.title), message: currentIncoming.message, actionLabel: "Atender", shape: "mochi", hue: 212, pillLabel: "Lead novo" }
    : null;
  const incomingQueue = incomingLeads.queue;
  const findIncoming = useCallback((notice: DynamicNoticeItem) => incomingQueue.find((item) => item.notificationId === notice.id) ?? null, [incomingQueue]);
  const openNotice = useCallback((notice: DynamicNoticeItem) => {
    const incoming = findIncoming(notice);
    if (!incoming) return;
    resolveIncoming(incoming);
    router.push(`/leads/${incoming.leadId}`);
  }, [findIncoming, resolveIncoming, router]);
  // Only an explicit swipe resolves the lead; the card closing on its own does not.
  const dismissNotice = useCallback((notice: DynamicNoticeItem) => {
    const incoming = findIncoming(notice);
    if (incoming) resolveIncoming(incoming);
  }, [findIncoming, resolveIncoming]);

  return (
    <>
      {isEligibleForLeadNotifications && leadToastEnabled && leadNoticeStyle === "dynamic" ? (
        <DynamicNotice
          item={noticeItem}
          queuedCount={Math.max(0, incomingLeads.queue.length - 1)}
          onOpen={openNotice}
          onDismiss={dismissNotice}
        />
      ) : null}
      {isEligibleForLeadNotifications && leadToastEnabled && leadNoticeStyle === "toast" ? (
        <IncomingLeadCard
          item={incomingLeads.queue[0] ?? null}
          queuedCount={Math.max(0, incomingLeads.queue.length - 1)}
          onResolve={resolveIncoming}
        />
      ) : null}
      {!isOnline ? <div role="status" className="fixed inset-x-0 bottom-3 z-[70] mx-auto w-fit rounded-full border border-warning/30 bg-card px-3 py-1.5 text-xs text-warning shadow-lg">Conexão de atualização indisponível · os dados serão reconciliados ao retornar</div> : null}
      <div data-local-first-sync={lastSyncedAt ? new Date(lastSyncedAt).toISOString() : undefined}>{children}</div>
    </>
  );
}
