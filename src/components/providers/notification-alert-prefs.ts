"use client";

/**
 * Som e aviso na tela das notificações (03/12, pedido do diretor), cada um com seu botão.
 *
 * - Aviso na tela: a preferência da conta (`tenant_memberships.lead_toast_enabled`). O RealtimeSyncProvider a espelha
 *   em `data-notify-toast` no <html>, para os outros avisos (feedback pendente, chat interno) lerem sem buscar de novo.
 * - Som: preferência deste aparelho (localStorage), como os interruptores de som do FEEDBACK.md. Sem armazenamento
 *   (aba anônima), vale só nesta visita.
 */
export const NOTIFY_SOUND_KEY = "ancora:notify-sound";
export const NOTIFY_SOUND_EVENT = "ancora:notify-sound";

let memorySound = true;

export function notifySoundEnabled() {
  if (typeof window === "undefined") return false;
  try {
    const saved = window.localStorage.getItem(NOTIFY_SOUND_KEY);
    if (saved === "off") return false;
    if (saved === "on") return true;
  } catch {
    // Storage bloqueado: fica o valor desta visita.
  }
  return memorySound;
}

export function setNotifySoundEnabled(enabled: boolean) {
  memorySound = enabled;
  try { window.localStorage.setItem(NOTIFY_SOUND_KEY, enabled ? "on" : "off"); } catch { /* fica só nesta visita */ }
  window.dispatchEvent(new CustomEvent(NOTIFY_SOUND_EVENT, { detail: { enabled } }));
}

export function notifyToastEnabled() {
  return typeof document === "undefined" || document.documentElement.dataset.notifyToast !== "off";
}
