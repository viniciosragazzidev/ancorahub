"use client";

import { announceAchievement } from "@/components/lite/celebration/achievement-host";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { WhatsappLogo } from "@/components/huge-icons";
import { toast } from "@/components/ui/sonner";
import { isOutdatedDeploymentError, reloadForNewDeployment } from "@/shared/http/outdated-deployment";
import { Button } from "@/components/ui/button";
import { DsSegmentedControl } from "@/components/ui/ds-segmented-control";
import { DsStatusBadge, type DsStatusBadgeStatus } from "@/components/ui/ds-status-badge";
import { Dialog, DialogDescription, DialogPopup, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { wahaActionCodeFromMessage, wahaActionErrorMessage } from "@/lib/waha-error-codes";
import {
  derivePairingPhase,
  FIRST_QR_LIFETIME_SECONDS,
  PAIRING_STALL_SECONDS,
  ROTATED_QR_LIFETIME_SECONDS,
  type PairingPhase,
} from "@/features/waha-cadence/pairing-phase";
import {
  forceDisconnectWhatsAppSession,
  getWhatsAppConnection,
  getWhatsAppPairingPhone,
  pollWhatsAppConnection,
  requestWhatsAppPairingCode,
  resetWhatsAppSessionAction,
  startWhatsAppConnection,
  toggleWhatsAppChatAction,
} from "@/app/(dashboard)/settings/whatsapp-actions";
import { PAIRING_BADGE_LABELS, PAIRING_TOASTS, type PairingMethod } from "@/features/waha-cadence/pairing-copy";
import { FadeSwap, PairingCodePanel, PairingGuide, PairingQrPanel, PairingStepper } from "./whatsapp-pairing-panel";
import { ConnectFlow } from "@/components/chat/connect-flow/connect-flow";
import { PresenceGuide, type PresenceGuideDuty, type PresenceGuidePresence } from "@/components/chat/presence-guide/presence-guide";
import { openWhatsAppApp } from "./open-whatsapp-app";

type Connection = Awaited<ReturnType<typeof getWhatsAppConnection>>;
type PollSnapshot = Extract<Awaited<ReturnType<typeof pollWhatsAppConnection>>, { success: true }>;

const PHASE_BADGE_STATUS: Record<PairingPhase, DsStatusBadgeStatus> = {
  idle: "secondary",
  starting: "info",
  qr: "info",
  pairing: "info",
  ready: "success",
  error: "destructive",
};

/** Quanto tempo a tela de sucesso permanece antes de o dialog fechar sozinho. */
const SUCCESS_HOLD_MS = 1_600;
/** Um QR ausente por mais que isto além da validade estimada deixa de ser exibido. */
const QR_GRACE_SECONDS = 15;
/** Depois de fechado, o pareamento pendente continua sendo verificado por este tempo. */
const BACKGROUND_WATCH_MS = 10 * 60_000;
/** Intervalo de verificação com o dialog fechado (aberto: 1–1,5 s). */
const BACKGROUND_INTERVAL_MS = 3_000;
/** Reinícios automáticos de sessão sumida/expirada por tentativa de conexão. */
const MAX_AUTO_RESTARTS = 2;

/** Leitura de relógio para handlers de eventos (fora do render). */
const clock = () => Date.now();

/** Pedidos seguidos enquanto a sessão ainda sobe (cada um espera ~1,5 s). */
const MAX_CODE_ATTEMPTS = 15;
/** Com um código na tela há menos que isto, versão nova espera para recarregar (o corretor pode estar digitando). */
const CODE_RELOAD_HOLD_MS = 120_000;

/** A página perdeu a conexão no meio de uma chamada (app em segundo plano, rede caiu): não é erro do servidor. */
function isNetworkDrop(error: unknown) {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /fetch failed|failed to fetch|load failed|networkerror|network request failed|network error/i.test(message);
}
const PAIRING_METHOD_OPTIONS = [
  { value: "qr", label: "QR Code" },
  { value: "code", label: "Código" },
] as const;

/**
 * Celular ou tablet: o QR apareceria no mesmo aparelho que teria de lê-lo,
 * então o código de pareamento é o padrão (tela estreita ou toque como
 * ponteiro principal).
 */
function prefersPairingCode() {
  return window.matchMedia("(max-width: 767px), (pointer: coarse)").matches;
}

const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

function errorMessage(code?: string | null): string {
  return wahaActionErrorMessage(code);
}

export function WhatsAppConnectDialog({
  initial,
  returnTo,
  triggerLabel = "Conectar WhatsApp",
  connectedLabel = "WhatsApp conectado",
  open: controlledOpen,
  onConnectionChanged,
  onOpenChange,
  trigger,
  initialMethod,
  variant = "default",
  onReady,
  duty,
  presence,
  guideMode = "presence",
}: {
  /** Roteiro guiado só para conectar, sem a presença (botão do WhatsApp no topo, 10/11). Só com variant="presence". */
  guideMode?: "presence" | "connect";
  /** Roteiro guiado da presença (09/11): o plantão e onde a presença está. Só com variant="presence". */
  duty?: PresenceGuideDuty;
  presence?: PresenceGuidePresence;
  /** "presence": tela enxuta da confirmação de presença (vantagens, privacidade, código e animação). */
  variant?: "default" | "presence";
  /** Chamado quando o WhatsApp fica conectado (ex.: confirmar presença segue sozinha). */
  onReady?: () => void;
  /** Abre já neste modo (ex.: confirmar presença abre no código, 05/11). */
  initialMethod?: PairingMethod;
  /** A custom trigger (e.g. the round status button of the Lite); default is the labeled button. */
  trigger?: React.ReactElement;
  initial: Connection;
  returnTo?: string;
  triggerLabel?: string;
  connectedLabel?: string;
  /** Allows another CTA to open this dialog without an additional visible trigger. */
  open?: boolean;
  onConnectionChanged?: (connection?: Connection) => void;
  /** Permite ao pai manter o dialog montado enquanto ele estiver aberto. */
  onOpenChange?: (open: boolean) => void;
}) {
  const router = useRouter();
  const [connection, setConnection] = useState(initial);
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen ?? internalOpen;
  const [pending, startTransition] = useTransition();

  function updateOpen(nextOpen: boolean) {
    if (controlledOpen === undefined) setInternalOpen(nextOpen);
    onOpenChange?.(nextOpen);
  }

  // ── Estado do pareamento ────────────────────────────────────────────
  const [providerStatus, setProviderStatus] = useState<string | null>(null);
  const [sawQr, setSawQr] = useState(false);
  const [qrKey, setQrKey] = useState(0);
  const [qrShownAt, setQrShownAt] = useState<number | null>(null);
  const [qrLifetime, setQrLifetime] = useState(FIRST_QR_LIFETIME_SECONDS);
  const [pairingSince, setPairingSince] = useState<number | null>(null);
  const [phoneSuffix, setPhoneSuffix] = useState<string | null>(null);
  const [connectivity, setConnectivity] = useState<"unreachable" | "unauthorized" | null>(null);
  const [renewing, setRenewing] = useState(false);
  // Pareamento pendente com o dialog fechado: a verificação continua em segundo plano.
  const [watching, setWatching] = useState(false);
  // ── Código de pareamento (alternativa ao QR; padrão no celular) ──────
  const [method, setMethod] = useState<PairingMethod>(initialMethod ?? "qr");
  const [pairingPhone, setPairingPhone] = useState("");
  const [pairingCode, setPairingCode] = useState<string | null>(null);
  const [generatingCode, setGeneratingCode] = useState(false);
  const [codeExpired, setCodeExpired] = useState(false);
  const [codeCooldownUntil, setCodeCooldownUntil] = useState(0);
  // Roteiro de presença: o número do cadastro já foi consultado; e o motivo de não ter saído código (na tela, sem toast).
  const [phoneChecked, setPhoneChecked] = useState(false);
  const [codeIssue, setCodeIssue] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  // Refs espelham o que o loop de polling (fechado em um efeito) precisa ler
  // sem recriar o timer a cada render.
  const qrRef = useRef<string | null>(null);
  const sawQrRef = useRef(false);
  const firstQrRef = useRef(true);
  const connectingRef = useRef(false);
  const acting = useRef(false);
  const polling = useRef(false);
  const outdatedNoticeShown = useRef(false);
  const pollingFailures = useRef(0);
  const autoRestarts = useRef(0);
  const lastStartAt = useRef(0);
  const watchDeadline = useRef(0);
  const successTimer = useRef<number | null>(null);
  const wake = useRef<(() => void) | null>(null);
  const intervalMs = useRef(1_000);
  const openRef = useRef(false);
  const methodChosen = useRef(Boolean(initialMethod));
  const phoneLoaded = useRef(false);
  const pairingCodeRef = useRef<string | null>(null);
  const generatingRef = useRef(false);
  /** Início/recriação da sessão em andamento: o pedido de código espera por ele em vez de correr junto (16/11/2026). */
  const startInFlight = useRef<Promise<void> | null>(null);
  const codeShownAt = useRef(0);
  // Quando o código atual chegou: a tela conta os 2 min 40 s que ele vale (17/11).
  const [codeIssuedAt, setCodeIssuedAt] = useState<number | null>(null);
  const reloadTimer = useRef<number | null>(null);
  useEffect(() => () => { if (reloadTimer.current) window.clearInterval(reloadTimer.current); }, []);

  const ready = connection.status === "ready";
  const secondsLeft = qrShownAt ? Math.min(qrLifetime, Math.ceil(qrLifetime - (now - qrShownAt) / 1_000)) : qrLifetime;
  // Um QR só é considerado exibível enquanto não passou muito da validade
  // estimada; depois disso a interface volta a "gerando" em vez de mostrar um
  // código morto.
  const hasQr = Boolean(connection.qrCode) && secondsLeft > -QR_GRACE_SECONDS;
  // No código, "pronto para ler" é a sessão aguardando autenticação (o QR em
  // si nunca aparece) ou um código já na tela.
  const awaitingAuth = method === "code" ? providerStatus === "SCAN_QR_CODE" || Boolean(pairingCode) : hasQr;
  const phase: PairingPhase = ready
    ? "ready"
    // No código, o QR que o servidor manda nunca aparece na tela: só um código já
    // gerado conta como "o celular pode estar finalizando". Senão a tela pulava
    // direto para "Finalizando vínculo" sem o corretor informar o número.
    : derivePairingPhase({ status: connection.status, providerStatus, hasQr: awaitingAuth, sawQr: method === "code" ? Boolean(pairingCode) : sawQr });
  const stalled = phase === "pairing" && pairingSince !== null && now - pairingSince > PAIRING_STALL_SECONDS * 1_000;
  const badge = {
    status: PHASE_BADGE_STATUS[phase],
    label: method === "code" && phase === "qr" ? PAIRING_BADGE_LABELS.code : PAIRING_BADGE_LABELS[phase],
  };
  const codeCooldownSeconds = Math.max(0, Math.ceil((codeCooldownUntil - now) / 1_000));

  // Fase visível → ticker de 250 ms só enquanto há contagem/estagnação a exibir.
  const ticking = phase === "qr" || phase === "pairing" || codeCooldownUntil > now;
  useEffect(() => {
    if (!open || !ticking) return;
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [open, ticking]);

  // O servidor é a autoridade inicial, mas nunca sobrescreve o estado vivo
  // enquanto o dialog está aberto (o polling do badge lê o banco, que pode
  // estar um ciclo atrás do que este dialog acabou de observar).
  useEffect(() => {
    if (open) return;
    setConnection((current) =>
      current.sessionId === initial.sessionId && current.status === initial.status ? current : initial,
    );
  }, [initial, open]);

  useEffect(() => () => {
    if (successTimer.current) window.clearTimeout(successTimer.current);
  }, []);

  // Aberto por outro CTA já no modo escolhido (confirmar presença): roda a mesma abertura do clique.
  const controlledOpened = useRef(false);
  useEffect(() => {
    if (!initialMethod && variant !== "presence") return;
    if (controlledOpen && !controlledOpened.current) {
      controlledOpened.current = true;
      handleOpenChange(true);
    }
    if (!controlledOpen) controlledOpened.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só quando o pai abre ou fecha
  }, [controlledOpen, initialMethod]);

  // ── Helpers ─────────────────────────────────────────────────────────

  function recoverFromOutdatedAction(error: unknown): boolean {
    const outdated = isOutdatedDeploymentError(error);
    // Queda de rede NÃO é versão nova (16/11/2026): ao copiar o código e ir para o WhatsApp, o celular corta a
    // conexão da página em segundo plano e a verificação falha com "Failed to fetch". Recarregar ali zerava a tela
    // e gerava outro código, invalidando o que o corretor tinha acabado de colar. A verificação tenta de novo sozinha.
    if (!outdated) return isNetworkDrop(error);
    // Um aviso só, mesmo com o polling e o código falhando juntos.
    if (outdatedNoticeShown.current) return true;
    outdatedNoticeShown.current = true;
    reloadWhenSafe();
    return true;
  }

  /**
   * Versão nova de verdade: recarrega só com a tela visível e sem um código recém-mostrado (o corretor pode estar
   * digitando ele no WhatsApp). O pareamento acontece no servidor, então esperar não perde nada.
   */
  function reloadWhenSafe() {
    const tryReload = () => {
      if (document.visibilityState !== "visible") return false;
      if (pairingCodeRef.current && clock() - codeShownAt.current < CODE_RELOAD_HOLD_MS) return false;
      if (reloadForNewDeployment()) toast.info("O CorreTop foi atualizado. Carregando a versão atual da página...");
      else toast.error("O CorreTop foi atualizado. Feche o app e abra de novo para continuar.", { duration: 12_000 });
      return true;
    };
    if (tryReload()) return;
    if (reloadTimer.current) window.clearInterval(reloadTimer.current);
    reloadTimer.current = window.setInterval(() => {
      if (!tryReload()) return;
      if (reloadTimer.current) window.clearInterval(reloadTimer.current);
      reloadTimer.current = null;
    }, 3_000);
  }

  function showUnexpectedActionError(error: unknown) {
    if (recoverFromOutdatedAction(error)) return;
    const msg = error instanceof Error ? error.message : String(error);
    toast.error(msg || "Não foi possível conectar ao WhatsApp. Tente novamente.", { duration: 8_000 });
  }

  function noteSuccess() {
    pollingFailures.current = 0;
    setConnectivity(null);
  }

  function noteFailure(code?: string | null) {
    pollingFailures.current += 1;
    // Falhas isoladas são ruído (rede, rotação de sessão). Só uma sequência
    // vira aviso inline — sem um toast a cada ciclo.
    if (pollingFailures.current >= 3) setConnectivity(code === "WAHA_UNAUTHORIZED" ? "unauthorized" : "unreachable");
  }

  function resetAttempt() {
    qrRef.current = null;
    sawQrRef.current = false;
    firstQrRef.current = true;
    setSawQr(false);
    setQrShownAt(null);
    setQrLifetime(FIRST_QR_LIFETIME_SECONDS);
    setPairingSince(null);
    setProviderStatus(null);
    setRenewing(false);
  }

  function showQr(qr: string) {
    if (qrRef.current === qr) return;
    qrRef.current = qr;
    sawQrRef.current = true;
    setSawQr(true);
    setQrKey((key) => key + 1);
    setQrShownAt(Date.now());
    setQrLifetime(firstQrRef.current ? FIRST_QR_LIFETIME_SECONDS : ROTATED_QR_LIFETIME_SECONDS);
    firstQrRef.current = false;
    setPairingSince(null);
    setRenewing(false);
    setConnection((current) => ({ ...current, status: "initializing", qrCode: qr }));
  }

  function markReady(phone?: string | null) {
    const celebrate = connectingRef.current && open;
    const completedInBackground = connectingRef.current && !open;
    connectingRef.current = false;
    setWatching(false);
    qrRef.current = null;
    if (phone) setPhoneSuffix(phone.slice(-4));
    setRenewing(false);
    setConnection((current) => ({
      ...current,
      status: "ready",
      qrCode: null,
      chatInternoAtivo: true,
      connectedAt: current.connectedAt ?? new Date(),
    }));
    router.refresh();

    if (!celebrate) {
      if (completedInBackground) toast.success(PAIRING_TOASTS.connectedBackground);
      onConnectionChanged?.();
      onReady?.();
      return;
    }
    // WhatsApp conectado (15/11/2026): a tela de conquista do capitão comemora quando o dialog fecha; sem anfitrião, o toast.
    const celebrated = announceAchievement({ kind: "whatsapp", key: `whatsapp:${Date.now()}`, phoneSuffix: phone ? phone.slice(-4) : null });
    if (variant !== "presence" && !celebrated) toast.success(PAIRING_TOASTS.connected);
    // Mantém a tela de sucesso visível antes de fechar. O pai só é avisado
    // depois: ele pode trocar de árvore ao ver "conectado" e desmontar este
    // dialog no meio da animação.
    successTimer.current = window.setTimeout(() => {
      // No roteiro de presença a tela continua aberta: depois de "conectado" vem confirmar a presença.
      if (variant !== "presence") updateOpen(false);
      onConnectionChanged?.();
      onReady?.();
      if (returnTo) router.replace(returnTo);
    }, SUCCESS_HOLD_MS);
  }

  function applySnapshot(result: PollSnapshot) {
    setProviderStatus(result.providerStatus);
    if (result.phone) setPhoneSuffix(result.phone.slice(-4));

    if (result.status === "ready") {
      markReady(result.phone);
      return;
    }

    if (result.status === "error") {
      setConnection((current) => ({ ...current, status: "error", qrCode: null }));
      qrRef.current = null;
      // QR exibido e a sessão caiu em FAILED = expirou sem leitura. Renovar
      // sozinho evita que o corretor precise perceber e clicar.
      if (connectingRef.current && autoRestarts.current < MAX_AUTO_RESTARTS) {
        autoRestarts.current += 1;
        runStart({ forceNew: true, auto: true });
      } else {
        connectingRef.current = false;
      }
      return;
    }

    if (result.status === "disconnected") {
      // Fora de uma tentativa de conexão, apenas reflete o estado real.
      if (!connectingRef.current) {
        setConnection((current) => ({ ...current, status: "disconnected", qrCode: null }));
        return;
      }
      // Sessão sumiu (WAHA reiniciado) ou parou durante o pareamento: o start
      // é idempotente e recria/retoma. A janela de 6 s evita reagir ao estado
      // transitório logo após o próprio start.
      if (clock() - lastStartAt.current <= 6_000) return;
      if (autoRestarts.current < MAX_AUTO_RESTARTS) {
        autoRestarts.current += 1;
        runStart({ forceNew: false, auto: true });
      } else {
        connectingRef.current = false;
        setConnection((current) => ({ ...current, status: "error", qrCode: null }));
      }
      return;
    }

    // initializing
    connectingRef.current = true;
    if (result.qrCode) {
      showQr(result.qrCode);
    } else if (result.providerStatus === "SCAN_QR_CODE") {
      // QR em rotação: mantém o anterior até vencer a tolerância; o novo chega
      // no próximo ciclo. Nunca reexibe um código antigo depois disso.
      setConnection((current) => ({ ...current, status: "initializing" }));
    } else {
      // STARTING: sem QR válido. Se já houve QR, é o celular pareando.
      qrRef.current = null;
      setConnection((current) => ({ ...current, status: "initializing", qrCode: null }));
      if (sawQrRef.current) setPairingSince((since) => since ?? Date.now());
    }
  }

  async function pollOnce() {
    if (polling.current || acting.current) return;
    polling.current = true;
    try {
      const result = await pollWhatsAppConnection();
      if (!result.success) {
        if (result.code !== "NO_SESSION") noteFailure(result.code);
        return;
      }
      noteSuccess();
      applySnapshot(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/WAHA_(?:UNREACHABLE|TIMEOUT|UNAVAILABLE)\b/i.test(message)) {
        noteFailure(wahaActionCodeFromMessage(message));
      } else if (isNetworkDrop(error)) {
        noteFailure("WAHA_UNREACHABLE");
      } else {
        showUnexpectedActionError(error);
      }
    } finally {
      polling.current = false;
    }
  }

  // O loop lê sempre a versão mais recente (closures frescas) sem reiniciar.
  const pollRef = useRef(pollOnce);
  useEffect(() => {
    pollRef.current = pollOnce;
    openRef.current = open;
    intervalMs.current = phase === "qr" ? 1_500 : 1_000;
  });

  // ── Loop de polling ─────────────────────────────────────────────────
  // Auto-agendado (não setInterval): uma consulta lenta nunca empilha outra, e
  // um evento de "acordar" (aba visível, fim de uma ação) dispara na hora.
  // Fechar o dialog no meio do pareamento não interrompe a verificação: ela
  // segue em segundo plano (mais espaçada) até conectar ou vencer a janela.
  const loopActive = Boolean(connection.sessionId) && !ready && (open || watching);
  useEffect(() => {
    if (!loopActive) return;
    let cancelled = false;
    void (async () => {
      while (!cancelled) {
        await pollRef.current();
        if (cancelled) break;
        if (!openRef.current && clock() > watchDeadline.current) {
          setWatching(false);
          break;
        }
        await new Promise<void>((resolve) => {
          const timer = window.setTimeout(resolve, openRef.current ? intervalMs.current : BACKGROUND_INTERVAL_MS);
          wake.current = () => { window.clearTimeout(timer); resolve(); };
        });
      }
    })();
    return () => {
      cancelled = true;
      wake.current?.();
      wake.current = null;
    };
  }, [loopActive]);

  useEffect(() => {
    if (!open && !watching) return;
    function onVisibilityChange() {
      if (document.visibilityState === "visible") wake.current?.();
    }
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, [open, watching]);

  // ── Ações ───────────────────────────────────────────────────────────

  function openWhatsAppExternal() {
    const isMobile = window.matchMedia("(max-width: 767px)").matches;
    if (isMobile) {
      // Keep the native-app handoff in the user's current mobile/PWA context. Só abre o app (09/11): o antigo
      // `whatsapp://send` caía dentro da conversa com o número da empresa.
      openWhatsAppApp();
      return;
    }
    window.open("https://web.whatsapp.com/", "_blank", "noopener,noreferrer");
  }

  /**
   * Inicia (ou retoma) a conexão.
   * - `forceNew: false` é idempotente: reutiliza a sessão viva, retoma uma
   *   parada e nunca desvincula um aparelho já conectado.
   * - `forceNew: true` recria a sessão para invalidar o QR atual; só é usado
   *   por ação explícita do corretor ou por expiração confirmada.
   */
  function runStart({ forceNew, auto = false }: { forceNew: boolean; auto?: boolean }) {
    if (!auto) autoRestarts.current = 0;
    resetAttempt();
    // Uma sessão nova invalida o código já mostrado: o corretor precisa de outro.
    if (pairingCodeRef.current) {
      if (auto) setCodeExpired(true);
      pairingCodeRef.current = null;
      setPairingCode(null);
    }
    // Renovação automática: recomeça o ciclo do zero (senão o "já houve QR"
    // faria a tela parecer pós-scan), mas sinaliza que é uma renovação.
    if (auto) setRenewing(true);
    connectingRef.current = true;
    lastStartAt.current = clock();
    acting.current = true;
    setConnection((current) => ({ ...current, status: "initializing", qrCode: null, connectedAt: null }));
    let finishStart: () => void = () => undefined;
    const started = new Promise<void>((resolve) => { finishStart = resolve; });
    startInFlight.current = started;

    startTransition(async () => {
      try {
        const result = await startWhatsAppConnection({ forceNew });
        if (!result.success) {
          connectingRef.current = false;
          setRenewing(false);
          setConnection((current) => ({ ...current, status: "error", qrCode: null }));
          toast.error(errorMessage((result as { code?: string }).code), { duration: 8_000 });
          return;
        }
        setConnection((current) => ({
          ...current,
          sessionId: result.sessionId ?? current.sessionId,
          sessionName: result.sessionId ?? current.sessionName,
          status: result.status ?? "initializing",
        }));
        setProviderStatus(result.providerStatus ?? null);
        if (result.status === "ready") {
          markReady();
        } else if (result.qrCode) {
          showQr(result.qrCode);
        }
      } catch (error) {
        connectingRef.current = false;
        setRenewing(false);
        setConnection((current) => ({ ...current, status: "error", qrCode: null }));
        showUnexpectedActionError(error);
      } finally {
        acting.current = false;
        if (startInFlight.current === started) startInFlight.current = null;
        finishStart();
        // Sem esperar o próximo tick: o QR/estado real aparece já.
        wake.current?.();
      }
    });
  }

  function loadPairingPhone() {
    if (phoneLoaded.current) return;
    phoneLoaded.current = true;
    void getWhatsAppPairingPhone()
      .then((result) => {
        // O campo guarda DDD + número; o 55 é fixo na tela.
        if (result.phone) setPairingPhone((current) => current || result.phone!.slice(2));
      })
      .catch(() => { phoneLoaded.current = false; })
      .finally(() => setPhoneChecked(true));
  }

  function chooseMethod(next: PairingMethod) {
    methodChosen.current = true;
    setMethod(next);
    if (next === "code") loadPairingPhone();
  }

  /**
   * Pede o código ao WhatsApp. Enquanto a sessão ainda sobe, o servidor
   * responde sem código e o pedido se repete sozinho por alguns segundos.
   */
  async function generatePairingCode() {
    if (generatingRef.current) return;
    generatingRef.current = true;
    setGeneratingCode(true);
    setCodeExpired(false);
    setCodeIssue(null);
    try {
      if (!connection.sessionId && !connectingRef.current) runStart({ forceNew: false });
      // Abrir o roteiro já começa (ou recria) a sessão: pedir o código junto pegava a sessão ainda quebrada e
      // disparava uma segunda recriação. Espera a primeira terminar.
      if (startInFlight.current) await startInFlight.current;
      // Sessão quebrada (SESSION_FAILED): recria uma vez, sem o corretor perceber, e pede o código de novo.
      let recreated = false;
      for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt += 1) {
        const result = await requestWhatsAppPairingCode({ phone: `55${pairingPhone}` });
        // Sessão quebrada ou código recusado pelo WhatsApp (17/11): recria a sessão uma vez e pede de novo.
        if (!result.success && (result.code === "SESSION_FAILED" || result.code === "PAIRING_REFUSED")) {
          if (recreated) {
            reportCodeIssue(result.code === "PAIRING_REFUSED"
              ? "O WhatsApp não liberou o código agora. Espere 1 minuto e toque em Tentar de novo, ou use o QR Code."
              : "O WhatsApp do servidor está instável agora. Tente de novo em 1 minuto.");
            return;
          }
          recreated = true;
          // Sem o polling no meio: ele leria a sessão ainda em FAILED e dispararia outra recriação por cima.
          acting.current = true;
          const restarted = await startWhatsAppConnection({ forceNew: true }).catch(() => null).finally(() => { acting.current = false; });
          if (restarted?.success) {
            setConnection((current) => ({
              ...current,
              sessionId: restarted.sessionId ?? current.sessionId,
              sessionName: restarted.sessionId ?? current.sessionName,
              status: restarted.status ?? "initializing",
              qrCode: null,
            }));
            setProviderStatus(restarted.providerStatus ?? null);
          }
          await sleep(1_500);
          continue;
        }
        if (result.success && result.pairingCode) {
          pairingCodeRef.current = result.pairingCode;
          codeShownAt.current = clock();
          setPairingCode(result.pairingCode);
          setCodeIssuedAt(Date.now());
          connectingRef.current = true;
          // Sair de SCAN_QR_CODE depois disto = o celular aceitou o código.
          sawQrRef.current = true;
          setSawQr(true);
          setCodeCooldownUntil(clock() + 30_000);
          setNow(clock());
          return;
        }
        if (result.success || result.code === "NO_SESSION") {
          await sleep(result.success ? (result.retryInMs ?? 1_500) : 1_500);
          continue;
        }
        if (result.code === "PAIRING_COOLDOWN") {
          setCodeCooldownUntil(clock() + ("retryInMs" in result && result.retryInMs ? result.retryInMs : 30_000));
          setNow(clock());
          return;
        }
        if (result.code === "ALREADY_CONNECTED") {
          wake.current?.();
          return;
        }
        reportCodeIssue(
          result.code === "INVALID_PHONE"
            ? "Confira o número: DDD + celular."
            : result.code === "PAIRING_CODE_UNSUPPORTED"
              ? "O servidor do WhatsApp ainda não aceita código. Use o QR Code por enquanto."
              : errorMessage(result.code),
        );
        return;
      }
      reportCodeIssue("O WhatsApp demorou para liberar o código. Tente de novo.");
    } catch (error) {
      if (isNetworkDrop(error)) reportCodeIssue("A conexão caiu no meio do pedido. Toque em Tentar de novo.");
      else showUnexpectedActionError(error);
    } finally {
      generatingRef.current = false;
      setGeneratingCode(false);
    }
  }

  /** No roteiro de presença o motivo aparece na própria tela; no diálogo padrão, em toast. */
  function reportCodeIssue(message: string) {
    if (variant === "presence") setCodeIssue(message);
    else toast.error(message, { duration: 8_000 });
  }

  function handleOpenChange(nextOpen: boolean) {
    updateOpen(nextOpen);

    if (nextOpen) {
      setWatching(false);
      if (!methodChosen.current) setMethod(prefersPairingCode() ? "code" : "qr");
      if (!ready && (methodChosen.current ? method === "code" : prefersPairingCode())) loadPairingPhone();
      // Abrir NÃO recria a sessão: o start idempotente reutiliza a sessão viva.
      // (Recriar aqui desvinculava o aparelho de quem abria o dialog com o
      // WAHA já conectado e o CRM ainda desatualizado.)
      if (ready) {
        if (connection.sessionId) void pollOnce();
      } else if (variant === "presence") {
        // Fluxo guiado (10/12/2026): abrir só explica o caminho. A sessão sobe quando a pessoa pede o código ou o
        // QR, depois da pergunta da Sasá, porque ele vence rápido. Com uma sessão já existente, o polling acompanha.
        if (connection.sessionId) void pollOnce();
      } else {
        // Sessão em erro (FAILED no WAHA) não volta sozinha: abrir recria em vez de reaproveitar (16/11/2026).
        runStart({ forceNew: connection.status === "error" });
      }
      return;
    }

    if (successTimer.current) {
      window.clearTimeout(successTimer.current);
      successTimer.current = null;
      onConnectionChanged?.();
    }
    if (connection.sessionId && !ready) {
      if (connectingRef.current) {
        watchDeadline.current = clock() + BACKGROUND_WATCH_MS;
        setWatching(true);
      }
      void pollOnce().then(() => router.refresh());
    }
  }

  function toggle() {
    startTransition(async () => {
      try {
        const result = await toggleWhatsAppChatAction();
        if (!result.success) toast.error(result.error);
        else {
          setConnection((current) => ({ ...current, chatInternoAtivo: result.active ?? current.chatInternoAtivo }));
          toast.success(result.active ? "Chat interno ativado." : "Chat interno desativado.");
        }
      } catch (error) {
        showUnexpectedActionError(error);
      }
    });
  }

  function clearLocalSession() {
    resetAttempt();
    pairingCodeRef.current = null;
    setPairingCode(null);
    connectingRef.current = false;
    setPhoneSuffix(null);
    setConnection((current) => ({
      ...current,
      sessionId: null,
      sessionName: null,
      qrCode: null,
      status: "disconnected",
      connectedAt: null,
    }));
  }

  function disconnect() {
    startTransition(async () => {
      try {
        const result = await resetWhatsAppSessionAction();
        if (!result.success) {
          // Se o VPS está inacessível, oferecer opção de forçar desconexão local
          if (result.code === "WAHA_UNREACHABLE" || result.code === "WAHA_TIMEOUT") {
            toast.error(
              "O servidor WhatsApp está inacessível. Você pode forçar a desconexão local, mas a sessão remota pode permanecer ativa até o timeout do servidor.",
              { duration: 10_000, action: { label: "Forçar desconexão", onClick: () => forceDisconnect() } },
            );
          } else {
            toast.error(errorMessage(result.code));
          }
          return;
        }
        clearLocalSession();
        onConnectionChanged?.();
        toast.success("WhatsApp desconectado.");
        router.refresh();
      } catch (error) {
        showUnexpectedActionError(error);
      }
    });
  }

  function forceDisconnect() {
    startTransition(async () => {
      try {
        const result = await forceDisconnectWhatsAppSession();
        if (!result.success) {
          toast.error("Não foi possível limpar a sessão local.");
          return;
        }
        clearLocalSession();
        onConnectionChanged?.();
        toast.success("Sessão desconectada localmente. A sessão remota será encerrada automaticamente pelo servidor.");
        router.refresh();
      } catch (error) {
        showUnexpectedActionError(error);
      }
    });
  }

  // ── Render ──────────────────────────────────────────────────────────

  const canGenerateNewQr = phase === "qr" || phase === "pairing" || phase === "starting";
  // Fases finais (finalizando, conectado) são as mesmas nos dois métodos.
  const cardKey = method === "code" && phase !== "pairing" && phase !== "ready" ? "code" : `qr-${phase === "pairing" || phase === "ready" ? "end" : "scan"}`;

  // ── Variante "presença": roteiro guiado (09/11) ─────────────────────
  const [presenceStarted, setPresenceStarted] = useState(false);
  const [presenceDevice] = useState<"mobile" | "desktop">(() => (typeof window !== "undefined" && !prefersPairingCode() ? "desktop" : "mobile"));
  const presenceAutoCode = useRef(false);
  const presencePhoneValid = /^\d{10,11}$/.test(pairingPhone);
  // Com o número já no cadastro, o código sai sozinho depois de "Vamos lá" (no celular; no computador, só se escolher o código).
  useEffect(() => {
    if (variant !== "presence" || method !== "code" || !presenceStarted || ready || pairingCode || generatingCode || !presencePhoneValid || presenceAutoCode.current) return;
    presenceAutoCode.current = true;
    void generatePairingCode();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- dispara uma vez quando o número fica pronto
  }, [variant, method, presenceStarted, ready, pairingCode, generatingCode, presencePhoneValid]);

  function startPresence() {
    setPresenceStarted(true);
    loadPairingPhone();
  }

  /** Fluxo guiado (10/12/2026): gera o código (celular) ou o QR (computador) só quando a pessoa pede. */
  function generateFromFlow() {
    if (presenceDevice === "desktop") {
      chooseMethod("qr");
      runStart({ forceNew: connection.status === "error" || phase === "error" || stalled });
      return;
    }
    chooseMethod("code");
    if (!connectingRef.current || connection.status === "error") runStart({ forceNew: connection.status === "error" });
    void generatePairingCode();
  }

  // Conectar (nos dois modos) usa o fluxo guiado novo; depois de conectado, a presença segue no roteiro de presença.
  const useConnectFlow = !ready || guideMode === "connect";

  if (variant === "presence") {
    return (
      <Dialog open={open} onOpenChange={handleOpenChange}>
        {trigger ? <DialogTrigger render={trigger} /> : null}
        <DialogPopup
          className={`inset-0 left-0 top-0 h-dvh max-h-none w-full max-w-none translate-x-0 translate-y-0 gap-0 overflow-hidden rounded-none border-0 p-0 sm:w-full sm:p-0 md:left-1/2 md:top-1/2 ${useConnectFlow ? "md:h-[min(640px,calc(100dvh-2rem))] md:w-[min(960px,calc(100vw-2rem))]" : "md:h-[min(680px,calc(100dvh-2rem))] md:w-[560px]"} md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-[var(--radius-surface)]`}
        >
          <DialogTitle className="sr-only">{guideMode === "connect" ? "Conectar WhatsApp" : "Conectar WhatsApp e confirmar presença"}</DialogTitle>
          <DialogDescription className="sr-only">Passo a passo para conectar o seu WhatsApp e confirmar a presença no plantão.</DialogDescription>
          {useConnectFlow ? (
            <ConnectFlow
              device={presenceDevice}
              inProgress={Boolean(pairingCode) || phase === "pairing"}
              onClose={() => handleOpenChange(false)}
              onFinish={() => (presence ? presence.onFinish() : handleOpenChange(false))}
              connection={{
                ready,
                phase,
                qrCode: hasQr ? connection.qrCode : null,
                qrSecondsLeft: secondsLeft,
                code: pairingCode,
                codeIssuedAt: pairingCode ? codeIssuedAt : null,
                generating: generatingCode,
                expired: codeExpired,
                cooldownSeconds: codeCooldownSeconds,
                stalled,
                connectivity,
                issue: codeIssue,
                phone: pairingPhone,
                phoneValid: presencePhoneValid,
                phoneChecked,
                onPhoneChange: setPairingPhone,
                phoneSuffix,
                onGenerate: generateFromFlow,
              }}
            />
          ) : (
          <PresenceGuide
            mode={guideMode}
            device={presenceDevice}
            duty={duty ?? { key: "presenca", scheduleName: "Plantão", branchName: null, mode: "online", until: "" }}
            presence={presence ?? { stage: "connect", onConfirm: () => undefined, onFinish: () => handleOpenChange(false) }}
            onClose={() => handleOpenChange(false)}
            connection={{
              ready,
              phase,
              method,
              onMethodChange: chooseMethod,
              qrCode: hasQr ? connection.qrCode : null,
              started: presenceStarted,
              onStart: startPresence,
              phone: pairingPhone,
              phoneValid: presencePhoneValid,
              phoneChecked,
              onPhoneChange: setPairingPhone,
              code: pairingCode,
              generating: generatingCode,
              expired: codeExpired,
              cooldownSeconds: codeCooldownSeconds,
              stalled,
              connectivity,
              issue: codeIssue,
              onGenerate: () => void generatePairingCode(),
              codeIssuedAt: pairingCode ? codeIssuedAt : null,
            }}
          />
          )}
        </DialogPopup>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      {trigger || controlledOpen === undefined ? (
        <DialogTrigger render={trigger ?? <Button variant={ready ? "outline" : "default"}><WhatsappLogo /> {ready ? connectedLabel : triggerLabel}</Button>} />
      ) : null}
      <DialogPopup className="max-w-2xl">
        <div className="flex items-start justify-between gap-ds-16">
          <div className="min-w-0 flex-1">
            <DialogTitle className="flex items-center gap-2"><WhatsappLogo className="text-success" /> WhatsApp</DialogTitle>
            <DialogDescription className="mt-2">
              Vincule o WhatsApp do seu celular para atender seus leads por aqui.
            </DialogDescription>
            <div className="mt-ds-12">
              <PairingStepper phase={phase} method={method} />
            </div>
          </div>
          <DsStatusBadge status={badge.status} label={badge.label} className="shrink-0" />
        </div>

        {!ready && phase !== "pairing" && (
          <DsSegmentedControl
            aria-label="Como conectar"
            className="w-full md:w-auto [&>button]:flex-1 [&>button]:justify-center md:[&>button]:flex-none"
            options={PAIRING_METHOD_OPTIONS}
            value={method}
            onValueChange={(next) => chooseMethod(next as PairingMethod)}
          />
        )}

        <div className="grid gap-ds-16 md:grid-cols-[minmax(0,1fr)_19rem]">
          <div className="space-y-ds-12">
            <PairingGuide
              phase={phase}
              phoneSuffix={phoneSuffix}
              stalled={stalled}
              connectivity={connectivity}
              renewing={renewing}
              method={method}
              hasCode={Boolean(pairingCode)}
            />

            <div className={method === "qr" ? "flex flex-wrap gap-ds-8" : "hidden"}>
              {phase === "idle" && (
                <Button disabled={pending} onClick={() => runStart({ forceNew: false })}>Conectar WhatsApp</Button>
              )}
              {phase === "error" && (
                <Button disabled={pending} onClick={() => runStart({ forceNew: true })}>Gerar novo QR</Button>
              )}
              {canGenerateNewQr && (
                <Button disabled={pending} onClick={() => runStart({ forceNew: true })} variant="outline">
                  Gerar novo QR
                </Button>
              )}
            </div>
            {ready && (
              <div className="flex flex-wrap gap-ds-8">
                <Button disabled={pending} onClick={toggle} variant="outline" size="sm">
                  {connection.chatInternoAtivo ? "Desativar chat" : "Ativar chat"}
                </Button>
                <Button disabled={pending} onClick={disconnect} variant="outline" size="sm">
                  Desconectar
                </Button>
              </div>
            )}

            {!(method === "code" && pairingCode && !ready) && (
              <Button className="w-full md:w-auto" onClick={openWhatsAppExternal} size="sm" variant="outline">
                <WhatsappLogo className="size-4" /> Abrir WhatsApp Web ou app
              </Button>
            )}
          </div>

          {/* No celular o cartão vem primeiro: é nele que a conexão acontece. */}
          <FadeSwap swapKey={cardKey} className="order-first md:order-none">
            {cardKey === "code" ? (
              <PairingCodePanel
                phase={phase}
                phone={pairingPhone}
                onPhoneChange={setPairingPhone}
                code={pairingCode}
                generating={generatingCode}
                cooldownSeconds={codeCooldownSeconds}
                expired={codeExpired}
                onGenerate={() => void generatePairingCode()}
                onOpenWhatsApp={openWhatsAppExternal}
              />
            ) : (
              <PairingQrPanel
                phase={phase}
                qrCode={hasQr ? connection.qrCode : null}
                secondsLeft={secondsLeft}
                lifetime={qrLifetime}
                qrKey={qrKey}
              />
            )}
          </FadeSwap>
        </div>
      </DialogPopup>
    </Dialog>
  );
}
