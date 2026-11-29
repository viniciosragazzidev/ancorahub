"use server";

import { randomUUID } from "node:crypto";

import { getSystemSetting, setSystemSetting } from "@/features/system-settings/queries";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { getDatabase, schema } from "@/shared/db";

import {
  parseResponseGuardSettings,
  responseGuardSettingKey,
  serializeResponseGuardSettings,
  validateResponseGuardSettings,
  type ResponseGuardSettings,
} from "./response-guard-settings";

export type ResponseGuardSaveResult = { ok: true; settings: ResponseGuardSettings } | { ok: false; message: string };

/**
 * Cartão "Ninguém fica sem resposta" em /settings (27/11/2026): só o diretor salva. Valida os tempos (crescentes, de
 * 5 min a 24 h), grava em system_settings e deixa auditoria com o antes e o depois.
 */
export async function saveResponseGuardSettingsAction(input: unknown): Promise<ResponseGuardSaveResult> {
  try {
    const context = await getRequiredTenantContext();
    if (context.role !== "director") return { ok: false, message: "Só o diretor altera o vigia de resposta." };
    const result = validateResponseGuardSettings(input);
    if (!result.ok) return { ok: false, message: result.error };
    const key = responseGuardSettingKey(context.tenantId);
    const previous = parseResponseGuardSettings(await getSystemSetting(key).catch(() => null));
    await setSystemSetting(key, serializeResponseGuardSettings(result.data));
    await getDatabase().insert(schema.auditLogs).values({
      id: randomUUID(),
      userId: context.userId,
      entidade: "tenant",
      entidadeId: context.tenantId,
      acao: "response_guard.settings_updated",
      metadata: { previous, next: result.data },
    });
    return { ok: true, settings: result.data };
  } catch {
    return { ok: false, message: "Não deu para salvar o vigia de resposta agora." };
  }
}
