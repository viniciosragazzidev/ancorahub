"use server";

import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { notifyNewLead } from "@/features/notifications/send-push-helper";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { getDatabase, schema } from "@/shared/db";

import { canProspect } from "./core";
import { DAILY_LIMIT_OPTIONS, freeSlots, SEND_WINDOWS, SLOT_PRESETS, slotShort, slotSpoken, WEEKDAYS, type OutreachSettings } from "./outreach-core";
import { listCompanyNumbers, sendToTarget } from "./outreach-service";
import { isMissingTable, prospectingCampaigns, prospectingMessages, prospectingTargets } from "./store";

export type OutreachResult = { ok: true; message?: string } | { ok: false; reason: string };

const PATH = "/marketing/prospeccao";

async function guard() {
  const context = await getRequiredTenantContext();
  if (!canProspect(context.role, context.jobTitle)) return { context: null, denied: "Só diretor ou gestor mexe na Prospecção." } as const;
  return { context, denied: null } as const;
}

function failure(error: unknown, fallback: string): OutreachResult {
  if (isMissingTable(error) || (error instanceof Error && /column .* does not exist/.test(error.message))) return { ok: false, reason: "Falta rodar a migração 0263 neste servidor." };
  console.error("[prospecting-outreach] action failed", error instanceof Error ? error.message.slice(0, 200) : "unknown");
  return { ok: false, reason: fallback };
}

const slotValue = z.enum(Object.keys(SLOT_PRESETS) as [keyof typeof SLOT_PRESETS, ...Array<keyof typeof SLOT_PRESETS>]).nullable();
const settingsSchema = z.object({
  campaignId: z.string().uuid(),
  wahaNumberId: z.string().min(1).max(200),
  window: z.enum(Object.keys(SEND_WINDOWS) as [keyof typeof SEND_WINDOWS, ...Array<keyof typeof SEND_WINDOWS>]),
  dailyLimit: z.number().int(),
  gap: z.enum(["3_6", "5_10", "10_20"]).default("5_10"),
  signer: z.string().trim().min(2).max(40).regex(/^[\p{L} .'-]+$/u).default("Camila"),
  voiceId: z.string().trim().max(80).regex(/^[A-Za-z0-9_-]*$/).nullable().optional(),
  voiceName: z.string().trim().max(80).nullable().optional(),
  slots: z.object({ "1": slotValue, "2": slotValue, "3": slotValue, "4": slotValue, "5": slotValue }),
  enabled: z.boolean(),
});

/** Gaveta Abordagem: liga, salva ou desliga. */
export async function saveOutreachAction(input: unknown): Promise<OutreachResult> {
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "Confira o número, o nome que assina e os horários." };
  const data = parsed.data;
  if (!(DAILY_LIMIT_OPTIONS as readonly number[]).includes(data.dailyLimit)) return { ok: false, reason: "Limite por dia inválido." };
  if (data.enabled && !WEEKDAYS.some((d) => data.slots[d.id])) return { ok: false, reason: "Deixe pelo menos um dia com horário para reunião." };
  try {
    const { context, denied } = await guard();
    if (!context) return { ok: false, reason: denied };
    const db = getDatabase();
    const [campaign] = await db.select().from(prospectingCampaigns)
      .where(and(eq(prospectingCampaigns.id, data.campaignId), eq(prospectingCampaigns.tenantId, context.tenantId))).limit(1);
    if (!campaign) return { ok: false, reason: "Prospecção não encontrada." };
    if (campaign.status === "closed" && data.enabled) return { ok: false, reason: "A prospecção está encerrada." };
    const number = (await listCompanyNumbers(context.tenantId)).find((n) => n.id === data.wahaNumberId);
    if (!number) return { ok: false, reason: "Este número não é da empresa." };
    if (data.enabled && !number.connected) return { ok: false, reason: "O número está desconectado. Reconecte em Integrações, WhatsApp." };
    const wasOn = Boolean(campaign.outreach?.enabled);
    const settings: OutreachSettings = {
      enabled: data.enabled,
      wahaNumberId: data.wahaNumberId,
      window: data.window,
      dailyLimit: data.dailyLimit,
      gap: data.gap,
      signer: data.signer,
      voiceId: data.voiceId === undefined ? campaign.outreach?.voiceId ?? null : data.voiceId || null,
      voiceName: data.voiceId === undefined ? campaign.outreach?.voiceName ?? null : data.voiceId ? data.voiceName ?? null : null,
      slots: data.slots,
      enabledAt: data.enabled ? (wasOn ? campaign.outreach?.enabledAt ?? new Date().toISOString() : new Date().toISOString()) : campaign.outreach?.enabledAt ?? null,
      enabledBy: data.enabled ? (wasOn ? campaign.outreach?.enabledBy ?? context.userId : context.userId) : campaign.outreach?.enabledBy ?? null,
    };
    await db.update(prospectingCampaigns).set({ outreach: settings, updatedAt: new Date() }).where(eq(prospectingCampaigns.id, campaign.id));
    revalidatePath(PATH, "layout");
    return { ok: true, message: !data.enabled ? "Abordagem desligada. Nada mais sai." : wasOn ? "Abordagem salva." : "Abordagem ligada. A Sasá começa no próximo horário." };
  } catch (error) {
    return failure(error, "Não consegui salvar a abordagem agora.");
  }
}

const oneSchema = z.object({ id: z.string().uuid() });

async function loadTarget(tenantId: string, id: string) {
  const db = getDatabase();
  const [target] = await db.select().from(prospectingTargets).where(and(eq(prospectingTargets.id, id), eq(prospectingTargets.tenantId, tenantId))).limit(1);
  if (!target) return null;
  const [campaign] = await db.select().from(prospectingCampaigns).where(eq(prospectingCampaigns.id, target.campaignId)).limit(1);
  return campaign ? { target, campaign } : null;
}

async function firstName(userId: string) {
  const [row] = await getDatabase().select({ name: schema.user.name }).from(schema.user).where(eq(schema.user.id, userId)).limit(1);
  return row?.name?.split(" ")[0] ?? "Outra pessoa";
}

const hm = (d: Date) => new Intl.DateTimeFormat("pt-BR", { hour: "numeric", minute: "2-digit", timeZone: "America/Sao_Paulo" }).format(d).replace(":", "h");

/** Assumir conversa: a Sasá para de responder esta empresa. */
export async function takeOverAction(input: unknown): Promise<OutreachResult> {
  const parsed = oneSchema.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "Empresa inválida." };
  try {
    const { context, denied } = await guard();
    if (!context) return { ok: false, reason: denied };
    const found = await loadTarget(context.tenantId, parsed.data.id);
    if (!found) return { ok: false, reason: "Empresa não encontrada." };
    const { target } = found;
    if (target.takenOverBy && target.takenOverBy !== context.userId) {
      return { ok: false, reason: `${await firstName(target.takenOverBy)} assumiu esta conversa às ${hm(target.takenOverAt ?? new Date())}.` };
    }
    const now = new Date();
    await getDatabase().update(prospectingTargets).set({ takenOverBy: context.userId, takenOverAt: now, replyDueAt: null, alert: null, updatedAt: now }).where(eq(prospectingTargets.id, target.id));
    revalidatePath(PATH, "layout");
    return { ok: true, message: "Conversa assumida. A Sasá não responde mais esta empresa." };
  } catch (error) {
    return failure(error, "Não consegui assumir agora.");
  }
}

/** Devolver para a Sasá. */
export async function releaseAction(input: unknown): Promise<OutreachResult> {
  const parsed = oneSchema.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "Empresa inválida." };
  try {
    const { context, denied } = await guard();
    if (!context) return { ok: false, reason: denied };
    const found = await loadTarget(context.tenantId, parsed.data.id);
    if (!found) return { ok: false, reason: "Empresa não encontrada." };
    const now = new Date();
    await getDatabase().update(prospectingTargets).set({ takenOverBy: null, takenOverAt: null, alert: null, updatedAt: now }).where(eq(prospectingTargets.id, found.target.id));
    revalidatePath(PATH, "layout");
    return { ok: true, message: "A Sasá volta a responder quando a empresa escrever." };
  } catch (error) {
    return failure(error, "Não consegui devolver agora.");
  }
}

/** Mensagem escrita por quem assumiu a conversa. */
export async function sendHumanMessageAction(input: unknown): Promise<OutreachResult> {
  const parsed = z.object({ id: z.string().uuid(), text: z.string().trim().min(1).max(1000) }).safeParse(input);
  if (!parsed.success) return { ok: false, reason: "Escreva a mensagem." };
  try {
    const { context, denied } = await guard();
    if (!context) return { ok: false, reason: denied };
    const found = await loadTarget(context.tenantId, parsed.data.id);
    if (!found) return { ok: false, reason: "Empresa não encontrada." };
    if (found.target.takenOverBy !== context.userId) return { ok: false, reason: "Assuma a conversa antes de escrever." };
    const failed = await sendToTarget(found.target, found.campaign, { body: parsed.data.text, author: `user:${context.userId}`, kind: "human" });
    if (failed) return { ok: false, reason: failed.unavailable ? "O número da empresa está desconectado. Reconecte em Integrações, WhatsApp." : "O WhatsApp não aceitou a mensagem." };
    revalidatePath(PATH, "layout");
    return { ok: true };
  } catch (error) {
    return failure(error, "Não consegui mandar agora.");
  }
}

/** Envio que falhou: volta para a fila da Sasá. */
export async function retrySendAction(input: unknown): Promise<OutreachResult> {
  const parsed = oneSchema.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "Empresa inválida." };
  try {
    const { context, denied } = await guard();
    if (!context) return { ok: false, reason: denied };
    const found = await loadTarget(context.tenantId, parsed.data.id);
    if (!found || found.target.outreachStatus !== "failed") return { ok: false, reason: "Esta empresa não tem envio com falha." };
    await getDatabase().update(prospectingTargets).set({ outreachStatus: "queued", outreachError: null, updatedAt: new Date() }).where(eq(prospectingTargets.id, found.target.id));
    revalidatePath(PATH, "layout");
    return { ok: true, message: "Voltou para a fila da Sasá." };
  } catch (error) {
    return failure(error, "Não consegui pôr na fila agora.");
  }
}

/** "Outro horário": a Sasá pede desculpa e oferece dois horários novos. */
export async function otherTimeAction(input: unknown): Promise<OutreachResult> {
  const parsed = oneSchema.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "Empresa inválida." };
  try {
    const { context, denied } = await guard();
    if (!context) return { ok: false, reason: denied };
    const found = await loadTarget(context.tenantId, parsed.data.id);
    if (!found?.target.meeting || !found.campaign.outreach) return { ok: false, reason: "Esta empresa não tem reunião marcada." };
    const { target, campaign } = found;
    const db = getDatabase();
    const booked = await db.select({ meeting: prospectingTargets.meeting }).from(prospectingTargets)
      .where(and(eq(prospectingTargets.tenantId, context.tenantId), isNotNull(prospectingTargets.meeting), eq(prospectingTargets.stage, "interested")));
    const current = new Date(target.meeting!.at);
    const slots = freeSlots(campaign.outreach!.slots, booked.map((b) => new Date(b.meeting!.at)), new Date(), 6).filter((s) => s.getTime() !== current.getTime()).slice(0, 2);
    if (slots.length < 2) return { ok: false, reason: "Não há horários livres na Abordagem. Abra mais horários e tente de novo." };
    const text = `Oi! O horário de ${slotSpoken(current)} ficou apertado aqui. Pode ser ${slotSpoken(slots[0])} ou ${slotSpoken(slots[1])}?`;
    const failed = await sendToTarget(target, campaign, { body: text, author: "sasa", kind: "reply" });
    if (failed) return { ok: false, reason: failed.unavailable ? "O número da empresa está desconectado." : "O WhatsApp não aceitou a mensagem." };
    const now = new Date();
    // Volta para Em conversa: a Sasá marca de novo quando a empresa escolher.
    await db.update(prospectingTargets).set({ stage: "in_conversation", meeting: null, alert: null, replyDueAt: null, updatedAt: now }).where(eq(prospectingTargets.id, target.id));
    revalidatePath(PATH, "layout");
    return { ok: true, message: `A Sasá ofereceu ${slotShort(slots[0])} ou ${slotShort(slots[1])}.` };
  } catch (error) {
    return failure(error, "Não consegui pedir outro horário agora.");
  }
}

/** Quem atende: a empresa vira lead da pessoa, com a reunião na agenda dela. */
export async function confirmMeetingAction(input: unknown): Promise<OutreachResult> {
  const parsed = z.object({ id: z.string().uuid(), ownerId: z.string().min(1).max(200) }).safeParse(input);
  if (!parsed.success) return { ok: false, reason: "Escolha quem atende." };
  try {
    const { context, denied } = await guard();
    if (!context) return { ok: false, reason: denied };
    const found = await loadTarget(context.tenantId, parsed.data.id);
    if (!found?.target.meeting) return { ok: false, reason: "Esta empresa não tem reunião marcada." };
    const { target, campaign } = found;
    if (target.meetingOwnerId) {
      return { ok: false, reason: `${await firstName(target.meetingConfirmedBy ?? target.meetingOwnerId)} já escolheu quem atende às ${hm(target.meetingConfirmedAt ?? new Date())}.` };
    }
    const db = getDatabase();
    const [owner] = await db.select({ userId: schema.tenantMemberships.userId, branchId: schema.tenantMemberships.branchId, name: schema.user.name })
      .from(schema.tenantMemberships).innerJoin(schema.user, eq(schema.user.id, schema.tenantMemberships.userId))
      .where(and(eq(schema.tenantMemberships.tenantId, context.tenantId), eq(schema.tenantMemberships.userId, parsed.data.ownerId), eq(schema.tenantMemberships.status, "active"))).limit(1);
    if (!owner) return { ok: false, reason: "Esta pessoa não está ativa na equipe." };
    let branchId = owner.branchId;
    if (!branchId) {
      const [branch] = await db.select({ id: schema.branches.id }).from(schema.branches)
        .where(and(eq(schema.branches.tenantId, context.tenantId), eq(schema.branches.status, "active"))).orderBy(asc(schema.branches.createdAt)).limit(1);
      branchId = branch?.id ?? null;
    }
    const meeting = target.meeting!;
    const at = new Date(meeting.at);
    const how = meeting.mode === "video" ? "videochamada" : "ligação";
    const phone = target.contactPhone ?? target.whatsapp ?? target.phone ?? "";
    const now = new Date();
    const leadId = target.leadId ?? randomUUID();
    const summary = [meeting.summary, meeting.livesHint, meeting.contactName ? `Falar com ${meeting.contactName}${meeting.contactRole ? ` (${meeting.contactRole})` : ""}.` : null].filter(Boolean).join(" ");

    const claimed = await db.transaction(async (tx) => {
      const [locked] = await tx.update(prospectingTargets)
        .set({ meetingOwnerId: owner.userId, meetingConfirmedBy: context.userId, meetingConfirmedAt: now, leadId, alert: null, updatedAt: now })
        .where(and(eq(prospectingTargets.id, target.id), sql`${prospectingTargets.meetingOwnerId} is null`)).returning({ id: prospectingTargets.id });
      if (!locked) return false;
      if (!target.leadId) {
        await tx.insert(schema.leads).values({
          id: leadId,
          tenantId: context.tenantId,
          branchId,
          corretorId: owner.userId,
          nome: target.name,
          telefone: phone,
          email: target.email,
          origem: "manual",
          tipo: "PME",
          status: "distributed",
          distributionStatus: "assigned",
          assignmentSource: context.role === "director" ? "manual_director" : "manual_manager",
          sourceChannel: "prospeccao",
          sourceCampaign: campaign.name,
          distributionUpdatedAt: now,
          assignedAt: now,
          consentimentoLgpd: false,
          formData: { razaoSocial: target.company?.legalName ?? target.name, cnpj: target.cnpj ?? "", contato: meeting.contactName ?? "", origem: "Prospecção" },
        });
        await tx.insert(schema.leadInteractions).values({ id: randomUUID(), leadId, userId: context.userId, tipo: "note", conteudo: `Veio da Prospecção "${campaign.name}". A Sasá marcou ${how} para ${slotShort(at)}. ${summary}`.trim() });
      }
      await tx.insert(schema.leadTasks).values({
        id: randomUUID(),
        tenantId: context.tenantId,
        leadId,
        assignedTo: owner.userId,
        createdBy: context.userId,
        title: `Reunião com ${target.name} (${how})`,
        description: summary || null,
        priority: "urgent",
        dueAt: at,
      });
      return true;
    });
    if (!claimed) return { ok: false, reason: "Outra pessoa acabou de escolher quem atende." };

    const ownerFirst = owner.name.split(" ")[0];
    await sendToTarget(target, campaign, { body: `Tudo certo! Quem vai falar com vocês é ${ownerFirst}, da Âncora, ${slotSpoken(at)}${meeting.mode === "video" ? ". O link da chamada chega por aqui" : ""}. Até lá!`, author: "sasa", kind: "reply" }).catch(() => null);
    if (!target.leadId && branchId) void notifyNewLead(leadId, context.tenantId, branchId, owner.userId, target.name).catch(() => undefined);
    revalidatePath(PATH, "layout");
    return { ok: true, message: `${target.name} virou lead de ${ownerFirst}, com a reunião na agenda.` };
  } catch (error) {
    return failure(error, "Não consegui confirmar agora.");
  }
}

export type ConversationMessage = { id: string; from: "empresa" | "sasa" | "pessoa"; author: string; body: string; at: string; /** Áudio mandado (o texto falado fica em body); toca sob demanda. */ audio?: boolean };

/** A conversa da Sasá com a empresa, para a gaveta (recarrega a cada poucos segundos com ela aberta). */
export async function loadConversationAction(input: unknown): Promise<{ ok: true; messages: ConversationMessage[] } | { ok: false; reason: string }> {
  const parsed = oneSchema.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "Empresa inválida." };
  try {
    const { context, denied } = await guard();
    if (!context) return { ok: false, reason: denied };
    const db = getDatabase();
    const [target] = await db.select({ id: prospectingTargets.id }).from(prospectingTargets)
      .where(and(eq(prospectingTargets.id, parsed.data.id), eq(prospectingTargets.tenantId, context.tenantId))).limit(1);
    if (!target) return { ok: false, reason: "Empresa não encontrada." };
    const rows = await db.select({ id: prospectingMessages.id, direction: prospectingMessages.direction, author: prospectingMessages.author, kind: prospectingMessages.kind, body: prospectingMessages.body, createdAt: prospectingMessages.createdAt }).from(prospectingMessages).where(eq(prospectingMessages.targetId, target.id)).orderBy(asc(prospectingMessages.createdAt)).limit(300);
    const userIds = [...new Set(rows.filter((r) => r.author.startsWith("user:")).map((r) => r.author.slice(5)))];
    const people = userIds.length ? await db.select({ id: schema.user.id, name: schema.user.name }).from(schema.user).where(inArray(schema.user.id, userIds)) : [];
    const names = new Map(people.map((p) => [p.id, p.name]));
    return {
      ok: true,
      messages: rows.map((r) => ({
        id: r.id,
        from: r.direction === "in" ? "empresa" : r.author === "sasa" ? "sasa" : "pessoa",
        author: r.direction === "in" ? "" : r.author === "sasa" ? "Sasá" : names.get(r.author.slice(5)) ?? "Âncora",
        body: r.body,
        at: r.createdAt.toISOString(),
        ...(r.kind === "audio" ? { audio: true } : {}),
      })),
    };
  } catch (error) {
    const failed = failure(error, "Não consegui abrir a conversa agora.");
    return failed.ok ? { ok: false, reason: "Não consegui abrir a conversa agora." } : failed;
  }
}
