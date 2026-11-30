import { z } from "zod";

/**
 * "Ninguém fica sem resposta" (27/11/2026): configuração por empresa do vigia único de cliente esperando.
 * Puro, sem I/O. Fica em system_settings (`response_guard_<tenantId>`). Ausente = ligado com os padrões abaixo,
 * aprovados pelo usuário em 27/11 (caso Jane Lidia: 8 mensagens sem resposta em 2 dias).
 * Tempos em minutos úteis (seg a sex, 8h às 18h).
 */
export type ResponseGuardSettings = {
  enabled: boolean;
  /** Aviso ao corretor. */
  brokerMinutes: number;
  /** Segundo aviso ao corretor e aviso ao supervisor e ao gestor da unidade. */
  teamMinutes: number;
  /** Aviso à direção, com Assumir e Redistribuir. */
  directorMinutes: number;
  /** Redistribuição automática pela fila (sem o corretor antigo). */
  redistributeMinutes: number;
  autoRedistribute: boolean;
  /** Fora do horário: a IA responde uma vez acolhendo e avisando que o corretor vai responder, sem prometer horário. */
  afterHoursReply: boolean;
};

export const DEFAULT_RESPONSE_GUARD_SETTINGS: ResponseGuardSettings = {
  enabled: true,
  brokerMinutes: 15,
  teamMinutes: 45,
  directorMinutes: 120,
  redistributeMinutes: 240,
  autoRedistribute: true,
  afterHoursReply: true,
};

const minutes = z.number().int().min(5).max(24 * 60);

const schema = z.object({
  enabled: z.boolean(),
  brokerMinutes: minutes,
  teamMinutes: minutes,
  directorMinutes: minutes,
  redistributeMinutes: minutes,
  autoRedistribute: z.boolean(),
  afterHoursReply: z.boolean(),
}).refine((value) => value.brokerMinutes < value.teamMinutes && value.teamMinutes < value.directorMinutes && value.directorMinutes < value.redistributeMinutes, {
  message: "Os tempos precisam crescer: corretor, equipe, direção e redistribuição.",
});

export function responseGuardSettingKey(tenantId: string) {
  return `response_guard_${tenantId}`;
}

/** Valor salvo inválido ou parcial cai nos padrões, campo a campo; ausente = padrões (ligado). */
export function parseResponseGuardSettings(raw: string | null | undefined): ResponseGuardSettings {
  if (!raw) return { ...DEFAULT_RESPONSE_GUARD_SETTINGS };
  try {
    const merged = { ...DEFAULT_RESPONSE_GUARD_SETTINGS, ...(JSON.parse(raw) as Partial<ResponseGuardSettings>) };
    const parsed = schema.safeParse(merged);
    return parsed.success ? parsed.data : { ...DEFAULT_RESPONSE_GUARD_SETTINGS };
  } catch {
    return { ...DEFAULT_RESPONSE_GUARD_SETTINGS };
  }
}

/** Valida o que a tela manda salvar. Erro com mensagem em pt-BR. */
export function validateResponseGuardSettings(input: unknown): { ok: true; data: ResponseGuardSettings } | { ok: false; error: string } {
  const parsed = schema.safeParse(input);
  if (parsed.success) return { ok: true, data: parsed.data };
  return { ok: false, error: parsed.error.issues[0]?.message ?? "Configuração inválida." };
}

export function serializeResponseGuardSettings(settings: ResponseGuardSettings) {
  return JSON.stringify(settings);
}
