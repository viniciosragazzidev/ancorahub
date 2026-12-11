import "server-only";

import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { z } from "zod";

import { runGateway } from "@/features/ai-gateway/gateway";
import { publishNotification } from "@/features/notifications/send-push-helper";
import { companyNumberUsable } from "@/features/team-notices/decision";
import { DELIVERY_LIMITS } from "@/features/team-notices/guard";
import { recordCompanyNumberFailure, recordCompanyNumberSuccess, reserveCompanyNumberSlot } from "@/features/team-notices/service";
import { phoneHash } from "@/features/waha-cadence/contract";
import { sendWahaRelayMessage, sendWahaRelayVoice } from "@/features/waha-cadence/relay-client";
import { TENANT_CHANNEL_CONNECTED_STATUSES } from "@/features/waha-cadence/tenant-channel-routing";
import { getDatabase, schema } from "@/shared/db";
import { withJobLease } from "@/shared/db/job-lease";

import { estimateLives, livesText } from "./core";
import {
  coldGapMs, DEFAULT_GAP, DEFAULT_SIGNER, FIRST_VARIANTS, REMINDER_VARIANTS, variantOf, firstOutreachMessage, freeSlots, inSendWindow, isOptOut, OPT_OUT_REPLY, outreachDestination, phoneTail, reminderMessage,
  slotLong, slotShort, spClock, WANTS_PERSON_REPLY, type GapId, type MeetingFacts,
} from "./outreach-core";
import { isMissingTable, prospectingCampaigns, prospectingMessages, prospectingTargets, type CampaignRow, type TargetRow } from "./store";

/** Intervalo mínimo entre duas mensagens frias do mesmo número (fora as respostas a quem escreveu). */
const REMIND_AFTER_MS = 3 * 86_400_000;
const CLOSE_AFTER_REMINDER_MS = 4 * 86_400_000;
const REPLIES_PER_TICK = 4;
const PROSPECTING_URL = "/marketing/prospeccao";

// ---------- número da empresa ----------

export type CompanyNumber = { id: string; label: string; phone: string; connected: boolean; pausedUntil: Date | null };

/** Os números WAHA da empresa (escopo tenant), para escolher na gaveta Abordagem. */
export async function listCompanyNumbers(tenantId: string): Promise<CompanyNumber[]> {
  const rows = await getDatabase().select({
    id: schema.wahaNumbers.id, label: schema.wahaNumbers.label, phone: schema.wahaNumbers.displayPhoneNumber,
    status: schema.wahaNumbers.status, pausedUntil: schema.wahaNumbers.pausedUntil,
  }).from(schema.wahaNumbers)
    .where(and(eq(schema.wahaNumbers.tenantId, tenantId), eq(schema.wahaNumbers.scope, "tenant")))
    .orderBy(desc(schema.wahaNumbers.createdAt));
  return rows.map((row) => ({
    id: row.id,
    label: row.label?.trim() || "WhatsApp da empresa",
    phone: row.phone,
    connected: TENANT_CHANNEL_CONNECTED_STATUSES.includes(row.status),
    pausedUntil: row.pausedUntil,
  }));
}

async function loadNumber(tenantId: string, id: string) {
  const [row] = await getDatabase().select({
    id: schema.wahaNumbers.id, relaySessionId: schema.wahaNumbers.relaySessionId, status: schema.wahaNumbers.status, pausedUntil: schema.wahaNumbers.pausedUntil, lastSentAt: schema.wahaNumbers.lastSentAt,
  }).from(schema.wahaNumbers).where(and(eq(schema.wahaNumbers.id, id), eq(schema.wahaNumbers.tenantId, tenantId))).limit(1);
  return row ?? null;
}

type SendResult = { ok: true; messageId: string | null } | { ok: false; error: string; unavailable?: boolean };

/** Manda pelo WhatsApp da empresa. `coldGap` espera a vez do número (intervalo sorteado entre mensagens frias). */
export async function sendCompanyMessage(input: { tenantId: string; wahaNumberId: string; destination: string; body: string; idempotencyKey: string; coldGap?: GapId }): Promise<SendResult> {
  const number = await loadNumber(input.tenantId, input.wahaNumberId);
  const now = new Date();
  if (!number || !companyNumberUsable({ id: number.id, connected: TENANT_CHANNEL_CONNECTED_STATUSES.includes(number.status), pausedUntil: number.pausedUntil }, now).usable) {
    return { ok: false, error: "O número da empresa está desconectado ou pausado.", unavailable: true };
  }
  if (input.coldGap) {
    // 11/12/2026: o número da empresa também manda os avisos da equipe, e cada aviso movia lastSentAt; a espera
    // de 5 a 10 min nunca vencia. A espera fria conta da última mensagem fria da Prospecção; o número só pede a
    // folga curta dos avisos, para duas mensagens não saírem juntas.
    const [last] = await getDatabase().select({ at: sql<Date | null>`max(${prospectingMessages.createdAt})` }).from(prospectingMessages)
      .where(and(eq(prospectingMessages.tenantId, input.tenantId), eq(prospectingMessages.direction, "out"), inArray(prospectingMessages.kind, ["first", "reminder"])));
    const lastCold = last?.at ? new Date(last.at) : null;
    if (lastCold && now.getTime() - lastCold.getTime() < coldGapMs(input.coldGap, lastCold)) return { ok: false, error: "slot", unavailable: true };
    if (!(await reserveCompanyNumberSlot(number.id, DELIVERY_LIMITS.companyNumber.gapMs, now))) return { ok: false, error: "slot", unavailable: true };
  }
  try {
    const sent = await sendWahaRelayMessage({ idempotencyKey: input.idempotencyKey, sessionId: number.relaySessionId, destination: input.destination, body: input.body, humanize: true });
    await recordCompanyNumberSuccess(number.id).catch(() => undefined);
    return { ok: true, messageId: sent.messageId ?? null };
  } catch (error) {
    await recordCompanyNumberFailure(number.id).catch(() => undefined);
    return { ok: false, error: error instanceof Error ? error.message.slice(0, 160) : "Falha no envio" };
  }
}

async function recordMessage(target: Pick<TargetRow, "id" | "tenantId">, input: { direction: "in" | "out"; author: string; kind: string; body: string; providerMessageId?: string | null; at?: Date; audio?: string | null }) {
  const at = input.at ?? new Date();
  const inserted = await getDatabase().insert(prospectingMessages).values({
    id: randomUUID(), tenantId: target.tenantId, targetId: target.id, direction: input.direction, author: input.author, kind: input.kind,
    body: input.body, providerMessageId: input.providerMessageId ?? null, audio: input.audio ?? null, createdAt: at,
  }).onConflictDoNothing().returning({ id: prospectingMessages.id });
  return inserted.length > 0;
}

/** Manda e grava uma mensagem da conversa. Devolve o erro, ou null quando saiu. */
export async function sendToTarget(target: TargetRow, campaign: CampaignRow, input: { body: string; author: string; kind: string; cold?: boolean }) {
  const settings = campaign.outreach;
  const destination = target.contactPhone ?? outreachDestination(target);
  if (!settings || !destination) return { error: "Sem telefone para mandar.", unavailable: false };
  const id = randomUUID();
  const result = await sendCompanyMessage({ tenantId: target.tenantId, wahaNumberId: settings.wahaNumberId, destination, body: input.body, idempotencyKey: `prosp:${target.id}:${id}`, coldGap: input.cold ? settings.gap ?? DEFAULT_GAP : undefined });
  if (!result.ok) return { error: result.error, unavailable: Boolean(result.unavailable) };
  const now = new Date();
  await recordMessage(target, { direction: "out", author: input.author, kind: input.kind, body: input.body, providerMessageId: result.messageId, at: now });
  await getDatabase().update(prospectingTargets).set({ contactPhone: destination, lastMessageAt: now, lastMessagePreview: input.body.slice(0, 160), updatedAt: now }).where(eq(prospectingTargets.id, target.id));
  return null;
}

/**
 * Áudio para a empresa (quadro 13): sai como mensagem de voz pelo número da empresa, sem esperar a vez das
 * mensagens frias, e fica gravado com o texto falado. Devolve o erro, ou null quando saiu.
 */
export async function sendAudioToTarget(target: TargetRow, campaign: CampaignRow, input: { audio: string; transcript: string; author: string }) {
  const settings = campaign.outreach;
  const destination = target.contactPhone ?? outreachDestination(target);
  if (!settings || !destination) return { error: "Sem telefone para mandar.", unavailable: false };
  const number = await loadNumber(target.tenantId, settings.wahaNumberId);
  if (!number || !companyNumberUsable({ id: number.id, connected: TENANT_CHANNEL_CONNECTED_STATUSES.includes(number.status), pausedUntil: number.pausedUntil }, new Date()).usable) {
    return { error: "O número da empresa está desconectado ou pausado.", unavailable: true };
  }
  const id = randomUUID();
  let messageId: string | null = null;
  try {
    messageId = (await sendWahaRelayVoice({ idempotencyKey: `prosp:${target.id}:${id}`, sessionId: number.relaySessionId, destination, data: input.audio })).messageId;
    await recordCompanyNumberSuccess(number.id).catch(() => undefined);
  } catch (error) {
    await recordCompanyNumberFailure(number.id).catch(() => undefined);
    return { error: error instanceof Error ? error.message.slice(0, 160) : "Falha no envio", unavailable: false };
  }
  const now = new Date();
  await recordMessage(target, { direction: "out", author: input.author, kind: "audio", body: input.transcript, providerMessageId: messageId, at: now, audio: input.audio });
  await getDatabase().update(prospectingTargets).set({ contactPhone: destination, lastMessageAt: now, lastMessagePreview: `Áudio: ${input.transcript}`.slice(0, 160), updatedAt: now }).where(eq(prospectingTargets.id, target.id));
  return null;
}

// ---------- avisos ----------

async function teamRecipients(campaign: CampaignRow) {
  const directors = await getDatabase().select({ userId: schema.tenantMemberships.userId }).from(schema.tenantMemberships)
    .where(and(eq(schema.tenantMemberships.tenantId, campaign.tenantId), eq(schema.tenantMemberships.role, "director"), eq(schema.tenantMemberships.status, "active")));
  return [...new Set([campaign.createdBy, ...directors.map((d) => d.userId)].filter((id): id is string => Boolean(id)))];
}

async function notifyTeam(campaign: CampaignRow, input: { key: string; title: string; message: string; recipients?: string[] }) {
  const recipients = input.recipients ?? await teamRecipients(campaign);
  for (const userId of recipients) {
    await publishNotification({
      capability: "prospecting_outreach",
      tenantId: campaign.tenantId,
      recipientUserId: userId,
      type: "prospecting_outreach",
      title: input.title,
      message: input.message,
      url: `${PROSPECTING_URL}/${campaign.id}`,
      tag: `prospecting:${input.key}`,
      idempotencyKey: `prospecting:${input.key}:${userId}`,
    }).catch((error) => console.warn("[prospecting] notify failed", error instanceof Error ? error.message.slice(0, 120) : "unknown"));
  }
}

// ---------- IA ----------

const turnSchema = z.object({
  reply: z.string().max(700),
  action: z.enum(["continue", "book", "opt_out", "not_interested", "wants_person"]),
  slot: z.string().nullable().optional(),
  mode: z.enum(["call", "video"]).nullable().optional(),
  contactName: z.string().max(80).nullable().optional(),
  contactRole: z.string().max(60).nullable().optional(),
  livesHint: z.string().max(120).nullable().optional(),
  summary: z.string().max(500),
});
type Turn = z.infer<typeof turnSchema>;

const systemPrompt = (signer: string) => `Você é ${signer}, representante comercial da Corretora Âncora Saúde, corretora de planos de saúde no Rio de Janeiro. Assine sempre como ${signer}.
Você conversa pelo WhatsApp com uma empresa que a Âncora encontrou no Google Maps e aprovou para contato.
Seu único objetivo é marcar uma conversa de 15 minutos, por ligação ou videochamada (a empresa escolhe), entre a empresa e um especialista da Âncora, para apresentar uma simulação de plano de saúde empresarial para a equipe.

Como escrever:
- Escreva como uma representante experiente e acolhedora escreve no WhatsApp: calorosa, gentil, segura e profissional. Mostre que se importa com a empresa e com a equipe dela, agradeça a atenção e trate a pessoa pelo nome quando souber. Português do Brasil, frases curtas, no máximo 3 frases curtas e uma pergunta por mensagem; se a resposta tiver duas ideias, separe em parágrafos com uma linha em branco. Nunca use travessão, nunca use listas. Use emojis com leveza, no máximo um por mensagem (😊, 👋, 💙, 🙏, 📅), e nenhum quando a pessoa estiver irritada ou pedir para sair.
- Não se apresente como assistente, robô ou IA, e não fale de sistema ou automação. Se a pessoa perguntar diretamente se está falando com um robô ou uma IA, não minta: diga que é a assistente digital da Âncora, que cuida da agenda dos especialistas, e que quem faz a simulação é uma pessoa da equipe.
- Use o que a empresa disse. Se ela citou o nome, o número de pessoas ou um problema, retome isso na resposta. Nunca repita a mesma frase de uma mensagem anterior.
- Seja convincente com fatos, sem pressão: plano empresarial costuma sair bem mais barato que o individual; plano de saúde ajuda a atrair e segurar bons funcionários; a Âncora compara as principais operadoras e a simulação é sem compromisso.
- Objeções comuns: se já têm plano, ofereça comparar para ver se dá para pagar menos ou melhorar a cobertura; se acham caro, lembre que o empresarial costuma sair abaixo do individual e que a simulação não custa nada; se pedirem para mandar por aqui, explique que o valor depende das idades e que em 15 minutos o especialista já traz os números; se pedirem para falar depois, ofereça um horário da lista.

Regras:
- Nunca invente preço, operadora, cobertura ou carência. Se perguntarem valor, diga que depende da idade das pessoas e da operadora, e que a conversa já traz os números.
- Ofereça só os horários da lista HORÁRIOS LIVRES, no máximo 2 por mensagem, escritos por extenso (ex.: "quinta às 14h"). Nunca ofereça outro horário.
- Pergunte se prefere ligação ou vídeo, e com quem falar (nome e função), se ainda não souber.
- Quando a empresa aceitar um horário da lista e você souber se é ligação ou vídeo, use action "book", com "slot" igual ao código do horário (ex.: "S3"), "mode", e confirme na resposta o dia e a hora. Não precisa esperar o nome para marcar.
- Se já houver REUNIÃO MARCADA e a empresa pedir outro horário, ofereça novos horários da lista e use "book" quando aceitarem.
- Se pedirem para não receber mensagens, use "opt_out" e responda só que não vai mais mandar mensagens.
- Se disserem que não têm interesse, agradeça em uma frase e use "not_interested".
- Se pedirem para falar com uma pessoa, fizerem pergunta que você não sabe responder, ou ficarem irritados, use "wants_person" e diga que um colega da Âncora fala com eles em seguida.
- Resposta automática da empresa (menu, opções numeradas, "escolha a unidade", horário de funcionamento, cardápio, link de pedido, "em breve retornaremos"): não responda ao menu. Na primeira vez, peça em uma frase curta para passar a mensagem a quem cuida da equipe ou dos benefícios (dono, gerente ou RH). Se você já pediu isso e chegou outra resposta automática, deixe "reply" vazio e use "continue".
- Mensagens marcadas [áudio], [imagem] ou [figurinha]: você não ouve nem vê. Peça com gentileza para escrever, salvo se der para seguir sem.
- "summary": 1 ou 2 frases com o que a empresa contou (se já tem plano, quantas pessoas, quem decide), para a equipe ler.
- "livesHint": quantas pessoas a empresa disse ter, se disse (ex.: "14 funcionários, disse a empresa"), senão null.`;

function historyText(messages: Array<{ direction: string; author: string; kind?: string; body: string; createdAt: Date }>) {
  // Áudio mandado por alguém da Âncora sai na voz e no nome de quem assina: para a IA, foi ela quem falou.
  const who = (m: { direction: string; author: string; kind?: string }) => m.direction === "in" ? "EMPRESA" : m.kind === "audio" ? "VOCÊ (áudio de voz)" : m.author === "sasa" ? "VOCÊ" : "ÂNCORA (pessoa)";
  return messages.map((m) => `[${slotShort(m.createdAt).replace(/,.*/, "")} ${spClock(m.createdAt).hour}h${String(spClock(m.createdAt).minute).padStart(2, "0")}] ${who(m)}: ${m.body}`).join("\n");
}

async function decide(campaign: CampaignRow, target: TargetRow, slots: Date[]): Promise<Turn | null> {
  const messages = await getDatabase().select({ id: prospectingMessages.id, direction: prospectingMessages.direction, author: prospectingMessages.author, kind: prospectingMessages.kind, body: prospectingMessages.body, createdAt: prospectingMessages.createdAt }).from(prospectingMessages).where(eq(prospectingMessages.targetId, target.id)).orderBy(desc(prospectingMessages.createdAt)).limit(30);
  const lives = estimateLives(target.company ?? null);
  const context = [
    `EMPRESA: ${target.name}${target.ramo ? ` (${target.ramo})` : ""}${target.bairro ? `, ${target.bairro}` : ""}. ${lives ? `Estimativa: ${livesText(lives)} pessoas.` : ""}`,
    target.meeting ? `REUNIÃO MARCADA: ${slotLong(target.meeting.at)}, ${target.meeting.mode === "video" ? "vídeo" : "ligação"}.` : "REUNIÃO MARCADA: nenhuma.",
    `AGORA: ${slotLong(new Date())}.`,
    `HORÁRIOS LIVRES:\n${slots.map((s, i) => `S${i + 1}: ${slotLong(s)}`).join("\n") || "nenhum (diga que vai confirmar um horário e use wants_person)"}`,
    `CONVERSA (mais antiga primeiro):\n${historyText(messages.reverse())}`,
  ].join("\n\n");
  const result = await runGateway({
    profile: "interpreter",
    purpose: "prospecting_outreach",
    tenantId: campaign.tenantId,
    userId: campaign.createdBy ?? "system",
    messages: [{ role: "system", content: systemPrompt(campaign.outreach?.signer?.trim() || DEFAULT_SIGNER) }, { role: "user", content: context }],
    schema: turnSchema,
    maxTokens: 900,
    temperature: 0.3,
    timeoutMs: 25_000,
    totalTimeoutMs: 45_000,
    retryAnthropicHaikuOnTransient: true,
    sensitive: true,
  });
  if (!result.ok) {
    console.warn("[prospecting] model_failed", { targetId: target.id, reason: result.reason });
    return null;
  }
  return result.value;
}

async function bookedSlots(tenantId: string, exceptTargetId: string) {
  const rows = await getDatabase().select({ meeting: prospectingTargets.meeting }).from(prospectingTargets)
    .where(and(eq(prospectingTargets.tenantId, tenantId), isNotNull(prospectingTargets.meeting), eq(prospectingTargets.stage, "interested"), sql`${prospectingTargets.id} <> ${exceptTargetId}`));
  return rows.map((r) => new Date(r.meeting!.at));
}

async function closeTarget(target: TargetRow, reason: "opt_out" | "not_interested" | "no_reply") {
  const now = new Date();
  await getDatabase().update(prospectingTargets).set({ stage: "closed", closedReason: reason, replyDueAt: null, alert: null, decidedAt: now, updatedAt: now }).where(eq(prospectingTargets.id, target.id));
  if (reason === "opt_out" && target.contactPhone) {
    await getDatabase().insert(schema.wahaSuppressions).values({ id: randomUUID(), phoneHash: phoneHash(target.contactPhone), reason: "opt_out", source: "prospecting" }).onConflictDoNothing();
  }
}

/** A Sasá responde uma empresa que escreveu. */
async function replyTo(target: TargetRow, campaign: CampaignRow) {
  const db = getDatabase();
  const now = new Date();
  const settings = campaign.outreach!;

  // Trava contra conversa robô com robô: 3 respostas da Sasá em 30 min sem marcar nada, ela para e avisa a equipe.
  const recent = await db.select({ id: prospectingMessages.id }).from(prospectingMessages).where(and(
    eq(prospectingMessages.targetId, target.id), eq(prospectingMessages.author, "sasa"), eq(prospectingMessages.kind, "reply"),
    gte(prospectingMessages.createdAt, new Date(now.getTime() - 30 * 60_000)),
  )).limit(3);
  if (recent.length >= 3 && !target.meeting) {
    await db.update(prospectingTargets).set({ replyDueAt: null, alert: "wants_person", alertAt: now, updatedAt: now }).where(eq(prospectingTargets.id, target.id));
    await notifyTeam(campaign, { key: `loop:${target.id}:${spClock(now).dateKey}`, title: `A Sasá parou de responder ${target.name}`, message: "Foram 3 respostas seguidas em 30 min, pode ser um robô de atendimento. Abra a conversa e veja se vale assumir." });
    return;
  }

  const slots = freeSlots(settings.slots, await bookedSlots(target.tenantId, target.id), now, 8);
  const turn = await decide(campaign, target, slots);
  if (!turn) {
    const waiting = target.lastInboundAt ? now.getTime() - target.lastInboundAt.getTime() : 0;
    await db.update(prospectingTargets).set({ replyDueAt: new Date(now.getTime() + 2 * 60_000), ...(waiting > 15 * 60_000 && target.alert !== "ai_down" ? { alert: "ai_down", alertAt: now } : {}) }).where(eq(prospectingTargets.id, target.id));
    if (waiting > 15 * 60_000 && target.alert !== "ai_down") {
      await notifyTeam(campaign, { key: `ai-down:${target.id}:${spClock(now).dateKey}`, title: "A Sasá não está respondendo", message: `${target.name} escreveu e a Sasá não respondeu em 15 min. Abra a conversa para responder.` });
    }
    return;
  }

  let reply = turn.reply.trim();
  if (turn.action === "opt_out") reply = OPT_OUT_REPLY;
  if (turn.action === "wants_person" && !reply) reply = WANTS_PERSON_REPLY;
  const slotIndex = turn.slot ? Number(turn.slot.replace(/\D/g, "")) - 1 : -1;
  const slot = turn.action === "book" && slotIndex >= 0 ? slots[slotIndex] ?? null : null;

  if (reply) {
    const failed = await sendToTarget(target, campaign, { body: reply, author: "sasa", kind: "reply" });
    if (failed) {
      await db.update(prospectingTargets).set({ replyDueAt: new Date(now.getTime() + 3 * 60_000) }).where(eq(prospectingTargets.id, target.id));
      return;
    }
  }

  if (turn.action === "opt_out" || turn.action === "not_interested") {
    await closeTarget(target, turn.action);
    return;
  }
  if (turn.action === "wants_person") {
    await db.update(prospectingTargets).set({ replyDueAt: null, alert: "wants_person", alertAt: now, updatedAt: now }).where(eq(prospectingTargets.id, target.id));
    const last = await db.select({ body: prospectingMessages.body }).from(prospectingMessages).where(and(eq(prospectingMessages.targetId, target.id), eq(prospectingMessages.direction, "in"))).orderBy(desc(prospectingMessages.createdAt)).limit(1);
    await notifyTeam(campaign, { key: `wants-person:${target.id}:${now.toISOString().slice(0, 13)}`, title: `${target.name} quer falar com uma pessoa`, message: last[0] ? `"${last[0].body.slice(0, 120)}" Abra a conversa e assuma.` : "Abra a conversa e assuma." });
    return;
  }
  if (slot && turn.mode) {
    const rebooked = Boolean(target.meeting);
    const meeting: MeetingFacts = {
      at: slot.toISOString(),
      mode: turn.mode,
      contactName: turn.contactName?.trim() || target.meeting?.contactName || null,
      contactRole: turn.contactRole?.trim() || target.meeting?.contactRole || null,
      summary: turn.summary.trim() || target.meeting?.summary || "",
      livesHint: turn.livesHint?.trim() || target.meeting?.livesHint || null,
      bookedAt: now.toISOString(),
    };
    await db.update(prospectingTargets).set({ stage: "interested", meeting, replyDueAt: null, alert: null, updatedAt: now }).where(eq(prospectingTargets.id, target.id));
    const how = meeting.mode === "video" ? "vídeo" : "ligação";
    if (rebooked && target.meetingOwnerId && target.leadId) {
      await db.update(schema.leadTasks).set({ dueAt: slot, updatedAt: now })
        .where(and(eq(schema.leadTasks.leadId, target.leadId), isNull(schema.leadTasks.completedAt), sql`${schema.leadTasks.title} like 'Reunião%'`));
      await notifyTeam(campaign, { key: `meeting:${target.id}:${slot.toISOString()}`, title: "Reunião remarcada", message: `${target.name}, ${slotShort(slot)}, ${how}. Já está na sua agenda.`, recipients: [target.meetingOwnerId] });
    } else {
      await notifyTeam(campaign, { key: `meeting:${target.id}:${slot.toISOString()}`, title: rebooked ? "Reunião remarcada" : "Reunião marcada", message: `${target.name}, ${slotShort(slot)}, ${how}. Escolha quem atende.` });
    }
    return;
  }
  await db.update(prospectingTargets).set({ replyDueAt: null, updatedAt: now, ...(target.alert === "ai_down" ? { alert: null } : {}) }).where(eq(prospectingTargets.id, target.id));
}

// ---------- rodada do job ----------

export type OutreachTick = { replies: number; sent: number; reminded: number; closed: number; failed: number };

async function sentToday(campaignId: string, now: Date) {
  const start = new Date(`${spClock(now).dateKey}T00:00:00-03:00`);
  const [row] = await getDatabase().select({ total: sql<number>`count(*)::int` }).from(prospectingMessages)
    .innerJoin(prospectingTargets, eq(prospectingTargets.id, prospectingMessages.targetId))
    .where(and(eq(prospectingTargets.campaignId, campaignId), inArray(prospectingMessages.kind, ["first", "reminder"]), gte(prospectingMessages.createdAt, start)));
  return Number(row?.total ?? 0);
}

export async function countSentToday(campaignId: string) {
  return sentToday(campaignId, new Date());
}

async function coldStep(campaign: CampaignRow, result: OutreachTick, now: Date) {
  const db = getDatabase();
  const settings = campaign.outreach!;

  // Sem resposta 4 dias depois do lembrete: encerra.
  const stale = await db.select().from(prospectingTargets).where(and(
    eq(prospectingTargets.campaignId, campaign.id), eq(prospectingTargets.stage, "in_conversation"), eq(prospectingTargets.outreachStatus, "reminded"),
    isNull(prospectingTargets.lastInboundAt), lte(prospectingTargets.remindedAt, new Date(now.getTime() - CLOSE_AFTER_REMINDER_MS)),
  )).limit(20);
  for (const target of stale) {
    await closeTarget(target, "no_reply");
    result.closed += 1;
  }

  if (!inSendWindow(settings.window, now)) return;
  if ((await sentToday(campaign.id, now)) >= settings.dailyLimit) return;

  // Lembrete primeiro (quem já recebeu a primeira e não respondeu em 3 dias), depois a próxima aprovada.
  const [remind] = await db.select().from(prospectingTargets).where(and(
    eq(prospectingTargets.campaignId, campaign.id), eq(prospectingTargets.stage, "in_conversation"), eq(prospectingTargets.outreachStatus, "sent"),
    isNull(prospectingTargets.lastInboundAt), lte(prospectingTargets.firstSentAt, new Date(now.getTime() - REMIND_AFTER_MS)), isNull(prospectingTargets.takenOverBy),
  )).orderBy(asc(prospectingTargets.firstSentAt)).limit(1);
  if (remind) {
    const failed = await sendToTarget(remind, campaign, { body: reminderMessage({ signer: settings.signer, variant: variantOf(remind.id, REMINDER_VARIANTS), now }), author: "sasa", kind: "reminder", cold: true });
    if (!failed) {
      await db.update(prospectingTargets).set({ outreachStatus: "reminded", remindedAt: now, updatedAt: now }).where(eq(prospectingTargets.id, remind.id));
      result.reminded += 1;
    }
    return;
  }

  const [next] = await db.select().from(prospectingTargets).where(and(
    eq(prospectingTargets.campaignId, campaign.id), eq(prospectingTargets.stage, "approved"),
    or(isNull(prospectingTargets.outreachStatus), eq(prospectingTargets.outreachStatus, "queued")),
  )).orderBy(desc(prospectingTargets.score), asc(prospectingTargets.decidedAt)).limit(1);
  if (!next) return;
  const destination = outreachDestination(next);
  if (!destination) {
    await db.update(prospectingTargets).set({ outreachStatus: "failed", outreachError: "Sem telefone com WhatsApp", updatedAt: now }).where(eq(prospectingTargets.id, next.id));
    result.failed += 1;
    return;
  }
  // Pediu para sair em outra prospecção: nunca recebe.
  const [blocked] = await db.select({ id: schema.wahaSuppressions.id }).from(schema.wahaSuppressions).where(eq(schema.wahaSuppressions.phoneHash, phoneHash(destination))).limit(1);
  if (blocked) {
    await db.update(prospectingTargets).set({ stage: "closed", closedReason: "opt_out", updatedAt: now }).where(eq(prospectingTargets.id, next.id));
    return;
  }
  const failed = await sendToTarget({ ...next, contactPhone: destination }, campaign, { body: firstOutreachMessage(next.name, { signer: settings.signer, variant: variantOf(next.id, FIRST_VARIANTS), now }), author: "sasa", kind: "first", cold: true });
  if (!failed) {
    await db.update(prospectingTargets).set({ stage: "in_conversation", outreachStatus: "sent", outreachError: null, firstSentAt: now, updatedAt: now }).where(eq(prospectingTargets.id, next.id));
    result.sent += 1;
  } else if (!failed.unavailable) {
    await db.update(prospectingTargets).set({ outreachStatus: "failed", outreachError: failed.error, contactPhone: destination, updatedAt: now }).where(eq(prospectingTargets.id, next.id));
    result.failed += 1;
  }
}

/** Uma rodada da abordagem (job da Prospecção, a cada minuto). */
export async function runOutreachTick(): Promise<OutreachTick> {
  const result: OutreachTick = { replies: 0, sent: 0, reminded: 0, closed: 0, failed: 0 };
  try {
    await withJobLease("prospecting-outreach", 110_000, async () => {
      const db = getDatabase();
      const now = new Date();
      const campaigns = await db.select().from(prospectingCampaigns)
        .where(and(sql`(${prospectingCampaigns.outreach} ->> 'enabled') = 'true'`, sql`${prospectingCampaigns.status} <> 'closed'`));
      const byId = new Map(campaigns.map((c) => [c.id, c]));

      // Respostas: quem escreveu e ninguém assumiu. Entre 8h e 21h; de madrugada espera.
      const hour = spClock(now).hour;
      if (hour >= 8 && hour < 21) {
        const due = await db.select().from(prospectingTargets)
          .where(and(lte(prospectingTargets.replyDueAt, now), isNull(prospectingTargets.takenOverBy), inArray(prospectingTargets.stage, ["in_conversation", "interested"])))
          .orderBy(asc(prospectingTargets.replyDueAt)).limit(REPLIES_PER_TICK);
        for (const target of due) {
          const campaign = byId.get(target.campaignId);
          if (!campaign) {
            await db.update(prospectingTargets).set({ replyDueAt: null }).where(eq(prospectingTargets.id, target.id));
            continue;
          }
          await replyTo(target, campaign);
          result.replies += 1;
        }
      }
      for (const campaign of campaigns) await coldStep(campaign, result, now);
    });
  } catch (error) {
    if (!isMissingTable(error) && !(error instanceof Error && /column .* does not exist/.test(error.message))) throw error;
  }
  return result;
}

// ---------- mensagem que chegou ----------

/**
 * Resposta que chegou no WhatsApp da empresa. Se é de uma empresa da Prospecção, guarda na conversa e agenda a
 * resposta da Sasá (40 s, para juntar mensagens seguidas). Devolve true quando era da Prospecção.
 */
export async function routeProspectingInbound(input: { tenantId: string; wahaNumberId: string; phone: string; body: string; messageType?: string; providerMessageId: string }) {
  const tail = phoneTail(input.phone);
  if (!tail) return false;
  const db = getDatabase();
  let target: TargetRow | undefined;
  try {
    [target] = await db.select().from(prospectingTargets).where(and(
      eq(prospectingTargets.tenantId, input.tenantId), isNotNull(prospectingTargets.contactPhone),
      sql`right(${prospectingTargets.contactPhone}, ${tail.length}) = ${tail}`,
      inArray(prospectingTargets.stage, ["in_conversation", "interested", "closed"]), isNotNull(prospectingTargets.firstSentAt),
    )).orderBy(desc(prospectingTargets.firstSentAt)).limit(1);
  } catch (error) {
    if (isMissingTable(error) || (error instanceof Error && /column .* does not exist/.test(error.message))) return false;
    throw error;
  }
  if (!target) return false;
  const [campaign] = await db.select().from(prospectingCampaigns).where(eq(prospectingCampaigns.id, target.campaignId)).limit(1);
  if (!campaign?.outreach || campaign.outreach.wahaNumberId !== input.wahaNumberId) return false;

  const kind = input.messageType ?? "chat";
  const body = input.body.trim() || (kind.includes("audio") || kind === "ptt" ? "[áudio]" : kind.includes("image") ? "[imagem]" : kind.includes("sticker") ? "[figurinha]" : "[mensagem sem texto]");
  const now = new Date();
  const fresh = await recordMessage(target, { direction: "in", author: "empresa", kind: "reply", body, providerMessageId: input.providerMessageId, at: now });
  if (!fresh) return true;

  // Encerrada (sem resposta, sem interesse) que volta a escrever: reabre a conversa. Quem pediu para sair, não.
  if (target.stage === "closed" && target.closedReason === "opt_out") return true;
  const reopen = target.stage === "closed" ? { stage: "in_conversation", closedReason: null } : {};

  if (isOptOut(body)) {
    await db.update(prospectingTargets).set({ lastInboundAt: now, lastMessageAt: now, lastMessagePreview: body.slice(0, 160), outreachStatus: "replied", updatedAt: now }).where(eq(prospectingTargets.id, target.id));
    await sendToTarget(target, campaign, { body: OPT_OUT_REPLY, author: "sasa", kind: "reply" });
    await closeTarget(target, "opt_out");
    return true;
  }

  const sasaAnswers = !target.takenOverBy && target.alert !== "wants_person";
  await db.update(prospectingTargets).set({
    ...reopen,
    lastInboundAt: now, lastMessageAt: now, lastMessagePreview: body.slice(0, 160), outreachStatus: "replied",
    replyDueAt: sasaAnswers ? new Date(now.getTime() + 40_000) : null, updatedAt: now,
  }).where(eq(prospectingTargets.id, target.id));
  if (!sasaAnswers) {
    const recipients = target.takenOverBy ? [target.takenOverBy] : undefined;
    await notifyTeam(campaign, { key: `inbound:${target.id}:${now.toISOString().slice(0, 15)}`, title: `${target.name} respondeu`, message: body.slice(0, 140), recipients });
  }
  return true;
}
