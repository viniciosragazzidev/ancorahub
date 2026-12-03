"use client";

import { useEffect, useState, useTransition } from "react";

import { Switch } from "@/components/arc/switch/switch";
import { LEAD_TOAST_PREFERENCE_EVENT } from "@/components/providers/realtime-sync-provider";
import {
  NOTIFY_SOUND_EVENT,
  notifySoundEnabled,
  notifyToastEnabled,
  setNotifySoundEnabled,
} from "@/components/providers/notification-alert-prefs";
import { setLeadToastEnabledAction } from "@/app/(dashboard)/notificacoes/actions";

/**
 * Dois botões separados no topo do sino (03/12, supervisor, gestor e diretor): o som das notificações e o aviso na
 * tela. Desligados, as notificações continuam chegando no sino.
 */
export function NotificationAlertToggles() {
  const [sound, setSound] = useState(true);
  const [onScreen, setOnScreen] = useState(true);
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    setSound(notifySoundEnabled());
    setOnScreen(notifyToastEnabled());
    const onSound = (event: Event) => setSound((event as CustomEvent<{ enabled: boolean }>).detail?.enabled !== false);
    const onToast = (event: Event) => setOnScreen((event as CustomEvent<{ enabled: boolean }>).detail?.enabled !== false);
    window.addEventListener(NOTIFY_SOUND_EVENT, onSound);
    window.addEventListener(LEAD_TOAST_PREFERENCE_EVENT, onToast);
    return () => {
      window.removeEventListener(NOTIFY_SOUND_EVENT, onSound);
      window.removeEventListener(LEAD_TOAST_PREFERENCE_EVENT, onToast);
    };
  }, []);

  function changeOnScreen(next: boolean) {
    setFailed(false);
    window.dispatchEvent(new CustomEvent(LEAD_TOAST_PREFERENCE_EVENT, { detail: { enabled: next } }));
    startTransition(async () => {
      try {
        await setLeadToastEnabledAction(next);
      } catch {
        // Só vale depois de o servidor salvar: volta como estava e diz o que aconteceu.
        window.dispatchEvent(new CustomEvent(LEAD_TOAST_PREFERENCE_EVENT, { detail: { enabled: !next } }));
        setFailed(true);
      }
    });
  }

  return (
    <div className="flex flex-col gap-1 px-4 py-2" aria-label="Som e aviso das notificações" role="group">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <span className="text-sm text-foreground">Som das notificações</span>
        <Switch checked={sound} onCheckedChange={setNotifySoundEnabled} aria-label="Som das notificações" />
      </div>
      <div className="flex min-h-11 items-center justify-between gap-3">
        <span className="text-sm text-foreground">Avisos na tela</span>
        <Switch checked={onScreen} onCheckedChange={changeOnScreen} disabled={pending} aria-label="Avisos na tela" />
      </div>
      {failed ? (
        <p className="text-xs text-destructive" role="alert">
          Não consegui salvar os avisos na tela. Continua como estava.{" "}
          <button type="button" className="underline underline-offset-2" onClick={() => changeOnScreen(!onScreen)}>
            Tentar de novo
          </button>
        </p>
      ) : null}
    </div>
  );
}
