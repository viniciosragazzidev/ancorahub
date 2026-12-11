import "server-only";

import { randomUUID } from "node:crypto";

import {
  relaySendRequestSchema,
  relaySessionCreateSchema,
  relaySessionStateSchema,
  relaySignature,
} from "./contract";
import { normalizeWahaRelayStatus } from "./status";

export type WahaTransport = "relay" | "fastify";

/**
 * The corporate-number connector shares the proven VPS/Fastify transport with
 * the broker Lite connection. A legacy dedicated relay remains an explicit
 * fallback only when no VPS endpoint is configured.
 */
export function resolveWahaRelayBaseUrl(environment: Record<string, string | undefined> = process.env) {
  const value = (
    environment.VPS_API_URL ||
    environment.WAHA_API_URL ||
    environment.NEXT_PUBLIC_VPS_API_URL ||
    environment.WAHA_RELAY_URL
  )?.trim();
  if (!value) return null;
  try {
    return new URL(value.startsWith("http") ? value : `https://${value}`).origin;
  } catch {
    return null;
  }
}

export function resolveWahaTransport(environment: Record<string, string | undefined> = process.env): WahaTransport | null {
  if (environment.VPS_API_URL?.trim() || environment.WAHA_API_URL?.trim() || environment.NEXT_PUBLIC_VPS_API_URL?.trim()) return "fastify";
  if (environment.WAHA_RELAY_URL?.trim()) return "relay";
  return null;
}

function relayConfig() {
  const url = resolveWahaRelayBaseUrl();
  const transport = resolveWahaTransport();

  const secret = (
    process.env.WHATSAPP_API_INTERNAL_TOKEN ||
    process.env.VPS_INTERNAL_API_TOKEN ||
    process.env.VPS_API_TOKEN ||
    process.env.WAHA_RELAY_SHARED_SECRET
  )?.trim();

  if (!url || !secret || !transport) {
    throw new Error("Relay WAHA não configurado. Defina VPS_API_URL e WHATSAPP_API_INTERNAL_TOKEN no ambiente.");
  }
  return { url, secret, transport };
}

function getFastifyHeaders(secret: string, hasBody: boolean) {
  return {
    ...(hasBody ? { "content-type": "application/json" } : {}),
    "X-CorreTop-Internal-Token": secret,
    "x-corretop-internal-token": secret,
    Authorization: `Bearer ${secret}`,
  };
}

export async function sendWahaRelayMessage(input: {
  idempotencyKey: string;
  sessionId: string;
  destination: string;
  body: string;
  /** Automatic sends of the company number: the relay shows "typing…" first (a few seconds more). */
  humanize?: boolean;
}) {
  const config = relayConfig();
  const { humanize, ...message } = input;
  const payload = relaySendRequestSchema.parse({ requestId: randomUUID(), ...message });
  if (config.transport === "relay") {
    const rawBody = JSON.stringify(payload);
    const timestamp = String(Date.now());
    const nonce = randomUUID();
    const response = await fetch(`${config.url}/v1/messages`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-ancora-timestamp": timestamp,
        "x-ancora-nonce": nonce,
        "x-ancora-signature": relaySignature(config.secret, timestamp, nonce, rawBody),
      },
      body: rawBody,
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });

    const data = (await response.json().catch(() => null)) as { messageId?: string; errorCode?: string; error?: string } | null;
    if (response.ok && data?.messageId) {
      return { messageId: data.messageId };
    }
    const error = new Error(`O relay WAHA não confirmou o envio (${data?.errorCode ?? data?.error ?? response.statusText}).`) as Error & { status?: number; code?: string };
    error.status = response.status;
    error.code = "relay_send_failed";
    throw error;
  }

  // VPS_API_URL uses Fastify's internal route directly.
  const phone = input.destination.replace(/D/g, "");
  const post = async (typing: boolean) => {
    const response = await fetch(`${config.url}/internal/waha/messages/text`, {
      method: "POST",
      headers: getFastifyHeaders(config.secret, true),
      body: JSON.stringify({
        sessionName: input.sessionId,
        chatId: phone,
        text: input.body,
        idempotencyKey: input.idempotencyKey,
        ...(typing ? { humanize: true } : {}),
      }),
      cache: "no-store",
      // The "typing…" pause (up to 7s) happens inside the request.
      signal: AbortSignal.timeout(typing ? 30_000 : 15_000),
    });
    const data = (await response.json().catch(() => null)) as { ok?: boolean; messageId?: string; error?: string; message?: string } | null;
    return { response, data };
  };

  let { response: fastifyRes, data: fbData } = await post(Boolean(humanize));
  // 08/12/2026 (convite da Fabrícia Lunz): o envio com "digitando…" voltava Bad Gateway enquanto o envio direto
  // (oferta de lead) passava. Falha do servidor com "digitando…" tenta uma vez direto, com a mesma chave de envio.
  if (humanize && fastifyRes.status >= 500 && !fbData?.messageId) {
    console.warn("[sendWahaRelayMessage] humanized_send_failed_retrying_plain", { status: fastifyRes.status, sessionId: input.sessionId });
    ({ response: fastifyRes, data: fbData } = await post(false));
  }
  if (!fastifyRes.ok || !fbData?.messageId) {
    // "Bad Gateway" sozinho não diz nada (08/12/2026): junta o título e o motivo que o serviço mandou.
    const errorDetail = [fbData?.error, fbData?.message].filter((part, index, all): part is string => Boolean(part) && all.indexOf(part) === index).join(": ") || fastifyRes.statusText || "Erro desconhecido";
    console.error("[sendWahaRelayMessage] failed:", {
      status: fastifyRes.status,
      errorDetail,
      sessionId: input.sessionId,
    });
    const error = new Error(`O serviço WAHA não confirmou o envio da mensagem (${errorDetail}).`) as Error & {
      status?: number;
      code?: string;
    };
    error.status = fastifyRes.status;
    error.code = "relay_send_failed";
    throw error;
  }
  return { messageId: fbData.messageId };
}

/** Envia para um grupo WAHA sem passar o JID pelo normalizador de telefones. */
export async function sendWahaRelayGroupMessage(input: {
  idempotencyKey: string;
  sessionId: string;
  groupId: string;
  body: string;
}) {
  const groupId = input.groupId.replace(/@g\.us$/i, "");
  if (!/^[\w.-]{3,160}$/.test(groupId)) throw new Error("WAHA_GROUP_ID_INVALID");
  const config = relayConfig();
  if (config.transport !== "fastify") throw new Error("WAHA_GROUP_REQUIRES_FASTIFY");
  const response = await fetch(`${config.url}/internal/waha/messages/text`, {
    method: "POST",
    headers: getFastifyHeaders(config.secret, true),
    body: JSON.stringify({
      sessionName: input.sessionId,
      chatId: `${groupId}@g.us`,
      text: input.body,
      idempotencyKey: input.idempotencyKey,
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  const data = await response.json().catch(() => null) as { messageId?: string; error?: string; message?: string } | null;
  if (!response.ok || !data?.messageId) {
    const error = new Error(`O serviço WAHA não confirmou o envio ao grupo (${data?.error ?? data?.message ?? response.statusText ?? response.status}).`) as Error & { status?: number; code?: string };
    error.status = response.status;
    error.code = "relay_group_send_failed";
    throw error;
  }
  return { messageId: data.messageId };
}

/** Recupera histórico limitado via Fastify; usado pelo cron de reconciliação. */
export async function getWahaMessageHistory(input: {
  sessionName: string;
  chatIds: string[];
  limit?: number;
}) {
  const config = relayConfig();
  if (config.transport !== "fastify") {
    throw new Error("WAHA_HISTORY_REQUIRES_FASTIFY");
  }
  const response = await fetch(`${config.url}/internal/waha/messages/history`, {
    method: "POST",
    headers: getFastifyHeaders(config.secret, true),
    body: JSON.stringify({
      sessionName: input.sessionName,
      chatIds: input.chatIds,
      limit: Math.min(Math.max(Math.trunc(input.limit ?? 100), 1), 100),
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(30_000),
  });
  const data = await response.json().catch(() => null) as { ok?: boolean; chats?: Array<{ chatId: string; messages: unknown[] }>; error?: string } | null;
  if (!response.ok || !data?.ok || !Array.isArray(data.chats)) {
    throw new Error(`WAHA_HISTORY_FAILED:${data?.error ?? response.status}`);
  }
  return data.chats;
}

/**
 * Baixa, pelo relay da infra (`POST /internal/waha/media/download`), o
 * arquivo que o WAHA guardou para uma mensagem — `providerPath` é o caminho
 * `/api/files/…` que o próprio relay encaminha no webhook.
 */
export async function downloadWahaMedia(providerPath: string): Promise<{ body: Buffer; contentType: string }> {
  const config = relayConfig();
  if (config.transport !== "fastify") throw new Error("WAHA_MEDIA_REQUIRES_FASTIFY");
  const response = await fetch(`${config.url}/internal/waha/media/download`, {
    method: "POST",
    headers: getFastifyHeaders(config.secret, true),
    body: JSON.stringify({ providerPath }),
    cache: "no-store",
    signal: AbortSignal.timeout(35_000),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(`WAHA_MEDIA_FAILED:${data?.error ?? response.status}`);
  }
  return {
    body: Buffer.from(await response.arrayBuffer()),
    contentType: response.headers.get("content-type")?.split(";")[0]?.trim() || "application/octet-stream",
  };
}

/** Lista conversas WAHA para reconciliar o chat real pelo sufixo do telefone. */
/** WhatsApp's link to a number's profile picture (expires), or null when there is none. */
export async function getWahaProfilePictureUrl(input: { sessionName: string; phone: string }): Promise<string | null> {
  const config = relayConfig();
  if (config.transport !== "fastify") throw new Error("WAHA_PROFILE_PICTURE_REQUIRES_FASTIFY");
  const phone = input.phone.replace(/\D/g, "");
  const response = await fetch(`${config.url}/internal/waha/connections/${encodeURIComponent(input.sessionName)}/profile-picture?phone=${phone}`, {
    headers: getFastifyHeaders(config.secret, false),
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  const data = await response.json().catch(() => null) as { ok?: boolean; url?: string | null; error?: string } | null;
  if (!response.ok || !data?.ok) throw new Error(`WAHA_PROFILE_PICTURE_FAILED:${data?.error ?? response.status}`);
  return typeof data.url === "string" ? data.url : null;
}

export async function getWahaChats(input: { sessionName: string; limit?: number; kind?: "group" }) {
  const config = relayConfig();
  if (config.transport !== "fastify") throw new Error("WAHA_CHATS_REQUIRES_FASTIFY");
  const limit = Math.min(Math.max(Math.trunc(input.limit ?? 500), 1), 500);
  const response = await fetch(`${config.url}/internal/waha/connections/${encodeURIComponent(input.sessionName)}/chats?limit=${limit}${input.kind === "group" ? "&kind=group" : ""}`, {
    headers: getFastifyHeaders(config.secret, false),
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  const data = await response.json().catch(() => null) as { ok?: boolean; chats?: unknown[]; error?: string } | null;
  if (!response.ok || !data?.ok || !Array.isArray(data.chats)) throw new Error(`WAHA_CHATS_FAILED:${data?.error ?? response.status}`);
  return data.chats;
}

export async function getWahaRelayHealth() {
  const config = relayConfig();

  if (config.transport === "fastify") {
    const response = await fetch(`${config.url}/internal/waha/health`, {
      headers: getFastifyHeaders(config.secret, false),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null);

    if (response?.ok) {
      const data = await response.json().catch(() => null);
      return (data ?? { status: "ok", sessions: [] }) as { status: "ok"; sessions: Array<{ id: string; status: string }> };
    }

    throw new Error(`Serviço WAHA indisponível em ${config.url}.`);
  }

  const timestamp = String(Date.now());
  const nonce = randomUUID();
  const rawBody = "";

  try {
    const response = await fetch(`${config.url}/v1/health`, {
      headers: {
        "x-ancora-timestamp": timestamp,
        "x-ancora-nonce": nonce,
        "x-ancora-signature": relaySignature(config.secret, timestamp, nonce, rawBody),
      },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });

    if (response.ok) {
      const data = await response.json().catch(() => null);
      if (data) return data as { status: "ok"; sessions: Array<{ id: string; status: string }> };
    }
  } catch {
    // Fall through
  }

  // Fallback Fastify health
  const fastifyRes = await fetch(`${config.url}/health`, {
    headers: getFastifyHeaders(config.secret, false),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);

  if (fastifyRes && fastifyRes.ok) {
    return { status: "ok", sessions: [] };
  }

  throw new Error(`Serviço WAHA indisponível em ${config.url}.`);
}

async function relaySessionRequest(path: string, method: "GET" | "POST" | "DELETE", payload?: unknown) {
  const config = relayConfig();
  const rawBody = payload ? JSON.stringify(payload) : "";
  const timestamp = String(Date.now());
  const nonce = randomUUID();
  const primaryHeaders = {
    ...(rawBody ? { "content-type": "application/json" } : {}),
    "x-ancora-timestamp": timestamp,
    "x-ancora-nonce": nonce,
    "x-ancora-signature": relaySignature(config.secret, timestamp, nonce, rawBody),
  };

  let primaryResponse: Response | null = null;
  let primaryData: unknown = null;

  if (config.transport === "relay") {
    try {
      primaryResponse = await fetch(`${config.url}${path}`, {
        method,
        headers: primaryHeaders,
        ...(rawBody ? { body: rawBody } : {}),
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
      });

      if (primaryResponse.ok) {
        primaryData = await primaryResponse.json().catch(() => null);
        if (primaryData) {
          return relaySessionStateSchema.parse(primaryData);
        }
      }
    } catch {
      // A rota do relay pode estar temporariamente indisponível; tente o adaptador Fastify.
    }
  }

  // Fastify is the primary path when VPS_API_URL is configured, and a fallback
  // for a legacy dedicated relay. Never probe /v1 on the Fastify endpoint.
  const fastifyHeaders = getFastifyHeaders(config.secret, Boolean(rawBody));
  const sessionId =
    (payload as { sessionId?: string })?.sessionId ||
    decodeURIComponent(path.split("/")[3]?.split("?")[0] ?? "");

  let fallbackUrl = `${config.url}/internal/waha/connections`;
  let fallbackBody = rawBody;
  let fallbackMethod = method;
  const tenantId = (payload as { tenantId?: string })?.tenantId || "system";
  const userId = (payload as { userId?: string })?.userId || "system";

  if (method === "POST" && path === "/v1/sessions") {
    fallbackUrl = `${config.url}/internal/waha/connections`;
    fallbackBody = JSON.stringify({
      sessionName: sessionId,
      tenantId,
      userId,
    });
  } else if (method === "GET" && sessionId) {
    fallbackUrl = `${config.url}/internal/waha/connections/${encodeURIComponent(sessionId)}/status`;
  } else if (method === "DELETE" && sessionId) {
    fallbackUrl = `${config.url}/internal/waha/connections/${encodeURIComponent(sessionId)}/disconnect`;
    fallbackMethod = "POST";
    fallbackBody = "";
  }

  const fallbackRes = await fetch(fallbackUrl, {
    method: fallbackMethod,
    headers: fastifyHeaders,
    ...(fallbackMethod !== "GET" && fallbackBody ? { body: fallbackBody } : {}),
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);

  if (fallbackRes && fallbackRes.ok) {
    const fbData = (await fallbackRes.json().catch(() => null)) as {
      ok?: boolean;
      status?: string;
      phoneNumber?: string | null;
      displayPhoneNumber?: string | null;
      qr?: string | null;
      qrCode?: string | null;
      session?: { status?: string | null } | null;
    } | null;

    if (fbData && fbData.ok !== false) {
      const rawStatus = fbData.status ?? fbData.session?.status ?? "STARTING";
      const status = normalizeWahaRelayStatus(rawStatus);

      let qrCode = fbData.qr ?? fbData.qrCode ?? null;

      // Se a sessão está aguardando leitura do QR e não veio no status, buscar no endpoint /qr
      if (status !== "active" && !qrCode && sessionId) {
        try {
          const qrRes = await fetch(`${config.url}/internal/waha/connections/${encodeURIComponent(sessionId)}/qr`, {
            headers: fastifyHeaders,
            cache: "no-store",
            signal: AbortSignal.timeout(10_000),
          });
          if (qrRes.ok) {
            const qrData = (await qrRes.json().catch(() => null)) as { ok?: boolean; qr?: string } | null;
            if (qrData?.qr) {
              qrCode = qrData.qr;
            }
          }
        } catch {
          // QR pode ainda não estar pronto no primeiro instante
        }
      }

      return relaySessionStateSchema.parse({
        sessionId: sessionId || "waha-session",
        status,
        displayPhoneNumber: fbData.phoneNumber ?? fbData.displayPhoneNumber ?? null,
        qrCode,
      });
    }
  }

  const errorMsg =
    (primaryData as { message?: string; error?: string })?.message ||
    (primaryData as { message?: string; error?: string })?.error ||
    primaryResponse?.statusText ||
    "Não foi possível conectar ao serviço WAHA";

  throw new Error(`O serviço WAHA não confirmou a conexão (${errorMsg}).`);
}

export async function createWahaRelaySession(
  sessionId: string,
  meta?: { tenantId?: string; userId?: string },
) {
  const payload = relaySessionCreateSchema.parse({
    sessionId,
    tenantId: meta?.tenantId,
    userId: meta?.userId,
  });
  return relaySessionRequest("/v1/sessions", "POST", payload);
}

export async function getWahaRelaySession(sessionId: string) {
  return relaySessionRequest(`/v1/sessions/${encodeURIComponent(sessionId)}`, "GET");
}

export async function pauseWahaRelaySession(sessionId: string) {
  return relaySessionRequest(`/v1/sessions/${encodeURIComponent(sessionId)}/pause`, "POST");
}

export async function resumeWahaRelaySession(sessionId: string) {
  return relaySessionRequest(`/v1/sessions/${encodeURIComponent(sessionId)}/resume`, "POST");
}

export async function disconnectWahaRelaySession(sessionId: string) {
  return relaySessionRequest(`/v1/sessions/${encodeURIComponent(sessionId)}`, "DELETE");
}

/**
 * Status ao vivo de uma sessão (05/11, presença exige WhatsApp). Prazo curto: quem chama decide o que fazer
 * se o serviço não responder (a confirmação de presença libera e registra).
 */
export async function getWahaSessionLiveStatus(sessionName: string, timeoutMs = 5_000): Promise<{ status: string | null }> {
  const config = relayConfig();
  const response = await fetch(`${config.url}/internal/waha/connections/${encodeURIComponent(sessionName)}/status`, {
    method: "GET",
    headers: getFastifyHeaders(config.secret, false),
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs),
  });
  const data = (await response.json().catch(() => null)) as { ok?: boolean; status?: string } | null;
  if (!response.ok || !data?.ok) throw new Error(`WhatsApp status ${response.status}`);
  return { status: typeof data.status === "string" ? data.status : null };
}

/**
 * Mensagem de voz (OGG/Opus em base64) pela rota de mídia do serviço WhatsApp (/internal/waha/messages/media,
 * que chama o sendVoice do WAHA). Áudio da Prospecção, 11/12/2026. Só existe no transporte Fastify.
 */
export async function sendWahaRelayVoice(input: { idempotencyKey: string; sessionId: string; destination: string; data: string }) {
  const config = relayConfig();
  if (config.transport !== "fastify") throw Object.assign(new Error("Este servidor não manda áudio pelo WhatsApp."), { code: "relay_media_unsupported" });
  const response = await fetch(`${config.url}/internal/waha/messages/media`, {
    method: "POST",
    headers: getFastifyHeaders(config.secret, true),
    body: JSON.stringify({
      sessionName: input.sessionId,
      chatId: input.destination.replace(/\D/g, ""),
      mediaType: "audio",
      mimeType: "audio/ogg; codecs=opus",
      filename: "audio.ogg",
      data: input.data,
      idempotencyKey: input.idempotencyKey,
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(45_000),
  });
  const data = (await response.json().catch(() => null)) as { messageId?: string; error?: string; message?: string } | null;
  if (!response.ok || !data?.messageId) {
    const detail = [data?.error, data?.message].filter(Boolean).join(": ") || response.statusText || "Erro desconhecido";
    console.error("[sendWahaRelayVoice] failed:", { status: response.status, detail, sessionId: input.sessionId });
    throw Object.assign(new Error(`O serviço WAHA não confirmou o áudio (${detail}).`), { status: response.status, code: "relay_send_failed" });
  }
  return { messageId: data.messageId };
}
