import "server-only";

/**
 * A única peça dos Agentes da IA que o caminho quente importa (30/11/2026). Com a chave desligada (ausente =
 * desligada), devolve o valor de hoje sem importar nada novo. Ligada, roda o encaixe com tempo máximo; qualquer erro,
 * demora ou valor estranho devolve o valor de hoje na mesma mensagem.
 */
import { getSystemSetting } from "@/features/system-settings/queries";

export function aiAgentsEnabledKey(tenantId: string) {
  return `ai_agents_enabled_${tenantId}`;
}

/** Lida pelo cache de system_settings (15 s, invalidado na hora quando este processo grava). Nunca lança. */
export async function isAiAgentsEnabled(tenantId: string, read?: (key: string) => Promise<string | null | undefined>) {
  try {
    const reader = read ?? getSystemSetting;
    return (await reader(aiAgentsEnabledKey(tenantId)))?.trim().toLowerCase() === "true";
  } catch {
    return false;
  }
}

/** Tempo máximo do encaixe inteiro (o resolveAgent sozinho tem 300 ms). */
export const AGENT_OVERLAY_TIMEOUT_MS = 400;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | typeof TIMED_OUT> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(TIMED_OUT), ms);
    promise.then((value) => { clearTimeout(timer); resolve(value); }, (error) => { clearTimeout(timer); reject(error); });
  });
}
const TIMED_OUT = Symbol("timed_out");

/**
 * `run` só é chamado com a chave ligada (o import dinâmico do encaixe fica dentro dele). Devolve `fallback` quando a
 * chave está desligada, quando `run` lança, demora mais que o teto ou devolve algo que `accept` recusa.
 */
export async function overlayIfEnabled<T>(
  tenantId: string,
  fallback: T,
  run: () => Promise<T>,
  options: { label: string; accept?: (value: unknown) => boolean; timeoutMs?: number; read?: (key: string) => Promise<string | null | undefined> },
): Promise<T> {
  if (!(await isAiAgentsEnabled(tenantId, options.read))) return fallback;
  try {
    const value = await withTimeout(Promise.resolve().then(run), options.timeoutMs ?? AGENT_OVERLAY_TIMEOUT_MS);
    if (value === TIMED_OUT) {
      console.warn("[ai-agents] overlay_timeout", { tenantId, label: options.label });
      return fallback;
    }
    const ok = options.accept ? options.accept(value) : value !== null && value !== undefined;
    if (!ok) {
      console.warn("[ai-agents] overlay_rejected", { tenantId, label: options.label });
      return fallback;
    }
    return value;
  } catch (error) {
    console.error("[ai-agents] overlay_failed", { tenantId, label: options.label, error: error instanceof Error ? error.message.slice(0, 160) : "unknown" });
    return fallback;
  }
}
