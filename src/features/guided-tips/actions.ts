"use server";

import { getSystemSetting, setSystemSetting } from "@/features/system-settings/queries";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";

import { EMPTY_GUIDED_TIPS, guidedTipsSettingKey, parseGuidedTips, serializeGuidedTips, withSeen, type GuidedTipsState } from "./state";

async function load() {
  const context = await getRequiredTenantContext();
  const key = guidedTipsSettingKey(context.tenantId, context.userId);
  return { key, state: parseGuidedTips(await getSystemSetting(key).catch(() => null)) };
}

/** Dicas guiadas (08/12/2026): estado da própria pessoa. Falhou a leitura, nenhuma dica aparece. */
export async function getGuidedTipsStateAction(): Promise<GuidedTipsState> {
  try {
    return (await load()).state;
  } catch {
    return { ...EMPTY_GUIDED_TIPS, off: true };
  }
}

export async function markGuidedTipsSeenAction(ids: string[]): Promise<{ success: boolean }> {
  try {
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > 20) return { success: false };
    const { key, state } = await load();
    await setSystemSetting(key, serializeGuidedTips(withSeen(state, ids)));
    return { success: true };
  } catch {
    return { success: false };
  }
}

export async function setGuidedTipsOffAction(off: boolean): Promise<{ success: boolean; state?: GuidedTipsState; message?: string }> {
  try {
    const { key, state } = await load();
    const next = { ...state, off: off === true };
    await setSystemSetting(key, serializeGuidedTips(next));
    return { success: true, state: next };
  } catch {
    return { success: false, message: "Não foi possível salvar." };
  }
}

export async function resetGuidedTipsAction(): Promise<{ success: boolean; state?: GuidedTipsState; message?: string }> {
  try {
    const { key } = await load();
    const next = { seen: [], off: false };
    await setSystemSetting(key, serializeGuidedTips(next));
    return { success: true, state: next };
  } catch {
    return { success: false, message: "Não foi possível voltar as dicas." };
  }
}
