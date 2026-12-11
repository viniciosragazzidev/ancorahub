import "server-only";

import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, or, sql } from "drizzle-orm";

import { phoneHash } from "@/features/waha-cadence/contract";
import { getDatabase, schema } from "@/shared/db";
import { withJobLease } from "@/shared/db/job-lease";
import {
  cepOf, companyFromBrasilApi, GENERIC_SITES, mapsQueries, MAPS_QUERY_COST, nameSimilarity, readSite, scoreTarget, SITE_COST,
  type CompanyFacts, type SiteFacts, pickMobile,
} from "./core";
import { loadCredits } from "./screen";
import { isMissingTable, prospectingCampaigns, prospectingTargets, receitaRioEstablishments, type CampaignRow, type TargetRow } from "./store";

/**
 * Busca da Prospecção (Coolify, a cada minuto). Cada rodada anda um pouco em cada prospecção "Buscando":
 * até 2 buscas no mapa e até 7 empresas lidas, para caber no limite de 10 leituras por minuto do plano
 * grátis da Firecrawl. Retoma de onde parou; nada é enviado a ninguém aqui.
 */
const MAPS_PER_TICK = 2;
const SITES_PER_TICK = 7;
const MAX_MAPS_FAILURES = 3;

type FirecrawlResult = { ok: boolean; status: number; json: Record<string, unknown>; cost: number };

async function firecrawl(body: unknown): Promise<FirecrawlResult> {
  const key = process.env.FIRECRAWL_API_KEY;
  if (!key) return { ok: false, status: 401, json: {}, cost: 0 };
  const response = await fetch("https://api.firecrawl.dev/v2/scrape", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(45_000),
  }).catch(() => null);
  if (!response) return { ok: false, status: 0, json: {}, cost: 0 };
  const json = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  const data = json.data as { alexandria?: { creditsCost?: number }[]; metadata?: { creditsUsed?: number } } | undefined;
  const cost = Number(data?.alexandria?.[0]?.creditsCost ?? data?.metadata?.creditsUsed ?? (response.ok ? 1 : 0)) || 0;
  return { ok: response.ok && json.success !== false, status: response.status, json, cost };
}

async function brasilApi(cnpj: string): Promise<Record<string, unknown> | null> {
  const response = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`, {
    // Sem User-Agent a BrasilAPI responde 403 para o fetch do Node.
    headers: { "User-Agent": "ancorahub-prospeccao/1.0", Accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  if (!response?.ok) return null;
  return (await response.json().catch(() => null)) as Record<string, unknown> | null;
}

export type ProspectingTickResult = { campaigns: number; maps: number; sites: number; finished: number; failed: number; skipped?: string };

export async function runProspectingTick(): Promise<ProspectingTickResult> {
  const lease = await withJobLease("prospecting-search", 110_000, async () => {
    const db = getDatabase();
    const result: ProspectingTickResult = { campaigns: 0, maps: 0, sites: 0, finished: 0, failed: 0 };
    let campaigns: CampaignRow[];
    try {
      campaigns = await db.select().from(prospectingCampaigns).where(eq(prospectingCampaigns.status, "searching")).orderBy(asc(prospectingCampaigns.updatedAt)).limit(5);
    } catch (error) {
      if (isMissingTable(error)) return { ...result, skipped: "table_missing" };
      throw error;
    }
    // "Lembrar em fevereiro": quando chega a data, a empresa volta para Para aprovar.
    await db.update(prospectingTargets)
      .set({ stage: "to_approve", closedReason: null, remindAt: null, updatedAt: new Date() })
      .where(and(eq(prospectingTargets.closedReason, "remind_later"), sql`${prospectingTargets.remindAt} <= now()`));
    let sitesLeft = SITES_PER_TICK;
    for (const campaign of campaigns) {
      result.campaigns += 1;
      const step = await advanceCampaign(campaign, sitesLeft);
      result.maps += step.maps;
      result.sites += step.sites;
      sitesLeft -= step.sites;
      if (step.outcome === "finished") result.finished += 1;
      if (step.outcome === "failed") result.failed += 1;
    }
    return result;
  });
  return lease.acquired ? lease.value : { campaigns: 0, maps: 0, sites: 0, finished: 0, failed: 0, skipped: "busy" };
}

async function setCampaign(id: string, values: Partial<typeof prospectingCampaigns.$inferInsert>) {
  await getDatabase().update(prospectingCampaigns).set({ ...values, updatedAt: new Date() }).where(eq(prospectingCampaigns.id, id));
}

async function addCredits(id: string, credits: number) {
  if (!credits) return;
  await getDatabase().update(prospectingCampaigns)
    .set({ creditsSpent: sql`${prospectingCampaigns.creditsSpent} + ${credits}`, updatedAt: new Date() })
    .where(eq(prospectingCampaigns.id, id));
}

async function advanceCampaign(campaign: CampaignRow, sitesBudget: number): Promise<{ maps: number; sites: number; outcome: "working" | "finished" | "failed" | "stopped" }> {
  if (!process.env.FIRECRAWL_API_KEY) {
    await setCampaign(campaign.id, { status: "failed", error: "Falta a chave da Firecrawl no servidor (FIRECRAWL_API_KEY)." });
    return { maps: 0, sites: 0, outcome: "failed" };
  }
  const db = getDatabase();
  let spent = campaign.creditsSpent;
  const credits = await loadCredits(campaign.tenantId);
  let monthLeft = credits.limit - credits.used;
  const canSpend = (cost: number) => spent + cost <= campaign.creditLimit && cost <= monthLeft;
  const progress = { queriesDone: [...(campaign.progress?.queriesDone ?? [])], failures: campaign.progress?.failures ?? 0, stopReason: campaign.progress?.stopReason ?? null };

  // 1. Buscas no mapa: cada ramo em cada bairro.
  const pending = mapsQueries(campaign.filters).filter((q) => !progress.queriesDone.includes(q.query));
  let maps = 0;
  for (const query of pending.slice(0, MAPS_PER_TICK)) {
    if (!canSpend(MAPS_QUERY_COST)) break;
    const response = await firecrawl({
      alexandria: {
        provider: "firecrawl-maps",
        capability: "businesses/search",
        options: { query: query.query, country: "br", language: "pt-BR", locality: query.bairro, limit: 20, include_opening_hours: false },
      },
    });
    maps += 1;
    spent += response.cost;
    monthLeft -= response.cost;
    await addCredits(campaign.id, response.cost);
    if (response.status === 429) break;
    if (!response.ok) {
      progress.failures += 1;
      if (progress.failures >= MAX_MAPS_FAILURES) {
        await setCampaign(campaign.id, { status: "failed", progress, error: "A busca parou por erro no serviço de mapas." });
        return { maps, sites: 0, outcome: "failed" };
      }
      continue;
    }
    const data = response.json.data as { alexandria?: { data?: { results?: Record<string, unknown>[] } }[] } | undefined;
    const places = data?.alexandria?.[0]?.data?.results ?? [];
    const rows = places
      .filter((place) => (place.business_status ?? "operational") === "operational")
      .map((place) => {
        const placeId = String(place.feature_id ?? place.place_id ?? "");
        const website = typeof place.website === "string" && !GENERIC_SITES.test(place.website) ? place.website : null;
        const address = typeof place.address === "string" ? place.address : (place.address as { formatted?: string } | undefined)?.formatted ?? null;
        return {
          id: randomUUID(),
          tenantId: campaign.tenantId,
          campaignId: campaign.id,
          placeId,
          name: String(place.name ?? "Sem nome"),
          bairro: query.bairro,
          ramo: query.ramo,
          address,
          phone: typeof place.phone_e164 === "string" ? place.phone_e164 : null,
          website,
          reviewCount: Number(place.review_count ?? 0) || null,
        };
      })
      .filter((row) => row.placeId);
    if (rows.length) await db.insert(prospectingTargets).values(rows).onConflictDoNothing();
    progress.queriesDone.push(query.query);
  }
  const mapsLeft = mapsQueries(campaign.filters).some((q) => !progress.queriesDone.includes(q.query));
  await setCampaign(campaign.id, { progress });

  // 2. Empresas: site, CNPJ, ficha da Receita e nota.
  let sites = 0;
  const queue = await db.select().from(prospectingTargets)
    .where(and(eq(prospectingTargets.campaignId, campaign.id), eq(prospectingTargets.enrichment, "pending")))
    .orderBy(asc(prospectingTargets.createdAt)).limit(Math.max(0, sitesBudget));
  for (const target of queue) {
    const readSiteToo = Boolean(target.website) && canSpend(SITE_COST);
    if (readSiteToo) {
      sites += 1;
    }
    const cost = await enrichTarget(target, campaign, readSiteToo);
    spent += cost;
    monthLeft -= cost;
    await addCredits(campaign.id, cost);
  }

  // 3. Acabou? Sem busca pendente e sem empresa por ler. Sem crédito, fecha com o que já tem.
  const [left] = await db.select({ total: sql<number>`count(*)::int` }).from(prospectingTargets)
    .where(and(eq(prospectingTargets.campaignId, campaign.id), eq(prospectingTargets.enrichment, "pending")));
  const outOfCampaign = spent + MAPS_QUERY_COST > campaign.creditLimit && (mapsLeft || Number(left?.total) > 0);
  const outOfMonth = monthLeft < SITE_COST;
  if (outOfMonth && (mapsLeft || Number(left?.total) > 0)) {
    await scoreRemainingWithoutSite(campaign);
    await setCampaign(campaign.id, { status: "ready", progress: { ...progress, stopReason: "monthly_limit" } });
    return { maps, sites, outcome: "stopped" };
  }
  if (!mapsLeft && Number(left?.total ?? 0) === 0) {
    await setCampaign(campaign.id, { status: "ready", progress });
    return { maps, sites, outcome: "finished" };
  }
  if (outOfCampaign && !canSpend(SITE_COST)) {
    await scoreRemainingWithoutSite(campaign);
    await setCampaign(campaign.id, { status: "ready", progress: { ...progress, stopReason: "campaign_limit" } });
    return { maps, sites, outcome: "stopped" };
  }
  return { maps, sites, outcome: "working" };
}

async function scoreRemainingWithoutSite(campaign: CampaignRow) {
  const rows = await getDatabase().select().from(prospectingTargets)
    .where(and(eq(prospectingTargets.campaignId, campaign.id), eq(prospectingTargets.enrichment, "pending"))).limit(500);
  for (const row of rows) await enrichTarget(row, campaign, false);
}

/** Casa a empresa do mapa com a base da Receita do Rio (migração 0262). Sem a tabela, não casa. */
async function matchReceita(target: TargetRow, whatsapp: string | null): Promise<{ cnpj: string; source: string } | null> {
  const db = getDatabase();
  const name = target.name;
  const pick = (rows: Array<{ cnpj: string; tradeName: string | null }>) =>
    rows.map((row) => ({ row, score: nameSimilarity(name, row.tradeName) })).filter((item) => item.score >= 0.5).sort((a, b) => b.score - a.score)[0]?.row ?? null;
  try {
    const tails = [target.phone, whatsapp].map((p) => String(p ?? "").replace(/\D/g, "").slice(-10)).filter((t) => t.length === 10);
    if (tails.length) {
      const rows = await db.select({ cnpj: receitaRioEstablishments.cnpj, tradeName: receitaRioEstablishments.tradeName }).from(receitaRioEstablishments)
        .where(or(inArray(receitaRioEstablishments.phone1, tails), inArray(receitaRioEstablishments.phone2, tails))).limit(50);
      const found = pick(rows);
      if (found) return { cnpj: found.cnpj, source: "receita_telefone" };
    }
    const cep = cepOf(target.address);
    if (cep) {
      const rows = await db.select({ cnpj: receitaRioEstablishments.cnpj, tradeName: receitaRioEstablishments.tradeName }).from(receitaRioEstablishments)
        .where(eq(receitaRioEstablishments.cep, cep)).limit(800);
      const found = pick(rows);
      if (found) return { cnpj: found.cnpj, source: "receita_cep_nome" };
    }
  } catch (error) {
    if (isMissingTable(error)) return null;
    throw error;
  }
  return null;
}

/** Lê o site (se der), acha o CNPJ, busca a ficha e dá a nota. Devolve os créditos gastos. */
async function enrichTarget(target: TargetRow, campaign: CampaignRow, readSiteToo: boolean): Promise<number> {
  const db = getDatabase();
  let cost = 0;
  let site: SiteFacts | null = null;
  if (readSiteToo && target.website) {
    const response = await firecrawl({ url: target.website, formats: ["markdown"], onlyMainContent: false, timeout: 30_000, location: { country: "BR", languages: ["pt-BR"] } });
    cost += response.cost;
    // Limite de taxa: tenta de novo na próxima rodada.
    if (response.status === 429) return cost;
    const markdown = String((response.json.data as { markdown?: string } | undefined)?.markdown ?? "");
    if (response.ok && markdown) site = readSite(markdown);
  }

  let company: CompanyFacts | null = null;
  let cnpj: string | null = null;
  if (site?.cnpjs.length === 1) {
    const raw = await brasilApi(site.cnpjs[0]);
    if (raw) {
      company = companyFromBrasilApi(raw);
      cnpj = site.cnpjs[0];
    }
  } else if (site && site.cnpjs.length > 1) {
    // Vários CNPJs no site (rede, contador): fica o que tiver o nome parecido.
    for (const candidate of site.cnpjs.slice(0, 3)) {
      const raw = await brasilApi(candidate);
      if (!raw) continue;
      const facts = companyFromBrasilApi(raw);
      if (nameSimilarity(target.name, `${facts.legalName ?? ""} ${facts.tradeName ?? ""}`) >= 0.5) {
        company = facts;
        cnpj = candidate;
        break;
      }
    }
  }

  const whatsapp = site?.whatsapp[0] ?? null;
  let cnpjSource: string | null = cnpj ? "site" : null;
  // Sem CNPJ no site: procura na base da Receita do Rio pelo telefone e pelo CEP, sempre com o nome parecido.
  if (!cnpj) {
    const match = await matchReceita(target, whatsapp);
    if (match) {
      const raw = await brasilApi(match.cnpj);
      if (raw) {
        company = companyFromBrasilApi(raw);
        cnpj = match.cnpj;
        cnpjSource = match.source;
      }
    }
  }

  const scored = scoreTarget({ phone: target.phone, reviewCount: target.reviewCount, site, company });

  // Já é lead ou pediu para não receber mensagem: não volta a ser abordada.
  const phones = [target.phone, whatsapp].filter((p): p is string => Boolean(p));
  let stage = "to_approve";
  let closedReason: string | null = campaign.filters.onlyEligible && (scored.eligibility === "inactive") ? "ineligible" : null;
  let leadId: string | null = null;
  if (phones.length) {
    const tails = phones.map((p) => p.replace(/\D/g, "").slice(-10));
    const [lead] = await db.select({ id: schema.leads.id }).from(schema.leads)
      .where(and(eq(schema.leads.tenantId, campaign.tenantId), sql`right(regexp_replace(${schema.leads.telefone}, '\\D', '', 'g'), 10) in (${sql.join(tails.map((t) => sql`${t}`), sql`, `)})`))
      .limit(1);
    if (lead) {
      closedReason = "already_lead";
      leadId = lead.id;
    } else {
      const [blocked] = await db.select({ id: schema.wahaSuppressions.id }).from(schema.wahaSuppressions)
        .where(inArray(schema.wahaSuppressions.phoneHash, phones.map((p) => phoneHash(p)))).limit(1);
      if (blocked) closedReason = "opt_out";
    }
  }
  // Sem celular (só fixo) a Sasá não tem como escrever: não entra para aprovar.
  const mobile = pickMobile({ whatsapp, phone: target.phone, siteMobiles: site?.mobiles });
  if (!closedReason && !mobile) closedReason = "no_mobile";
  // Só encerra por nota baixa quando a Receita confirmou a empresa: sem CNPJ, a nota não sabe o porte nem quem decide.
  if (!closedReason && scored.band === "descartar" && company) closedReason = "out_of_profile";
  if (closedReason) stage = "closed";

  await db.update(prospectingTargets).set({
    enrichment: "done",
    siteRead: Boolean(site),
    whatsapp,
    // Celular achado só no site: vira o número de contato da Sasá.
    contactPhone: mobile && mobile !== whatsapp && mobile !== target.phone ? mobile : target.contactPhone,
    email: site?.emails[0] ?? null,
    cnpj,
    cnpjSource,
    company,
    hiring: site?.hiring ?? false,
    planBenefit: site?.planBenefit ?? false,
    score: scored.score,
    band: scored.band,
    reasons: scored.reasons,
    stage,
    closedReason,
    leadId,
    updatedAt: new Date(),
  }).where(eq(prospectingTargets.id, target.id));
  return cost;
}

/** "Conferir CNPJ" da gaveta: a pessoa cola o CNPJ e a ficha refaz a nota. */
export async function applyManualCnpj(target: TargetRow, cnpj: string) {
  const raw = await brasilApi(cnpj);
  if (!raw) return { ok: false as const, reason: "Não achei esse CNPJ na Receita. Confira os números." };
  const company = companyFromBrasilApi(raw);
  const scored = scoreTarget({
    phone: target.phone,
    reviewCount: target.reviewCount,
    site: target.siteRead ? { cnpjs: [cnpj], whatsapp: target.whatsapp ? [target.whatsapp] : [], emails: [], planBenefit: target.planBenefit, hiring: target.hiring } : null,
    company,
  });
  await getDatabase().update(prospectingTargets).set({
    cnpj, cnpjSource: "manual", company, score: scored.score, band: scored.band, reasons: scored.reasons, updatedAt: new Date(),
  }).where(eq(prospectingTargets.id, target.id));
  return { ok: true as const };
}
