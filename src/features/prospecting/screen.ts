import "server-only";

import { and, desc, eq, gte, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";

import { getDatabase, schema } from "@/shared/db";
import {
  campaignName, ELIGIBILITY_LABEL, eligibilityOf, estimateLives, formatBrPhone, formatCnpjDigits,
  livesText, mapsQueries, monthKey, plain, tabOfStage,
  type Band, type CampaignStatus, type ClosedReason, type Eligibility, type ProspectingTab, type TargetStage,
} from "./core";
import { defaultOutreach, FIRST_VARIANTS, firstOutreachMessage, variantOf, nextSendText, SEND_WINDOWS, slotLong, slotShort, type OutreachSettings } from "./outreach-core";
import { countSentToday, listCompanyNumbers } from "./outreach-service";
import { isMissingTable, monthlyCreditLimit, prospectingCampaigns, prospectingTargets, type CampaignRow, type TargetRow } from "./store";

type Context = { tenantId: string };

export type CreditsView = { used: number; limit: number; renewsOn: string };

export type CampaignListItem = {
  id: string;
  name: string;
  subtitle: string;
  status: CampaignStatus;
  progressPct: number;
  companies: number;
  toApprove: number;
  interested: number;
  credits: number;
  updatedAt: string;
};

export type ListData =
  | { available: false }
  | { available: true; campaigns: CampaignListItem[]; credits: CreditsView; toApproveTotal: number };

export type TargetView = {
  id: string;
  name: string;
  sub: string;
  score: number;
  band: Band;
  lives: string;
  livesDetail: string | null;
  eligibility: Eligibility;
  eligibilityLabel: string;
  eligibilitySub: string;
  contactLabel: string;
  contactValue: string;
  stage: TargetStage;
  tab: ProspectingTab;
  closedReason: ClosedReason | null;
  cnpj: string | null;
  openedYear: string | null;
  openedAt: string | null;
  sizeText: string | null;
  decisionMaker: string | null;
  hiring: boolean;
  planBenefit: boolean;
  whatsapp: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  why: string;
  message: string;
  decidedBy: string | null;
  decidedAt: string | null;
  remindAt: string | null;
  leadId: string | null;
  readAt: string;
  outreach: TargetOutreach;
};

export type Situation = { label: string; tone: "ok" | "sec" | "muted" | "bad" | "warn"; ring: boolean };

export type TargetOutreach = {
  status: string | null;
  error: string | null;
  situation: Situation | null;
  lastText: string;
  lastAt: string | null;
  lastInboundAt: string | null;
  alert: "wants_person" | "reschedule" | "ai_down" | null;
  takenOverBy: string | null;
  takenOverById: string | null;
  takenOverAt: string | null;
  meeting: null | { at: string; short: string; long: string; mode: "call" | "video"; contactName: string | null; contactRole: string | null; summary: string; livesHint: string | null; bookedAt: string };
  meetingOwner: string | null;
  meetingOwnerId: string | null;
  meetingConfirmedBy: string | null;
  meetingConfirmedAt: string | null;
};

export type OutreachView = {
  settings: OutreachSettings;
  configured: boolean;
  numbers: Array<{ id: string; label: string; phone: string; connected: boolean; paused: boolean }>;
  number: { label: string; phone: string; connected: boolean; paused: boolean } | null;
  sentToday: number;
  windowLabel: string;
  nextSend: string;
};

export type TeamMember = { id: string; name: string; role: string; busy: string[] };

export type CampaignView = {
  id: string;
  name: string;
  subtitle: string;
  status: CampaignStatus;
  progressPct: number;
  sitesDone: number;
  sitesTotal: number;
  error: string | null;
  stopReason: string | null;
  pausedAt: string | null;
  createdAt: string;
  createdBy: string | null;
  creditsSpent: number;
  creditLimit: number;
};

export type CampaignData =
  | { available: false }
  | { available: true; found: false }
  | {
    available: true;
    found: true;
    campaign: CampaignView;
    credits: CreditsView;
    numbers: { found: number; withCnpj: number; toApprove: number; toApproveHigh: number; conversation: number; repliedToday: number; interested: number; interestedLives: number };
    targets: TargetView[];
    outreach: OutreachView;
    team: TeamMember[];
  };

export function campaignSubtitle(row: Pick<CampaignRow, "filters">) {
  const ramos = row.filters.ramos.length > 3 ? `${row.filters.ramos.length} ramos` : row.filters.ramos.join(", ");
  const bairros = row.filters.bairros.length > 3 ? `${row.filters.bairros.length} bairros` : row.filters.bairros.join(", ");
  return [ramos, bairros].filter(Boolean).join(" · ");
}

function renewsOn(now = new Date()) {
  const [year, month] = monthKey(now).split("-").map(Number);
  const next = new Date(Date.UTC(month === 12 ? year + 1 : year, month === 12 ? 0 : month, 1, 12));
  return `1º de ${new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "UTC" }).format(next)}`;
}

export async function loadCredits(tenantId: string): Promise<CreditsView> {
  const db = getDatabase();
  const month = monthKey(new Date());
  const [row] = await db.select({ used: sql<number>`coalesce(sum(${prospectingCampaigns.creditsSpent}), 0)::int` })
    .from(prospectingCampaigns)
    .where(and(eq(prospectingCampaigns.tenantId, tenantId), sql`to_char(${prospectingCampaigns.createdAt} at time zone 'America/Sao_Paulo', 'YYYY-MM') = ${month}`));
  return { used: Number(row?.used ?? 0), limit: monthlyCreditLimit(), renewsOn: renewsOn() };
}

function progressOf(campaign: CampaignRow, total: number, enriched: number) {
  const queries = mapsQueries(campaign.filters).length || 1;
  const done = campaign.progress?.queriesDone?.length ?? 0;
  if (campaign.status === "ready" || campaign.status === "closed") return 100;
  const mapsPart = Math.min(1, done / queries) * 30;
  const sitesPart = total ? (enriched / total) * 70 : 0;
  return Math.min(99, Math.round(mapsPart + (done >= queries ? sitesPart : 0)));
}

export async function loadProspectingList(context: Context): Promise<ListData> {
  try {
    const db = getDatabase();
    const campaigns = await db.select().from(prospectingCampaigns)
      .where(eq(prospectingCampaigns.tenantId, context.tenantId))
      .orderBy(desc(prospectingCampaigns.updatedAt)).limit(200);
    const ids = campaigns.map((c) => c.id);
    const counts = ids.length
      ? await db.select({
        campaignId: prospectingTargets.campaignId,
        stage: prospectingTargets.stage,
        enrichment: prospectingTargets.enrichment,
        total: sql<number>`count(*)::int`,
      }).from(prospectingTargets)
        .where(and(eq(prospectingTargets.tenantId, context.tenantId), inArray(prospectingTargets.campaignId, ids)))
        .groupBy(prospectingTargets.campaignId, prospectingTargets.stage, prospectingTargets.enrichment)
      : [];
    const byCampaign = new Map<string, { total: number; enriched: number; toApprove: number; interested: number }>();
    for (const row of counts) {
      const entry = byCampaign.get(row.campaignId) ?? { total: 0, enriched: 0, toApprove: 0, interested: 0 };
      entry.total += row.total;
      if (row.enrichment === "done") {
        entry.enriched += row.total;
        if (row.stage === "to_approve") entry.toApprove += row.total;
      }
      if (row.stage === "interested") entry.interested += row.total;
      byCampaign.set(row.campaignId, entry);
    }
    const items: CampaignListItem[] = campaigns.map((campaign) => {
      const entry = byCampaign.get(campaign.id) ?? { total: 0, enriched: 0, toApprove: 0, interested: 0 };
      return {
        id: campaign.id,
        name: campaign.name,
        subtitle: campaignSubtitle(campaign),
        status: campaign.status as CampaignStatus,
        progressPct: progressOf(campaign, entry.total, entry.enriched),
        companies: entry.enriched,
        toApprove: entry.toApprove,
        interested: entry.interested,
        credits: campaign.creditsSpent,
        updatedAt: campaign.updatedAt.toISOString(),
      };
    });
    return {
      available: true,
      campaigns: items,
      credits: await loadCredits(context.tenantId),
      toApproveTotal: items.filter((item) => item.status !== "closed").reduce((sum, item) => sum + item.toApprove, 0),
    };
  } catch (error) {
    if (isMissingTable(error)) return { available: false };
    throw error;
  }
}

const SIZE_SHORT: Record<string, string> = { "micro empresa": "ME", me: "ME", "empresa de pequeno porte": "EPP", epp: "EPP", demais: "Médio ou grande" };

function sizeShort(size: string | null, mei: boolean) {
  if (mei) return "MEI";
  return size ? SIZE_SHORT[plain(size)] ?? size : null;
}

function yearsSince(openedAt: string | null, now: Date) {
  if (!openedAt) return null;
  const years = Math.floor((now.getTime() - new Date(openedAt).getTime()) / 31_557_600_000);
  return years < 1 ? "menos de 1 ano" : years === 1 ? "1 ano" : `${years} anos`;
}

function contactOf(row: TargetRow) {
  if (row.whatsapp) return { label: "WhatsApp do site", value: formatBrPhone(row.whatsapp) };
  if (row.contactPhone && row.contactPhone !== row.phone) return { label: "Celular", value: formatBrPhone(row.contactPhone) };
  const digits = (row.phone ?? "").replace(/\D/g, "").replace(/^55/, "");
  if (digits.length === 11 && digits[2] === "9") return { label: "Celular", value: formatBrPhone(row.phone) };
  if (digits) return { label: "Fixo", value: formatBrPhone(row.phone) };
  if (row.email) return { label: "E-mail", value: row.email };
  return { label: "Sem contato", value: "" };
}

function whySentence(row: TargetRow, now: Date) {
  const company = row.company;
  const parts: string[] = [];
  if (company?.partners && company.partners > 1) parts.push(`${company.partners} sócios`);
  const years = yearsSince(company?.openedAt ?? null, now);
  if (years) parts.push(`CNPJ de ${years}`);
  const first = parts.length ? `Empresa com ${parts.join(" e ")}.` : "";
  const extra: string[] = [];
  if (row.whatsapp) extra.push("tem WhatsApp no site");
  if (row.hiring) extra.push("está contratando");
  if (row.planBenefit) extra.push("já oferece plano à equipe, chance de troca");
  const second = extra.length ? `${extra.join(", ").replace(/^./, (c) => c.toUpperCase())}.` : "";
  const text = [first, second].filter(Boolean).join(" ");
  return text || (row.reasons[0] ? `${row.reasons[0].replace(/^./, (c) => c.toUpperCase())}.` : "A Sasá ainda não achou motivo forte.");
}

function situationOf(row: TargetRow, names: Map<string, string>, outreachOn: boolean, nextSend: string): { situation: Situation | null; lastText: string } {
  const quoted = row.lastMessagePreview
    ? row.lastInboundAt && row.lastMessageAt && row.lastInboundAt.getTime() === row.lastMessageAt.getTime() ? `"${row.lastMessagePreview}"` : `Sasá: ${row.lastMessagePreview}`
    : "";
  if (row.stage === "approved") {
    if (row.outreachStatus === "failed") return { situation: { label: "Não enviou", tone: "bad", ring: false }, lastText: row.outreachError ?? "O WhatsApp não aceitou" };
    return { situation: { label: "Na fila", tone: "muted", ring: true }, lastText: outreachOn ? nextSend : "Esperando ligar a abordagem" };
  }
  if (row.stage !== "in_conversation" && row.stage !== "interested") return { situation: null, lastText: quoted };
  if (row.takenOverBy) return { situation: { label: `Com ${(names.get(row.takenOverBy) ?? "alguém").split(" ")[0]}`, tone: "sec", ring: false }, lastText: quoted };
  if (row.alert === "wants_person") return { situation: { label: "Quer uma pessoa", tone: "warn", ring: false }, lastText: quoted };
  if (row.outreachStatus === "replied") return { situation: { label: "Respondeu", tone: "ok", ring: false }, lastText: quoted };
  if (row.outreachStatus === "reminded") return { situation: { label: "Lembrete enviado", tone: "sec", ring: true }, lastText: "Sem resposta em 3 dias" };
  return { situation: { label: "Enviada", tone: "sec", ring: true }, lastText: "Sem resposta ainda" };
}

function outreachOf(row: TargetRow, names: Map<string, string>, outreachOn: boolean, nextSend: string): TargetOutreach {
  const { situation, lastText } = situationOf(row, names, outreachOn, nextSend);
  const meeting = row.meeting;
  return {
    status: row.outreachStatus,
    error: row.outreachError,
    situation,
    lastText,
    lastAt: row.lastMessageAt?.toISOString() ?? null,
    lastInboundAt: row.lastInboundAt?.toISOString() ?? null,
    alert: (row.alert as TargetOutreach["alert"]) ?? null,
    takenOverBy: row.takenOverBy ? names.get(row.takenOverBy) ?? null : null,
    takenOverById: row.takenOverBy,
    takenOverAt: row.takenOverAt?.toISOString() ?? null,
    meeting: meeting ? { ...meeting, short: slotShort(meeting.at), long: slotLong(meeting.at) } : null,
    meetingOwner: row.meetingOwnerId ? names.get(row.meetingOwnerId) ?? null : null,
    meetingOwnerId: row.meetingOwnerId,
    meetingConfirmedBy: row.meetingConfirmedBy ? names.get(row.meetingConfirmedBy) ?? null : null,
    meetingConfirmedAt: row.meetingConfirmedAt?.toISOString() ?? null,
  };
}

export function targetView(row: TargetRow, names: Map<string, string>, now = new Date(), outreach: { on: boolean; nextSend: string; signer?: string } = { on: false, nextSend: "" }): TargetView {
  const company = row.company ?? null;
  const lives = estimateLives(company);
  const eligibility = eligibilityOf(company, now);
  const size = sizeShort(company?.size ?? null, company?.mei ?? false);
  const years = yearsSince(company?.openedAt ?? null, now);
  const contact = contactOf(row);
  const eligibilitySub = !company
    ? "Confira na gaveta"
    : company.city && plain(company.city) !== "rio de janeiro"
      ? `CNPJ da matriz em ${company.city}`
      : [years, size].filter(Boolean).join(" · ");
  return {
    id: row.id,
    name: row.name,
    sub: [row.bairro, row.ramo].filter(Boolean).join(" · "),
    score: row.score,
    band: row.band as Band,
    lives: livesText(lives),
    livesDetail: lives ? `${livesText(lives)} titulares, cerca de ${Math.round((lives.livesMin + lives.livesMax) / 2)} com dependentes` : null,
    eligibility,
    eligibilityLabel: ELIGIBILITY_LABEL[eligibility],
    eligibilitySub,
    contactLabel: contact.label,
    contactValue: contact.value,
    stage: row.stage as TargetStage,
    tab: tabOfStage(row.stage as TargetStage),
    closedReason: (row.closedReason as ClosedReason | null) ?? null,
    cnpj: row.cnpj ? formatCnpjDigits(row.cnpj) : null,
    openedYear: company?.openedAt ? company.openedAt.slice(0, 4) : null,
    openedAt: company?.openedAt ?? null,
    sizeText: size === "ME" ? "ME, até 9 pessoas" : size === "EPP" ? "EPP, de 10 a 49 pessoas" : size,
    decisionMaker: company?.decisionMaker?.name
      ? `${titleName(company.decisionMaker.name)}${company.decisionMaker.role ? `, ${roleShort(company.decisionMaker.role)}` : ""}`
      : null,
    hiring: row.hiring,
    planBenefit: row.planBenefit,
    whatsapp: row.whatsapp ? formatBrPhone(row.whatsapp) : null,
    phone: row.phone ? formatBrPhone(row.phone) : null,
    email: row.email,
    website: row.website,
    why: whySentence(row, now),
    message: firstOutreachMessage(row.name, { signer: outreach.signer, variant: variantOf(row.id, FIRST_VARIANTS), now }),
    decidedBy: row.decidedBy ? names.get(row.decidedBy) ?? null : null,
    decidedAt: row.decidedAt?.toISOString() ?? null,
    remindAt: row.remindAt?.toISOString() ?? null,
    leadId: row.leadId,
    readAt: row.updatedAt.toISOString(),
    outreach: outreachOf(row, names, outreach.on, outreach.nextSend),
  };
}

function titleName(value: string) {
  return value.toLocaleLowerCase("pt-BR").split(/\s+/).map((w) => (["de", "da", "do", "das", "dos", "e"].includes(w) ? w : w.charAt(0).toLocaleUpperCase("pt-BR") + w.slice(1))).join(" ");
}

function roleShort(role: string) {
  return /administrador/i.test(role) ? "sócio administrador" : role.replace(/^\d+-/, "").toLocaleLowerCase("pt-BR");
}

export async function loadCampaign(context: Context, campaignId: string): Promise<CampaignData> {
  try {
    const db = getDatabase();
    const [campaign] = await db.select().from(prospectingCampaigns)
      .where(and(eq(prospectingCampaigns.id, campaignId), eq(prospectingCampaigns.tenantId, context.tenantId))).limit(1);
    if (!campaign) return { available: true, found: false };
    const rows = await db.select().from(prospectingTargets)
      .where(and(eq(prospectingTargets.campaignId, campaign.id), eq(prospectingTargets.tenantId, context.tenantId)))
      .orderBy(desc(prospectingTargets.score)).limit(1000);
    const userIds = [...new Set([campaign.createdBy, ...rows.flatMap((r) => [r.decidedBy, r.takenOverBy, r.meetingOwnerId, r.meetingConfirmedBy])].filter((id): id is string => Boolean(id)))];
    const people = userIds.length
      ? await db.select({ id: schema.user.id, name: schema.user.name }).from(schema.user).where(inArray(schema.user.id, userIds))
      : [];
    const names = new Map(people.map((p) => [p.id, p.name]));
    const now = new Date();
    const enriched = rows.filter((r) => r.enrichment === "done");
    const outreach = await loadOutreachView(context.tenantId, campaign, now);
    const targets = enriched.map((row) => targetView(row, names, now, { on: outreach.settings.enabled && Boolean(outreach.number?.connected), nextSend: outreach.nextSend, signer: outreach.settings.signer }));
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(now);
    const interested = targets.filter((t) => t.tab === "interested");
    const interestedRows = enriched.filter((r) => r.stage === "interested");
    return {
      available: true,
      found: true,
      campaign: {
        id: campaign.id,
        name: campaign.name || campaignName(campaign.filters),
        subtitle: campaignSubtitle(campaign),
        status: campaign.status as CampaignStatus,
        progressPct: progressOf(campaign, rows.length, enriched.length),
        sitesDone: enriched.length,
        sitesTotal: rows.length,
        error: campaign.error,
        stopReason: campaign.progress?.stopReason ?? null,
        pausedAt: campaign.pausedAt?.toISOString() ?? null,
        createdAt: campaign.createdAt.toISOString(),
        createdBy: campaign.createdBy ? names.get(campaign.createdBy) ?? null : null,
        creditsSpent: campaign.creditsSpent,
        creditLimit: campaign.creditLimit,
      },
      credits: await loadCredits(context.tenantId),
      numbers: {
        found: enriched.length,
        withCnpj: enriched.filter((r) => r.cnpj).length,
        toApprove: targets.filter((t) => t.tab === "to_approve").length,
        toApproveHigh: targets.filter((t) => t.tab === "to_approve" && t.score >= 70).length,
        conversation: targets.filter((t) => t.tab === "conversation").length,
        repliedToday: enriched.filter((r) => r.stage === "in_conversation" && new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(r.updatedAt) === today).length,
        interested: interested.length,
        interestedLives: interestedRows.reduce((sum, r) => {
          const lives = estimateLives(r.company ?? null);
          return sum + (lives ? Math.round((lives.livesMin + lives.livesMax) / 2) : 0);
        }, 0),
      },
      targets,
      outreach,
      team: await loadTeam(context.tenantId, now),
    };
  } catch (error) {
    if (isMissingTable(error)) return { available: false };
    throw error;
  }
}

async function loadOutreachView(tenantId: string, campaign: CampaignRow, now: Date): Promise<OutreachView> {
  const list = await listCompanyNumbers(tenantId).catch(() => []);
  const numbers = list.map((n) => ({ id: n.id, label: n.label, phone: n.phone, connected: n.connected, paused: Boolean(n.pausedUntil && n.pausedUntil > now) }));
  const settings = campaign.outreach ?? defaultOutreach(numbers.find((n) => n.connected)?.id ?? numbers[0]?.id ?? "");
  const number = numbers.find((n) => n.id === settings.wahaNumberId) ?? null;
  return {
    settings,
    configured: Boolean(campaign.outreach),
    numbers,
    number,
    sentToday: campaign.outreach ? await countSentToday(campaign.id).catch(() => 0) : 0,
    windowLabel: SEND_WINDOWS[settings.window].label,
    nextSend: nextSendText(settings.window, now),
  };
}

const ROLE_LABEL: Record<string, string> = { director: "Diretor", manager: "Gestor", broker: "Corretor" };

/** Quem pode atender a reunião, com os horários já ocupados nos próximos 14 dias. */
async function loadTeam(tenantId: string, now: Date): Promise<TeamMember[]> {
  const db = getDatabase();
  const members = await db.select({ id: schema.user.id, name: schema.user.name, role: schema.tenantMemberships.role })
    .from(schema.tenantMemberships).innerJoin(schema.user, eq(schema.user.id, schema.tenantMemberships.userId))
    .where(and(eq(schema.tenantMemberships.tenantId, tenantId), eq(schema.tenantMemberships.status, "active"), inArray(schema.tenantMemberships.role, ["director", "manager", "broker"])));
  const tasks = await db.select({ userId: schema.leadTasks.assignedTo, dueAt: schema.leadTasks.dueAt }).from(schema.leadTasks)
    .where(and(eq(schema.leadTasks.tenantId, tenantId), isNull(schema.leadTasks.completedAt), isNotNull(schema.leadTasks.dueAt), gte(schema.leadTasks.dueAt, now), lt(schema.leadTasks.dueAt, new Date(now.getTime() + 14 * 86_400_000))));
  const busy = new Map<string, string[]>();
  for (const task of tasks) {
    if (!task.userId || !task.dueAt) continue;
    busy.set(task.userId, [...(busy.get(task.userId) ?? []), task.dueAt.toISOString()]);
  }
  const order = { director: 2, manager: 1, broker: 0 } as Record<string, number>;
  return members
    .map((m) => ({ id: m.id, name: m.name, role: ROLE_LABEL[m.role] ?? "Equipe", busy: busy.get(m.id) ?? [], rank: order[m.role] ?? 0 }))
    .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name, "pt-BR"))
    .map((m) => ({ id: m.id, name: m.name, role: m.role, busy: m.busy }));
}
