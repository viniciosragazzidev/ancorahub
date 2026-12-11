import "server-only";

import { boolean, date, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

import type { CompanyFacts, ProspectingFilters } from "./core";
import type { MeetingFacts, OutreachSettings } from "./outreach-core";

/** Prospecção (migração 0261, 10/12/2026). */
export const prospectingCampaigns = pgTable("prospecting_campaigns", {
  id: text("id").primaryKey(),
  tenantId: text("tenant_id").notNull(),
  name: text("name").notNull(),
  prompt: text("prompt").notNull().default(""),
  filters: jsonb("filters").$type<ProspectingFilters>().notNull(),
  creditLimit: integer("credit_limit").notNull().default(200),
  creditsSpent: integer("credits_spent").notNull().default(0),
  /** searching | ready | paused | failed | closed */
  status: text("status").notNull().default("searching"),
  progress: jsonb("progress").$type<CampaignProgress>().notNull(),
  error: text("error"),
  pausedAt: timestamp("paused_at", { withTimezone: true }),
  createdBy: text("created_by"),
  /** Abordagem da Sasá (migração 0263). Null = nunca ligada. */
  outreach: jsonb("outreach").$type<OutreachSettings | null>(),
  closedAt: timestamp("closed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("prospecting_campaigns_tenant_idx").on(table.tenantId, table.createdAt),
  index("prospecting_campaigns_status_idx").on(table.status),
]);

export type CampaignProgress = { queriesDone: string[]; failures: number; stopReason?: "campaign_limit" | "monthly_limit" | null };

export const prospectingTargets = pgTable("prospecting_targets", {
  id: text("id").primaryKey(),
  tenantId: text("tenant_id").notNull(),
  campaignId: text("campaign_id").notNull(),
  placeId: text("place_id").notNull(),
  name: text("name").notNull(),
  bairro: text("bairro"),
  ramo: text("ramo"),
  address: text("address"),
  phone: text("phone"),
  whatsapp: text("whatsapp"),
  email: text("email"),
  website: text("website"),
  reviewCount: integer("review_count"),
  /** pending | done */
  enrichment: text("enrichment").notNull().default("pending"),
  siteRead: boolean("site_read").notNull().default(false),
  cnpj: text("cnpj"),
  cnpjSource: text("cnpj_source"),
  company: jsonb("company").$type<CompanyFacts | null>(),
  hiring: boolean("hiring").notNull().default(false),
  planBenefit: boolean("plan_benefit").notNull().default(false),
  score: integer("score").notNull().default(0),
  band: text("band").notNull().default("revisar"),
  reasons: jsonb("reasons").$type<string[]>().notNull().default([]),
  stage: text("stage").notNull().default("to_approve"),
  closedReason: text("closed_reason"),
  remindAt: timestamp("remind_at", { withTimezone: true }),
  leadId: text("lead_id"),
  decidedBy: text("decided_by"),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  // Abordagem (migração 0263)
  contactPhone: text("contact_phone"),
  /** queued | sent | reminded | replied | failed */
  outreachStatus: text("outreach_status"),
  outreachError: text("outreach_error"),
  firstSentAt: timestamp("first_sent_at", { withTimezone: true }),
  remindedAt: timestamp("reminded_at", { withTimezone: true }),
  lastMessageAt: timestamp("last_message_at", { withTimezone: true }),
  lastMessagePreview: text("last_message_preview"),
  lastInboundAt: timestamp("last_inbound_at", { withTimezone: true }),
  replyDueAt: timestamp("reply_due_at", { withTimezone: true }),
  /** wants_person | reschedule | ai_down */
  alert: text("alert"),
  alertAt: timestamp("alert_at", { withTimezone: true }),
  takenOverBy: text("taken_over_by"),
  takenOverAt: timestamp("taken_over_at", { withTimezone: true }),
  meeting: jsonb("meeting").$type<MeetingFacts | null>(),
  meetingOwnerId: text("meeting_owner_id"),
  meetingConfirmedBy: text("meeting_confirmed_by"),
  meetingConfirmedAt: timestamp("meeting_confirmed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("prospecting_targets_campaign_place").on(table.campaignId, table.placeId),
  index("prospecting_targets_stage_idx").on(table.tenantId, table.campaignId, table.stage),
  index("prospecting_targets_enrichment_idx").on(table.campaignId, table.enrichment),
]);

export const prospectingMessages = pgTable("prospecting_messages", {
  id: text("id").primaryKey(),
  tenantId: text("tenant_id").notNull(),
  targetId: text("target_id").notNull(),
  /** in | out */
  direction: text("direction").notNull(),
  /** sasa | empresa | user:<id> */
  author: text("author").notNull(),
  /** first | reminder | reply | human | audio | system */
  kind: text("kind").notNull().default("reply"),
  body: text("body").notNull(),
  providerMessageId: text("provider_message_id"),
  /** Áudio enviado (kind "audio"): OGG/Opus em base64. O texto falado fica em body. */
  audio: text("audio"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("prospecting_messages_target_idx").on(table.targetId, table.createdAt)]);

export type MessageRow = typeof prospectingMessages.$inferSelect;
export type CampaignRow = typeof prospectingCampaigns.$inferSelect;
export type TargetRow = typeof prospectingTargets.$inferSelect;

/** A migração 0261 ainda não rodou neste servidor. */
export function isMissingTable(error: unknown) {
  const found = error as { code?: string; cause?: { code?: string } } | null;
  return (found?.code ?? found?.cause?.code) === "42P01";
}

export function monthlyCreditLimit() {
  const value = Number(process.env.PROSPECTING_MONTHLY_CREDITS);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 1000;
}

/** Base da Receita do Rio, ativas (migração 0262). Dado público, igual para todas as empresas. */
export const receitaRioEstablishments = pgTable("receita_rio_establishments", {
  cnpj: text("cnpj").primaryKey(),
  tradeName: text("trade_name"),
  cep: text("cep"),
  phone1: text("phone1"),
  phone2: text("phone2"),
  openedAt: date("opened_at"),
  cnae: text("cnae"),
});
