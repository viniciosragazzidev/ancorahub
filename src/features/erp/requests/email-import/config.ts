import "server-only";

import { z } from "zod";

import { FEATURE_FLAGS, getFeatureFlag } from "@/features/system-settings/queries";

/** Configuração do adiantamento por e-mail; o super-admin edita a chave `feature_advance_email_import`. */
const configSchema = z.object({
  enabled: z.boolean().default(false),
  tenantId: z.string().default(""),
  mailbox: z.string().email().default("adiantamentos@ancorasaude.com.br"),
  reply: z.boolean().default(true),
  query: z.string().min(1).default("in:inbox newer_than:14d -from:me"),
  /** Só lê e-mails que chegaram a partir deste momento (08/12/2026: só os novos, a partir de hoje). */
  since: z.string().default("2026-12-08T00:00:00-03:00"),
  /** Limite de leitura por rodada (08/12/2026: a rodada de 10 estourava os 280 s do Coolify). */
  maxPerRun: z.number().int().min(1).max(10).default(3),
});

/** A busca do Gmail com o corte de data: `after:` em segundos desde 1970 vale exatamente a partir do instante. */
export function gmailQueryFor(config: Pick<EmailImportConfig, "query" | "since">) {
  const since = Date.parse(config.since);
  return Number.isFinite(since) ? `${config.query} after:${Math.floor(since / 1000)}` : config.query;
}

export type EmailImportConfig = z.infer<typeof configSchema>;

export function parseEmailImportConfig(raw: string | null | undefined): EmailImportConfig {
  try {
    const parsed = configSchema.safeParse(JSON.parse(raw ?? "{}"));
    if (parsed.success) return parsed.data;
  } catch {
    // Valor inválido: fica desligado.
  }
  return configSchema.parse({});
}

export async function emailImportConfig() {
  return parseEmailImportConfig(await getFeatureFlag(FEATURE_FLAGS.ADVANCE_EMAIL_IMPORT));
}
