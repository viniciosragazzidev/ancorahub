"use server";

import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { getDatabase, schema } from "@/shared/db";
import { BAIRROS, campaignName, canProspect, CREDIT_LIMIT_OPTIONS, estimateCampaign, isValidCnpj, RAMOS } from "./core";
import { loadCredits } from "./screen";
import { applyManualCnpj } from "./search-job";
import { isMissingTable, prospectingCampaigns, prospectingTargets } from "./store";

export type ProspectingResult = { ok: true; message?: string; id?: string } | { ok: false; reason: string };

const PATH = "/marketing/prospeccao";

async function guard() {
  const context = await getRequiredTenantContext();
  if (!canProspect(context.role, context.jobTitle)) return { context: null, denied: "Só diretor ou gestor mexe na Prospecção." } as const;
  return { context, denied: null } as const;
}

function failure(error: unknown, fallback: string): ProspectingResult {
  if (isMissingTable(error)) return { ok: false, reason: "Falta rodar a migração 0261 neste servidor." };
  console.error("[prospecting] action failed", error instanceof Error ? error.message.slice(0, 200) : "unknown");
  return { ok: false, reason: fallback };
}

const createSchema = z.object({
  prompt: z.string().max(500),
  ramos: z.array(z.string().max(60)).min(1).max(12),
  bairros: z.array(z.string().max(60)).min(1).max(12),
  size: z.enum(["up_to_9", "5_to_49", "all"]),
  onlyEligible: z.boolean(),
  creditLimit: z.number().int(),
});

export async function createCampaignAction(input: unknown): Promise<ProspectingResult> {
  const parsed = createSchema.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "Escolha pelo menos um ramo e um bairro." };
  const data = parsed.data;
  if (!(CREDIT_LIMIT_OPTIONS as readonly number[]).includes(data.creditLimit)) return { ok: false, reason: "Limite de créditos inválido." };
  const known = new Set(RAMOS.map((r) => r.label));
  if (data.ramos.some((r) => !known.has(r)) || data.bairros.some((b) => !BAIRROS.includes(b))) return { ok: false, reason: "Ramo ou bairro fora da lista." };
  try {
    const { context, denied } = await guard();
    if (!context) return { ok: false, reason: denied };
    const filters = { ramos: data.ramos, bairros: data.bairros, size: data.size, onlyEligible: data.onlyEligible };
    const credits = await loadCredits(context.tenantId);
    const estimate = estimateCampaign(filters, data.creditLimit);
    if (estimate.credits > credits.limit - credits.used) {
      return { ok: false, reason: `Custa ${estimate.credits} créditos e sobram ${Math.max(0, credits.limit - credits.used)} no mês.` };
    }
    const id = randomUUID();
    await getDatabase().insert(prospectingCampaigns).values({
      id,
      tenantId: context.tenantId,
      name: campaignName(filters),
      prompt: data.prompt.trim(),
      filters,
      creditLimit: data.creditLimit,
      status: "searching",
      progress: { queriesDone: [], failures: 0 },
      createdBy: context.userId,
    });
    revalidatePath(PATH);
    return { ok: true, id };
  } catch (error) {
    return failure(error, "Não consegui criar a prospecção agora.");
  }
}

const idsSchema = z.object({ ids: z.array(z.string().uuid()).min(1).max(200) });

export async function approveTargetsAction(input: unknown): Promise<ProspectingResult> {
  const parsed = idsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "Escolha uma empresa." };
  try {
    const { context, denied } = await guard();
    if (!context) return { ok: false, reason: denied };
    const db = getDatabase();
    const rows = await db.select().from(prospectingTargets)
      .where(and(eq(prospectingTargets.tenantId, context.tenantId), inArray(prospectingTargets.id, parsed.data.ids)));
    const open = rows.filter((row) => row.stage === "to_approve");
    if (!open.length) {
      const done = rows.find((row) => row.decidedBy && row.stage !== "to_approve");
      if (done?.decidedBy && done.decidedAt) {
        const [who] = await db.select({ name: schema.user.name }).from(schema.user).where(eq(schema.user.id, done.decidedBy)).limit(1);
        const at = new Intl.DateTimeFormat("pt-BR", { hour: "numeric", minute: "2-digit", timeZone: "America/Sao_Paulo" }).format(done.decidedAt).replace(":", "h");
        return { ok: false, reason: `${who?.name?.split(" ")[0] ?? "Outra pessoa"} já decidiu esta empresa às ${at}.` };
      }
      return { ok: false, reason: "Estas empresas já não estão para aprovar." };
    }
    const now = new Date();
    await db.update(prospectingTargets)
      .set({ stage: "approved", decidedBy: context.userId, decidedAt: now, updatedAt: now })
      .where(and(eq(prospectingTargets.tenantId, context.tenantId), eq(prospectingTargets.stage, "to_approve"), inArray(prospectingTargets.id, open.map((r) => r.id))));
    revalidatePath(PATH, "layout");
    return { ok: true, message: open.length === 1 ? "Aprovada. Fica na fila da Sasá." : `Aprovadas ${open.length}. Ficam na fila da Sasá.` };
  } catch (error) {
    return failure(error, "Não consegui aprovar agora.");
  }
}

export async function discardTargetsAction(input: unknown): Promise<ProspectingResult> {
  const parsed = idsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "Escolha uma empresa." };
  try {
    const { context, denied } = await guard();
    if (!context) return { ok: false, reason: denied };
    const now = new Date();
    await getDatabase().update(prospectingTargets)
      .set({ stage: "closed", closedReason: "discarded", decidedBy: context.userId, decidedAt: now, updatedAt: now })
      .where(and(eq(prospectingTargets.tenantId, context.tenantId), eq(prospectingTargets.stage, "to_approve"), inArray(prospectingTargets.id, parsed.data.ids)));
    revalidatePath(PATH, "layout");
    return { ok: true, message: parsed.data.ids.length === 1 ? "Descartada." : `Descartadas ${parsed.data.ids.length}.` };
  } catch (error) {
    return failure(error, "Não consegui descartar agora.");
  }
}

const oneSchema = z.object({ id: z.string().uuid() });

/** CNPJ novo demais: volta para Para aprovar quando completar 6 meses. */
export async function remindLaterAction(input: unknown): Promise<ProspectingResult> {
  const parsed = oneSchema.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "Empresa inválida." };
  try {
    const { context, denied } = await guard();
    if (!context) return { ok: false, reason: denied };
    const db = getDatabase();
    const [row] = await db.select().from(prospectingTargets)
      .where(and(eq(prospectingTargets.id, parsed.data.id), eq(prospectingTargets.tenantId, context.tenantId))).limit(1);
    if (!row) return { ok: false, reason: "Empresa não encontrada." };
    const opened = row.company?.openedAt ? new Date(row.company.openedAt) : new Date();
    const remindAt = new Date(opened.getTime() + 6 * 2_629_800_000 + 86_400_000);
    await db.update(prospectingTargets)
      .set({ stage: "closed", closedReason: "remind_later", remindAt, decidedBy: context.userId, decidedAt: new Date(), updatedAt: new Date() })
      .where(eq(prospectingTargets.id, row.id));
    revalidatePath(PATH, "layout");
    const month = new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "America/Sao_Paulo" }).format(remindAt);
    return { ok: true, message: `Volta para Para aprovar em ${month}.` };
  } catch (error) {
    return failure(error, "Não consegui guardar agora.");
  }
}

export async function checkCnpjAction(input: unknown): Promise<ProspectingResult> {
  const parsed = z.object({ id: z.string().uuid(), cnpj: z.string().max(20) }).safeParse(input);
  if (!parsed.success) return { ok: false, reason: "CNPJ inválido." };
  const cnpj = parsed.data.cnpj.replace(/\D/g, "");
  if (!isValidCnpj(cnpj)) return { ok: false, reason: "Este CNPJ não confere. Veja os números." };
  try {
    const { context, denied } = await guard();
    if (!context) return { ok: false, reason: denied };
    const [row] = await getDatabase().select().from(prospectingTargets)
      .where(and(eq(prospectingTargets.id, parsed.data.id), eq(prospectingTargets.tenantId, context.tenantId))).limit(1);
    if (!row) return { ok: false, reason: "Empresa não encontrada." };
    const result = await applyManualCnpj(row, cnpj);
    if (!result.ok) return result;
    revalidatePath(PATH, "layout");
    return { ok: true, message: "CNPJ conferido. A nota foi refeita." };
  } catch (error) {
    return failure(error, "Não consegui conferir o CNPJ agora.");
  }
}

const campaignSchema = z.object({ id: z.string().uuid(), action: z.enum(["pause", "resume", "retry", "close"]) });

export async function campaignControlAction(input: unknown): Promise<ProspectingResult> {
  const parsed = campaignSchema.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "Ação inválida." };
  try {
    const { context, denied } = await guard();
    if (!context) return { ok: false, reason: denied };
    const db = getDatabase();
    const [campaign] = await db.select().from(prospectingCampaigns)
      .where(and(eq(prospectingCampaigns.id, parsed.data.id), eq(prospectingCampaigns.tenantId, context.tenantId))).limit(1);
    if (!campaign) return { ok: false, reason: "Prospecção não encontrada." };
    const now = new Date();
    const action = parsed.data.action;
    if (action === "pause") {
      if (campaign.status !== "searching") return { ok: false, reason: "A busca já parou." };
      await db.update(prospectingCampaigns).set({ status: "paused", pausedAt: now, updatedAt: now }).where(eq(prospectingCampaigns.id, campaign.id));
    } else if (action === "resume" || action === "retry") {
      if (campaign.status !== "paused" && campaign.status !== "failed") return { ok: false, reason: "A busca não está parada." };
      await db.update(prospectingCampaigns)
        .set({ status: "searching", pausedAt: null, error: null, progress: { ...campaign.progress, failures: 0, stopReason: null }, updatedAt: now })
        .where(eq(prospectingCampaigns.id, campaign.id));
    } else {
      await db.update(prospectingCampaigns).set({ status: "closed", closedAt: now, updatedAt: now }).where(eq(prospectingCampaigns.id, campaign.id));
    }
    revalidatePath(PATH, "layout");
    const message = action === "pause" ? "Busca pausada." : action === "close" ? "Prospecção encerrada." : "A busca continua.";
    return { ok: true, message };
  } catch (error) {
    return failure(error, "Não consegui mudar a busca agora.");
  }
}
