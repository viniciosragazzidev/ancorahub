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
});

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
