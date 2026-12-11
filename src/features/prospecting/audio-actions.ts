"use server";

/**
 * Áudio para a empresa (quadros 13 e 14 do artifact "Marketing · Prospecção", aprovados em 11/12/2026): o diretor ou
 * gestor escreve o que a voz fala, ouve e só então envia pelo WhatsApp da empresa. A voz é do ElevenLabs da empresa
 * (a mesma conta da Voz do Sasá); a key só é aberta aqui no servidor e nunca volta para a tela nem para o log.
 */
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { ElevenLabsError, elevenLabsSpeechOgg, listElevenLabsVoices } from "@/features/sasa-voice/elevenlabs";
import { charsLeftToday, voiceFailureReason } from "@/features/sasa-voice/rules";
import { addVoiceUsage, decryptVoiceKey, readVoiceConfig, voiceUsageToday } from "@/features/sasa-voice/store";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { getDatabase } from "@/shared/db";

import { canProspect } from "./core";
import { AUDIO_MAX_CHARS, DEFAULT_SIGNER, isOggOpus, prospectingVoices } from "./outreach-core";
import { sendAudioToTarget, sendToTarget } from "./outreach-service";
import { isMissingTable, prospectingCampaigns, prospectingMessages, prospectingTargets } from "./store";

const PATH = "/marketing/prospeccao";
type Fail = { ok: false; reason: string; code?: "no_voice" | "limit" };
export type ProspectVoice = { id: string; name: string; sub: string };
export type AudioSetup = { ok: true; connected: boolean; voiceName: string | null; leftToday: number } | Fail;

async function guard() {
  const context = await getRequiredTenantContext();
  if (!canProspect(context.role, context.jobTitle)) return { context: null, denied: "Só diretor ou gestor mexe na Prospecção." } as const;
  return { context, denied: null } as const;
}

function failure(error: unknown, fallback: string): Fail {
  if (isMissingTable(error) || (error instanceof Error && /column .* does not exist/.test(error.message))) return { ok: false, reason: "Falta rodar a migração 0264 neste servidor." };
  console.error("[prospecting-audio] action failed", error instanceof ElevenLabsError ? error.status : error instanceof Error ? error.message.slice(0, 160) : "unknown");
  return { ok: false, reason: fallback };
}

async function loadTarget(tenantId: string, id: string) {
  const db = getDatabase();
  const [target] = await db.select().from(prospectingTargets).where(and(eq(prospectingTargets.id, id), eq(prospectingTargets.tenantId, tenantId))).limit(1);
  if (!target) return null;
  const [campaign] = await db.select().from(prospectingCampaigns).where(eq(prospectingCampaigns.id, target.campaignId)).limit(1);
  return campaign ? { target, campaign } : null;
}

const voiceLabel = (v: { gender?: string | null; language: string | null; accent?: string | null }) =>
  [v.gender?.toLowerCase() === "female" ? "feminina" : null, /^pt|portugu/i.test(v.language ?? "") ? "português" : v.language].filter(Boolean).join(", ");

/** Abre a voz da empresa: sem conta ElevenLabs conectada, devolve o aviso do quadro 14. */
async function openVoice(tenantId: string) {
  const config = await readVoiceConfig(tenantId);
  if (!config) return null;
  return { config, apiKey: decryptVoiceKey(config) };
}

/** Qual voz fala: a escolhida na Abordagem, senão a primeira feminina em português da conta. */
async function pickVoice(apiKey: string, chosen: { voiceId?: string | null; voiceName?: string | null } | null) {
  if (chosen?.voiceId) return { id: chosen.voiceId, name: chosen.voiceName ?? "Voz escolhida" };
  const first = prospectingVoices(await listElevenLabsVoices(apiKey))[0];
  return first ? { id: first.id, name: first.name } : null;
}

/** O que o painel do áudio precisa saber antes de gerar: voz conectada, qual voz e quanto sobra hoje. */
export async function audioSetupAction(input: unknown): Promise<AudioSetup> {
  const parsed = z.object({ id: z.string().uuid() }).safeParse(input);
  if (!parsed.success) return { ok: false, reason: "Empresa inválida." };
  try {
    const { context, denied } = await guard();
    if (!context) return { ok: false, reason: denied };
    const found = await loadTarget(context.tenantId, parsed.data.id);
    if (!found) return { ok: false, reason: "Empresa não encontrada." };
    const config = await readVoiceConfig(context.tenantId);
    const left = charsLeftToday(await voiceUsageToday(context.tenantId, context.userId).catch(() => 0));
    return { ok: true, connected: Boolean(config), voiceName: found.campaign.outreach?.voiceName ?? null, leftToday: left };
  } catch (error) {
    return failure(error, "Não consegui abrir o áudio agora.");
  }
}

/** Só o texto tem mensagem própria; o resto (empresa inválida) vira uma frase em português. */
const textIssue = (issues: Array<{ path: PropertyKey[]; message: string }>) => {
  const issue = issues.find((i) => i["path"][0] === "text");
  return issue ? issue.message : "Empresa inválida.";
};
const textSchema = z.string().trim().min(10, "Escreva o que a voz vai falar.").max(AUDIO_MAX_CHARS, `Até ${AUDIO_MAX_CHARS} caracteres.`);

/** Gera o áudio (OGG/Opus) para ouvir antes de enviar. Conta na cota diária de voz de quem gerou. */
export async function generateAudioAction(input: unknown): Promise<{ ok: true; audio: string; voiceName: string } | Fail> {
  const parsed = z.object({ id: z.string().uuid(), text: textSchema }).safeParse(input);
  if (!parsed.success) return { ok: false, reason: textIssue(parsed.error.issues) };
  try {
    const { context, denied } = await guard();
    if (!context) return { ok: false, reason: denied };
    const found = await loadTarget(context.tenantId, parsed.data.id);
    if (!found) return { ok: false, reason: "Empresa não encontrada." };
    const voice = await openVoice(context.tenantId);
    if (!voice) return { ok: false, code: "no_voice", reason: "A voz não está conectada." };
    const text = parsed.data.text;
    const left = charsLeftToday(await voiceUsageToday(context.tenantId, context.userId).catch(() => 0));
    if (left < text.length) return { ok: false, code: "limit", reason: "O limite de voz de hoje acabou." };
    const chosen = await pickVoice(voice.apiKey, found.campaign.outreach ?? null);
    if (!chosen) return { ok: false, reason: "A conta do ElevenLabs não tem voz feminina. Adicione uma voz lá e tente de novo." };
    const bytes = await elevenLabsSpeechOgg(voice.apiKey, chosen.id, text);
    if (!isOggOpus(bytes)) return { ok: false, reason: "O ElevenLabs devolveu o áudio num formato que o WhatsApp não toca." };
    await addVoiceUsage(context.tenantId, context.userId, text.length).catch(() => undefined);
    return { ok: true, audio: Buffer.from(bytes).toString("base64"), voiceName: chosen.name };
  } catch (error) {
    if (error instanceof ElevenLabsError) return { ok: false, reason: voiceFailureReason(error.status) };
    return failure(error, "Não consegui gerar o áudio agora.");
  }
}

/** Manda o áudio ouvido. O texto vai junto e fica na conversa como "o que foi falado". */
export async function sendAudioAction(input: unknown): Promise<{ ok: true; message: string } | Fail> {
  const parsed = z.object({ id: z.string().uuid(), text: textSchema, audio: z.string().min(100).max(1_400_000).regex(/^[A-Za-z0-9+/]+=*$/) }).safeParse(input);
  if (!parsed.success) return { ok: false, reason: "Gere e ouça o áudio antes de enviar." };
  if (!isOggOpus(Buffer.from(parsed.data.audio.slice(0, 400), "base64"))) return { ok: false, reason: "Gere o áudio de novo antes de enviar." };
  try {
    const { context, denied } = await guard();
    if (!context) return { ok: false, reason: denied };
    const found = await loadTarget(context.tenantId, parsed.data.id);
    if (!found) return { ok: false, reason: "Empresa não encontrada." };
    if (found.target.stage === "closed" && found.target.closedReason === "opt_out") return { ok: false, reason: "A empresa pediu para não receber mais mensagens." };
    const failed = await sendAudioToTarget(found.target, found.campaign, { audio: parsed.data.audio, transcript: parsed.data.text, author: `user:${context.userId}` });
    if (failed) return { ok: false, reason: failed.unavailable ? "O número da empresa está desconectado. Reconecte em Integrações, WhatsApp." : "O WhatsApp não aceitou o áudio." };
    revalidatePath(PATH, "layout");
    return { ok: true, message: "Áudio enviado." };
  } catch (error) {
    return failure(error, "Não consegui mandar o áudio agora.");
  }
}

/** Não deu para gerar o áudio: o mesmo texto vai como mensagem escrita, assinada pela mesma pessoa. */
export async function sendScriptAsTextAction(input: unknown): Promise<{ ok: true; message: string } | Fail> {
  const parsed = z.object({ id: z.string().uuid(), text: textSchema }).safeParse(input);
  if (!parsed.success) return { ok: false, reason: textIssue(parsed.error.issues) };
  try {
    const { context, denied } = await guard();
    if (!context) return { ok: false, reason: denied };
    const found = await loadTarget(context.tenantId, parsed.data.id);
    if (!found) return { ok: false, reason: "Empresa não encontrada." };
    if (found.target.stage === "closed" && found.target.closedReason === "opt_out") return { ok: false, reason: "A empresa pediu para não receber mais mensagens." };
    const failed = await sendToTarget(found.target, found.campaign, { body: parsed.data.text, author: `user:${context.userId}`, kind: "human" });
    if (failed) return { ok: false, reason: failed.unavailable ? "O número da empresa está desconectado. Reconecte em Integrações, WhatsApp." : "O WhatsApp não aceitou a mensagem." };
    revalidatePath(PATH, "layout");
    return { ok: true, message: "Mensagem enviada." };
  } catch (error) {
    return failure(error, "Não consegui mandar agora.");
  }
}

/** Toca de novo um áudio que já foi para a empresa. */
export async function loadAudioAction(input: unknown): Promise<{ ok: true; audio: string } | Fail> {
  const parsed = z.object({ messageId: z.string().min(1).max(80) }).safeParse(input);
  if (!parsed.success) return { ok: false, reason: "Áudio inválido." };
  try {
    const { context, denied } = await guard();
    if (!context) return { ok: false, reason: denied };
    const [row] = await getDatabase().select({ audio: prospectingMessages.audio }).from(prospectingMessages)
      .where(and(eq(prospectingMessages.id, parsed.data.messageId), eq(prospectingMessages.tenantId, context.tenantId))).limit(1);
    if (!row?.audio) return { ok: false, reason: "Este áudio não está mais guardado." };
    return { ok: true, audio: row.audio };
  } catch (error) {
    return failure(error, "Não consegui tocar o áudio agora.");
  }
}

/** Vozes da gaveta Abordagem: femininas, português primeiro. */
export async function listProspectVoicesAction(): Promise<{ ok: true; connected: boolean; voices: ProspectVoice[] } | Fail> {
  try {
    const { context, denied } = await guard();
    if (!context) return { ok: false, reason: denied };
    const voice = await openVoice(context.tenantId);
    if (!voice) return { ok: true, connected: false, voices: [] };
    const voices = prospectingVoices(await listElevenLabsVoices(voice.apiKey)).slice(0, 40);
    return { ok: true, connected: true, voices: voices.map((v) => ({ id: v.id, name: v.name, sub: voiceLabel(v) })) };
  } catch (error) {
    if (error instanceof ElevenLabsError) return { ok: false, reason: voiceFailureReason(error.status) };
    return failure(error, "Não consegui carregar as vozes agora.");
  }
}

/** Frase de teste da voz, com o nome que assina. Conta na cota diária. */
export async function previewVoiceAction(input: unknown): Promise<{ ok: true; audio: string } | Fail> {
  const parsed = z.object({ voiceId: z.string().trim().min(1).max(80).regex(/^[A-Za-z0-9_-]+$/), signer: z.string().trim().max(40).optional() }).safeParse(input);
  if (!parsed.success) return { ok: false, reason: "Escolha uma voz." };
  try {
    const { context, denied } = await guard();
    if (!context) return { ok: false, reason: denied };
    const voice = await openVoice(context.tenantId);
    if (!voice) return { ok: false, code: "no_voice", reason: "A voz não está conectada." };
    const text = `Oi, tudo bem? Aqui é a ${parsed.data.signer?.replace(/[^\p{L} .'-]/gu, "") || DEFAULT_SIGNER}, da Corretora Âncora Saúde.`;
    const left = charsLeftToday(await voiceUsageToday(context.tenantId, context.userId).catch(() => 0));
    if (left < text.length) return { ok: false, code: "limit", reason: "O limite de voz de hoje acabou." };
    const bytes = await elevenLabsSpeechOgg(voice.apiKey, parsed.data.voiceId, text);
    await addVoiceUsage(context.tenantId, context.userId, text.length).catch(() => undefined);
    return { ok: true, audio: Buffer.from(bytes).toString("base64") };
  } catch (error) {
    if (error instanceof ElevenLabsError) return { ok: false, reason: voiceFailureReason(error.status) };
    return failure(error, "Não consegui tocar a voz agora.");
  }
}
