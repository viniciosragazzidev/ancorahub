"use client";

import { startTransition, useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "@/components/ui/sonner";
import { REALTIME_SYNC_BROWSER_EVENT, type RealtimeSyncBrowserDetail } from "@/components/providers/realtime-events";
import { notifyToastEnabled } from "@/components/providers/notification-alert-prefs";

export function InternalChatToastHandler({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    if (!enabled) return;
    const onRealtime = (event: Event) => {
      const detail = (event as CustomEvent<RealtimeSyncBrowserDetail>).detail;
      if (detail?.kind !== "domain.invalidated" || detail.domain !== "internal_chat") return;
      if (pathname === "/chat-interno" || pathname.startsWith("/chat-interno/")) return;
      if (!notifyToastEnabled()) return;
      toast.message("Nova mensagem no chat interno", {
        description: "Sua equipe enviou uma mensagem.",
        duration: 6000,
        action: {
          label: "Abrir chat",
          onClick: () => startTransition(() => router.push("/chat-interno")),
        },
      });
    };
    window.addEventListener(REALTIME_SYNC_BROWSER_EVENT, onRealtime);
    return () => window.removeEventListener(REALTIME_SYNC_BROWSER_EVENT, onRealtime);
  }, [enabled, pathname, router]);
  return null;
}
