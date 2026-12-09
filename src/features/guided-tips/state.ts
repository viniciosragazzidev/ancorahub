/**
 * O que cada pessoa já viu das dicas, salvo na conta (system_settings, sem migração), para trocar de aparelho sem
 * repetir nada. `off` desliga tudo; "Rever dicas" em Ajustes limpa `seen`.
 */
export type GuidedTipsState = { seen: string[]; off: boolean };

export const EMPTY_GUIDED_TIPS: GuidedTipsState = { seen: [], off: false };

/** Teto de ids guardados: o catálogo tem perto de 130 dicas mais as abas do menu. */
const MAX_SEEN = 400;

export function guidedTipsSettingKey(tenantId: string, userId: string) {
  return `guided_tips:${tenantId}:${userId}`;
}

export function parseGuidedTips(raw: string | null | undefined): GuidedTipsState {
  if (!raw) return { ...EMPTY_GUIDED_TIPS };
  try {
    const value = JSON.parse(raw) as Partial<GuidedTipsState>;
    const seen = Array.isArray(value.seen) ? value.seen.filter((id): id is string => typeof id === "string" && id.length <= 160) : [];
    return { seen: [...new Set(seen)].slice(-MAX_SEEN), off: value.off === true };
  } catch {
    return { ...EMPTY_GUIDED_TIPS };
  }
}

export function withSeen(state: GuidedTipsState, ids: readonly string[]): GuidedTipsState {
  const clean = ids.filter((id) => typeof id === "string" && id.length > 0 && id.length <= 160);
  return { ...state, seen: [...new Set([...state.seen, ...clean])].slice(-MAX_SEEN) };
}

export function serializeGuidedTips(state: GuidedTipsState) {
  return JSON.stringify({ seen: state.seen, off: state.off });
}
