/**
 * Refresh em segundo plano sem recarregar a página no deploy (02/12/2026).
 *
 * Quando um `router.refresh()` volta de um servidor com outro build, ou com erro enquanto o servidor reinicia, o Next
 * recarrega a página inteira e a pessoa perde o que estava preenchendo (caso: escala de plantão montada pela metade).
 * Antes de um refresh que ninguém pediu (tempo real, intervalo), conferimos a versão no ar:
 * - mesma versão: segue o refresh;
 * - versão nova: não atualiza e avisa ("Atualizar agora" fica com a pessoa);
 * - servidor fora: pula; o próximo ciclo tenta de novo.
 */

export const APP_VERSION_META = "ancora-app-version";
export const NEW_VERSION_EVENT = "ancora:new-app-version";

export type AppVersionState = "same" | "new" | "offline";

const CHECK_TTL_MS = 15_000;
const CHECK_TIMEOUT_MS = 4_000;

let last: { at: number; state: AppVersionState } | null = null;
let inflight: Promise<AppVersionState> | null = null;
let announced = false;

/** Versão do build que montou esta página (meta no layout raiz). */
export function pageAppVersion(): string | null {
  if (typeof document === "undefined") return null;
  return document.querySelector<HTMLMetaElement>(`meta[name="${APP_VERSION_META}"]`)?.content || null;
}

export function compareAppVersion(page: string | null, server: string | null): AppVersionState {
  if (!server) return "offline";
  if (!page || page === "dev" || server === "dev") return "same";
  return page === server ? "same" : "new";
}

export async function checkAppVersion(now = Date.now()): Promise<AppVersionState> {
  if (last?.state === "new") return "new";
  if (last && now - last.at < CHECK_TTL_MS) return last.state;
  if (inflight) return inflight;
  inflight = (async () => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS);
    let state: AppVersionState;
    try {
      const response = await fetch("/api/public/app-version", { cache: "no-store", signal: controller.signal, headers: { accept: "application/json" } });
      const body = response.ok ? await response.json().catch(() => null) as { version?: unknown } | null : null;
      state = compareAppVersion(pageAppVersion(), typeof body?.version === "string" ? body.version : null);
    } catch {
      state = "offline";
    } finally {
      window.clearTimeout(timer);
    }
    last = { at: Date.now(), state };
    if (state === "new" && !announced) {
      announced = true;
      window.dispatchEvent(new CustomEvent(NEW_VERSION_EVENT));
    }
    return state;
  })().finally(() => { inflight = null; });
  return inflight;
}

/** Roda `refresh` só se o servidor no ar é o mesmo build desta página. Devolve se atualizou. */
export async function refreshIfSameVersion(refresh: () => void): Promise<boolean> {
  const state = await checkAppVersion();
  if (state !== "same") return false;
  refresh();
  return true;
}

/** Só para testes. */
export function resetAppVersionCheck() {
  last = null;
  inflight = null;
  announced = false;
}
