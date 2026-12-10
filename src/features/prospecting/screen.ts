import "server-only";

import { and, desc, eq, inArray, sql } from "drizzle-orm";

import { getDatabase, schema } from "@/shared/db";
import {
  campaignName, ELIGIBILITY_LABEL, eligibilityOf, estimateLives, firstMessage, formatBrPhone, formatCnpjDigits,
  livesText, mapsQueries, monthKey, plain, tabOfStage,
  type Band, type CampaignStatus, type ClosedReason, type Eligibility, type ProspectingTab, type TargetStage,
} from "./core";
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
};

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

export function targetView(row: TargetRow, names: Map<string, string>, now = new Date()): TargetView {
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
    message: firstMessage(row.name),
    decidedBy: row.decidedBy ? names.get(row.decidedBy) ?? null : null,
    decidedAt: row.decidedAt?.toISOString() ?? null,
    remindAt: row.remindAt?.toISOString() ?? null,
    leadId: row.leadId,
    readAt: row.updatedAt.toISOString(),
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
    const userIds = [...new Set([campaign.createdBy, ...rows.map((r) => r.decidedBy)].filter((id): id is string => Boolean(id)))];
    const people = userIds.length
      ? await db.select({ id: schema.user.id, name: schema.user.name }).from(schema.user).where(inArray(schema.user.id, userIds))
      : [];
    const names = new Map(people.map((p) => [p.id, p.name]));
    const now = new Date();
    const enriched = rows.filter((r) => r.enrichment === "done");
    const targets = enriched.map((row) => targetView(row, names, now));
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
    };
  } catch (error) {
    if (isMissingTable(error)) return { available: false };
    throw error;
  }
}
