import "server-only";

import { readFileSync } from "node:fs";
import { join } from "node:path";

let cached: string | null = null;

/**
 * Versão do build que está respondendo (02/12/2026): o BUILD_ID do Next (o mesmo que o Next compara para decidir
 * recarregar a página), com o commit do Coolify como reserva. Lida uma vez por processo.
 */
export function getAppVersion(): string {
  if (cached) return cached;
  let version = "";
  try {
    version = readFileSync(join(process.cwd(), ".next", "BUILD_ID"), "utf8").trim();
  } catch {
    version = "";
  }
  cached = version || process.env.SOURCE_COMMIT?.trim() || process.env.NEXT_PUBLIC_APP_VERSION?.trim() || "dev";
  return cached;
}
