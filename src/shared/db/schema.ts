import { relations, sql } from "drizzle-orm";
import {
  boolean,
  bigint,
  check,
  customType,
  date,
  foreignKey,
  index,
  integer,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  unique,
  uniqueIndex,
  jsonb,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";

const vector = customType<{ data: number[]; driverData: string }>({
  dataType() {
    return "vector";
  },
  toDriver(value) {
    if (!value.every(Number.isFinite)) {
      throw new Error("Vector embeddings must contain only finite numbers.");
    }
    return `[${value.join(",")}]`;
  },
  fromDriver(value) {
    return value
      .replace(/^\[/, "")
      .replace(/\]$/, "")
      .split(",")
      .filter(Boolean)
      .map(Number);
  },
});

export const tenantStatusValues = ["active", "inactive", "delinquent"] as const;
export const branchStatusValues = ["active", "inactive"] as const;
export const membershipStatusValues = ["active", "inactive"] as const;
export const availabilityStatusValues = ["available", "paused", "offline"] as const;
export const tenantRoleValues = ["director", "manager", "supervisor", "broker"] as const;
export const customRoleStatusValues = ["draft", "active", "archived"] as const;
export const customRoleScopeValues = ["none", "own", "branch", "tenant"] as const;
export const teamJobTitleValues = ["director", "manager", "supervisor", "broker", "marketing", "plantao", "finance_manager", "finance", "admin_manager", "operations", "support"] as const;
export const userStatusValues = ["pending", "active", "disabled"] as const;
/** `awaiting_reply` ("Aguardando retorno", 05/11): o cliente parou de responder; sai da lista ativa e volta se ele responder. */
export const leadStatusValues = ["new", "distributed", "in_contact", "contacted", "quote_sent", "negotiation", "documentation_pending", "under_analysis", "awaiting_reply", "converted", "lost"] as const;
export const leadOriginValues = ["manual", "webhook"] as const;
export const leadDistributionStatusValues = ["unassigned", "awaiting_unit", "queued", "assigning", "assigned", "distribution_failed", "returned_to_queue"] as const;
export const leadDistributionOriginValues = ["parent", "unit"] as const;
export const assignmentSourceValues = ["manual_director", "manual_manager", "manual_supervisor", "automatic", "duty_schedule", "redistribution", "system_recovery"] as const;
export const leadInteractionTypeValues = [
  "status_change",
  "note",
  "system_alert",
  "document_upload",
  "document_review",
  "quote_generated",
  "whatsapp_msg",
  "service_started",
] as const;
export const webhookCredentialStatusValues = ["active", "revoked"] as const;
export const webhookDeliveryStatusValues = ["received", "processed", "rejected", "failed"] as const;

export const tenantStatus = pgEnum("tenant_status", tenantStatusValues);
export const branchStatus = pgEnum("branch_status", branchStatusValues);
export const membershipStatus = pgEnum(
  "membership_status",
  membershipStatusValues,
);
export const availabilityStatus = pgEnum("availability_status", availabilityStatusValues);
export const tenantRole = pgEnum("tenant_role", tenantRoleValues);
export const customRoleStatus = pgEnum("custom_role_status", customRoleStatusValues);
export const customRoleScope = pgEnum("custom_role_scope", customRoleScopeValues);
export const userStatus = pgEnum("user_status", userStatusValues);
export const leadStatus = pgEnum("lead_status", leadStatusValues);
export const leadOrigin = pgEnum("lead_origin", leadOriginValues);
export const leadInteractionType = pgEnum("lead_interaction_type", leadInteractionTypeValues);
export const webhookCredentialStatus = pgEnum("webhook_credential_status", webhookCredentialStatusValues);
export const webhookDeliveryStatus = pgEnum("webhook_delivery_status", webhookDeliveryStatusValues);
export const marketingImportStatusValues = ["uploading", "processing", "completed", "failed"] as const;
export const marketingImportStatus = pgEnum("marketing_import_status", marketingImportStatusValues);
export const marketingImportResultStatusValues = ["created", "duplicate", "invalid"] as const;
export const marketingImportResultStatus = pgEnum("marketing_import_result_status", marketingImportResultStatusValues);

export const quoteStatusValues = ["draft", "shared", "sent", "accepted", "expired"] as const;
export const quoteStatus = pgEnum("quote_status", quoteStatusValues);
export const catalogStatusValues = ["draft", "published", "archived"] as const;
export const catalogStatus = pgEnum("catalog_status", catalogStatusValues);
export const catalogImportStatusValues = ["draft", "validating", "ready_for_review", "published", "rejected", "failed"] as const;
export const catalogImportStatus = pgEnum("catalog_import_status", catalogImportStatusValues);
export const catalogSourceValues = ["global", "tenant_private"] as const;
export const catalogSource = pgEnum("catalog_source", catalogSourceValues);
export const beneficiaryRelationshipValues = ["titular", "conjuge", "filho", "outro"] as const;
export const beneficiaryRelationship = pgEnum("beneficiary_relationship", beneficiaryRelationshipValues);
export const taskPriorityValues = ["low", "normal", "urgent"] as const;
export const taskPriority = pgEnum("task_priority", taskPriorityValues);
export const onboardingStatus = pgEnum("onboarding_status", ["PENDING", "COMPLETED"]);

const createdAt = timestamp("created_at", { withTimezone: true })
  .notNull()
  .defaultNow();
const updatedAt = timestamp("updated_at", { withTimezone: true })
  .notNull()
  .defaultNow()
  .$onUpdate(() => new Date());

// BetterAuth canonical identity tables. Tenant authorization intentionally lives
// in tenantMemberships rather than in this global identity record.
export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  active: boolean("active").notNull().default(true),
  isPlatformAdmin: boolean("is_platform_admin").notNull().default(false),
  twoFactorEnabled: boolean("two_factor_enabled").notNull().default(false),
  status: userStatus("status").notNull().default("active"),
  createdAt,
  updatedAt,
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt,
    updatedAt,
  },
  (table) => [index("session_user_id_idx").on(table.userId)],
);

export const twoFactor = pgTable(
  "twoFactor",
  {
    id: text("id").primaryKey(),
    secret: text("secret").notNull(),
    backupCodes: text("backup_codes").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    verified: boolean("verified").notNull().default(true),
    failedVerificationCount: integer("failed_verification_count").notNull().default(0),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
  },
  (table) => [index("two_factor_user_id_idx").on(table.userId)],
);

export const passkey = pgTable(
  "passkey",
  {
    id: text("id").primaryKey(),
    name: text("name"),
    publicKey: text("public_key").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    credentialID: text("credential_id").notNull().unique(),
    counter: integer("counter").notNull(),
    deviceType: text("device_type").notNull(),
    backedUp: boolean("backed_up").notNull().default(false),
    transports: text("transports"),
    aaguid: text("aaguid"),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("passkey_user_id_idx").on(table.userId),
    uniqueIndex("passkey_credential_id_unique").on(table.credentialID),
  ],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    issuer: text("issuer"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", {
      withTimezone: true,
    }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", {
      withTimezone: true,
    }),
    scope: text("scope"),
    password: text("password"),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("account_user_id_idx").on(table.userId),
    uniqueIndex("account_provider_account_unique").on(
      table.providerId,
      table.accountId,
    ),
  ],
);

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt,
    updatedAt,
  },
  (table) => [index("verification_identifier_idx").on(table.identifier)],
);

export const tenants = pgTable("tenants", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  legalName: text("legal_name"),
  cnpj: text("cnpj").unique(),
  logoUrl: text("logo_url"),
  brandColor: text("brand_color"),
  initialSetupCompletedAt: timestamp("initial_setup_completed_at", { withTimezone: true }),
  subscriptionPlan: text("subscription_plan").notNull().default("Essencial"),
  slaFirstContactMinutes: text("sla_first_contact_minutes").notNull().default("15"),
  slaStagnantDays: text("sla_stagnant_days").notNull().default("3"),
  feedbackRequiredEnabled: boolean("feedback_required_enabled").notNull().default(true),
  feedbackGraceMinutes: text("feedback_grace_minutes").notNull().default("5"),
  autoRedistributeOnFeedbackTimeout: boolean("auto_redistribute_on_feedback_timeout").notNull().default(true),
  holdDisqualifiedLeads: boolean("hold_disqualified_leads").notNull().default(false),
  feedbackReminderIntervalMinutes: text("feedback_reminder_interval_minutes").notNull().default("30"),
  feedbackReminderMaxAttempts: integer("feedback_reminder_max_attempts").notNull().default(5),
  feedbackPushEnabled: boolean("feedback_push_enabled").notNull().default(true),
  feedbackToastEnabled: boolean("feedback_toast_enabled").notNull().default(true),
  maxActiveLeadsLimit: integer("max_active_leads_limit").notNull().default(10),
  status: tenantStatus("status").notNull().default("active"),
  createdAt,
  updatedAt,
});

export const branches = pgTable(
  "branches",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id),
    name: text("name").notNull(),
    externalId: text("external_id"),
    sourceChannel: text("source_channel").notNull().default("landing_page"),
    sourceCampaign: text("source_campaign"),
    sourceAd: text("source_ad"),
    sourceForm: text("source_form"),
    sourceMetadata: jsonb("source_metadata"),
    status: branchStatus("status").notNull().default("active"),
    acceptingLeads: boolean("accepting_leads").notNull().default(true),
    autoDistribute: boolean("auto_distribute").notNull().default(true),
    isDistributionHub: boolean("is_distribution_hub").notNull().default(false),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("branches_tenant_id_idx").on(table.tenantId),
    unique("branches_id_tenant_id_unique").on(table.id, table.tenantId),
    uniqueIndex("branches_tenant_external_id_unique").on(table.tenantId, table.externalId).where(sql`${table.externalId} IS NOT NULL`),
  ],
);

export const planType = pgEnum("plan_type", ["individual", "empresarial", "familiar", "pme"]);

export const carriers = pgTable(
  "carriers",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id),
    name: text("name").notNull(),
    ansCode: text("ans_code"),
    contact: text("contact"),
    phone: text("phone"),
    email: text("email"),
    status: text("status", { enum: ["active", "inactive"] }).notNull().default("active"),
    notes: text("notes"),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("carriers_tenant_id_idx").on(table.tenantId),
    uniqueIndex("carriers_tenant_name_unique").on(table.tenantId, table.name),
  ],
);

export const carrierPlans = pgTable(
  "carrier_plans",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id),
    carrierId: text("carrier_id")
      .notNull()
      .references(() => carriers.id),
    name: text("name").notNull(),
    type: planType("type").notNull().default("individual"),
      description: text("description"),
    coverage: text("coverage"),
    ansRegistration: text("ans_registration"),
    maxEntryAge: integer("max_entry_age"),
    details: jsonb("details"),
    active: boolean("active").notNull().default(true),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("carrier_plans_tenant_id_idx").on(table.tenantId),
    index("carrier_plans_carrier_id_idx").on(table.carrierId),
  ],
);

export const plans = pgTable("plans", {
  id: text("id").primaryKey(),
  tenantId: text("tenant_id").references(() => tenants.id),
  name: text("name").notNull(),
  active: boolean("active").notNull().default(true),
  createdAt,
});

export const leadWebhookCredentials = pgTable(
  "lead_webhook_credentials",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id),
    branchId: text("branch_id").references(() => branches.id),
    name: text("name").notNull(),
    source: text("source").notNull().default("webhook"),
    tokenPrefix: text("token_prefix").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    status: webhookCredentialStatus("status").notNull().default("active"),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("lead_webhook_credentials_tenant_id_idx").on(table.tenantId),
    index("lead_webhook_credentials_branch_id_idx").on(table.branchId),
    index("lead_webhook_credentials_created_by_idx").on(table.createdBy),
  ],
);

export const leads = pgTable(
  "leads",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    branchId: text("branch_id").references(() => branches.id),
    companyId: text("company_id"),
    corretorId: text("corretor_id").references(() => user.id),
    planId: text("plan_id"),
    nome: text("nome").notNull(),
    telefone: text("telefone").notNull(),
    email: text("email"),
    origem: leadOrigin("origem").notNull().default("manual"),
    tipo: text("tipo").notNull().default("PF"),
    status: leadStatus("status").notNull().default("new"),
    qualificationStatus: text("qualification_status").notNull().default("pending"),
    qualificationState: text("qualification_state").notNull().default("NOT_STARTED"),
    qualificationScore: integer("qualification_score").notNull().default(0),
    qualificationDetails: jsonb("qualification_details").notNull().default({}),
    monthlyValue: numeric("monthly_value", { precision: 12, scale: 2 }),
    livesCount: integer("lives_count"),
    qualificationProfileKey: text("qualification_profile_key"),
    qualificationCompletedAt: timestamp("qualification_completed_at", { withTimezone: true }),
    version: integer("version").notNull().default(1),
    distributionStatus: text("distribution_status").notNull().default("unassigned"),
    distributionOrigin: text("distribution_origin"),
    /** Removed from distribution by a director/manager; only a manual assignment brings it back. */
    distributionRemovedAt: timestamp("distribution_removed_at", { withTimezone: true }),
    distributionRemovalReason: text("distribution_removal_reason"),
    distributionRemovalNote: text("distribution_removal_note"),
    distributionRemovedBy: text("distribution_removed_by"),
      queueId: text("queue_id"),
      dutyScheduleId: text("duty_schedule_id"),
    unitAssignedAt: timestamp("unit_assigned_at", { withTimezone: true }),
    assignmentSource: text("assignment_source"),
    assignmentStrategy: text("assignment_strategy"),
    distributionUpdatedAt: timestamp("distribution_updated_at", { withTimezone: true }),
    assignedAt: timestamp("assigned_at", { withTimezone: true }),
    firstContactAt: timestamp("first_contact_at", { withTimezone: true }),
    serviceStartedAt: timestamp("service_started_at", { withTimezone: true }),
    serviceStartedBy: text("service_started_by").references(() => user.id),
    stageEnteredAt: timestamp("stage_entered_at", { withTimezone: true }).notNull().defaultNow(),
    /** "Manter na etapa" (05/11): a regra de chat parado não mexe no lead até esta data. */
    stageHoldUntil: timestamp("stage_hold_until", { withTimezone: true }),
    /** Etapa em que o lead estava ao ir para "Aguardando retorno": ele volta para ela se o cliente responder. */
    stageBeforeAwaiting: leadStatus("stage_before_awaiting"),
    consentimentoLgpd: boolean("consentimento_lgpd").notNull().default(false),
    formData: jsonb("form_data").notNull().default({}),
    motivoPerda: text("motivo_perda"),
    lossCategory: text("loss_category"),
    slaBreachedAt: timestamp("sla_breached_at", { withTimezone: true }),
    firstContactLatencySeconds: integer("first_contact_latency_seconds"),
    externalId: text("external_id"),
    capturedAt: timestamp("captured_at", { withTimezone: true }),
    sourceChannel: text("source_channel").notNull().default("landing_page"),
    sourceCampaign: text("source_campaign"),
    sourceAd: text("source_ad"),
    sourceForm: text("source_form"),
    sourceMetadata: jsonb("source_metadata"),
    webhookCredentialId: text("webhook_credential_id").references(() => leadWebhookCredentials.id, { onDelete: "set null" }),
    metaCampaignId: text("meta_campaign_id"),
    metaAdSetId: text("meta_ad_set_id"),
    metaAdId: text("meta_ad_id"),
    metaFormId: text("meta_form_id"),
    metaPageId: text("meta_page_id"),
    redistributionCount: integer("redistribution_count").notNull().default(0),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    deletedBy: text("deleted_by").references(() => user.id, { onDelete: "set null" }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    archivedBy: text("archived_by").references(() => user.id, { onDelete: "set null" }),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("leads_tenant_branch_status_idx").on(table.tenantId, table.branchId, table.status),
    index("leads_tenant_distribution_status_idx").on(table.tenantId, table.distributionStatus),
    index("leads_tenant_qualification_state_idx").on(table.tenantId, table.qualificationState),
    index("leads_branch_queue_distribution_idx").on(table.branchId, table.queueId, table.distributionStatus),
    index("leads_corretor_status_idx").on(table.corretorId, table.status),
    index("leads_tenant_company_idx").on(table.tenantId, table.companyId),
    index("leads_webhook_credential_idx").on(table.webhookCredentialId),
    index("leads_tenant_deleted_idx").on(table.tenantId, table.deletedAt),
    index("leads_tenant_archived_idx").on(table.tenantId, table.archivedAt),
    index("leads_corretor_assigned_at_live_idx").on(table.corretorId, table.assignedAt).where(sql`${table.deletedAt} is null`),
    // Dashboard overview (7d/30d) and attention: arrivals and distribution in a window, per tenant or unit.
    // Created by hand with CONCURRENTLY (drizzle/0214_dashboard_overview_indexes.sql, outside the journal).
    index("leads_tenant_created_live_idx").on(table.tenantId, table.createdAt).where(sql`${table.deletedAt} is null and ${table.archivedAt} is null`),
    index("leads_tenant_branch_created_live_idx").on(table.tenantId, table.branchId, table.createdAt).where(sql`${table.deletedAt} is null and ${table.archivedAt} is null`),
    index("leads_tenant_assigned_live_idx").on(table.tenantId, table.assignedAt).where(sql`${table.deletedAt} is null and ${table.archivedAt} is null and ${table.corretorId} is not null`),
    uniqueIndex("leads_credential_external_id_unique").on(table.webhookCredentialId, table.externalId).where(sql`${table.externalId} IS NOT NULL`),
    uniqueIndex("leads_tenant_source_external_id_unique").on(table.tenantId, table.sourceChannel, table.externalId).where(sql`${table.externalId} IS NOT NULL AND ${table.sourceChannel} <> 'landing_page'`),
  ],
);

export const companies = pgTable(
  "companies",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    branchId: text("branch_id").references(() => branches.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    legalName: text("legal_name"),
    cnpj: text("cnpj"),
    employeeCount: integer("employee_count"),
    createdBy: text("created_by").notNull().references(() => user.id),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("companies_tenant_branch_idx").on(table.tenantId, table.branchId),
    uniqueIndex("companies_tenant_cnpj_unique").on(table.tenantId, table.cnpj).where(sql`${table.cnpj} IS NOT NULL`),
  ],
);

/** Tenant-scoped switch and policy for the WhatsApp qualification assistant. */
export const aiQualificationConfigs = pgTable(
  "ai_qualification_configs",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    enabled: boolean("enabled").notNull().default(false),
    assistantName: text("assistant_name").notNull().default("Assistente Âncora Corretora"),
    initialMessage: text("initial_message").notNull(),
    finalMessage: text("final_message").notNull().default("Obrigado! Um corretor continuará seu atendimento em seguida."),
    handoffMessage: text("handoff_message").notNull().default("Vou encaminhar você para um corretor da equipe agora."),
    outOfHoursMessage: text("out_of_hours_message").notNull().default("Recebemos sua mensagem. Nossa equipe responderá no próximo horário de atendimento."),
    absenceMessage: text("absence_message").notNull().default("No momento não há um corretor disponível. Deixaremos seu atendimento na fila."),
    language: text("language").notNull().default("pt-BR"),
    tone: text("tone").notNull().default("friendly"),
    useEmojis: boolean("use_emojis").notNull().default(false),
    formOfAddress: text("form_of_address").notNull().default("voce"),
    maxConversationMinutes: integer("max_conversation_minutes").notNull().default(30),
    maxQuestions: integer("max_questions").notNull().default(6),
    objectives: jsonb("objectives").notNull().default(["understand_need", "route_to_broker"]),
    businessContext: text("business_context"),
    businessHoursStart: text("business_hours_start"),
    businessHoursEnd: text("business_hours_end"),
    businessDays: text("business_days"),
    requiredFields: jsonb("required_fields"),
    /** Director's own wording per qualification question ({ city: "Em que cidade..." }); missing keys keep the built-in wording. */
    questionTexts: jsonb("question_texts"),
    customInstructions: text("custom_instructions"),
    pauseMode: text("pause_mode").notNull().default("handoff_active"),
    version: integer("version").notNull().default(1),
    timeoutMinutes: integer("timeout_minutes").notNull().default(30),
    maxRetries: integer("max_retries").notNull().default(2),
    /** Minutos de cooldown antes de repetir o mesmo template de quick reply (default: 10) */
    quickReplyCooldownMinutes: integer("quick_reply_cooldown_minutes").notNull().default(10),
    /** Janela de tempo (minutos) para contar respostas de "aguardando" (default: 30) */
    quickReplyWaitWindowMinutes: integer("quick_reply_wait_window_minutes").notNull().default(30),
    /** Máximo de respostas de "aguardando" dentro da janela antes de suprimir (default: 2) */
    quickReplyWaitLimitCount: integer("quick_reply_wait_limit_count").notNull().default(2),
    updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
    createdAt,
    updatedAt,
  },
  (table) => [uniqueIndex("ai_qualification_configs_tenant_unique").on(table.tenantId)],
);

/** Developer and QA authorized test numbers for isolated testing without affecting real metrics. */
export const aiQualificationTestNumbers = pgTable(
  "ai_qualification_test_numbers",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    phoneNumber: text("phone_number").notNull(),
    label: text("label").notNull(),
    ownerUserId: text("owner_user_id").references(() => user.id, { onDelete: "set null" }),
    active: boolean("active").notNull().default(true),
    autoResetMode: text("auto_reset_mode").notNull().default("before_each_session"),
    isolatedFromMetrics: boolean("isolated_from_metrics").notNull().default(true),
    isolatedFromQueues: boolean("isolated_from_queues").notNull().default(true),
    allowTestCommands: boolean("allow_test_commands").notNull().default(true),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("ai_qualification_test_numbers_tenant_phone_unique").on(table.tenantId, table.phoneNumber),
  ],
);

/** One active qualification state per lead; the JSON payload contains only answers, never secrets. */
export const aiQualificationSessions = pgTable(
  "ai_qualification_sessions",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    leadId: text("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("waiting_customer"),
    currentQuestionKey: text("current_question_key").notNull().default("city"),
    collectedData: jsonb("collected_data").notNull().default({}),
    missingFields: jsonb("missing_fields").notNull().default([]),
    score: integer("score"),
    summary: text("summary"),
    retryCount: integer("retry_count").notNull().default(0),
    lastInteractionAt: timestamp("last_interaction_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    failureReason: text("failure_reason"),
    version: integer("version").notNull().default(0),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("ai_qualification_sessions_tenant_lead_unique").on(table.tenantId, table.leadId),
    index("ai_qualification_sessions_tenant_status_idx").on(table.tenantId, table.status),
  ],
);

export const agentBehaviorVersions = pgTable(
  "agent_behavior_versions",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    versionNumber: integer("version_number").notNull(),
    status: text("status").notNull().default("DRAFT"),
    policy: jsonb("policy").notNull(),
    validation: jsonb("validation").notNull().default({}),
    summary: text("summary"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    publishedBy: text("published_by").references(() => user.id, { onDelete: "set null" }),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("agent_behavior_versions_tenant_version_unique").on(table.tenantId, table.versionNumber),
    index("agent_behavior_versions_tenant_status_idx").on(table.tenantId, table.status),
  ],
);

export const agentTrainingSimulations = pgTable(
  "agent_training_simulations",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    behaviorVersionId: text("behavior_version_id").notNull().references(() => agentBehaviorVersions.id, { onDelete: "cascade" }),
    scenarioKey: text("scenario_key").notNull(),
    status: text("status").notNull(),
    result: jsonb("result").notNull().default({}),
    review: text("review"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt,
  },
  (table) => [index("agent_training_simulations_version_idx").on(table.tenantId, table.behaviorVersionId, table.scenarioKey)],
);

export const leadBeneficiaries = pgTable(
  "lead_beneficiaries",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    leadId: text("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    birthDate: date("birth_date", { mode: "string" }),
    age: integer("age"),
    cpf: text("cpf"),
    relationship: beneficiaryRelationship("relationship").notNull().default("outro"),
    isHolder: boolean("is_holder").notNull().default(false),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("lead_beneficiaries_tenant_lead_idx").on(table.tenantId, table.leadId),
    index("lead_beneficiaries_lead_holder_idx").on(table.leadId, table.isHolder),
  ],
);

export const leadQueues = pgTable(
  "lead_queues",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    branchId: text("branch_id").references(() => branches.id, { onDelete: "cascade" }),
    exclusiveDutyScheduleId: text("exclusive_duty_schedule_id"),
    exclusiveDutyScheduleIds: jsonb("exclusive_duty_schedule_ids").$type<string[]>().notNull().default([]),
    dutyFallbackPolicy: text("duty_fallback_policy").notNull().default("unit_roster"),
    dutyFallbackQueueId: text("duty_fallback_queue_id"),
    /** Attendance flow of this queue (DEC-127); null keeps today's intake. */
    attendanceFlowId: text("attendance_flow_id"),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    status: text("status").notNull().default("active"),
    assignmentMode: text("assignment_mode").notNull().default("automatic"),
    assignmentStrategy: text("assignment_strategy").notNull().default("capacity"),
    capacityEnabled: boolean("capacity_enabled").notNull().default(false),
    capacityPerBroker: integer("capacity_per_broker"),
    // Offer pacing (see lead-distribution/offer-pacing.ts): 0 disables each rule.
    offerIntervalMinutes: integer("offer_interval_minutes").notNull().default(5),
    maxPendingOffersPerBroker: integer("max_pending_offers_per_broker").notNull().default(1),
    aiQualificationEnabled: boolean("ai_qualification_enabled").notNull().default(true),
    isDefault: boolean("is_default").notNull().default(false),
    // Hue (0-359) on the HSL wheel used to tag this queue's leads in tables/boards.
    // Assigned automatically (farthest from hues already in use) or picked manually
    // from a curated swatch grid — see src/features/lead-distribution/queue-color.ts.
    colorHue: integer("color_hue"),
    createdAt,
    updatedAt,
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [
    index("lead_queues_tenant_branch_idx").on(table.tenantId, table.branchId),
    uniqueIndex("lead_queues_tenant_branch_slug_unique").on(table.tenantId, table.branchId, table.slug),
  ],
);

export const leadDistributionEvents = pgTable(
  "lead_distribution_events",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    leadId: text("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
    fromBranchId: text("from_branch_id"),
    toBranchId: text("to_branch_id"),
    fromQueueId: text("from_queue_id"),
    toQueueId: text("to_queue_id"),
    previousOwnerId: text("previous_owner_id"),
    newOwnerId: text("new_owner_id"),
    action: text("action").notNull(),
    source: text("source").notNull(),
    strategy: text("strategy"),
    reason: text("reason"),
    actorId: text("actor_id").notNull().references(() => user.id),
    metadata: jsonb("metadata").notNull().default({}),
    createdAt,
  },
  (table) => [index("lead_distribution_events_tenant_lead_idx").on(table.tenantId, table.leadId, table.createdAt)],
);

/**
 * Histórico de etapas (05/11, funil profissional): uma linha por mudança de etapa, com quem mudou, por quê,
 * quanto tempo o lead ficou na etapa anterior e a origem do lead no momento. Plano:
 * docs/implementations/active/2026-11-05-etapas-e-funil.md
 */
export const leadStageHistory = pgTable(
  "lead_stage_history",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    leadId: text("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
    fromStatus: leadStatus("from_status"),
    toStatus: leadStatus("to_status").notNull(),
    changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
    /** broker | manager | director | supervisor | ai | rule | system */
    actorType: text("actor_type").notNull(),
    actorUserId: text("actor_user_id"),
    reason: text("reason"),
    lossCode: text("loss_code"),
    secondsInPrevious: integer("seconds_in_previous"),
    branchId: text("branch_id"),
    queueId: text("queue_id"),
    sourceChannel: text("source_channel"),
    metaCampaignId: text("meta_campaign_id"),
    metaAdId: text("meta_ad_id"),
    metaFormId: text("meta_form_id"),
    /** Linha reconstruída do passado (lead_interactions / audit_logs), não registrada na hora. */
    backfilled: boolean("backfilled").notNull().default(false),
  },
  (table) => [
    index("lead_stage_history_tenant_changed_idx").on(table.tenantId, table.changedAt),
    index("lead_stage_history_lead_idx").on(table.leadId, table.changedAt),
  ],
);

/**
 * Marcos do funil por lead (05/11): chegou, mensagens, cada pergunta da qualificação, qualificado,
 * corretor, etapas, perdido/vendido. `dedupeKey` evita contar duas vezes o mesmo marco.
 */
export const leadFunnelEvents = pgTable(
  "lead_funnel_events",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    leadId: text("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
    event: text("event").notNull(),
    stepKey: text("step_key"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    dedupeKey: text("dedupe_key"),
    metadata: jsonb("metadata").notNull().default({}),
    queueId: text("queue_id"),
    branchId: text("branch_id"),
    sourceChannel: text("source_channel"),
    metaCampaignId: text("meta_campaign_id"),
    metaAdId: text("meta_ad_id"),
    metaFormId: text("meta_form_id"),
  },
  (table) => [
    index("lead_funnel_events_tenant_event_idx").on(table.tenantId, table.event, table.occurredAt),
    index("lead_funnel_events_lead_idx").on(table.leadId, table.occurredAt),
    uniqueIndex("lead_funnel_events_dedupe_unique").on(table.tenantId, table.dedupeKey),
  ],
);

export const leadDistributionJobs = pgTable(
  "lead_distribution_jobs",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    leadId: text("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
    type: text("type").notNull().default("process_queued_lead"),
    status: text("status").notNull().default("pending"),
    attemptCount: integer("attempt_count").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(8),
    runAfter: timestamp("run_after", { withTimezone: true }).notNull().defaultNow(),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    lockedBy: text("locked_by"),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    lastErrorCode: text("last_error_code"),
    lastErrorMessage: text("last_error_message"),
    idempotencyKey: text("idempotency_key").notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("lead_distribution_jobs_due_idx").on(table.status, table.runAfter),
    index("lead_distribution_jobs_tenant_created_idx").on(table.tenantId, table.createdAt),
    uniqueIndex("lead_distribution_jobs_active_unique").on(table.tenantId, table.leadId, table.type).where(sql`${table.status} in ('pending', 'retrying', 'processing')`),
  ],
);

export const leadDistributionSettings = pgTable(
  "lead_distribution_settings",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    branchId: text("branch_id").references(() => branches.id, { onDelete: "cascade" }),
    queueId: text("queue_id").references(() => leadQueues.id, { onDelete: "cascade" }),
    automaticRoutingEnabled: boolean("automatic_routing_enabled").notNull().default(true),
    automaticAssignmentEnabled: boolean("automatic_assignment_enabled").notNull().default(true),
    defaultQueueId: text("default_queue_id"),
    fallbackQueueId: text("fallback_queue_id"),
    allowManagerManualAssignment: boolean("allow_manager_manual_assignment").notNull().default(true),
    allowDirectorManualAssignment: boolean("allow_director_manual_assignment").notNull().default(true),
    dutyScheduleEnabled: boolean("duty_schedule_enabled").notNull().default(false),
    active: boolean("active").notNull().default(true),
    updatedBy: text("updated_by").references(() => user.id),
    createdAt,
    updatedAt,
  },
  (table) => [index("lead_distribution_settings_tenant_idx").on(table.tenantId, table.branchId, table.queueId)],
);

export const dutyScheduleTypes = pgTable(
  "duty_schedule_types",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    status: text("status").notNull().default("active"),
    /** Modality the type's plantões are created with (each plantão keeps its own). */
    attendanceMode: text("attendance_mode").notNull().default("online"),
    /** Color of the type in the calendar, the escala and the PDF (0-359 hue). */
    colorHue: integer("color_hue"),
    /** Units that take part in the type; empty = every unit. */
    branchIds: jsonb("branch_ids").$type<string[]>().notNull().default([]),
    defaultStartsAt: text("default_starts_at").notNull().default("09:00"),
    defaultEndsAt: text("default_ends_at").notNull().default("19:00"),
    defaultMinimumBrokers: integer("default_minimum_brokers").notNull().default(1),
    defaultMaximumBrokers: integer("default_maximum_brokers"),
    createdBy: text("created_by").notNull().references(() => user.id),
    updatedBy: text("updated_by").references(() => user.id),
    createdAt,
    updatedAt,
  },
  (table) => [
    check("duty_schedule_types_attendance_mode_check", sql`${table.attendanceMode} in ('online', 'presencial')`),
    uniqueIndex("duty_schedule_types_tenant_name_unique").on(table.tenantId, sql`lower(${table.name})`),
    index("duty_schedule_types_tenant_status_idx").on(table.tenantId, table.status, table.name),
  ],
);

export const unitDutySchedules = pgTable(
  "unit_duty_schedules",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    // Null means this is a tenant-wide plantão. Legacy rows may still keep
    // their historical unit and queue references until they are edited.
    branchId: text("branch_id").references(() => branches.id, { onDelete: "cascade" }),
    queueId: text("queue_id").references(() => leadQueues.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    typeId: text("type_id").references(() => dutyScheduleTypes.id, { onDelete: "set null" }),
    dayOfWeek: integer("day_of_week").notNull(),
    startsAt: text("starts_at").notNull(),
    endsAt: text("ends_at").notNull(),
    priority: integer("priority").notNull().default(100),
    minimumBrokers: integer("minimum_brokers").notNull().default(1),
    maximumBrokers: integer("maximum_brokers"),
    /** Leads each broker may receive in one occurrence of this plantão; null = no cap. */
    maxLeadsPerBroker: integer("max_leads_per_broker"),
    /** Split in a morning and an afternoon shift at this time ("13:30"); null = one shift. */
    shiftSplitAt: text("shift_split_at"),
    attendanceMode: text("attendance_mode").notNull().default("online"),
    status: text("status").notNull().default("active"),
    timezone: text("timezone").notNull().default("America/Sao_Paulo"),
    validFrom: timestamp("valid_from", { withTimezone: true }).notNull(),
    validUntil: timestamp("valid_until", { withTimezone: true }),
    webhookCredentialId: text("webhook_credential_id").references(() => leadWebhookCredentials.id, { onDelete: "set null" }),
    createdBy: text("created_by").notNull().references(() => user.id),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("unit_duty_schedules_tenant_status_idx").on(table.tenantId, table.status, table.dayOfWeek, table.startsAt),
    check("unit_duty_schedules_attendance_mode_check", sql`${table.attendanceMode} in ('online', 'presencial')`),
  ],
);

export const dutyScheduleMonthlyPlans = pgTable(
  "duty_schedule_monthly_plans",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    monthKey: text("month_key").notNull(),
    revision: integer("revision").notNull().default(1),
    status: text("status").notNull().default("draft"),
    quotas: jsonb("quotas").notNull().default([]),
    occurrences: jsonb("occurrences").notNull().default([]),
    assignments: jsonb("assignments").notNull().default([]),
    /** What the planner chose: period, plantão types and each broker's seats (DEC-138). */
    settings: jsonb("settings").notNull().default({}),
    generatedBy: text("generated_by").notNull().references(() => user.id),
    publishedBy: text("published_by").references(() => user.id),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("duty_schedule_monthly_plans_tenant_month_revision_unique").on(table.tenantId, table.monthKey, table.revision),
    uniqueIndex("duty_schedule_monthly_plans_one_published").on(table.tenantId, table.monthKey).where(sql`${table.status} = 'published'`),
    index("duty_schedule_monthly_plans_tenant_month_status_idx").on(table.tenantId, table.monthKey, table.status),
  ],
);

export const clients = pgTable(
  "clients",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    leadId: text("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
    branchId: text("branch_id").references(() => branches.id),
    corretorId: text("corretor_id").references(() => user.id),
    nome: text("nome").notNull(),
    telefone: text("telefone").notNull(),
    email: text("email"),
    convertedAt: timestamp("converted_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt,
  },
  (table) => [
    uniqueIndex("clients_lead_unique").on(table.leadId),
    index("clients_tenant_idx").on(table.tenantId),
    index("clients_corretor_idx").on(table.corretorId),
  ],
);

/**
 * DEC-187 (etapa 4b do modo corretor): contratos que um cliente de carteira anterior já tinha antes do CRM.
 * Não tem venda, valor nem comissão e não alimenta financeiro, metas, ranking ou pontos. Campo desconhecido
 * fica nulo e aparece como pendente. As colunas novas de `clients` (`source`, `origin_note`, `created_by`) ficam
 * em `features/customers/prior-portfolio-schema.ts`, lidas só depois de conferir a migration 0231.
 */
export const clientPriorContractProductValues = ["PF", "PJ", "adesao", "odonto", "outro", "unknown"] as const;
export const clientPriorContractStatusValues = ["active", "cancelled", "unknown"] as const;

export const clientPriorContracts = pgTable(
  "client_prior_contracts",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    clientId: text("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
    brokerId: text("broker_id").notNull().references(() => user.id),
    branchId: text("branch_id").references(() => branches.id),
    productType: text("product_type", { enum: clientPriorContractProductValues }).notNull().default("unknown"),
    carrierName: text("carrier_name"),
    carrierId: text("carrier_id"),
    coverageStartDate: date("coverage_start_date", { mode: "string" }),
    renewalDate: date("renewal_date", { mode: "string" }),
    status: text("status", { enum: clientPriorContractStatusValues }).notNull().default("unknown"),
    notes: text("notes"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("client_prior_contracts_tenant_client_idx").on(table.tenantId, table.clientId),
    index("client_prior_contracts_tenant_renewal_idx").on(table.tenantId, table.renewalDate),
  ],
);

export const leadInteractions = pgTable(
  "lead_interactions",
  {
    id: text("id").primaryKey(),
    leadId: text("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull().references(() => user.id),
    tipo: leadInteractionType("tipo").notNull(),
    conteudo: text("conteudo").notNull(),
    metadata: jsonb("metadata"),
    createdAt,
  },
  (table) => [
    index("lead_interactions_lead_created_idx").on(table.leadId, table.createdAt),
    index("lead_interactions_note_created_idx").on(table.createdAt).where(sql`${table.tipo} = 'note'`),
    index("lead_interactions_user_note_created_idx").on(table.userId, table.createdAt, table.leadId).where(sql`${table.tipo} = 'note'`),
  ],
);

export const leadTaskAssignees = pgTable(
  "lead_task_assignees",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    taskId: text("task_id").notNull().references(() => leadTasks.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    createdAt,
  },
  (table) => [
    unique("lead_task_assignees_task_user_unique").on(table.taskId, table.userId),
    index("lead_task_assignees_tenant_user_idx").on(table.tenantId, table.userId),
  ],
);

export const leadTasks = pgTable(
  "lead_tasks",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    leadId: text("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
    assignedTo: text("assigned_to").references(() => user.id, { onDelete: "set null" }),
    createdBy: text("created_by").notNull().references(() => user.id),
    title: text("title").notNull(),
    description: text("description"),
    priority: taskPriority("priority").notNull().default("normal"),
    dueAt: timestamp("due_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("lead_tasks_tenant_lead_idx").on(table.tenantId, table.leadId),
    index("lead_tasks_assigned_due_idx").on(table.assignedTo, table.dueAt),
    index("lead_tasks_tenant_completed_at_partial_idx").on(table.tenantId, table.completedAt).where(sql`${table.completedAt} is not null`),
  ],
);

export const quotes = pgTable(
  "quotes",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    leadId: text("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
    createdBy: text("created_by").notNull().references(() => user.id),
    status: quoteStatus("status").notNull().default("draft"),
    lives: jsonb("lives").notNull().default([]),
    notes: text("notes"),
    publicToken: text("public_token").notNull().unique(),
    sharedAt: timestamp("shared_at", { withTimezone: true }),
    leadName: text("lead_name"),
    leadPhone: text("lead_phone"),
    totalMonthly: numeric("total_monthly", { precision: 12, scale: 2 }),
    beneficiaryCount: integer("beneficiary_count"),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("quotes_tenant_lead_idx").on(table.tenantId, table.leadId),
    index("quotes_public_token_idx").on(table.publicToken),
  ],
);

export const quoteItems = pgTable(
  "quote_items",
  {
    id: text("id").primaryKey(),
    quoteId: text("quote_id").notNull().references(() => quotes.id, { onDelete: "cascade" }),
    // Quote snapshots may reference legacy, global, or tenant-private plans.
    planId: text("plan_id").notNull(),
    monthlyPrice: numeric("monthly_price", { precision: 12, scale: 2 }).notNull(),
    recommended: boolean("recommended").notNull().default(false),
    snapshot: jsonb("snapshot").notNull().default({}),
    createdAt,
  },
  (table) => [index("quote_items_quote_idx").on(table.quoteId)],
);

export const quoteLineItems = pgTable(
  "quote_line_items",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    quoteId: text("quote_id").notNull().references(() => quotes.id, { onDelete: "cascade" }),
    beneficiaryId: text("beneficiary_id").notNull().references(() => leadBeneficiaries.id, { onDelete: "restrict" }),
    // Quote snapshots may reference legacy, global, or tenant-private plans.
    planId: text("plan_id").notNull(),
    calculatedValue: numeric("calculated_value", { precision: 12, scale: 2 }).notNull(),
    ageAtQuote: integer("age_at_quote").notNull(),
    snapshot: jsonb("snapshot").notNull().default({}),
    createdAt,
  },
  (table) => [
    index("quote_line_items_tenant_quote_idx").on(table.tenantId, table.quoteId),
    uniqueIndex("quote_line_items_quote_beneficiary_plan_unique").on(table.quoteId, table.beneficiaryId, table.planId),
  ],
);

export const carrierPlanPrices = pgTable(
  "carrier_plan_prices",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    planId: text("plan_id").notNull().references(() => carrierPlans.id, { onDelete: "cascade" }),
    ageBand: text("age_band").notNull(),
    monthlyPrice: numeric("monthly_price", { precision: 12, scale: 2 }).notNull(),
    createdAt,
    updatedAt,
  },
  (table) => [uniqueIndex("carrier_plan_prices_plan_age_unique").on(table.planId, table.ageBand)],
);

export const carrierPlanNetworks = pgTable(
  "carrier_plan_networks",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    planId: text("plan_id").notNull().references(() => carrierPlans.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    city: text("city").notNull(),
    specialty: text("specialty"),
    createdAt,
  },
  (table) => [index("carrier_plan_networks_plan_city_idx").on(table.planId, table.city)],
);

// Global catalog: only platform administrators may publish these records. Tenant
// visibility is expressed by the settings tables below instead of duplicating plans.
export const globalCarriers = pgTable(
  "global_carriers",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    legalName: text("legal_name"),
    description: text("description"),
    logoUrl: text("logo_url"),
    ansCode: text("ans_code"),
    status: catalogStatus("status").notNull().default("draft"),
    metadata: jsonb("metadata").notNull().default({}),
    createdBy: text("created_by").references(() => user.id),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("global_carriers_name_unique").on(table.name),
    uniqueIndex("global_carriers_ans_code_unique").on(table.ansCode).where(sql`${table.ansCode} IS NOT NULL`),
    index("global_carriers_status_idx").on(table.status),
  ],
);

export const globalPlans = pgTable(
  "global_plans",
  {
    id: text("id").primaryKey(),
    carrierId: text("carrier_id").notNull().references(() => globalCarriers.id),
    name: text("name").notNull(),
    code: text("code"),
    type: planType("type").notNull().default("individual"),
    description: text("description"),
    coverage: text("coverage"),
    ansRegistration: text("ans_registration"),
    maxEntryAge: integer("max_entry_age"),
    metadata: jsonb("metadata").notNull().default({}),
    status: catalogStatus("status").notNull().default("draft"),
    createdBy: text("created_by").references(() => user.id),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("global_plans_carrier_status_idx").on(table.carrierId, table.status),
    uniqueIndex("global_plans_carrier_code_unique").on(table.carrierId, table.code).where(sql`${table.code} IS NOT NULL`),
  ],
);

export const catalogPriceTables = pgTable(
  "catalog_price_tables",
  {
    id: text("id").primaryKey(),
    planId: text("plan_id").notNull().references(() => globalPlans.id),
    name: text("name").notNull(),
    code: text("code"),
    status: catalogStatus("status").notNull().default("draft"),
    metadata: jsonb("metadata").notNull().default({}),
    createdBy: text("created_by").references(() => user.id),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("catalog_price_tables_plan_status_idx").on(table.planId, table.status),
    uniqueIndex("catalog_price_tables_plan_code_unique").on(table.planId, table.code).where(sql`${table.code} IS NOT NULL`),
  ],
);

export const catalogTableVersions = pgTable(
  "catalog_table_versions",
  {
    id: text("id").primaryKey(),
    priceTableId: text("price_table_id").notNull().references(() => catalogPriceTables.id),
    versionNumber: integer("version_number").notNull(),
    status: catalogStatus("status").notNull().default("draft"),
    effectiveFrom: timestamp("effective_from", { withTimezone: true }).notNull(),
    effectiveTo: timestamp("effective_to", { withTimezone: true }),
    sourceLabel: text("source_label"),
    contentHash: text("content_hash"),
    snapshot: jsonb("snapshot").notNull().default({}),
    publishedBy: text("published_by").references(() => user.id),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (table) => [
    unique("catalog_table_versions_table_number_unique").on(table.priceTableId, table.versionNumber),
    index("catalog_table_versions_lookup_idx").on(table.priceTableId, table.status, table.effectiveFrom),
  ],
);

export const catalogPriceRows = pgTable(
  "catalog_price_rows",
  {
    id: text("id").primaryKey(),
    tableVersionId: text("table_version_id").notNull().references(() => catalogTableVersions.id, { onDelete: "cascade" }),
    ageBand: text("age_band").notNull(),
    minAge: integer("min_age"),
    maxAge: integer("max_age"),
    monthlyPrice: numeric("monthly_price", { precision: 12, scale: 2 }).notNull(),
    criteria: jsonb("criteria").notNull().default({}),
    createdAt,
  },
  (table) => [
    unique("catalog_price_rows_version_age_band_unique").on(table.tableVersionId, table.ageBand),
    index("catalog_price_rows_version_idx").on(table.tableVersionId),
  ],
);

export const tenantCatalogPlanSettings = pgTable(
  "tenant_catalog_plan_settings",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    globalPlanId: text("global_plan_id").notNull().references(() => globalPlans.id, { onDelete: "cascade" }),
    enabled: boolean("enabled").notNull().default(false),
    favorite: boolean("favorite").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    updatedBy: text("updated_by").references(() => user.id),
    createdAt,
    updatedAt,
  },
  (table) => [
    unique("tenant_catalog_plan_settings_tenant_plan_unique").on(table.tenantId, table.globalPlanId),
    index("tenant_catalog_plan_settings_tenant_enabled_idx").on(table.tenantId, table.enabled),
  ],
);

export const branchCatalogPlanRestrictions = pgTable(
  "branch_catalog_plan_restrictions",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    branchId: text("branch_id").notNull().references(() => branches.id, { onDelete: "cascade" }),
    globalPlanId: text("global_plan_id").notNull().references(() => globalPlans.id, { onDelete: "cascade" }),
    restricted: boolean("restricted").notNull().default(true),
    updatedBy: text("updated_by").references(() => user.id),
    createdAt,
    updatedAt,
  },
  (table) => [
    unique("branch_catalog_plan_restrictions_branch_plan_unique").on(table.branchId, table.globalPlanId),
    index("branch_catalog_plan_restrictions_tenant_branch_idx").on(table.tenantId, table.branchId),
  ],
);

// Private catalog extensions are deliberately separate from global entities. They
// can reuse legacy ids during backfill without becoming globally addressable.
export const tenantPrivateCarriers = pgTable(
  "tenant_private_carriers",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    ansCode: text("ans_code"),
    contact: text("contact"),
    phone: text("phone"),
    email: text("email"),
    active: boolean("active").notNull().default(true),
    metadata: jsonb("metadata").notNull().default({}),
    createdBy: text("created_by").references(() => user.id),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (table) => [
    unique("tenant_private_carriers_tenant_name_unique").on(table.tenantId, table.name),
    index("tenant_private_carriers_tenant_active_idx").on(table.tenantId, table.active),
  ],
);

export const tenantPrivatePlans = pgTable(
  "tenant_private_plans",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    carrierId: text("carrier_id").notNull().references(() => tenantPrivateCarriers.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    code: text("code"),
    type: planType("type").notNull().default("individual"),
    description: text("description"),
    coverage: text("coverage"),
    ansRegistration: text("ans_registration"),
    maxEntryAge: integer("max_entry_age"),
    active: boolean("active").notNull().default(true),
    metadata: jsonb("metadata").notNull().default({}),
    createdBy: text("created_by").references(() => user.id),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("tenant_private_plans_tenant_carrier_active_idx").on(table.tenantId, table.carrierId, table.active),
    uniqueIndex("tenant_private_plans_carrier_code_unique").on(table.carrierId, table.code).where(sql`${table.code} IS NOT NULL`),
  ],
);

export const tenantPrivatePriceTables = pgTable(
  "tenant_private_price_tables",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    planId: text("plan_id").notNull().references(() => tenantPrivatePlans.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    code: text("code"),
    active: boolean("active").notNull().default(true),
    metadata: jsonb("metadata").notNull().default({}),
    createdBy: text("created_by").references(() => user.id),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("tenant_private_price_tables_tenant_plan_idx").on(table.tenantId, table.planId, table.active),
    uniqueIndex("tenant_private_price_tables_plan_code_unique").on(table.planId, table.code).where(sql`${table.code} IS NOT NULL`),
  ],
);

export const tenantPrivateTableVersions = pgTable(
  "tenant_private_table_versions",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    priceTableId: text("price_table_id").notNull().references(() => tenantPrivatePriceTables.id, { onDelete: "cascade" }),
    versionNumber: integer("version_number").notNull(),
    status: catalogStatus("status").notNull().default("draft"),
    effectiveFrom: timestamp("effective_from", { withTimezone: true }).notNull(),
    effectiveTo: timestamp("effective_to", { withTimezone: true }),
    sourceLabel: text("source_label"),
    snapshot: jsonb("snapshot").notNull().default({}),
    publishedBy: text("published_by").references(() => user.id),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (table) => [
    unique("tenant_private_table_versions_table_number_unique").on(table.priceTableId, table.versionNumber),
    index("tenant_private_table_versions_lookup_idx").on(table.tenantId, table.priceTableId, table.status, table.effectiveFrom),
  ],
);

export const tenantPrivatePriceRows = pgTable(
  "tenant_private_price_rows",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    tableVersionId: text("table_version_id").notNull().references(() => tenantPrivateTableVersions.id, { onDelete: "cascade" }),
    ageBand: text("age_band").notNull(),
    minAge: integer("min_age"),
    maxAge: integer("max_age"),
    monthlyPrice: numeric("monthly_price", { precision: 12, scale: 2 }).notNull(),
    criteria: jsonb("criteria").notNull().default({}),
    createdAt,
  },
  (table) => [
    unique("tenant_private_price_rows_version_age_band_unique").on(table.tableVersionId, table.ageBand),
    index("tenant_private_price_rows_tenant_version_idx").on(table.tenantId, table.tableVersionId),
  ],
);

export const catalogImportBatches = pgTable(
  "catalog_import_batches",
  {
    id: text("id").primaryKey(),
    source: catalogSource("source").notNull(),
    targetTenantId: text("target_tenant_id").references(() => tenants.id, { onDelete: "cascade" }),
    status: catalogImportStatus("status").notNull().default("draft"),
    fileName: text("file_name"),
    contentHash: text("content_hash"),
    summary: jsonb("summary").notNull().default({}),
    createdBy: text("created_by").notNull().references(() => user.id),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("catalog_import_batches_source_status_idx").on(table.source, table.status),
    index("catalog_import_batches_tenant_idx").on(table.targetTenantId),
  ],
);

export const catalogChangeSets = pgTable(
  "catalog_change_sets",
  {
    id: text("id").primaryKey(),
    importBatchId: text("import_batch_id").references(() => catalogImportBatches.id, { onDelete: "set null" }),
    source: catalogSource("source").notNull(),
    targetTenantId: text("target_tenant_id").references(() => tenants.id, { onDelete: "cascade" }),
    status: catalogImportStatus("status").notNull().default("draft"),
    baseVersionId: text("base_version_id"),
    proposedData: jsonb("proposed_data").notNull().default({}),
    createdBy: text("created_by").notNull().references(() => user.id),
    reviewedBy: text("reviewed_by").references(() => user.id),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("catalog_change_sets_source_status_idx").on(table.source, table.status),
    index("catalog_change_sets_tenant_idx").on(table.targetTenantId),
  ],
);

export const catalogAuditEvents = pgTable(
  "catalog_audit_events",
  {
    id: text("id").primaryKey(),
    actorUserId: text("actor_user_id").notNull().references(() => user.id),
    tenantId: text("tenant_id").references(() => tenants.id, { onDelete: "cascade" }),
    source: catalogSource("source").notNull(),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    metadata: jsonb("metadata").notNull().default({}),
    createdAt,
  },
  (table) => [
    index("catalog_audit_events_tenant_created_idx").on(table.tenantId, table.createdAt),
    index("catalog_audit_events_actor_created_idx").on(table.actorUserId, table.createdAt),
  ],
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => user.id),
    entidade: text("entidade").notNull(),
    entidadeId: text("entidade_id").notNull(),
    acao: text("acao").notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt,
  },
  (table) => [
    index("audit_logs_user_created_idx").on(table.userId, table.createdAt),
    index("audit_logs_entity_idx").on(table.entidade, table.entidadeId, table.createdAt.desc()),
  ],
);

export const systemSettings = pgTable(
  "system_settings",
  {
    key: text("key").primaryKey(),
    value: text("value").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  }
);

export const notifications = pgTable(
  "notifications",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    recipientUserId: text("recipient_user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    leadId: text("lead_id").references(() => leads.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    title: text("title").notNull(),
    message: text("message").notNull(),
    idempotencyKey: text("idempotency_key"),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt,
  },
  (table) => [
    index("notifications_recipient_created_idx").on(table.recipientUserId, table.createdAt),
    index("notifications_tenant_idx").on(table.tenantId),
    // 0238 (24/11/2026): contador de não lidas do sino, em toda tela.
    index("notifications_recipient_unread_idx").on(table.tenantId, table.recipientUserId).where(sql`${table.readAt} IS NULL`),
    uniqueIndex("notifications_tenant_idempotency_unique").on(table.tenantId, table.idempotencyKey).where(sql`${table.idempotencyKey} IS NOT NULL`),
  ],
);

export const routeOnboardingProgress = pgTable(
  "route_onboarding_progress",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    routeKey: text("route_key").notNull(),
    enabled: boolean("enabled").notNull().default(false),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
    resetAt: timestamp("reset_at", { withTimezone: true }),
    version: integer("version").notNull().default(1),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("route_onboarding_progress_user_route_unique").on(table.tenantId, table.userId, table.routeKey),
    index("route_onboarding_progress_user_idx").on(table.tenantId, table.userId),
  ],
);

export const userOnboardingProgress = pgTable(
  "user_onboarding_progress",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    tourKey: text("tour_key").notNull(),
    version: integer("version").notNull().default(1),
    status: text("status").notNull().default("not_started"),
    currentStep: integer("current_step").notNull().default(0),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    skippedAt: timestamp("skipped_at", { withTimezone: true }),
    lastViewedAt: timestamp("last_viewed_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("user_onboarding_progress_user_tour_version_unique").on(table.tenantId, table.userId, table.tourKey, table.version),
    index("user_onboarding_progress_user_idx").on(table.tenantId, table.userId),
  ],
);

/**
 * Weekly availability declared by a broker for automatic lead distribution.
 * Times are stored in the tenant's operational timezone (America/Sao_Paulo
 * for the current distribution engine) and each row represents one interval.
 */
export const brokerAvailabilityWindows = pgTable(
  "broker_availability_windows",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    brokerId: text("broker_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    dayOfWeek: integer("day_of_week").notNull(),
    startsAt: text("starts_at").notNull(),
    endsAt: text("ends_at").notNull(),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("broker_availability_windows_lookup_idx").on(table.tenantId, table.brokerId, table.dayOfWeek, table.startsAt),
    unique("broker_availability_windows_unique_interval").on(table.tenantId, table.brokerId, table.dayOfWeek, table.startsAt, table.endsAt),
  ],
);

export const dutyRosterAssignments = pgTable(
  "duty_roster_assignments",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    branchId: text("branch_id").notNull().references(() => branches.id, { onDelete: "cascade" }),
    scheduleId: text("schedule_id").notNull().references(() => unitDutySchedules.id, { onDelete: "cascade" }),
    brokerId: text("broker_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    dayOfWeek: integer("day_of_week").notNull(),
    startsAt: text("starts_at").notNull(),
    endsAt: text("ends_at").notNull(),
    validFrom: timestamp("valid_from", { withTimezone: true }).notNull(),
    validUntil: timestamp("valid_until", { withTimezone: true }),
    status: text("status").notNull().default("active"),
    // Distinct from `status`: a paused escalado stays visible on the roster
    // (still "active") but is excluded from automatic distribution until
    // resumed — a temporary "skip this shift" toggle, not a removal.
    pausedAt: timestamp("paused_at", { withTimezone: true }),
    pausedBy: text("paused_by").references(() => user.id),
    // Published monthly occurrence (DEC-123): the one date it covers and the
    // plan that published it. Both NULL on the weekly roster.
    dutyDate: date("duty_date"),
    monthlyPlanId: text("monthly_plan_id").references(() => dutyScheduleMonthlyPlans.id, { onDelete: "cascade" }),
    // Per-broker override of the plantão mode (20/10): "online" lets one broker
    // of a presencial plantão confirm with one tap. NULL follows the schedule.
    attendanceMode: text("attendance_mode"),
    createdBy: text("created_by").notNull().references(() => user.id),
    updatedBy: text("updated_by").notNull().references(() => user.id),
    // When the broker joined this slot (reset when he comes back or takes it in a
    // swap): the presence tolerance of a plantão already running counts from here.
    createdAt,
    updatedAt,
  },
  (table) => [
    index("duty_roster_assignments_dated_idx").on(table.tenantId, table.dutyDate, table.scheduleId).where(sql`${table.dutyDate} is not null`),
    uniqueIndex("duty_roster_assignments_dated_unique").on(table.tenantId, table.dutyDate, table.scheduleId, table.brokerId).where(sql`${table.dutyDate} is not null and ${table.status} = 'active'`),
    index("duty_roster_assignments_tenant_branch_idx").on(table.tenantId, table.branchId, table.dayOfWeek, table.startsAt),
    index("duty_roster_assignments_broker_idx").on(table.tenantId, table.brokerId, table.dayOfWeek),
    index("duty_roster_assignments_schedule_idx").on(table.scheduleId, table.status),
    check("duty_roster_assignments_attendance_mode_check", sql`${table.attendanceMode} is null or ${table.attendanceMode} in ('online', 'presencial')`),
  ],
);

/**
 * A broker invited but without an account yet, already put on a plantão
 * (13/10). It cannot receive leads; when the invite is accepted it becomes a
 * real duty_roster_assignments row of the plantão and leaves this table.
 */
export const dutyRosterPending = pgTable(
  "duty_roster_pending",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    scheduleId: text("schedule_id").notNull().references(() => unitDutySchedules.id, { onDelete: "cascade" }),
    brokerProfileId: text("broker_profile_id").notNull().references(() => brokerProfiles.id, { onDelete: "cascade" }),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt,
  },
  (table) => [
    uniqueIndex("duty_roster_pending_schedule_profile_unique").on(table.scheduleId, table.brokerProfileId),
    index("duty_roster_pending_profile_idx").on(table.tenantId, table.brokerProfileId),
  ],
);

/**
 * Troca de corretores entre dois plantões da escala publicada (21/10): o
 * corretor de A passa para B e o de B passa para A. As duas linhas de
 * duty_roster_assignments mudam de corretor; esta tabela guarda a troca para
 * as duas mostrarem "Troca feita" e se o WhatsApp de cada um saiu.
 */
export const dutyRosterSwaps = pgTable(
  "duty_roster_swaps",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    assignmentAId: text("assignment_a_id").notNull().references(() => dutyRosterAssignments.id, { onDelete: "cascade" }),
    assignmentBId: text("assignment_b_id").notNull().references(() => dutyRosterAssignments.id, { onDelete: "cascade" }),
    /** Corretor que estava em A (agora em B). */
    brokerAId: text("broker_a_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    /** Corretor que estava em B (agora em A). */
    brokerBId: text("broker_b_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    scheduleAId: text("schedule_a_id").notNull().references(() => unitDutySchedules.id, { onDelete: "cascade" }),
    scheduleBId: text("schedule_b_id").notNull().references(() => unitDutySchedules.id, { onDelete: "cascade" }),
    dutyDateA: date("duty_date_a").notNull(),
    dutyDateB: date("duty_date_b").notNull(),
    /** WhatsApp to broker A / B: sent, failed, no_phone (NULL while sending). */
    whatsappAStatus: text("whatsapp_a_status"),
    whatsappBStatus: text("whatsapp_b_status"),
    swappedBy: text("swapped_by").references(() => user.id, { onDelete: "set null" }),
    swappedAt: timestamp("swapped_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("duty_roster_swaps_assignment_a_idx").on(table.tenantId, table.assignmentAId),
    index("duty_roster_swaps_assignment_b_idx").on(table.tenantId, table.assignmentBId),
  ],
);

export const dutyPresenceConfirmations = pgTable(
  "duty_presence_confirmations",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    scheduleId: text("schedule_id").notNull().references(() => unitDutySchedules.id, { onDelete: "cascade" }),
    assignmentId: text("assignment_id").notNull().references(() => dutyRosterAssignments.id, { onDelete: "cascade" }),
    brokerId: text("broker_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    dutyDate: date("duty_date").notNull(),
    shiftStartsAt: timestamp("shift_starts_at", { withTimezone: true }).notNull(),
    shiftEndsAt: timestamp("shift_ends_at", { withTimezone: true }).notNull(),
    status: text("status").notNull().default("pending"),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    /** Who released the broker without their click (null = the broker confirmed). */
    confirmedBy: text("confirmed_by").references(() => user.id, { onDelete: "set null" }),
    /** Presencial: photo of the place taken by the broker in the app (R2 key); it releases the broker (confirmedBy = the broker). */
    photoStorageKey: text("photo_storage_key"),
    photoTakenAt: timestamp("photo_taken_at", { withTimezone: true }),
    /** Presencial released by a manager WITHOUT the photo: the reason they wrote (required in that case). */
    releaseNote: text("release_note"),
    notificationStatus: text("notification_status").notNull().default("pending"),
    notificationErrorCode: text("notification_error_code"),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("duty_presence_occurrence_assignment_unique").on(table.tenantId, table.assignmentId, table.dutyDate, table.shiftStartsAt, table.shiftEndsAt),
    index("duty_presence_schedule_date_idx").on(table.tenantId, table.scheduleId, table.dutyDate),
    index("duty_presence_broker_date_idx").on(table.tenantId, table.brokerId, table.dutyDate, table.status),
    index("duty_presence_tenant_confirmed_at_partial_idx").on(table.tenantId, table.confirmedAt).where(sql`${table.confirmedAt} is not null`),
    check("duty_presence_status_check", sql`${table.status} in ('pending', 'confirmed', 'expired', 'absent')`),
    check("duty_presence_notification_status_check", sql`${table.notificationStatus} in ('pending', 'dispatching', 'queued', 'sent', 'error')`),
  ],
);

export const feedbackChecklistTemplates = pgTable(
  "feedback_checklist_templates",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    active: boolean("active").notNull().default(true),
    createdBy: text("created_by").notNull().references(() => user.id),
    createdAt,
    updatedAt,
  },
  (table) => [index("feedback_checklist_templates_tenant_idx").on(table.tenantId)],
);

export const feedbackChecklistItems = pgTable(
  "feedback_checklist_items",
  {
    id: text("id").primaryKey(),
    templateId: text("template_id").notNull().references(() => feedbackChecklistTemplates.id, { onDelete: "cascade" }),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    sortOrder: integer("sort_order").notNull().default(0),
    question: text("question").notNull(),
    answerType: text("answer_type").notNull().default("boolean"),
    options: jsonb("options"),
    required: boolean("required").notNull().default(true),
    createdAt,
  },
  (table) => [index("feedback_checklist_items_template_idx").on(table.templateId, table.sortOrder)],
);

export const leadFeedbacks = pgTable(
  "lead_feedbacks",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    leadId: text("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
    brokerId: text("broker_id").notNull().references(() => user.id),
    type: text("type").notNull(),
    content: text("content"),
    nextAction: text("next_action"),
    nextActionAt: timestamp("next_action_at", { withTimezone: true }),
    checklistId: text("checklist_id").references(() => feedbackChecklistTemplates.id),
    answers: jsonb("answers"),
    createdAt,
  },
  (table) => [index("lead_feedbacks_lead_created_idx").on(table.leadId, table.createdAt)],
);

export const leadAssignmentAttempts = pgTable(
  "lead_assignment_attempts",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    leadId: text("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
    brokerId: text("broker_id").notNull().references(() => user.id),
    sequence: integer("sequence").notNull().default(1),
    assignedAt: timestamp("assigned_at", { withTimezone: true }).notNull(),
    firstContactAt: timestamp("first_contact_at", { withTimezone: true }),
      feedbackDueAt: timestamp("feedback_due_at", { withTimezone: true }).notNull(),
      dutyScheduleId: text("duty_schedule_id"),
    status: text("status").notNull().default("open"),
    expiredAt: timestamp("expired_at", { withTimezone: true }),
    releasedAt: timestamp("released_at", { withTimezone: true }),
    releaseReason: text("release_reason"),
    createdAt,
  },
  (table) => [index("lead_assignment_attempts_open_idx").on(table.tenantId, table.status, table.feedbackDueAt), index("lead_assignment_attempts_lead_idx").on(table.leadId, table.sequence)],
);

export const whatsappConnections = pgTable(
  "whatsapp_connections",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    sessionId: text("session_id"),
    sessionName: text("session_name"),
    status: text("status").notNull().default("disconnected"),
    qrCode: text("qr_code"),
    webhookSecret: text("webhook_secret"),
    chatInternoAtivo: boolean("chat_interno_ativo").notNull().default(true),
    connectedAt: timestamp("connected_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("whatsapp_connections_user_idx").on(table.tenantId, table.userId), index("whatsapp_connections_session_idx").on(table.sessionId), uniqueIndex("whatsapp_connections_tenant_user_unique").on(table.tenantId, table.userId).where(sql`${table.userId} IS NOT NULL`)],
);

/**
 * Canal de comunicação persistido e resolvido pelo provedor. A identidade de
 * tenant nunca vem do webhook: para a Meta ela é derivada exclusivamente do
 * phoneNumberId previamente associado a este registro.
 */
export const communicationChannels = pgTable(
  "communication_channels",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    branchId: text("branch_id").references(() => branches.id, { onDelete: "set null" }),
    ownerUserId: text("owner_user_id").references(() => user.id, { onDelete: "set null" }),
    provider: text("provider").notNull(),
    channelType: text("channel_type").notNull().default("shared"),
    status: text("status").notNull().default("pending"),
    businessId: text("business_id"),
    wabaId: text("waba_id"),
    phoneNumberId: text("phone_number_id"),
    displayPhoneNumber: text("display_phone_number"),
    verifiedName: text("verified_name"),
    qualityRating: text("quality_rating"),
    messagingLimit: text("messaging_limit"),
    /** Provider-confirmed lifecycle; `status` remains the tenant pause control. */
    registrationStatus: text("registration_status").notNull().default("pending"),
    registrationPinCiphertext: text("registration_pin_ciphertext"),
    registrationErrorCode: text("registration_error_code"),
    registeredAt: timestamp("registered_at", { withTimezone: true }),
    accessTokenCiphertext: text("access_token_ciphertext"),
    tokenKeyVersion: text("token_key_version"),
    tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }),
    isDefault: boolean("is_default").notNull().default(false),
    /** "cloud_api" (number registered by the CRM) or "coexistence" (number kept in the WhatsApp Business app). */
    onboardingMode: text("onboarding_mode").notNull().default("cloud_api"),
    /** Coexistence only: the one-time contacts/history sync (requested, done, failed). */
    syncStatus: text("sync_status"),
    syncRequestedAt: timestamp("sync_requested_at", { withTimezone: true }),
    syncError: text("sync_error"),
    lastWebhookAt: timestamp("last_webhook_at", { withTimezone: true }),
    activatedAt: timestamp("activated_at", { withTimezone: true }),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("communication_channels_tenant_status_idx").on(table.tenantId, table.status),
    index("communication_channels_tenant_branch_idx").on(table.tenantId, table.branchId),
    uniqueIndex("communication_channels_provider_phone_unique").on(table.provider, table.phoneNumberId).where(sql`${table.phoneNumberId} IS NOT NULL`),
  ],
);

/**
 * Identificadores não sensíveis da conta Meta de cada corretora. O token de
 * acesso permanece cifrado exclusivamente em communication_channels.
 */
export const metaIntegrationSettings = pgTable(
  "meta_integration_settings",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    communicationChannelId: text("communication_channel_id").references(() => communicationChannels.id, { onDelete: "set null" }),
    facebookPageId: text("facebook_page_id"),
    adAccountId: text("ad_account_id"),
    pixelId: text("pixel_id"),
    datasetId: text("dataset_id"),
    tutorialCompletedAt: timestamp("tutorial_completed_at", { withTimezone: true }),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    lastError: text("last_error"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("meta_integration_settings_tenant_unique").on(table.tenantId),
    index("meta_integration_settings_channel_idx").on(table.communicationChannelId),
  ],
);

/** Minimal, PII-free webhook ledger for replay protection and operational audit. */
export const communicationChannelWebhookEvents = pgTable(
  "communication_channel_webhook_events",
  {
    id: text("id").primaryKey(),
    channelId: text("channel_id").references(() => communicationChannels.id, { onDelete: "set null" }),
    provider: text("provider").notNull(),
    externalEventId: text("external_event_id"),
    eventType: text("event_type").notNull(),
    payloadHash: text("payload_hash").notNull(),
    status: text("status").notNull().default("received"),
    errorCode: text("error_code"),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
  },
  (table) => [
    index("communication_channel_webhook_events_channel_idx").on(table.channelId, table.receivedAt),
    uniqueIndex("communication_channel_webhook_events_provider_external_unique").on(table.provider, table.externalEventId).where(sql`${table.externalEventId} IS NOT NULL`),
  ],
);

/**
 * Conexões Meta por tenant obtidas via Facebook Login for Business + Embedded Signup v4.
 */
export const metaConnections = pgTable(
  "meta_connections",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    businessId: text("business_id").notNull(),
    businessName: text("business_name"),
    accessTokenCiphertext: text("access_token_ciphertext").notNull(),
    tokenKeyVersion: text("token_key_version").notNull().default("v1"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    status: text("status").notNull().default("connected"), // connected, disconnected, expired, error
    permissions: jsonb("permissions").notNull().default([]),
    lastError: text("last_error"),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("meta_connections_tenant_business_unique").on(table.tenantId, table.businessId),
    index("meta_connections_tenant_status_idx").on(table.tenantId, table.status),
  ],
);

/**
 * Espelho local sincronizado dos templates oficiais de mensagem da WABA (Meta).
 */
export const metaWhatsAppTemplates = pgTable(
  "meta_whatsapp_templates",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    wabaId: text("waba_id").notNull(),
    metaTemplateId: text("meta_template_id"),
    name: text("name").notNull(),
    language: text("language").notNull().default("pt_BR"),
    category: text("category").notNull().default("UTILITY"),
    status: text("status").notNull().default("PENDING"),
    qualityRating: text("quality_rating"),
    componentsJson: jsonb("components_json").notNull().default([]),
    headerType: text("header_type").notNull().default("NONE"),
    bodyText: text("body_text"),
    footerText: text("footer_text"),
    variablesJson: jsonb("variables_json").notNull().default([]),
    buttonsJson: jsonb("buttons_json").notNull().default([]),
    origin: text("origin").notNull().default("CRM"),
    rejectedReason: text("rejected_reason"),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    createdAt,
    updatedAt,
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [
    index("meta_whatsapp_templates_tenant_waba_idx").on(table.tenantId, table.wabaId, table.status),
    uniqueIndex("meta_whatsapp_templates_tenant_name_lang_unique").on(table.tenantId, table.wabaId, table.name, table.language),
  ],
);

/**
 * Mapeamento dinâmico de utilidade comercial do CRM para templates Meta aprovados.
 */
export const metaWhatsAppTemplateUsages = pgTable(
  "meta_whatsapp_template_usages",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    eventKey: text("event_key").notNull(),
    templateId: text("template_id").notNull().references(() => metaWhatsAppTemplates.id, { onDelete: "cascade" }),
    variableMappingsJson: jsonb("variable_mappings_json").notNull().default({}),
    active: boolean("active").notNull().default(true),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("meta_whatsapp_template_usages_tenant_event_unique").on(table.tenantId, table.eventKey),
    index("meta_whatsapp_template_usages_tenant_active_idx").on(table.tenantId, table.active),
  ],
);

/** Páginas do Facebook vinculadas ao tenant/conexão Meta */
export const metaPages = pgTable(
  "meta_pages",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    connectionId: text("connection_id").notNull().references(() => metaConnections.id, { onDelete: "cascade" }),
    pageId: text("page_id").notNull(),
    name: text("name").notNull(),
    accessTokenCiphertext: text("access_token_ciphertext"),
    status: text("status").notNull().default("active"),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("meta_pages_tenant_page_unique").on(table.tenantId, table.pageId),
    index("meta_pages_tenant_idx").on(table.tenantId),
  ],
);

/** Contas de anúncios Meta associadas */
export const metaAdAccounts = pgTable(
  "meta_ad_accounts",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    connectionId: text("connection_id").notNull().references(() => metaConnections.id, { onDelete: "cascade" }),
    adAccountId: text("ad_account_id").notNull(),
    name: text("name").notNull(),
    /** Default lead destination inherited by campaigns synced from this ad account. */
    defaultQueueId: text("default_queue_id").references(() => leadQueues.id, { onDelete: "set null" }),
    currency: text("currency").notNull().default("BRL"),
    accountStatus: integer("account_status").notNull().default(1),
    status: text("status").notNull().default("active"),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("meta_ad_accounts_tenant_account_unique").on(table.tenantId, table.adAccountId),
    index("meta_ad_accounts_tenant_idx").on(table.tenantId),
  ],
);

/** Campanhas de anúncios Meta */
export const metaCampaigns = pgTable(
  "meta_campaigns",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    adAccountId: text("ad_account_id").notNull(),
    campaignId: text("campaign_id").notNull(),
    name: text("name").notNull(),
    objective: text("objective"),
    status: text("status").notNull().default("PAUSED"),
    dailyBudget: integer("daily_budget"),
    lifetimeBudget: integer("lifetime_budget"),
    startTime: timestamp("start_time", { withTimezone: true }),
    stopTime: timestamp("stop_time", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("meta_campaigns_tenant_campaign_unique").on(table.tenantId, table.campaignId),
    index("meta_campaigns_tenant_status_idx").on(table.tenantId, table.status),
    index("meta_campaigns_ad_account_idx").on(table.tenantId, table.adAccountId),
  ],
);

/** Conjuntos de anúncios (Ad Sets) */
/** Tenant-owned entry rule that sends Lead Ads from one Meta campaign into a CRM queue. */
export const metaCampaignQueueRoutes = pgTable(
  "meta_campaign_queue_routes",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    campaignId: text("campaign_id").notNull(),
    queueId: text("queue_id").references(() => leadQueues.id, { onDelete: "cascade" }),
    enabled: boolean("enabled").notNull().default(true),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("meta_campaign_queue_routes_tenant_campaign_unique").on(table.tenantId, table.campaignId),
    index("meta_campaign_queue_routes_queue_idx").on(table.tenantId, table.queueId),
  ],
);

/** Regra de entrada mais específica para um anúncio Meta. */
export const metaAdQueueRoutes = pgTable(
  "meta_ad_queue_routes",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    adId: text("ad_id").notNull(),
    queueId: text("queue_id").references(() => leadQueues.id, { onDelete: "cascade" }),
    enabled: boolean("enabled").notNull().default(true),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("meta_ad_queue_routes_tenant_ad_unique").on(table.tenantId, table.adId),
    index("meta_ad_queue_routes_queue_idx").on(table.tenantId, table.queueId),
  ],
);

/** Regra de entrada para um formulário de Lead Ads Meta. */
export const metaFormQueueRoutes = pgTable(
  "meta_form_queue_routes",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    formId: text("form_id").notNull(),
    queueId: text("queue_id").references(() => leadQueues.id, { onDelete: "cascade" }),
    enabled: boolean("enabled").notNull().default(true),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("meta_form_queue_routes_tenant_form_unique").on(table.tenantId, table.formId),
    index("meta_form_queue_routes_queue_idx").on(table.tenantId, table.queueId),
  ],
);

/**
 * One-time, server-owned authorization handoff for a Meta product. Browser
 * values are never credentials; the callback validates the state then stores
 * the encrypted credential and the Graph-confirmed asset snapshot here until
 * the authenticated Director confirms the selection.
 */
export const metaConnectionAttempts = pgTable(
  "meta_connection_attempts",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    product: text("product").notNull(),
    stateHash: text("state_hash").notNull(),
    status: text("status").notNull().default("pending"),
    accessTokenCiphertext: text("access_token_ciphertext"),
    assetSnapshot: jsonb("asset_snapshot"),
    tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    errorCode: text("error_code"),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("meta_connection_attempts_state_unique").on(table.stateHash),
    index("meta_connection_attempts_tenant_status_idx").on(table.tenantId, table.product, table.status),
  ],
);

export const metaAdSets = pgTable(
  "meta_ad_sets",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    campaignId: text("campaign_id").notNull(),
    adSetId: text("ad_set_id").notNull(),
    name: text("name").notNull(),
    status: text("status").notNull().default("PAUSED"),
    targeting: jsonb("targeting"),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("meta_ad_sets_tenant_adset_unique").on(table.tenantId, table.adSetId),
    index("meta_ad_sets_campaign_idx").on(table.tenantId, table.campaignId),
  ],
);

/** Anúncios (Ads) */
export const metaAds = pgTable(
  "meta_ads",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    adSetId: text("ad_set_id").notNull(),
    adId: text("ad_id").notNull(),
    leadGenFormId: text("lead_gen_form_id"),
    name: text("name").notNull(),
    status: text("status").notNull().default("PAUSED"),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("meta_ads_tenant_ad_unique").on(table.tenantId, table.adId),
    index("meta_ads_ad_set_idx").on(table.tenantId, table.adSetId),
  ],
);

/** Gasto diário de cada anúncio (Marketing › Desempenho, 02/12/2026), lido do /insights da Meta na sincronização. */
export const metaAdSpendDaily = pgTable(
  "meta_ad_spend_daily",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    adAccountId: text("ad_account_id").notNull(),
    campaignId: text("campaign_id").notNull(),
    adSetId: text("ad_set_id"),
    adId: text("ad_id").notNull(),
    date: date("date").notNull(),
    spend: numeric("spend", { precision: 14, scale: 2 }).notNull().default("0"),
    impressions: integer("impressions").notNull().default(0),
    clicks: integer("clicks").notNull().default(0),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("meta_ad_spend_daily_tenant_ad_date_unique").on(table.tenantId, table.adId, table.date),
    index("meta_ad_spend_daily_tenant_date_idx").on(table.tenantId, table.date, table.campaignId),
  ],
);

/**
 * O que o cliente viu no anúncio (10/11/2026): título, texto e imagem do criativo.
 * Cache por empresa e anúncio, preenchido pelo referral do WhatsApp e pela Graph.
 * Só conteúdo público: sem nome interno, sem verba. Plano: 2026-11-10-corretor-ve-anuncio-do-lead.md.
 */
export const metaAdCreatives = pgTable(
  "meta_ad_creatives",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    adId: text("ad_id").notNull(),
    title: text("title"),
    body: text("body"),
    /** image | video | carousel */
    mediaType: text("media_type"),
    /** URL da Meta: expira, por isso a Graph renova depois de 24 h. */
    imageUrl: text("image_url"),
    /** graph | referral */
    source: text("source").notNull(),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }),
    fetchError: text("fetch_error"),
    fetchAttempts: integer("fetch_attempts").notNull().default(0),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("meta_ad_creatives_tenant_ad_unique").on(table.tenantId, table.adId),
  ],
);

/**
 * O plano que a campanha anuncia, escrito pela gestão para o corretor (10/11/2026):
 * "Custo-benefício Amil a partir de R$ 89, individual". Separado de meta_campaigns
 * para o sync da Meta nunca apagar o texto.
 */
export const metaCampaignBrokerBriefs = pgTable(
  "meta_campaign_broker_briefs",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    campaignId: text("campaign_id").notNull(),
    offer: text("offer").notNull(),
    updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("meta_campaign_broker_briefs_tenant_campaign_unique").on(table.tenantId, table.campaignId),
  ],
);

/** Formulários Lead Ads */
export const metaLeadForms = pgTable(
  "meta_lead_forms",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    pageId: text("page_id").notNull(),
    formId: text("form_id").notNull(),
    name: text("name").notNull(),
    status: text("status").notNull().default("ACTIVE"),
    locale: text("locale"),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("meta_lead_forms_tenant_form_unique").on(table.tenantId, table.formId),
    index("meta_lead_forms_page_idx").on(table.tenantId, table.pageId),
  ],
);

/** Pixels da Meta */
export const metaPixels = pgTable(
  "meta_pixels",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    pixelId: text("pixel_id").notNull(),
    name: text("name").notNull(),
    status: text("status").notNull().default("active"),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("meta_pixels_tenant_pixel_unique").on(table.tenantId, table.pixelId),
  ],
);

/** Datasets da Meta */
export const metaDatasets = pgTable(
  "meta_datasets",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    datasetId: text("dataset_id").notNull(),
    name: text("name").notNull(),
    status: text("status").notNull().default("active"),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("meta_datasets_tenant_dataset_unique").on(table.tenantId, table.datasetId),
  ],
);

/** Conversions API for CRM: per-tenant switch, target dataset and Events Manager test code. Off by default. */
export const metaConversionSettings = pgTable(
  "meta_conversion_settings",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    enabled: boolean("enabled").notNull().default(false),
    datasetId: text("dataset_id"),
    testEventCode: text("test_event_code"),
    enabledAt: timestamp("enabled_at", { withTimezone: true }),
    backfilledAt: timestamp("backfilled_at", { withTimezone: true }),
    updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("meta_conversion_settings_tenant_unique").on(table.tenantId),
    index("meta_conversion_settings_updated_by_idx").on(table.updatedBy),
  ],
);

/**
 * Outbox of lead stage events for the Conversions API for CRM. One row per
 * (lead, stage); the meta-conversions job sends pending rows to the dataset.
 */
export const metaConversionEvents = pgTable(
  "meta_conversion_events",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    leadId: text("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
    stage: text("stage").notNull(),
    eventName: text("event_name").notNull(),
    eventId: text("event_id").notNull(),
    /** Lead Ads leadgen id (user_data.lead_id). */
    metaLeadId: text("meta_lead_id").notNull(),
    eventTime: timestamp("event_time", { withTimezone: true }).notNull(),
    status: text("status").notNull().default("pending"), // pending, sent, failed, skipped
    attempts: integer("attempts").notNull().default(0),
    /** Backoff and claim lease: a row is due only when this is in the past. */
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    lastError: text("last_error"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    response: jsonb("response"),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("meta_conversion_events_tenant_lead_stage_unique").on(table.tenantId, table.leadId, table.stage),
    uniqueIndex("meta_conversion_events_tenant_event_id_unique").on(table.tenantId, table.eventId),
    index("meta_conversion_events_due_idx").on(table.status, table.nextAttemptAt, table.createdAt),
    index("meta_conversion_events_tenant_status_idx").on(table.tenantId, table.status, table.updatedAt),
    index("meta_conversion_events_lead_idx").on(table.leadId),
  ],
);

/** Logs operacionais de sincronização da Meta */
export const metaSyncLogs = pgTable(
  "meta_sync_logs",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    syncType: text("sync_type").notNull(), // campaigns, lead_forms, full, token_refresh
    status: text("status").notNull(), // success, error, in_progress
    itemsSynced: integer("items_synced").notNull().default(0),
    errorDetails: text("error_details"),
    durationMs: integer("duration_ms"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (table) => [
    index("meta_sync_logs_tenant_started_idx").on(table.tenantId, table.startedAt),
  ],
);

/** Ledger de eventos de Webhook da Meta */
export const metaWebhookEvents = pgTable(
  "meta_webhook_events",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").references(() => tenants.id, { onDelete: "cascade" }),
    provider: text("provider").notNull().default("meta_ads"),
    externalEventId: text("external_event_id"),
    eventType: text("event_type").notNull(), // leadgen, messaging, ad_account
    payloadHash: text("payload_hash").notNull(),
    status: text("status").notNull().default("received"), // received, processed, failed, ignored
    errorCode: text("error_code"),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
  },
  (table) => [
    index("meta_webhook_events_tenant_idx").on(table.tenantId, table.receivedAt),
    uniqueIndex("meta_webhook_events_external_unique").on(table.externalEventId).where(sql`${table.externalEventId} IS NOT NULL`),
  ],
);

export const whatsappMessages = pgTable(
  "whatsapp_messages",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    leadId: text("lead_id").references(() => leads.id, { onDelete: "cascade" }),
    clientId: text("client_id").references(() => clients.id, { onDelete: "cascade" }),
    communicationChannelId: text("communication_channel_id").references(() => communicationChannels.id, { onDelete: "set null" }),
    whatsappConnectionId: text("whatsapp_connection_id").references(() => whatsappConnections.id, { onDelete: "set null" }),
    wahaNumberId: text("waha_number_id").references(() => wahaNumbers.id, { onDelete: "set null" }),
    conversationId: text("conversation_id"),
    senderRole: text("sender_role").default("user"),
    provider: text("provider").notNull().default("openwa_legacy"),
    messageId: text("message_id"),
    providerStatus: text("provider_status"),
    phone: text("phone").notNull(),
    direction: text("direction").notNull(),
    body: text("body").notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
    /** Official conversation media (DEC-098): metadata only; binaries live in private R2. */
    mediaKind: text("media_kind"),
    mediaMimeType: text("media_mime_type"),
    mediaFilename: text("media_filename"),
    mediaSizeBytes: integer("media_size_bytes"),
    mediaStorageKey: text("media_storage_key"),
    mediaProviderId: text("media_provider_id"),
    mediaSha256: text("media_sha256"),
    createdAt,
  },
  (table) => [
    index("whatsapp_messages_tenant_lead_idx").on(table.tenantId, table.leadId, table.createdAt),
    index("whatsapp_messages_tenant_sent_idx").on(table.tenantId, table.sentAt.desc()),
    index("whatsapp_messages_tenant_connection_sent_idx").on(table.tenantId, table.whatsappConnectionId, table.sentAt.desc()).where(sql`${table.whatsappConnectionId} IS NOT NULL`),
    uniqueIndex("whatsapp_messages_message_unique").on(table.tenantId, table.messageId),
  ],
);

/** Private documents uploaded for internal reporting, never exposed through a public URL. */
export const internalReportDocuments = pgTable(
  "internal_report_documents",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    filename: text("filename").notNull(),
    storageKey: text("storage_key").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    checksumSha256: text("checksum_sha256").notNull(),
    uploadedBy: text("uploaded_by").notNull().references(() => user.id, { onDelete: "restrict" }),
    createdAt,
  },
  (table) => [index("internal_report_documents_tenant_created_idx").on(table.tenantId, table.createdAt)],
);

/** Platform-owned WAHA sessions. They never contain tenant credentials. */
export const wahaNumbers = pgTable(
  "waha_numbers",
  {
    id: text("id").primaryKey(),
    relaySessionId: text("relay_session_id").notNull(),
    displayPhoneNumber: text("display_phone_number").notNull(),
    tenantId: text("tenant_id").references(() => tenants.id, { onDelete: "restrict" }),
    branchId: text("branch_id").references(() => branches.id, { onDelete: "restrict" }),
    scope: text("scope").notNull().default("platform"),
    label: text("label"),
    capabilities: jsonb("capabilities").$type<{ inbound: boolean; cadence: boolean; ai: boolean; brokerFallback?: boolean; qualificationFallback?: boolean }>().notNull().default({ inbound: true, cadence: false, ai: false }),
    status: text("status").notNull().default("pending"),
    maxMessagesPerHour: integer("max_messages_per_hour").notNull().default(60),
    minIntervalSeconds: integer("min_interval_seconds").notNull().default(45),
    lastHealthAt: timestamp("last_health_at", { withTimezone: true }),
    lastErrorCode: text("last_error_code"),
    /** Spacing slot: when this number last sent (compare-and-set before each send). */
    lastSentAt: timestamp("last_sent_at", { withTimezone: true }),
    /** Circuit breaker: consecutive send failures and the pause they caused. */
    consecutiveFailures: integer("consecutive_failures").notNull().default(0),
    pausedUntil: timestamp("paused_until", { withTimezone: true }),
    /** When the current phone was paired: the warm-up counts from here, not from the row's creation. */
    connectedAt: timestamp("connected_at", { withTimezone: true }),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("waha_numbers_relay_session_unique").on(table.relaySessionId),
    uniqueIndex("waha_numbers_display_phone_unique").on(table.displayPhoneNumber),
    index("waha_numbers_status_idx").on(table.status),
    index("waha_numbers_tenant_scope_idx").on(table.tenantId, table.branchId, table.status),
  ],
);

/** Team notices (DEC-125): on/off and primary channel per tenant; missing rows use the catalog defaults. */
export const teamNoticeSettings = pgTable(
  "team_notice_settings",
  {
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    noticeKey: text("notice_key").notNull(),
    enabled: boolean("enabled").notNull(),
    channel: text("channel", { enum: ["company_number", "meta"] }).notNull(),
    freeMessageId: text("free_message_id").references(() => messageTemplates.id, { onDelete: "set null" }),
    /** Library messages that rotate for this notice on the company number (the first is also `freeMessageId`). */
    freeMessageIds: jsonb("free_message_ids").$type<string[]>().notNull().default([]),
    updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.tenantId, table.noticeKey] })],
);

/** Tags the team puts on lead conversations: a name and a hue (shown as a dot, like queues). */
export const leadTags = pgTable(
  "lead_tags",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    colorHue: integer("color_hue").notNull(),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("lead_tags_tenant_name_unique").on(table.tenantId, sql`lower(${table.name})`)],
);

/** Which tags each lead has. */
export const leadTagAssignments = pgTable(
  "lead_tag_assignments",
  {
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    leadId: text("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
    tagId: text("tag_id").notNull().references(() => leadTags.id, { onDelete: "cascade" }),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.leadId, table.tagId] }),
    index("lead_tag_assignments_tenant_tag_idx").on(table.tenantId, table.tagId),
  ],
);

/** WhatsApp profile pictures of contacts, cached (WhatsApp's link expires). `imageBase64` null = no picture. */
export const contactAvatars = pgTable(
  "contact_avatars",
  {
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    phoneKey: text("phone_key").notNull(),
    imageBase64: text("image_base64"),
    contentType: text("content_type"),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.tenantId, table.phoneKey] })],
);

/** Tenant-owned cadence aggregate. Published versions are immutable. */
export const wahaCadences = pgTable(
  "waha_cadences",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    branchId: text("branch_id").references(() => branches.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    status: text("status").notNull().default("draft"),
    activeVersionId: text("active_version_id"),
    createdBy: text("created_by").notNull().references(() => user.id, { onDelete: "restrict" }),
    pausedAt: timestamp("paused_at", { withTimezone: true }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("waha_cadences_tenant_status_idx").on(table.tenantId, table.status),
    index("waha_cadences_branch_idx").on(table.tenantId, table.branchId),
  ],
);

export const wahaCadenceVersions = pgTable(
  "waha_cadence_versions",
  {
    id: text("id").primaryKey(),
    cadenceId: text("cadence_id").notNull().references(() => wahaCadences.id, { onDelete: "cascade" }),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    status: text("status").notNull().default("draft"),
    wahaNumberId: text("waha_number_id").references(() => wahaNumbers.id, { onDelete: "restrict" }),
    definition: jsonb("definition").notNull().default({}),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdBy: text("created_by").notNull().references(() => user.id, { onDelete: "restrict" }),
    createdAt,
  },
  (table) => [
    uniqueIndex("waha_cadence_versions_unique").on(table.cadenceId, table.version),
    index("waha_cadence_versions_tenant_status_idx").on(table.tenantId, table.status),
  ],
);

/** A recipient is referenced by CRM record, so the cadence store never needs a raw phone copy. */
export const wahaCadenceRuns = pgTable(
  "waha_cadence_runs",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    cadenceId: text("cadence_id").notNull().references(() => wahaCadences.id, { onDelete: "cascade" }),
    versionId: text("version_id").notNull().references(() => wahaCadenceVersions.id, { onDelete: "restrict" }),
    wahaNumberId: text("waha_number_id").notNull().references(() => wahaNumbers.id, { onDelete: "restrict" }),
    recipientType: text("recipient_type").notNull(),
    recipientId: text("recipient_id").notNull(),
    contactPhoneHash: text("contact_phone_hash").notNull(),
    status: text("status").notNull().default("queued"),
    currentStep: integer("current_step").notNull().default(0),
    nextActionAt: timestamp("next_action_at", { withTimezone: true }),
    inboundAt: timestamp("inbound_at", { withTimezone: true }),
    pausedAt: timestamp("paused_at", { withTimezone: true }),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    lastErrorCode: text("last_error_code"),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("waha_cadence_runs_version_recipient_unique").on(table.versionId, table.recipientType, table.recipientId),
    index("waha_cadence_runs_tenant_status_due_idx").on(table.tenantId, table.status, table.nextActionAt),
    index("waha_cadence_runs_phone_hash_idx").on(table.contactPhoneHash, table.status),
  ],
);

/** Durable outbound work for the WAHA relay. Message bodies remain in the immutable version definition. */
export const wahaDeliveryOutbox = pgTable(
  "waha_delivery_outbox",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    runId: text("run_id").notNull().references(() => wahaCadenceRuns.id, { onDelete: "cascade" }),
    wahaNumberId: text("waha_number_id").notNull().references(() => wahaNumbers.id, { onDelete: "restrict" }),
    stepIndex: integer("step_index").notNull(),
    kind: text("kind").notNull().default("cadence"),
    messageBody: text("message_body"),
    idempotencyKey: text("idempotency_key").notNull(),
    status: text("status").notNull().default("pending"),
    attemptCount: integer("attempt_count").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(5),
    runAfter: timestamp("run_after", { withTimezone: true }).notNull().defaultNow(),
    providerMessageId: text("provider_message_id"),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    lockedBy: text("locked_by"),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    lastErrorCode: text("last_error_code"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    failedAt: timestamp("failed_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("waha_delivery_outbox_tenant_idempotency_unique").on(table.tenantId, table.idempotencyKey),
    index("waha_delivery_outbox_due_idx").on(table.status, table.runAfter),
    index("waha_delivery_outbox_run_idx").on(table.runId, table.createdAt),
  ],
);

/** Global suppression is a one-way normalized-phone hash, never an address book. */
export const wahaSuppressions = pgTable(
  "waha_suppressions",
  {
    id: text("id").primaryKey(),
    phoneHash: text("phone_hash").notNull(),
    reason: text("reason").notNull(),
    source: text("source").notNull(),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt,
  },
  (table) => [uniqueIndex("waha_suppressions_phone_unique").on(table.phoneHash)],
);

export const wahaWebhookEvents = pgTable(
  "waha_webhook_events",
  {
    id: text("id").primaryKey(),
    externalEventId: text("external_event_id").notNull(),
    eventType: text("event_type").notNull(),
    payloadHash: text("payload_hash").notNull(),
    status: text("status").notNull().default("received"),
    errorCode: text("error_code"),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
  },
  (table) => [uniqueIndex("waha_webhook_events_external_unique").on(table.externalEventId)],
);

export const aiConversations = pgTable(
  "ai_conversations",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    leadId: text("lead_id").references(() => leads.id, { onDelete: "cascade" }),
    clientId: text("client_id").references(() => clients.id, { onDelete: "cascade" }),
    communicationChannelId: text("communication_channel_id").references(() => communicationChannels.id, { onDelete: "set null" }),
    assignedUserId: text("assigned_user_id").references(() => user.id, { onDelete: "set null" }),
    status: text("status").notNull().default("NEW"),
    aiModel: text("ai_model").default("openrouter/auto"),
    qualificationSummary: text("qualification_summary"),
    transferReason: text("transfer_reason"),
    pausedByUserId: text("paused_by_user_id").references(() => user.id, { onDelete: "set null" }),
    lockVersion: integer("lock_version").notNull().default(1),
    language: text("language").notNull().default("pt-BR"),
    lastProcessedMessageId: text("last_processed_message_id"),
    memory: jsonb("memory"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    lastActivityAt: timestamp("last_activity_at", { withTimezone: true }).notNull().defaultNow(),
    transferredAt: timestamp("transferred_at", { withTimezone: true }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    automationState: text("automation_state").notNull().default("AI_ACTIVE"),
    quickReplyLastTemplate: text("quick_reply_last_template"),
    quickReplyLastSentAt: timestamp("quick_reply_last_sent_at", { withTimezone: true }),
    quickReplyWaitWindowStartedAt: timestamp("quick_reply_wait_window_started_at", { withTimezone: true }),
    quickReplyWaitResponseCount: integer("quick_reply_wait_response_count").notNull().default(0),
    optOutAt: timestamp("opt_out_at", { withTimezone: true }),
    wrongNumberAt: timestamp("wrong_number_at", { withTimezone: true }),
    behaviorVersionId: text("behavior_version_id").references(() => agentBehaviorVersions.id, { onDelete: "set null" }),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("ai_conversations_tenant_status_idx").on(table.tenantId, table.status),
    index("ai_conversations_tenant_lead_idx").on(table.tenantId, table.leadId),
    index("ai_conversations_assigned_user_idx").on(table.assignedUserId),
    index("ai_conversations_behavior_version_idx").on(table.tenantId, table.behaviorVersionId),
  ],
);

/**
 * Durable side effects emitted by lead intake and distribution. The aggregate
 * state and this record are committed together; workers may then retry without
 * replaying the webhook or changing lead ownership twice.
 */
export const leadEffectOutbox = pgTable(
  "lead_effect_outbox",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    leadId: text("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
    // Declared without a Drizzle relation because webhook_deliveries is defined
    // later in this schema; the database migration still enforces the FK.
    webhookDeliveryId: text("webhook_delivery_id"),
    type: text("type").notNull(),
    status: text("status").notNull().default("pending"),
    payload: jsonb("payload").notNull().default({}),
    idempotencyKey: text("idempotency_key").notNull(),
    attemptCount: integer("attempt_count").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(8),
    runAfter: timestamp("run_after", { withTimezone: true }).notNull().defaultNow(),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    lockedBy: text("locked_by"),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    lastErrorCode: text("last_error_code"),
    lastErrorMessage: text("last_error_message"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    failedAt: timestamp("failed_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("lead_effect_outbox_tenant_idempotency_unique").on(table.tenantId, table.idempotencyKey),
    index("lead_effect_outbox_due_idx").on(table.status, table.runAfter),
    index("lead_effect_outbox_tenant_lead_idx").on(table.tenantId, table.leadId, table.createdAt),
  ],
);

/** Versioned, tenant-owned policy used only by the automatic assignment engine. */
export const leadDistributionPolicies = pgTable(
  "lead_distribution_policies",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    queueId: text("queue_id").references(() => leadQueues.id, { onDelete: "cascade" }),
    profileKey: text("profile_key"),
    enabled: boolean("enabled").notNull().default(true),
    version: integer("version").notNull().default(1),
    policy: jsonb("policy").notNull().default({}),
    updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("lead_distribution_policies_tenant_idx").on(table.tenantId, table.queueId),
    uniqueIndex("lead_distribution_policies_scope_unique").on(table.tenantId, table.queueId, table.profileKey),
  ],
);

/** Dynamic multi-attribute routing rules matrix used to map leads to queues/branches/broker groups. */
export const leadRoutingRules = pgTable(
  "lead_routing_rules",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    priority: integer("priority").notNull().default(1),
    enabled: boolean("enabled").notNull().default(true),
    distributionMode: text("distribution_mode").notNull().default("automatic"), // "automatic" | "manual"
    conditions: jsonb("conditions").$type<{
      planTypes?: string[];
      sources?: string[];
      cities?: string[];
      minLives?: number;
      maxLives?: number;
      qualificationStatuses?: string[];
    }>().notNull().default({}),
    targetType: text("target_type").notNull().default("queue"), // "queue" | "branch" | "broker_group" | "specific_broker"
    targetId: text("target_id").notNull(),
    fallbackQueueId: text("fallback_queue_id").references(() => leadQueues.id, { onDelete: "set null" }),
    updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("lead_routing_rules_tenant_idx").on(table.tenantId, table.enabled, table.priority),
  ],
);

/** Short-lived authorization grants created by an authenticated CRM session. */
export const extensionAuthCodes = pgTable(
  "extension_auth_codes",
  {
    id: text("id").primaryKey(),
    codeHash: text("code_hash").notNull().unique(),
    extensionId: text("extension_id"),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt,
  },
  (table) => [index("extension_auth_codes_expiry_idx").on(table.expiresAt)],
);

/** Hashed, revocable browser-extension sessions. The raw token never leaves the exchange response. */
export const extensionSessions = pgTable(
  "extension_sessions",
  {
    id: text("id").primaryKey(),
    tokenHash: text("token_hash").notNull().unique(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    deviceId: text("device_id").notNull(),
    extensionVersion: text("extension_version").notNull(),
    permissions: jsonb("permissions").notNull().default([]),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
    createdAt,
  },
  (table) => [
    index("extension_sessions_user_idx").on(table.userId, table.revokedAt),
    index("extension_sessions_tenant_idx").on(table.tenantId, table.revokedAt),
  ],
);

export const extensionSettings = pgTable(
  "extension_settings",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    enabled: boolean("enabled").notNull().default(false),
    minimumVersion: text("minimum_version").notNull().default("0.1.0"),
    allowInsert: boolean("allow_insert").notNull().default(true),
    maxSuggestions: integer("max_suggestions").notNull().default(3),
    updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
    createdAt,
    updatedAt,
  },
  (table) => [uniqueIndex("extension_settings_tenant_unique").on(table.tenantId)],
);

/**
 * Atendimento → Situações. `builtin`: phrases a tenant taught for a system
 * situation (key = its rule key) and whether an optional one is on.
 * `custom`: the tenant's own situation with a fixed reply and action.
 */
export const attendanceSituations = pgTable(
  "attendance_situations",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    situationKey: text("situation_key").notNull(),
    kind: text("kind", { enum: ["builtin", "custom"] }).notNull(),
    title: text("title"),
    examplePhrases: jsonb("example_phrases").$type<string[]>().notNull().default([]),
    response: text("response"),
    action: text("action", { enum: ["continue", "transfer"] }),
    enabled: boolean("enabled").notNull().default(true),
    /** "manual", "suggestion" (approved from an AI suggestion) or "auto" (activated by the AI). */
    origin: text("origin").notNull().default("manual"),
    updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
    createdAt,
    updatedAt,
  },
  (table) => [uniqueIndex("attendance_situations_tenant_key_unique").on(table.tenantId, table.situationKey)],
);

/**
 * Every question asked in the middle of the qualification (personal data
 * removed), with the situation that covered it (null = none did): the
 * source of the AI's situation suggestions and of the coverage indicator.
 */
export const situationLearningEvents = pgTable(
  "situation_learning_events",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    conversationId: text("conversation_id"),
    leadId: text("lead_id").references(() => leads.id, { onDelete: "set null" }),
    question: text("question").notNull(),
    normalizedQuestion: text("normalized_question").notNull(),
    matchedSituationKey: text("matched_situation_key"),
    aiAnswer: text("ai_answer"),
    brokerAnswer: text("broker_answer"),
    brokerAnsweredAt: timestamp("broker_answered_at", { withTimezone: true }),
    channel: text("channel"),
    communicationChannelId: text("communication_channel_id"),
    suggestionId: text("suggestion_id"),
    clusteredAt: timestamp("clustered_at", { withTimezone: true }),
    createdAt,
  },
  (table) => [
    index("situation_learning_events_tenant_created_idx").on(table.tenantId, table.createdAt),
    index("situation_learning_events_uncovered_idx").on(table.tenantId, table.clusteredAt).where(sql`${table.matchedSituationKey} IS NULL`),
  ],
);

/** A situation the AI proposes from questions no situation covered, for a director to review. */
export const situationSuggestions = pgTable(
  "situation_suggestions",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    status: text("status", { enum: ["pending", "approved", "merged", "dismissed", "auto_activated"] }).notNull().default("pending"),
    /** "new": a new situation; "merge": teach these phrases to an existing one. */
    kind: text("kind", { enum: ["new", "merge"] }).notNull(),
    targetSituationKey: text("target_situation_key"),
    title: text("title").notNull(),
    phrases: jsonb("phrases").$type<string[]>().notNull().default([]),
    responses: jsonb("responses").$type<string[]>().notNull().default([]),
    action: text("action", { enum: ["continue", "transfer"] }).notNull().default("continue"),
    occurrences: integer("occurrences").notNull().default(0),
    examples: jsonb("examples").$type<string[]>().notNull().default([]),
    firstAskedAt: timestamp("first_asked_at", { withTimezone: true }),
    lastAskedAt: timestamp("last_asked_at", { withTimezone: true }),
    fromBroker: boolean("from_broker").notNull().default(false),
    modelUsed: text("model_used"),
    resolvedSituationKey: text("resolved_situation_key"),
    resolvedBy: text("resolved_by").references(() => user.id, { onDelete: "set null" }),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    notifiedAt: timestamp("notified_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (table) => [index("situation_suggestions_tenant_status_idx").on(table.tenantId, table.status)],
);

export const aiQuickReplyTemplates = pgTable(
  "ai_quick_reply_templates",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    ruleKey: text("rule_key").notNull(),
    templateKey: text("template_key").notNull(),
    body: text("body").notNull(),
    active: boolean("active").notNull().default(true),
    updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("ai_quick_reply_templates_tenant_rule_unique").on(table.tenantId, table.ruleKey),
    index("ai_quick_reply_templates_tenant_active_idx").on(table.tenantId, table.active),
  ],
);

export const aiQuickReplyEvents = pgTable(
  "ai_quick_reply_events",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    conversationId: text("conversation_id").references(() => aiConversations.id, { onDelete: "cascade" }),
    leadId: text("lead_id").references(() => leads.id, { onDelete: "cascade" }),
    sourceMessageId: text("source_message_id"),
    intent: text("intent").notNull(),
    ruleKey: text("rule_key").notNull(),
    templateKey: text("template_key"),
    outcome: text("outcome").notNull(),
    estimatedTokensSaved: integer("estimated_tokens_saved").notNull().default(0),
    notifiedUserId: text("notified_user_id").references(() => user.id, { onDelete: "set null" }),
    createdAt,
  },
  (table) => [
    index("ai_quick_reply_events_tenant_created_idx").on(table.tenantId, table.createdAt),
    index("ai_quick_reply_events_conversation_idx").on(table.conversationId, table.createdAt),
  ],
);

export const aiAttendanceLogs = pgTable(
  "ai_attendance_logs",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    conversationId: text("conversation_id").references(() => aiConversations.id, { onDelete: "cascade" }),
    leadId: text("lead_id").references(() => leads.id, { onDelete: "cascade" }),
    provider: text("provider").notNull().default("openrouter"),
    modelUsed: text("model_used").notNull(),
    promptTokens: integer("prompt_tokens").default(0),
    completionTokens: integer("completion_tokens").default(0),
    totalTokens: integer("total_tokens").default(0),
    estimatedCost: text("estimated_cost").default("0"),
    latencyMs: integer("latency_ms").default(0),
    status: text("status").notNull().default("success"),
    errorMessage: text("error_message"),
    sourceMessageId: text("source_message_id"),
    createdAt,
  },
  (table) => [
    index("ai_attendance_logs_tenant_conv_idx").on(table.tenantId, table.conversationId),
    index("ai_attendance_logs_tenant_created_idx").on(table.tenantId, table.createdAt),
  ],
);

/** Áudios de lead em qualificação considerados pela IA (0225): a vez (slot 1 ou 2) é única por lead. */
export const leadAudioTranscriptions = pgTable(
  "lead_audio_transcriptions",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    leadId: text("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
    providerMessageId: text("provider_message_id").notNull(),
    slot: integer("slot"),
    status: text("status").notNull(),
    durationSeconds: numeric("duration_seconds", { precision: 8, scale: 2 }),
    provider: text("provider"),
    model: text("model"),
    estimatedCostUsd: numeric("estimated_cost_usd", { precision: 10, scale: 6 }),
    error: text("error"),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("lead_audio_transcriptions_lead_slot_unique").on(table.tenantId, table.leadId, table.slot).where(sql`${table.slot} IS NOT NULL`),
    uniqueIndex("lead_audio_transcriptions_message_unique").on(table.tenantId, table.providerMessageId),
    index("lead_audio_transcriptions_tenant_created_idx").on(table.tenantId, table.createdAt),
  ],
);

export const webhookDeliveries = pgTable(
  "webhook_deliveries",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id),
    credentialId: text("credential_id")
      .notNull()
      .references(() => leadWebhookCredentials.id),
    requestId: text("request_id").notNull(),
    idempotencyKey: text("idempotency_key"),
    externalId: text("external_id"),
    payloadHash: text("payload_hash").notNull(),
    status: webhookDeliveryStatus("status").notNull().default("received"),
    leadId: text("lead_id").references(() => leads.id),
    errorCode: text("error_code"),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
  },
  (table) => [
    index("webhook_deliveries_tenant_id_idx").on(table.tenantId),
    index("webhook_deliveries_credential_id_idx").on(table.credentialId),
    uniqueIndex("webhook_deliveries_credential_idempotency_unique").on(table.credentialId, table.idempotencyKey).where(sql`${table.idempotencyKey} IS NOT NULL`),
  ],
);

export const platformAuditLogs = pgTable(
  "platform_audit_logs",
  {
    id: text("id").primaryKey(),
    actorUserId: text("actor_user_id")
      .notNull()
      .references(() => user.id),
    action: text("action").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id").notNull(),
    metadata: jsonb("metadata"),
    createdAt,
  },
  (table) => [index("platform_audit_logs_actor_idx").on(table.actorUserId)],
);

/** Admin purge jobs — tracks batched deletion of tenant operational data. */
export const platformPurgeJobs = pgTable(
  "platform_purge_jobs",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id),
    actorUserId: text("actor_user_id")
      .notNull()
      .references(() => user.id),
    status: text("status").notNull().default("pending"), // pending | running | completed | failed
    totalLeads: integer("total_leads").default(0),
    deletedLeads: integer("deleted_leads").default(0),
    totalConversations: integer("total_conversations").default(0),
    deletedConversations: integer("deleted_conversations").default(0),
    currentPhase: text("current_phase"), // messages, conversations, leads, etc.
    error: text("error"),
    createdAt,
    updatedAt,
    completedAt: timestamp("completed_at"),
  },
  (table) => [
    index("platform_purge_jobs_tenant_idx").on(table.tenantId),
    index("platform_purge_jobs_status_idx").on(table.status),
  ],
);

/** Tenant-owned role profiles. System roles remain immutable in tenant_memberships.role. */
export const customRoles = pgTable(
  "custom_roles",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    color: text("color").notNull().default("primary"),
    icon: text("icon").notNull().default("shield"),
    scope: customRoleScope("scope").notNull().default("none"),
    status: customRoleStatus("status").notNull().default("draft"),
    version: integer("version").notNull().default(1),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("custom_roles_tenant_name_unique").on(table.tenantId, table.name),
    index("custom_roles_tenant_status_idx").on(table.tenantId, table.status),
  ],
);

export const customRolePermissions = pgTable(
  "custom_role_permissions",
  {
    id: text("id").primaryKey(),
    customRoleId: text("custom_role_id").notNull().references(() => customRoles.id, { onDelete: "cascade" }),
    permissionKey: text("permission_key").notNull(),
    createdAt,
  },
  (table) => [
    uniqueIndex("custom_role_permission_unique").on(table.customRoleId, table.permissionKey),
    index("custom_role_permissions_key_idx").on(table.permissionKey),
  ],
);

export const customRoleEvents = pgTable(
  "custom_role_events",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    customRoleId: text("custom_role_id").notNull().references(() => customRoles.id, { onDelete: "cascade" }),
    actorUserId: text("actor_user_id").notNull().references(() => user.id),
    action: text("action").notNull(),
    version: integer("version").notNull(),
    snapshot: jsonb("snapshot").notNull().default({}),
    createdAt,
  },
  (table) => [index("custom_role_events_role_created_idx").on(table.customRoleId, table.createdAt)],
);

export const tenantCustomRoleSettings = pgTable(
  "tenant_custom_role_settings",
  {
    tenantId: text("tenant_id").primaryKey().references(() => tenants.id, { onDelete: "cascade" }),
    enabled: boolean("enabled").notNull().default(false),
    updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
    createdAt,
    updatedAt,
  },
);

export const tenantMemberships = pgTable(
  "tenant_memberships",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id),
    userId: text("user_id")
      .notNull()
      .references(() => user.id),
    branchId: text("branch_id"),
    supervisorId: text("supervisor_id").references(() => user.id, { onDelete: "set null" }),
    role: tenantRole("role").notNull(),
    jobTitle: text("job_title").notNull().default("broker"),
    customRoleId: text("custom_role_id").references(() => customRoles.id, { onDelete: "set null" }),
    status: membershipStatus("status").notNull().default("active"),
    availabilityStatus: availabilityStatus("availability_status").notNull().default("available"),
    preferredExperienceMode: text("preferred_experience_mode").notNull().default("LIGHT"),
    /** "Novo lead recebido" pop-up (toast + sound); off keeps only the bell/inbox. */
    leadToastEnabled: boolean("lead_toast_enabled").notNull().default(true),
    rankingOptOut: boolean("ranking_opt_out").notNull().default(false),
    onboardingDismissedAt: timestamp("onboarding_dismissed_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("tenant_memberships_tenant_id_idx").on(table.tenantId),
    index("tenant_memberships_user_id_idx").on(table.userId),
    index("tenant_memberships_branch_id_idx").on(table.branchId),
    index("tenant_memberships_supervisor_id_idx").on(table.supervisorId),
    index("tenant_memberships_custom_role_idx").on(table.customRoleId),
    unique("tenant_memberships_tenant_user_unique").on(
      table.tenantId,
      table.userId,
    ),
    foreignKey({
      columns: [table.branchId, table.tenantId],
      foreignColumns: [branches.id, branches.tenantId],
      name: "tenant_memberships_branch_tenant_fk",
    }),
  ],
);

export const internalChatConversations = pgTable(
  "internal_chat_conversations",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    type: text("type").notNull().default("direct"),
    name: text("name"),
    directKey: text("direct_key"),
    createdBy: text("created_by").notNull().references(() => user.id),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt,
    updatedAt,
  },
  (table) => [
    check("internal_chat_conversations_type_check", sql`${table.type} in ('direct', 'group')`),
    check("internal_chat_conversations_name_check", sql`${table.name} is null or char_length(trim(${table.name})) between 1 and 80`),
    uniqueIndex("internal_chat_conversation_tenant_id_unique").on(table.id, table.tenantId),
    uniqueIndex("internal_chat_conversation_direct_key_unique").on(table.tenantId, table.directKey).where(sql`${table.directKey} is not null`),
    index("internal_chat_conversation_recent_idx").on(table.tenantId, table.lastMessageAt.desc()),
  ],
);

export const internalChatMembers = pgTable(
  "internal_chat_members",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull(),
    conversationId: text("conversation_id").notNull(),
    userId: text("user_id").notNull(),
    addedBy: text("added_by").notNull(),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
    removedAt: timestamp("removed_at", { withTimezone: true }),
    lastReadAt: timestamp("last_read_at", { withTimezone: true }),
    createdAt,
  },
  (table) => [
    uniqueIndex("internal_chat_member_unique").on(table.tenantId, table.conversationId, table.userId),
    index("internal_chat_member_user_idx").on(table.tenantId, table.userId, table.removedAt),
    foreignKey({ columns: [table.conversationId, table.tenantId], foreignColumns: [internalChatConversations.id, internalChatConversations.tenantId], name: "internal_chat_member_conversation_tenant_fk" }).onDelete("cascade"),
    foreignKey({ columns: [table.tenantId, table.userId], foreignColumns: [tenantMemberships.tenantId, tenantMemberships.userId], name: "internal_chat_member_membership_fk" }).onDelete("cascade"),
    foreignKey({ columns: [table.tenantId, table.addedBy], foreignColumns: [tenantMemberships.tenantId, tenantMemberships.userId], name: "internal_chat_member_added_by_membership_fk" }).onDelete("cascade"),
  ],
);

export const internalChatMessages = pgTable(
  "internal_chat_messages",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull(),
    conversationId: text("conversation_id").notNull(),
    senderUserId: text("sender_user_id").notNull(),
    kind: text("kind").notNull().default("text"),
    body: text("body"),
    createdAt,
  },
  (table) => [
    check("internal_chat_message_kind_check", sql`${table.kind} in ('text', 'file', 'audio')`),
    check("internal_chat_message_body_length_check", sql`${table.body} is null or char_length(${table.body}) <= 10000`),
    uniqueIndex("internal_chat_message_tenant_id_unique").on(table.id, table.tenantId),
    index("internal_chat_message_conversation_created_idx").on(table.tenantId, table.conversationId, table.createdAt),
    foreignKey({ columns: [table.conversationId, table.tenantId], foreignColumns: [internalChatConversations.id, internalChatConversations.tenantId], name: "internal_chat_message_conversation_tenant_fk" }).onDelete("cascade"),
    foreignKey({ columns: [table.tenantId, table.senderUserId], foreignColumns: [tenantMemberships.tenantId, tenantMemberships.userId], name: "internal_chat_message_sender_membership_fk" }).onDelete("cascade"),
  ],
);

export const internalChatAttachments = pgTable(
  "internal_chat_attachments",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull(),
    conversationId: text("conversation_id").notNull(),
    messageId: text("message_id").notNull(),
    uploadedBy: text("uploaded_by").notNull(),
    storageKey: text("storage_key").notNull().unique(),
    filename: text("filename").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
    checksumSha256: text("checksum_sha256").notNull(),
    createdAt,
  },
  (table) => [
    check("internal_chat_attachment_size_check", sql`${table.sizeBytes} between 1 and 26214400`),
    index("internal_chat_attachment_conversation_idx").on(table.tenantId, table.conversationId, table.createdAt.desc()),
    foreignKey({ columns: [table.conversationId, table.tenantId], foreignColumns: [internalChatConversations.id, internalChatConversations.tenantId], name: "internal_chat_attachment_conversation_tenant_fk" }).onDelete("cascade"),
    foreignKey({ columns: [table.messageId, table.tenantId], foreignColumns: [internalChatMessages.id, internalChatMessages.tenantId], name: "internal_chat_attachment_message_tenant_fk" }).onDelete("cascade"),
    foreignKey({ columns: [table.tenantId, table.uploadedBy], foreignColumns: [tenantMemberships.tenantId, tenantMemberships.userId], name: "internal_chat_attachment_uploader_membership_fk" }).onDelete("cascade"),
  ],
);
export const supervisorNotes = pgTable(
  "supervisor_notes",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    supervisorId: text("supervisor_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    brokerId: text("broker_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    followUpAt: timestamp("follow_up_at", { withTimezone: true }),
  },
  (table) => [
    check("supervisor_notes_kind_check", sql`${table.kind} in ('orientacao', 'elogio', 'alerta', 'melhoria', 'acompanhamento')`),
    check("supervisor_notes_body_length_check", sql`char_length(${table.body}) between 1 and 1000`),
    index("supervisor_notes_tenant_broker_created_idx").on(table.tenantId, table.brokerId, table.createdAt.desc()),
  ],
);

export const supervisorTransferRequests = pgTable(
  "supervisor_transfer_requests",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    brokerId: text("broker_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    fromSupervisorId: text("from_supervisor_id").references(() => user.id, { onDelete: "set null" }),
    toSupervisorId: text("to_supervisor_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    branchId: text("branch_id").notNull(),
    reason: text("reason").notNull(),
    status: text("status").notNull().default("pending"),
    decidedBy: text("decided_by").references(() => user.id, { onDelete: "set null" }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("supervisor_transfer_requests_status_check", sql`${table.status} in ('pending', 'approved', 'rejected', 'cancelled')`),
    check("supervisor_transfer_requests_reason_length_check", sql`char_length(trim(${table.reason})) between 1 and 1000`),
    foreignKey({
      columns: [table.branchId, table.tenantId],
      foreignColumns: [branches.id, branches.tenantId],
      name: "supervisor_transfer_requests_branch_tenant_fk",
    }).onDelete("cascade"),
    uniqueIndex("supervisor_transfer_requests_one_pending_broker_idx").on(table.tenantId, table.brokerId).where(sql`${table.status} = 'pending'`),
    index("supervisor_transfer_requests_tenant_branch_status_idx").on(table.tenantId, table.branchId, table.status, table.createdAt.desc()),
  ],
);

export const supervisorTeams = pgTable(
  "supervisor_teams",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    supervisorId: text("supervisor_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    branchId: text("branch_id").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    imageUrl: text("image_url"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({ columns: [table.branchId, table.tenantId], foreignColumns: [branches.id, branches.tenantId], name: "supervisor_teams_branch_tenant_fk" }).onDelete("cascade"),
    check("supervisor_teams_name_length_check", sql`char_length(trim(${table.name})) between 2 and 60`),
    check("supervisor_teams_description_length_check", sql`char_length(${table.description}) <= 280`),
    check("supervisor_teams_image_data_url_check", sql`${table.imageUrl} is null or (${table.imageUrl} ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$' and octet_length(${table.imageUrl}) <= 204800)`),
    unique("supervisor_teams_supervisor_unique").on(table.tenantId, table.supervisorId),
  ],
);

export const supervisorTeamInvites = pgTable(
  "supervisor_team_invites",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    branchId: text("branch_id").notNull(),
    supervisorId: text("supervisor_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    brokerId: text("broker_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("pending"),
    message: text("message"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
  },
  (table) => [
    foreignKey({ columns: [table.branchId, table.tenantId], foreignColumns: [branches.id, branches.tenantId], name: "supervisor_team_invites_branch_tenant_fk" }).onDelete("cascade"),
    check("supervisor_team_invites_status_check", sql`${table.status} in ('pending', 'accepted', 'declined', 'cancelled')`),
    check("supervisor_team_invites_message_length_check", sql`${table.message} is null or char_length(${table.message}) <= 280`),
    uniqueIndex("supervisor_team_invites_one_pending_idx").on(table.tenantId, table.supervisorId, table.brokerId).where(sql`${table.status} = 'pending'`),
    index("supervisor_team_invites_broker_pending_idx").on(table.tenantId, table.brokerId, table.status, table.createdAt.desc()),
  ],
);

export const tenantManagerBranches = pgTable(
  "tenant_manager_branches",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    branchId: text("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "cascade" }),
    createdAt,
  },
  (table) => [
    index("tenant_manager_branches_tenant_idx").on(table.tenantId),
    index("tenant_manager_branches_user_idx").on(table.userId),
    index("tenant_manager_branches_branch_idx").on(table.branchId),
    unique("tenant_manager_branches_user_branch_unique").on(
      table.tenantId,
      table.userId,
      table.branchId,
    ),
  ],
);

export const marketingImports = pgTable(
  "marketing_imports",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull().references(() => user.id),
    branchId: text("branch_id").references(() => branches.id, { onDelete: "set null" }),
    fileName: text("file_name").notNull(),
    fileHash: text("file_hash").notNull(),
    fileSize: integer("file_size").notNull().default(0),
    importType: text("import_type").notNull().default("pf"),
    status: text("status").notNull().default("uploading"),
    totalRows: integer("total_rows").notNull().default(0),
    importedCount: integer("imported_count").notNull().default(0),
    duplicateCount: integer("duplicate_count").notNull().default(0),
    invalidCount: integer("invalid_count").notNull().default(0),
    durationMs: integer("duration_ms"),
    errorMessage: text("error_message"),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("marketing_imports_tenant_idx").on(table.tenantId, table.createdAt),
    uniqueIndex("marketing_imports_tenant_hash_unique").on(table.tenantId, table.fileHash),
  ],
);

export const marketingImportResults = pgTable(
  "marketing_import_results",
  {
    id: text("id").primaryKey(),
    importId: text("import_id").notNull().references(() => marketingImports.id, { onDelete: "cascade" }),
    leadId: text("lead_id").references(() => leads.id, { onDelete: "set null" }),
    rowIndex: integer("row_index").notNull(),
    status: text("status").notNull().default("created"),
    message: text("message"),
    externalLeadId: text("external_lead_id"),
    nome: text("nome").notNull(),
    telefone: text("telefone").notNull(),
    email: text("email"),
    createdAt,
  },
  (table) => [index("marketing_import_results_import_idx").on(table.importId)],
);

export const invites = pgTable(
  "invites",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    invitedBy: text("invited_by").notNull().references(() => user.id),
    createdAt,
  },
  (table) => [
    index("invites_user_id_idx").on(table.userId),
    index("invites_token_hash_idx").on(table.tokenHash),
  ],
);

export const leadWebhookCredentialRelations = relations(leadWebhookCredentials, ({ one, many }) => ({
  tenant: one(tenants, {
    fields: [leadWebhookCredentials.tenantId],
    references: [tenants.id],
  }),
  createdByUser: one(user, {
    fields: [leadWebhookCredentials.createdBy],
    references: [user.id],
  }),
  deliveries: many(webhookDeliveries),
}));

export const webhookDeliveryRelations = relations(webhookDeliveries, ({ one }) => ({
  tenant: one(tenants, {
    fields: [webhookDeliveries.tenantId],
    references: [tenants.id],
  }),
  credential: one(leadWebhookCredentials, {
    fields: [webhookDeliveries.credentialId],
    references: [leadWebhookCredentials.id],
  }),
  lead: one(leads, {
    fields: [webhookDeliveries.leadId],
    references: [leads.id],
  }),
}));

export const userRelations = relations(user, ({ many }) => ({
  sessions: many(session),
  accounts: many(account),
  tenantMemberships: many(tenantMemberships),
  platformAuditLogs: many(platformAuditLogs),
  sentInvites: many(invites, { relationName: "invitedBy" }),
  receivedInvites: many(invites, { relationName: "invitee" }),
}));

export const platformAuditLogRelations = relations(platformAuditLogs, ({ one }) => ({
  actor: one(user, {
    fields: [platformAuditLogs.actorUserId],
    references: [user.id],
  }),
}));

export const inviteRelations = relations(invites, ({ one }) => ({
  invitee: one(user, { fields: [invites.userId], references: [user.id], relationName: "invitee" }),
  invitedBy: one(user, { fields: [invites.invitedBy], references: [user.id], relationName: "invitedBy" }),
}));

export const sessionRelations = relations(session, ({ one }) => ({
  user: one(user, { fields: [session.userId], references: [user.id] }),
}));

export const accountRelations = relations(account, ({ one }) => ({
  user: one(user, { fields: [account.userId], references: [user.id] }),
}));

export const tenantRelations = relations(tenants, ({ many }) => ({
  branches: many(branches),
  memberships: many(tenantMemberships),
}));

export const branchRelations = relations(branches, ({ one, many }) => ({
  tenant: one(tenants, {
    fields: [branches.tenantId],
    references: [tenants.id],
  }),
  memberships: many(tenantMemberships),
}));

export const tenantMembershipRelations = relations(
  tenantMemberships,
  ({ one }) => ({
    tenant: one(tenants, {
      fields: [tenantMemberships.tenantId],
      references: [tenants.id],
    }),
    user: one(user, {
      fields: [tenantMemberships.userId],
      references: [user.id],
    }),
    branch: one(branches, {
      fields: [tenantMemberships.branchId],
      references: [branches.id],
    }),
  }),
);

export const commissionRuleTypeValues = ["unica", "escalonada"] as const;
export const commissionScheduleStatusValues = ["pending", "paid", "cancelled", "chargeback_pending"] as const;
export const goalScopeValues = ["broker", "team", "branch", "tenant"] as const;
export const goalTargetTypeValues = ["sales_count", "revenue", "conversion_rate", "leads_contacted", "quotes_count", "sla_rate", "response_minutes"] as const;
export const performanceSeasonStatusValues = ["draft", "active", "closed", "archived"] as const;
export const performanceAwardTypeValues = ["recognition", "bonus", "gift", "other"] as const;
export const saleStatusValues = ["active", "cancelled"] as const;
export const activeCustomerStatusValues = ["active", "cancelled"] as const;

export const commissionRuleType = pgEnum("commission_rule_type", commissionRuleTypeValues);
export const commissionScheduleStatus = pgEnum("commission_schedule_status", commissionScheduleStatusValues);
export const goalScope = pgEnum("goal_scope", goalScopeValues);
export const goalTargetType = pgEnum("goal_target_type", goalTargetTypeValues);
export const performanceSeasonStatus = pgEnum("performance_season_status", performanceSeasonStatusValues);
export const performanceAwardType = pgEnum("performance_award_type", performanceAwardTypeValues);
export const saleStatus = pgEnum("sale_status", saleStatusValues);
export const activeCustomerStatus = pgEnum("active_customer_status", activeCustomerStatusValues);

export const paymentMethodValues = ["boleto", "debito_automatico", "cartao_credito", "desconto_folha", "outro"] as const;
export const renewalTypeValues = ["reajuste_operadora", "portabilidade", "manutencao", "nova_contratacao"] as const;
export const customerRenewalStatusValues = ["pending_window", "in_renewal", "renewed", "churned"] as const;

export const paymentMethodEnum = pgEnum("payment_method", paymentMethodValues);
export const renewalTypeEnum = pgEnum("renewal_type", renewalTypeValues);
export const customerRenewalStatus = pgEnum("customer_renewal_status", customerRenewalStatusValues);


export const documentStatusValues = ["pending", "approved", "rejected"] as const;
export const documentStatus = pgEnum("document_status", documentStatusValues);

export const documentRequirements = pgTable(
  "document_requirements",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    carrierId: text("carrier_id").references(() => carriers.id, { onDelete: "set null" }),
    planId: text("plan_id").references(() => carrierPlans.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    description: text("description"),
    required: boolean("required").notNull().default(true),
    appliesPerBeneficiary: boolean("applies_per_beneficiary").notNull().default(false),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("document_requirements_tenant_idx").on(table.tenantId),
  ]
);

export const leadDocuments = pgTable(
  "lead_documents",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    leadId: text("lead_id")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    clientId: text("client_id").references(() => clients.id, { onDelete: "set null" }),
    requirementId: text("requirement_id").references(() => documentRequirements.id, { onDelete: "set null" }),
    beneficiaryId: text("beneficiary_id").references(() => leadBeneficiaries.id, { onDelete: "set null" }),
    filename: text("filename").notNull(),
    fileUrl: text("file_url").notNull(),
    storageKey: text("storage_key"),
    category: text("category").notNull().default("outros"),
    description: text("description"),
    coverageStartDate: date("coverage_start_date", { mode: "string" }),
    expirationDate: date("expiration_date", { mode: "string" }),
    mimeType: text("mime_type"),
    sizeBytes: integer("size_bytes"),
    checksumSha256: text("checksum_sha256"),
    scanStatus: text("scan_status").notNull().default("clean"),
    visibility: text("visibility").notNull().default("internal"),
    version: integer("version").notNull().default(1),
    previousDocumentId: text("previous_document_id"),
    status: documentStatus("status").notNull().default("pending"),
    uploadedBy: text("uploaded_by").notNull().references(() => user.id),
    reviewedBy: text("reviewed_by").references(() => user.id),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    reviewComment: text("review_comment"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    deletedBy: text("deleted_by").references(() => user.id),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("lead_documents_tenant_lead_idx").on(table.tenantId, table.leadId),
    index("lead_documents_tenant_client_idx").on(table.tenantId, table.clientId),
    index("lead_documents_tenant_beneficiary_idx").on(table.tenantId, table.beneficiaryId),
    index("lead_documents_checksum_idx").on(table.tenantId, table.checksumSha256),
  ]
);

/* ─── Sales / Commission ─── */

export const leadDocumentChecklist = pgTable(
  "lead_document_checklist",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    leadId: text("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
    requirementId: text("requirement_id").notNull().references(() => documentRequirements.id, { onDelete: "cascade" }),
    beneficiaryId: text("beneficiary_id").references(() => leadBeneficiaries.id, { onDelete: "cascade" }),
    documentId: text("document_id").references(() => leadDocuments.id, { onDelete: "set null" }),
    scopeKey: text("scope_key").notNull(),
    status: documentStatus("status").notNull().default("pending"),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("lead_document_checklist_scope_unique").on(table.scopeKey),
    index("lead_document_checklist_tenant_lead_idx").on(table.tenantId, table.leadId),
    index("lead_document_checklist_beneficiary_idx").on(table.tenantId, table.beneficiaryId),
  ],
);

/**
 * Outbound WhatsApp delivery ledger. Provider credentials are intentionally
 * absent here; only the channel id is stored and the encrypted secret remains
 * in communication_channels.
 */
export const whatsappOutboundMessages = pgTable(
  "whatsapp_outbound_messages",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    channelId: text("channel_id").references(() => communicationChannels.id, { onDelete: "restrict" }),
    deliveryRoute: text("delivery_route", { enum: ["meta_only", "meta_then_waha", "waha_direct"] }).notNull().default("meta_only"),
    wahaNumberId: text("waha_number_id").references(() => wahaNumbers.id, { onDelete: "set null" }),
    recipientType: text("recipient_type").notNull(),
    recipientId: text("recipient_id"),
    destinationPhone: text("destination_phone").notNull(),
    purpose: text("purpose").notNull(),
    messageType: text("message_type", { enum: ["template", "text"] }).notNull().default("template"),
    templateName: text("template_name").notNull(),
    templateLanguage: text("template_language").notNull().default("pt_BR"),
    variables: jsonb("variables").notNull().default([]),
    providerVariables: jsonb("provider_variables"),
    templateVariableNames: jsonb("template_variable_names"),
    messagePolicyId: text("message_policy_id"),
    messagePolicyVersion: integer("message_policy_version"),
    renderedBody: text("rendered_body"),
    fallbackMessageType: text("fallback_message_type", { enum: ["template", "text"] }),
    fallbackTemplateName: text("fallback_template_name"),
    fallbackTemplateLanguage: text("fallback_template_language"),
    fallbackRenderedBody: text("fallback_rendered_body"),
    fallbackProviderVariables: jsonb("fallback_provider_variables"),
    fallbackTemplateVariableNames: jsonb("fallback_template_variable_names"),
    status: text("status").notNull().default("pending"),
    providerMessageId: text("provider_message_id"),
    providerErrorCode: text("provider_error_code"),
    providerErrorMessage: text("provider_error_message"),
    idempotencyKey: text("idempotency_key").notNull(),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
    queuedAt: timestamp("queued_at", { withTimezone: true }),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    readAt: timestamp("read_at", { withTimezone: true }),
    failedAt: timestamp("failed_at", { withTimezone: true }),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }),
    requestedBy: text("requested_by").references(() => user.id, { onDelete: "set null" }),
    /** Why the row is waiting or was skipped (quiet hours, pacing, limit, disabled). */
    holdReason: text("hold_reason"),
    /** Team notice this row belongs to (DEC-125), for per-notice limits. */
    noticeKey: text("notice_key"),
    /** Which text version a company-number notice used ("builtin:2", "msg:<id>"), so the next one differs. */
    textVariant: text("text_variant"),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("whatsapp_outbound_messages_tenant_idempotency_unique").on(table.tenantId, table.idempotencyKey),
    index("whatsapp_outbound_messages_queue_idx").on(table.status, table.nextAttemptAt, table.createdAt),
    index("whatsapp_outbound_messages_tenant_idx").on(table.tenantId, table.createdAt),
    index("whatsapp_outbound_messages_provider_idx").on(table.providerMessageId),
    index("whatsapp_outbound_messages_waha_number_idx").on(table.wahaNumberId),
    index("whatsapp_outbound_messages_policy_idx").on(table.tenantId, table.messagePolicyId),
  ],
);

/**
 * Delivery policy for operational notices sent to brokers. This is deliberately
 * separate from the Meta channel because it must never affect lead attendance.
 */
export const tenantInternalNotificationSettings = pgTable(
  "tenant_internal_notification_settings",
  {
    tenantId: text("tenant_id").primaryKey().references(() => tenants.id, { onDelete: "cascade" }),
    enabled: boolean("enabled").notNull().default(true),
    deliveryMode: text("delivery_mode", { enum: ["meta_then_waha", "waha_direct"] }).notNull().default("meta_then_waha"),
    wahaNumberId: text("waha_number_id").references(() => wahaNumbers.id, { onDelete: "set null" }),
    updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
    createdAt,
    updatedAt,
  },
  (table) => [index("tenant_internal_notification_waha_idx").on(table.wahaNumberId)],
);

export const leadOffers = pgTable(
  "lead_offers",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    leadId: text("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
      brokerId: text("broker_id").notNull().references(() => user.id, { onDelete: "cascade" }),
      dutyScheduleId: text("duty_schedule_id"),
    status: text("status").notNull().default("PENDING"),
    offeredAt: timestamp("offered_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    declinedAt: timestamp("declined_at", { withTimezone: true }),
    whatsappMessageId: text("whatsapp_message_id"),
    outboundMessageId: text("outbound_message_id").references(() => whatsappOutboundMessages.id, { onDelete: "set null" }),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("lead_offers_tenant_lead_status_idx").on(table.tenantId, table.leadId, table.status),
    index("lead_offers_broker_status_expires_idx").on(table.brokerId, table.status, table.expiresAt),
    index("lead_offers_broker_accepted_at_partial_idx").on(table.brokerId, table.acceptedAt).where(sql`${table.acceptedAt} is not null`),
    index("lead_offers_tenant_offered_at_idx").on(table.tenantId, table.offeredAt),
    index("lead_offers_broker_offered_at_idx").on(table.brokerId, table.offeredAt),
    index("lead_offers_tenant_accepted_at_partial_idx").on(table.tenantId, table.acceptedAt).where(sql`${table.acceptedAt} is not null`),
    index("lead_offers_whatsapp_msg_idx").on(table.whatsappMessageId),
  ],
);

export const commissionRules = pgTable(
  "commission_rules",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    carrierId: text("carrier_id").references(() => carriers.id, { onDelete: "cascade" }),
    planId: text("plan_id").references(() => carrierPlans.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    type: commissionRuleType("type").notNull().default("escalonada"),
    percentages: jsonb("percentages").notNull().default([100]),
    appliesToAll: boolean("applies_to_all").notNull().default(false),
    active: boolean("active").notNull().default(true),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("commission_rules_tenant_idx").on(table.tenantId),
    index("commission_rules_carrier_idx").on(table.carrierId),
    index("commission_rules_plan_idx").on(table.planId),
  ],
);

export const sales = pgTable(
  "sales",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    leadId: text("lead_id")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    clientId: text("client_id").references(() => clients.id, { onDelete: "set null" }),
    brokerId: text("broker_id")
      .notNull()
      .references(() => user.id),
    carrierPlanId: text("carrier_plan_id").references(() => carrierPlans.id),
    commissionRuleId: text("commission_rule_id").references(() => commissionRules.id),
    saleDate: timestamp("sale_date", { withTimezone: true }).notNull(),
    saleValue: numeric("sale_value", { precision: 12, scale: 2 }).notNull(),
    policyNumber: text("policy_number"),
    coverageStartDate: date("coverage_start_date", { mode: "string" }),
    contractTermMonths: integer("contract_term_months").notNull().default(12),
    expirationDate: date("expiration_date", { mode: "string" }),
    renewalWindowStartDate: date("renewal_window_start_date", { mode: "string" }),
    paymentMethod: paymentMethodEnum("payment_method").default("boleto"),
    renewalType: renewalTypeEnum("renewal_type").default("reajuste_operadora"),
    renewalContactPreference: text("renewal_contact_preference").default("whatsapp"),
    postSaleNotes: text("post_sale_notes"),
    approvedValue: numeric("approved_value", { precision: 12, scale: 2 }),
    confirmationDocumentId: text("confirmation_document_id").references(() => leadDocuments.id, { onDelete: "set null" }),
    status: saleStatus("status").notNull().default("active"),
    notes: text("notes"),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("sales_tenant_idx").on(table.tenantId),
    index("sales_lead_idx").on(table.leadId),
    index("sales_broker_idx").on(table.brokerId),
    index("sales_expiration_idx").on(table.expirationDate),
    index("sales_tenant_sale_date_idx").on(table.tenantId, table.saleDate),
  ],
);

export const commissionSchedule = pgTable(
  "commission_schedule",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    saleId: text("sale_id")
      .notNull()
      .references(() => sales.id, { onDelete: "cascade" }),
    monthNumber: integer("month_number").notNull(),
    referenceMonth: text("reference_month").notNull(),
    dueDate: timestamp("due_date", { withTimezone: true }),
    percentage: numeric("percentage", { precision: 5, scale: 2 }).notNull(),
    amount: numeric("amount", { precision: 12, scale: 2 }).notNull(),
    status: commissionScheduleStatus("status").notNull().default("pending"),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    paidBy: text("paid_by").references(() => user.id),
    notes: text("notes"),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("commission_schedule_tenant_idx").on(table.tenantId),
    index("commission_schedule_sale_idx").on(table.saleId),
    index("commission_schedule_ref_month_idx").on(table.referenceMonth),
    index("commission_schedule_status_idx").on(table.status),
  index("commission_schedule_tenant_ref_month_idx").on(table.tenantId, table.referenceMonth),
  ],
);

export const activeCustomers = pgTable(
  "active_customers",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    saleId: text("sale_id").notNull().references(() => sales.id, { onDelete: "cascade" }),
    clientId: text("client_id").references(() => clients.id, { onDelete: "set null" }),
    leadId: text("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
    brokerId: text("broker_id").notNull().references(() => user.id),
    branchId: text("branch_id").references(() => branches.id),
    status: activeCustomerStatus("status").notNull().default("active"),
    coverageStartDate: date("coverage_start_date", { mode: "string" }).notNull(),
    contractAnniversary: date("contract_anniversary", { mode: "string" }).notNull(),
    contractTermMonths: integer("contract_term_months").notNull().default(12),
    expirationDate: date("expiration_date", { mode: "string" }),
    renewalWindowStartDate: date("renewal_window_start_date", { mode: "string" }),
    renewalStatus: customerRenewalStatus("renewal_status").notNull().default("pending_window"),
    lastRenewalAttemptAt: timestamp("last_renewal_attempt_at", { withTimezone: true }),
    renewalNotes: text("renewal_notes"),
    cancellationDate: date("cancellation_date", { mode: "string" }),
    cancellationReason: text("cancellation_reason"),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("active_customers_sale_unique").on(table.saleId),
    index("active_customers_tenant_status_idx").on(table.tenantId, table.status),
    index("active_customers_tenant_client_idx").on(table.tenantId, table.clientId),
    index("active_customers_branch_idx").on(table.branchId),
    index("active_customers_expiration_idx").on(table.expirationDate),
    index("active_customers_renewal_window_idx").on(table.renewalWindowStartDate),
  ],
);

export const customerRenewalReminders = pgTable(
  "customer_renewal_reminders",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    activeCustomerId: text("active_customer_id").notNull().references(() => activeCustomers.id, { onDelete: "cascade" }),
    saleId: text("sale_id").notNull().references(() => sales.id, { onDelete: "cascade" }),
    clientId: text("client_id").references(() => clients.id, { onDelete: "set null" }),
    brokerId: text("broker_id").notNull().references(() => user.id),
    triggerType: text("trigger_type").notNull(), // t_90 | t_60 | t_30 | t_15
    scheduledFor: date("scheduled_for", { mode: "string" }).notNull(),
    status: text("status").notNull().default("pending"), // pending | processed | dismissed
    processedAt: timestamp("processed_at", { withTimezone: true }),
    taskCreatedId: text("task_created_id").references(() => leadTasks.id, { onDelete: "set null" }),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("customer_renewal_reminders_tenant_idx").on(table.tenantId),
    index("customer_renewal_reminders_scheduled_idx").on(table.scheduledFor),
    index("customer_renewal_reminders_status_idx").on(table.status),
  ],
);

export const postSaleSettings = pgTable(
  "post_sale_settings",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    chargebackWindowDays: integer("chargeback_window_days").notNull().default(90),
    active: boolean("active").notNull().default(true),
    updatedBy: text("updated_by").references(() => user.id),
    createdAt,
    updatedAt,
  },
  (table) => [uniqueIndex("post_sale_settings_tenant_unique").on(table.tenantId)],
);

/* ─── Goals ─── */

export const postSaleCampaigns = pgTable(
  "post_sale_campaigns",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    audience: jsonb("audience").$type<Record<string, unknown>>().notNull(),
    kind: text("kind").$type<"manual" | "auto">().notNull().default("manual"),
    ruleKey: text("rule_key"),
    openingMessage: text("opening_message").notNull(),
    createdBy: text("created_by").notNull().references(() => user.id, { onDelete: "restrict" }),
    status: text("status").notNull().default("draft"),
    totals: jsonb("totals").$type<Record<string, number>>().notNull().default({}),
    createdAt,
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (table) => [
    index("post_sale_campaigns_tenant_created_idx").on(table.tenantId, table.createdAt),
    index("post_sale_campaigns_tenant_status_idx").on(table.tenantId, table.status),
  ],
);

export const postSaleSurveys = pgTable(
  "post_sale_surveys",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    campaignId: text("campaign_id").notNull().references(() => postSaleCampaigns.id, { onDelete: "cascade" }),
    leadId: text("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
    brokerId: text("broker_id").references(() => user.id, { onDelete: "set null" }),
    phone: text("phone").notNull(),
    status: text("status").notNull().default("queued"),
    step: integer("step").notNull().default(0),
    answers: jsonb("answers").$type<Record<string, unknown>>().notNull().default({}),
    outcome: text("outcome"),
    rating: integer("rating"),
    outboundId: text("outbound_id").references(() => whatsappOutboundMessages.id, { onDelete: "set null" }),
    channelType: text("channel_type", { enum: ["waha", "meta"] }),
    channelRef: text("channel_ref"),
    ruleKey: text("rule_key"),
    skipReason: text("skip_reason"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    reminderSentAt: timestamp("reminder_sent_at", { withTimezone: true }),
    lastInboundMessageId: text("last_inbound_message_id"),
    pendingReplyText: text("pending_reply_text"),
    mediaTextPromptStep: integer("media_text_prompt_step"),
    lastReplyAt: timestamp("last_reply_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    alertsHandledAt: timestamp("alerts_handled_at", { withTimezone: true }),
    createdAt,
  },
  (table) => [
    uniqueIndex("post_sale_surveys_tenant_campaign_lead_unique").on(table.tenantId, table.campaignId, table.leadId),
    index("post_sale_surveys_tenant_broker_idx").on(table.tenantId, table.brokerId),
    index("post_sale_surveys_tenant_lead_status_idx").on(table.tenantId, table.leadId, table.status),
    index("post_sale_surveys_tenant_campaign_status_idx").on(table.tenantId, table.campaignId, table.status),
    index("post_sale_surveys_tenant_channel_idx").on(table.tenantId, table.channelType, table.channelRef),
    index("post_sale_surveys_tenant_lead_created_idx").on(table.tenantId, table.leadId, table.createdAt.desc()),
    index("post_sale_surveys_reminder_due_idx").on(table.status, table.sentAt).where(sql`${table.status} in ('sent', 'answering')`),
  ],
);

export const postSaleOptOuts = pgTable(
  "post_sale_opt_outs",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    leadId: text("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
    surveyId: text("survey_id").references(() => postSaleSurveys.id, { onDelete: "set null" }),
    channelType: text("channel_type", { enum: ["waha", "meta"] }),
    channelRef: text("channel_ref"),
    providerMessageId: text("provider_message_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("post_sale_opt_outs_tenant_lead_unique").on(table.tenantId, table.leadId)],
);

/**
 * Régua automática do pós-venda (Fase 4, 09/11): uma linha por empresa e regra (R1 a R5).
 * Ausente = regra desligada. SQL em drizzle/0224_post_sale_rules.sql.
 */
export const postSaleRules = pgTable(
  "post_sale_rules",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    enabled: boolean("enabled").notNull().default(false),
    delayBusinessDays: integer("delay_business_days").notNull(),
    filters: jsonb("filters").$type<{ queueIds?: string[]; branchIds?: string[]; leadTypes?: string[] }>().notNull().default({}),
    dailyLimit: integer("daily_limit").notNull().default(60),
    pilot: jsonb("pilot").$type<{ queueIds?: string[]; brokerIds?: string[] }>().notNull().default({}),
    updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("post_sale_rules_tenant_key_unique").on(table.tenantId, table.key)],
);

export const goals = pgTable(
  "goals",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    scope: goalScope("scope").notNull(),
    scopeId: text("scope_id"),
    name: text("name").notNull(),
    targetType: goalTargetType("target_type").notNull().default("sales_count"),
    targetValue: numeric("target_value", { precision: 12, scale: 2 }).notNull(),
    period: text("period").notNull(),
    startDate: timestamp("start_date", { withTimezone: true }).notNull(),
    endDate: timestamp("end_date", { withTimezone: true }).notNull(),
    active: boolean("active").notNull().default(true),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("goals_tenant_scope_idx").on(table.tenantId, table.scope),
    index("goals_period_idx").on(table.tenantId, table.period),
  ],
);

export const goalProgress = pgTable(
  "goal_progress",
  {
    id: text("id").primaryKey(),
    goalId: text("goal_id")
      .notNull()
      .references(() => goals.id, { onDelete: "cascade" }),
    currentValue: numeric("current_value", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    percentage: numeric("percentage", { precision: 5, scale: 2 })
      .notNull()
      .default("0"),
    calculatedAt: timestamp("calculated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("goal_progress_goal_unique").on(table.goalId),
  ],
);

/**
 * A Page shared manually with the AncoraHub platform for Lead Ads. The platform
 * credential remains server-only; this record is solely the auditable routing
 * map from a Meta Page to a tenant and its intake credential.
 */
export const metaLeadAdSources = pgTable(
  "meta_lead_ad_sources",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    branchId: text("branch_id").references(() => branches.id, { onDelete: "set null" }),
    pageId: text("page_id").notNull(),
    adAccountId: text("ad_account_id"),
    leadWebhookCredentialId: text("lead_webhook_credential_id").notNull().references(() => leadWebhookCredentials.id, { onDelete: "restrict" }),
    status: text("status").notNull().default("active"),
    distributionMode: text("distribution_mode").notNull().default("direct_leads"),
    lastWebhookAt: timestamp("last_webhook_at", { withTimezone: true }),
    lastLeadAt: timestamp("last_lead_at", { withTimezone: true }),
    lastError: text("last_error"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("meta_lead_ad_sources_active_page_unique").on(table.pageId).where(sql`${table.status} = 'active'`),
    uniqueIndex("meta_lead_ad_sources_credential_unique").on(table.leadWebhookCredentialId),
    index("meta_lead_ad_sources_tenant_status_idx").on(table.tenantId, table.status),
    index("meta_lead_ad_sources_branch_idx").on(table.branchId),
  ],
);

/**
 * A season is the immutable time boundary used by the broker leaderboard. A
 * reset closes the current season and starts another; it never removes points
 * or historical results.
 */
export const performanceSeasons = pgTable(
  "performance_seasons",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    status: performanceSeasonStatus("status").notNull().default("draft"),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    resetAt: timestamp("reset_at", { withTimezone: true }),
    resetReason: text("reset_reason"),
    createdBy: text("created_by").notNull().references(() => user.id),
    closedBy: text("closed_by").references(() => user.id),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("performance_seasons_tenant_status_idx").on(table.tenantId, table.status),
    index("performance_seasons_tenant_starts_idx").on(table.tenantId, table.startsAt),
  ],
);

export const performanceAwards = pgTable(
  "performance_awards",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    seasonId: text("season_id").notNull().references(() => performanceSeasons.id, { onDelete: "cascade" }),
    rankPosition: integer("rank_position").notNull(),
    title: text("title").notNull(),
    description: text("description"),
    rewardType: performanceAwardType("reward_type").notNull().default("recognition"),
    rewardValue: text("reward_value"),
    active: boolean("active").notNull().default(true),
    createdBy: text("created_by").notNull().references(() => user.id),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("performance_awards_season_rank_title_unique").on(table.seasonId, table.rankPosition, table.title),
    index("performance_awards_tenant_season_idx").on(table.tenantId, table.seasonId),
  ],
);

/* ─── Engagement (jornada do corretor) e Central de relacionamento (0188) ─── */

/** Points ledger: the source of truth, every total is a sum of it. */
export const engagementPointEvents = pgTable(
  "engagement_point_events",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    brokerId: text("broker_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    ruleKey: text("rule_key").notNull(),
    points: integer("points").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    leadId: text("lead_id").references(() => leads.id, { onDelete: "set null" }),
    idempotencyKey: text("idempotency_key").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    /** Day of the fact in America/Sao_Paulo (daily caps and missions). */
    periodDay: date("period_day").notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    reversedAt: timestamp("reversed_at", { withTimezone: true }),
    reversalReason: text("reversal_reason"),
    createdAt,
  },
  (table) => [
    uniqueIndex("engagement_point_events_tenant_key_unique").on(table.tenantId, table.idempotencyKey),
    index("engagement_point_events_tenant_broker_occurred_idx").on(table.tenantId, table.brokerId, table.occurredAt),
    index("engagement_point_events_tenant_day_idx").on(table.tenantId, table.periodDay, table.ruleKey),
    // INCLUDE(points) is provided by 0193; the Drizzle index API lacks INCLUDE.
    index("engagement_point_events_tenant_period_broker_idx").on(table.tenantId, table.periodDay, table.brokerId).where(sql`${table.reversedAt} is null`),
  ],
);

/** Daily canonical team-metric snapshots, rebuilt from events for the 90-day history. */
export const brokerMetricDaily = pgTable(
  "broker_metric_daily",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    brokerId: text("broker_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    branchId: text("branch_id").references(() => branches.id, { onDelete: "set null" }),
    supervisorId: text("supervisor_id").references(() => user.id, { onDelete: "set null" }),
    snapshotDay: date("snapshot_day", { mode: "string" }).notNull(),
    windowStart: date("window_start", { mode: "string" }).notNull(),
    windowEnd: date("window_end", { mode: "string" }).notNull(),
    metrics: jsonb("metrics").$type<Record<string, number | null>>().notNull(),
    createdAt,
  },
  (table) => [
    uniqueIndex("broker_metric_daily_tenant_broker_day_unique").on(table.tenantId, table.brokerId, table.snapshotDay),
    index("broker_metric_daily_tenant_day_idx").on(table.tenantId, table.snapshotDay),
  ],
);

/**
 * Foto diária do Fechamento em Negociações (09/11, diretor): uma linha por empresa e dia de São Paulo, gravada às
 * 23:55 pelo job negotiation-snapshot (a última rodada do dia vence). Migration: drizzle/0222_negotiation_daily_snapshots.sql.
 */
export const negotiationDailySnapshots = pgTable(
  "negotiation_daily_snapshots",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    day: date("day", { mode: "string" }).notNull(),
    counts: jsonb("counts").$type<Record<string, number>>().notNull(),
    closingLeads: jsonb("closing_leads").$type<unknown[]>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("negotiation_daily_snapshots_tenant_day_unique").on(table.tenantId, table.day)],
);

export const engagementWatermarks = pgTable(
  "engagement_watermarks",
  {
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    source: text("source").notNull(),
    lastRunAt: timestamp("last_run_at", { withTimezone: true }).notNull(),
    updatedAt,
  },
  (table) => [primaryKey({ columns: [table.tenantId, table.source] })],
);

/** Per-tenant adjustments over the code catalog (validated with zod). */
export const engagementSettings = pgTable("engagement_settings", {
  tenantId: text("tenant_id").primaryKey().references(() => tenants.id, { onDelete: "cascade" }),
  rules: jsonb("rules").$type<Record<string, unknown>>().notNull().default({}),
  updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
  updatedAt,
});

export const engagementMissions = pgTable("engagement_missions", {
  id: text("id").primaryKey(),
  tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(), title: text("title").notNull(), description: text("description").notNull().default(""),
  metric: text("metric").notNull(), target: integer("target").notNull(), bonusPoints: integer("bonus_points").notNull().default(0),
  period: text("period").notNull(), audience: jsonb("audience").$type<Record<string, unknown>>().notNull().default({}),
  startsAt: timestamp("starts_at", { withTimezone: true }), endsAt: timestamp("ends_at", { withTimezone: true }),
  status: text("status").notNull().default("active"), createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  createdAt, updatedAt,
}, (table) => [
  unique("engagement_missions_id_tenant_unique").on(table.id, table.tenantId),
  index("engagement_missions_tenant_status_idx").on(table.tenantId, table.status),
  check("engagement_missions_kind_check", sql`${table.kind} in ('daily','weekly','team','campaign')`),
  check("engagement_missions_period_check", sql`${table.period} in ('daily','weekly','campaign')`),
  check("engagement_missions_status_check", sql`${table.status} in ('active','inactive')`),
  check("engagement_missions_target_check", sql`${table.target} > 0`),
  check("engagement_missions_bonus_check", sql`${table.bonusPoints} >= 0`),
  check("engagement_missions_dates_check", sql`${table.endsAt} is null or ${table.startsAt} is null or ${table.endsAt} > ${table.startsAt}`),
]);
export const engagementMissionProgress = pgTable("engagement_mission_progress", {
  id: text("id").primaryKey(), tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  missionId: text("mission_id").notNull(), subjectId: text("subject_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  subjectType: text("subject_type").notNull().default("broker"), periodKey: text("period_key").notNull(),
  progress: integer("progress").notNull().default(0), target: integer("target").notNull(),
  completedAt: timestamp("completed_at", { withTimezone: true }), createdAt, updatedAt,
}, (table) => [
  foreignKey({ columns: [table.missionId, table.tenantId], foreignColumns: [engagementMissions.id, engagementMissions.tenantId], name: "engagement_progress_mission_tenant_fk" }).onDelete("cascade"),
  uniqueIndex("engagement_progress_mission_subject_period_unique").on(table.tenantId, table.missionId, table.subjectId, table.periodKey),
  index("engagement_progress_tenant_subject_idx").on(table.tenantId, table.subjectId, table.periodKey),
  check("engagement_progress_subject_check", sql`${table.subjectType} in ('broker','supervisor')`),
  check("engagement_progress_counts_check", sql`${table.progress} >= 0 and ${table.target} > 0`),
]);
export const engagementAchievements = pgTable("engagement_achievements", {
  id: text("id").primaryKey(), tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  brokerId: text("broker_id").notNull().references(() => user.id, { onDelete: "cascade" }), badgeKey: text("badge_key").notNull(),
  earnedAt: timestamp("earned_at", { withTimezone: true }).notNull().defaultNow(), evidence: jsonb("evidence").$type<Record<string, unknown>>().notNull().default({}),
}, (table) => [uniqueIndex("engagement_achievements_tenant_broker_badge_unique").on(table.tenantId, table.brokerId, table.badgeKey)]);
export const engagementCelebrations = pgTable("engagement_celebrations", {
  id: text("id").primaryKey(), tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }), kind: text("kind").notNull(),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}), idempotencyKey: text("idempotency_key").notNull(),
  priority: integer("priority").notNull().default(10), createdAt, seenAt: timestamp("seen_at", { withTimezone: true }),
}, (table) => [
  uniqueIndex("engagement_celebrations_tenant_key_unique").on(table.tenantId, table.idempotencyKey),
  index("engagement_celebrations_tenant_user_seen_idx").on(table.tenantId, table.userId, table.seenAt, table.createdAt),
  check("engagement_celebrations_kind_check", sql`${table.kind} in ('points','mission','achievement','level','daily_summary')`),
]);

// LGPD consent for AI (0194): one row per decision; the latest per (tenant, user, scope) counts.
export const aiConsents = pgTable("ai_consents", {
  id: text("id").primaryKey(), tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }), scope: text("scope").notNull(),
  termsVersion: text("terms_version").notNull(), decision: text("decision").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("ai_consents_tenant_user_scope_created_idx").on(table.tenantId, table.userId, table.scope, table.createdAt),
  check("ai_consents_scope_check", sql`${table.scope} in ('broker_assistants')`),
  check("ai_consents_decision_check", sql`${table.decision} in ('granted','declined','revoked')`),
]);

export const relationshipBroadcasts = pgTable(
  "relationship_broadcasts",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    senderId: text("sender_id").notNull().references(() => user.id),
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    audience: jsonb("audience").$type<Record<string, unknown>>().notNull(),
    audienceLabel: text("audience_label").notNull(),
    channel: text("channel").notNull().default("app"),
    requireAck: boolean("require_ack").notNull().default(false),
    recipientsCount: integer("recipients_count").notNull().default(0),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt,
  },
  (table) => [
    index("relationship_broadcasts_tenant_created_idx").on(table.tenantId, table.createdAt),
    check("relationship_broadcasts_kind_check", sql`${table.kind} in ('notice', 'recognition', 'confirmation')`),
    check("relationship_broadcasts_channel_check", sql`${table.channel} in ('app', 'app_whatsapp')`),
  ],
);

export const relationshipBroadcastRecipients = pgTable(
  "relationship_broadcast_recipients",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    broadcastId: text("broadcast_id").notNull().references(() => relationshipBroadcasts.id, { onDelete: "cascade" }),
    brokerId: text("broker_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    /** idempotency_key of the in-app notification (its read_at also counts as read). */
    notificationKey: text("notification_key").notNull(),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    readAt: timestamp("read_at", { withTimezone: true }),
    ackAt: timestamp("ack_at", { withTimezone: true }),
    createdAt,
  },
  (table) => [
    uniqueIndex("relationship_recipients_broadcast_broker_unique").on(table.broadcastId, table.brokerId),
    index("relationship_recipients_tenant_broker_idx").on(table.tenantId, table.brokerId, table.createdAt),
  ],
);

/* ─── Relations ─── */

export const commissionRuleRelations = relations(commissionRules, ({ one }) => ({
  tenant: one(tenants, {
    fields: [commissionRules.tenantId],
    references: [tenants.id],
  }),
  carrier: one(carriers, {
    fields: [commissionRules.carrierId],
    references: [carriers.id],
  }),
  plan: one(carrierPlans, {
    fields: [commissionRules.planId],
    references: [carrierPlans.id],
  }),
  createdByUser: one(user, {
    fields: [commissionRules.createdBy],
    references: [user.id],
  }),
}));

export const saleRelations = relations(sales, ({ one, many }) => ({
  tenant: one(tenants, {
    fields: [sales.tenantId],
    references: [tenants.id],
  }),
  lead: one(leads, {
    fields: [sales.leadId],
    references: [leads.id],
  }),
  client: one(clients, {
    fields: [sales.clientId],
    references: [clients.id],
  }),
  broker: one(user, {
    fields: [sales.brokerId],
    references: [user.id],
  }),
  carrierPlan: one(carrierPlans, {
    fields: [sales.carrierPlanId],
    references: [carrierPlans.id],
  }),
  commissionRule: one(commissionRules, {
    fields: [sales.commissionRuleId],
    references: [commissionRules.id],
  }),
  createdByUser: one(user, {
    fields: [sales.createdBy],
    references: [user.id],
  }),
  scheduleItems: many(commissionSchedule),
}));

export const commissionScheduleRelations = relations(commissionSchedule, ({ one }) => ({
  tenant: one(tenants, {
    fields: [commissionSchedule.tenantId],
    references: [tenants.id],
  }),
  sale: one(sales, {
    fields: [commissionSchedule.saleId],
    references: [sales.id],
  }),
  paidByUser: one(user, {
    fields: [commissionSchedule.paidBy],
    references: [user.id],
  }),
}));

export const goalRelations = relations(goals, ({ one }) => ({
  tenant: one(tenants, {
    fields: [goals.tenantId],
    references: [tenants.id],
  }),
  createdByUser: one(user, {
    fields: [goals.createdBy],
    references: [user.id],
  }),
  progress: one(goalProgress, {
    fields: [goals.id],
    references: [goalProgress.goalId],
  }),
}));

export const goalProgressRelations = relations(goalProgress, ({ one }) => ({
  goal: one(goals, {
    fields: [goalProgress.goalId],
    references: [goals.id],
  }),
}));

/* ─── Push Subscriptions ─── */

export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull().unique(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    userAgent: text("user_agent"),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("push_subscriptions_user_idx").on(table.userId),
    index("push_subscriptions_tenant_idx").on(table.tenantId),
  ]
);

/** Preferências de notificação por usuário (migration 0243). Sem linha, vale o padrão: tudo ligado. */
export const userNotificationPreferences = pgTable("user_notification_preferences", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  channels: jsonb("channels").notNull().default(sql`'{}'::jsonb`),
  pushPrivacy: boolean("push_privacy").notNull().default(false),
  updatedAt,
});

/**
 * Links rastreáveis do Marketing (migration 0245): /r/<code> conta o clique e manda para o WhatsApp da empresa ou o
 * formulário público. O lead que entra por ali leva `trackingLinkId` em leads.source_metadata.
 */
export const trackingLinks = pgTable("tracking_links", {
  id: text("id").primaryKey(),
  tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  code: text("code").notNull(),
  name: text("name").notNull(),
  destination: text("destination").$type<"whatsapp" | "form">().notNull(),
  whatsappPhone: text("whatsapp_phone"),
  whatsappMessage: text("whatsapp_message"),
  utmSource: text("utm_source").notNull(),
  utmMedium: text("utm_medium"),
  utmCampaign: text("utm_campaign"),
  status: text("status").$type<"active" | "paused">().notNull().default("active"),
  createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  createdAt,
  updatedAt,
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
}, (table) => [
  uniqueIndex("tracking_links_code_unique").on(table.code),
  index("tracking_links_tenant_idx").on(table.tenantId, table.createdAt),
]);

/** Cliques por link e dia (fuso de São Paulo), somados com ON CONFLICT. */
export const trackingLinkClicks = pgTable("tracking_link_clicks", {
  linkId: text("link_id").notNull().references(() => trackingLinks.id, { onDelete: "cascade" }),
  day: date("day").notNull(),
  clicks: integer("clicks").notNull().default(0),
}, (table) => [primaryKey({ columns: [table.linkId, table.day] })]);

export const pushSubscriptionRelations = relations(pushSubscriptions, ({ one }) => ({
  user: one(user, {
    fields: [pushSubscriptions.userId],
    references: [user.id],
  }),
  tenant: one(tenants, {
    fields: [pushSubscriptions.tenantId],
    references: [tenants.id],
  }),
}));

/* ─── Promotional Materials (Materiais de Divulgação) ─── */

export const promotionalMaterialCategoryValues = [
  "todos",
  "avisos",
  "eventos",
  "informativos",
  "premiacoes",
  "promocoes",
  "treinamentos",
  "materiais_divulgacao",
] as const;

export const promotionalMaterialCategory = pgEnum(
  "promotional_material_category",
  promotionalMaterialCategoryValues,
);

export const promotionalMaterials = pgTable(
  "promotional_materials",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .references(() => tenants.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description"),
    category: promotionalMaterialCategory("category")
      .notNull()
      .default("materiais_divulgacao"),
    imageUrl: text("image_url"),
    fileUrl: text("file_url"),
    targetBranch: text("target_branch"),
    targetCarrier: text("target_carrier"),
    targetState: text("target_state"),
    active: boolean("active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("promo_materials_tenant_idx").on(table.tenantId),
    index("promo_materials_category_idx").on(table.category),
    index("promo_materials_active_idx").on(table.active),
  ],
);

export const promotionalMaterialRelations = relations(
  promotionalMaterials,
  ({ one }) => ({
    tenant: one(tenants, {
      fields: [promotionalMaterials.tenantId],
      references: [tenants.id],
    }),
    createdByUser: one(user, {
      fields: [promotionalMaterials.createdBy],
      references: [user.id],
    }),
  }),
);

/* ─── Message Templates ─── */

export const messageTemplates = pgTable(
  "message_templates",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    category: text("category").notNull().default("geral"),
    content: text("content").notNull(),
    variables: jsonb("variables").notNull().default([]),
    active: boolean("active").notNull().default(true),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("message_templates_tenant_idx").on(table.tenantId, table.active),
  ],
);

export const messageTemplateRelations = relations(
  messageTemplates,
  ({ one }) => ({
    tenant: one(tenants, {
      fields: [messageTemplates.tenantId],
      references: [tenants.id],
    }),
    createdByUser: one(user, {
      fields: [messageTemplates.createdBy],
      references: [user.id],
    }),
  }),
);

/**
 * Published selection of Meta/free-message resources for a registered business
 * event. The event catalog and eligibility rules live in the communication
 * domain; this table stores only tenant choices and their revision.
 */
export const communicationEventMessagePolicies = pgTable(
  "communication_event_message_policies",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    eventKey: text("event_key").notNull(),
    primaryKind: text("primary_kind", { enum: ["meta_template", "free_message"] })
      .notNull()
      .default("meta_template"),
    metaTemplateId: text("meta_template_id").references(() => metaWhatsAppTemplates.id, {
      onDelete: "set null",
    }),
    freeMessageTemplateId: text("free_message_template_id").references(() => messageTemplates.id, {
      onDelete: "set null",
    }),
    metaVariableMappingsJson: jsonb("meta_variable_mappings_json").notNull().default({}),
    fallbackKind: text("fallback_kind", { enum: ["meta_template", "free_message"] }),
    active: boolean("active").notNull().default(true),
    version: integer("version").notNull().default(1),
    updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("communication_event_message_policies_tenant_event_unique").on(
      table.tenantId,
      table.eventKey,
    ),
    index("communication_event_message_policies_tenant_active_idx").on(
      table.tenantId,
      table.active,
    ),
  ],
);

export const importedSpreadsheets = pgTable(
  "imported_spreadsheets",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id),
    name: text("name").notNull(),
    description: text("description"),
    columns: jsonb("columns").notNull().default([]),
    data: jsonb("data").notNull().default([]),
    rowCount: integer("row_count").notNull().default(0),
    publicToken: text("public_token").unique(),
    publicPasswordHash: text("public_password_hash"),
    publicCreatedAt: timestamp("public_created_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("imported_spreadsheets_tenant_idx").on(table.tenantId),
    index("imported_spreadsheets_created_by_idx").on(table.createdBy),
    uniqueIndex("imported_spreadsheets_public_token_unique").on(table.publicToken).where(sql`${table.publicToken} IS NOT NULL`),
  ],
);

export const brokerLifecycleStatusValues = [
  "DRAFT",
  "INVITED",
  "INVITATION_EXPIRED",
  "ONBOARDING",
  "ACTIVE",
  "SUSPENDED",
  "INACTIVE",
  "ARCHIVED",
] as const;

export const brokerLifecycleStatus = pgEnum("broker_lifecycle_status", brokerLifecycleStatusValues);

export const brokerProfiles = pgTable(
  "broker_profiles",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id),
    branchId: text("branch_id")
      .notNull()
      .references(() => branches.id),
    userId: text("user_id")
      .references(() => user.id),
    internalCode: text("internal_code").notNull(),
    professionalName: text("professional_name").notNull(),
    phone: text("phone").notNull(),
    invitedEmail: text("invited_email"),
    cpf: text("cpf"),
    lifecycleStatus: brokerLifecycleStatus("lifecycle_status").notNull().default("DRAFT"),
    managerId: text("manager_id")
      .references(() => user.id),
    invitedAt: timestamp("invited_at", { withTimezone: true }),
    activatedAt: timestamp("activated_at", { withTimezone: true }),
    deactivatedAt: timestamp("deactivated_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("broker_profiles_tenant_id_idx").on(table.tenantId),
    index("broker_profiles_user_id_idx").on(table.userId),
    index("broker_profiles_branch_id_idx").on(table.branchId),
    uniqueIndex("broker_profiles_tenant_internal_code_unique").on(table.tenantId, table.internalCode),
    uniqueIndex("broker_profiles_tenant_email_unique").on(table.tenantId, table.invitedEmail),
    uniqueIndex("broker_profiles_tenant_cpf_unique").on(table.tenantId, table.cpf),
  ],
);

export const brokerInvitations = pgTable(
  "broker_invitations",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id),
    branchId: text("branch_id")
      .notNull()
      .references(() => branches.id),
    brokerProfileId: text("broker_profile_id")
      .notNull()
      .references(() => brokerProfiles.id, { onDelete: "cascade" }),
    email: text("email"),
    role: tenantRole("role").notNull().default("broker"),
    jobTitle: text("job_title").notNull().default("broker"),
    customRoleId: text("custom_role_id").references(() => customRoles.id, { onDelete: "set null" }),
    /** A broker invited by a supervisor joins that supervisor's team on acceptance. */
    supervisorId: text("supervisor_id").references(() => user.id, { onDelete: "set null" }),
    /** Brokers selected for a newly invited supervisor, revalidated when the invitation is accepted. */
    supervisedBrokerIds: jsonb("supervised_broker_ids").$type<string[]>().notNull().default([]),
    tokenHash: text("token_hash").notNull().unique(),
    tokenCiphertext: text("token_ciphertext"),
    status: text("status", { enum: ["PENDING", "ACCEPTED", "EXPIRED", "REVOKED", "REPLACED"] })
      .notNull()
      .default("PENDING"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    deliveryStatus: text("delivery_status", { enum: ["pending", "queued", "sent", "failed", "not_available"] }).notNull().default("pending"),
    deliveryMessageId: text("delivery_message_id"),
    deliveryAttempts: integer("delivery_attempts").notNull().default(0),
    deliveryError: text("delivery_error"),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    createdAt,
  },
  (table) => [
    index("broker_invitations_tenant_idx").on(table.tenantId),
    index("broker_invitations_profile_idx").on(table.brokerProfileId),
    index("broker_invitations_custom_role_idx").on(table.customRoleId),
  ],
);

export const userOnboarding = pgTable(
  "user_onboarding",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id),
    status: onboardingStatus("status")
      .notNull()
      .default("PENDING"),
    currentStep: text("current_step"),
    emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
    passwordCreatedAt: timestamp("password_created_at", { withTimezone: true }),
    personalDataCompletedAt: timestamp("personal_data_completed_at", { withTimezone: true }),
    termsAcceptedAt: timestamp("terms_accepted_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    updatedAt,
  },
  (table) => [
    uniqueIndex("user_onboarding_user_tenant_unique").on(table.userId, table.tenantId),
  ],
);

export const termsAcceptances = pgTable(
  "terms_acceptances",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    termsVersion: text("terms_version").notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("terms_acceptances_user_idx").on(table.userId),
  ],
);

export const passwordResetRequests = pgTable(
  "password_reset_requests",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    userEmail: text("user_email").notNull(),
    userPhone: text("user_phone"),
    status: text("status").notNull().default("requested"),
    token: text("token"),
    tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }),
    reviewedBy: text("reviewed_by").references(() => user.id, { onDelete: "set null" }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    directorNotes: text("director_notes"),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("password_reset_requests_tenant_idx").on(table.tenantId, table.status),
    index("password_reset_requests_user_idx").on(table.userId),
  ],
);

export const proposalStatusValues = [
  "rascunho",
  "em_revisao",
  "enviada",
  "visualizada",
  "negociacao",
  "aprovada",
  "perdida",
  "expirada",
] as const;

export const proposalStatus = pgEnum("proposal_status", proposalStatusValues);

export const proposals = pgTable(
  "proposals",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    leadId: text("lead_id")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    quoteId: text("quote_id")
      .references(() => quotes.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    status: proposalStatus("status").notNull().default("rascunho"),
    version: integer("version").notNull().default(1),
    validUntil: timestamp("valid_until", { withTimezone: true }).notNull(),
    notes: text("notes"),
    documentIds: jsonb("document_ids").notNull().default([]),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id),
    convertedAt: timestamp("converted_at", { withTimezone: true }),
    convertedSaleId: text("converted_sale_id").references(() => sales.id, { onDelete: "set null" }),
    totalMonthly: numeric("total_monthly", { precision: 12, scale: 2 }).notNull().default("0"),
    beneficiaryCount: integer("beneficiary_count").notNull().default(0),
    leadName: text("lead_name").notNull(),
    leadPhone: text("lead_phone"),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("proposals_tenant_lead_idx").on(table.tenantId, table.leadId),
    index("proposals_status_idx").on(table.status),
  ],
);

export const automationStatusValues = ["rascunho", "teste", "publicado", "pausado", "encerrado"] as const;
export const automationStatus = pgEnum("automation_status", automationStatusValues);

export const automationLogStatusValues = ["pending", "processing", "completed", "failed", "dead_letter"] as const;
export const automationLogStatus = pgEnum("automation_log_status", automationLogStatusValues);

export const crmAutomations = pgTable(
  "crm_automations",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    triggerType: text("trigger_type").notNull(),
    status: automationStatus("status").notNull().default("rascunho"),
    version: integer("version").notNull().default(1),
    description: text("description"),
    configuration: jsonb("configuration").notNull().default({}),
    templateBody: text("template_body").notNull(),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("crm_automations_tenant_idx").on(table.tenantId, table.status),
  ],
);

export const crmAutomationLogs = pgTable(
  "crm_automation_logs",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    automationId: text("automation_id")
      .notNull()
      .references(() => crmAutomations.id, { onDelete: "cascade" }),
    leadId: text("lead_id")
      .references(() => leads.id, { onDelete: "cascade" }),
    clientId: text("client_id")
      .references(() => clients.id, { onDelete: "cascade" }),
    status: automationLogStatus("status").notNull().default("pending"),
    attemptCount: integer("attempt_count").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(5),
    lastError: text("last_error"),
    runAfter: timestamp("run_after", { withTimezone: true }).notNull().defaultNow(),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("crm_automation_logs_run_idx").on(table.status, table.runAfter),
  ],
);

/**
 * Versioned definitions for the modular Automation Builder. This is intentionally
 * separate from crmAutomations while the legacy outbound engine is still active.
 */
export const workflowAutomations = pgTable(
  "workflow_automations",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    status: automationStatus("status").notNull().default("rascunho"),
    draftDefinition: jsonb("draft_definition").notNull().default({ schemaVersion: 1, nodes: [], edges: [] }),
    publishedVersionId: text("published_version_id"),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("workflow_automations_tenant_status_idx").on(table.tenantId, table.status),
    index("workflow_automations_tenant_updated_idx").on(table.tenantId, table.updatedAt),
  ],
);

/** Immutable snapshots created only on publication. */
export const workflowAutomationVersions = pgTable(
  "workflow_automation_versions",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    workflowId: text("workflow_id")
      .notNull()
      .references(() => workflowAutomations.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    definition: jsonb("definition").notNull(),
    publishedBy: text("published_by")
      .notNull()
      .references(() => user.id),
    createdAt,
  },
  (table) => [
    uniqueIndex("workflow_automation_versions_workflow_version_unique").on(table.workflowId, table.version),
    index("workflow_automation_versions_tenant_workflow_idx").on(table.tenantId, table.workflowId),
  ],
);

export const whatsappFlows = pgTable(
  "whatsapp_flows",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    triggerType: text("trigger_type").notNull(),
    status: text("status").notNull().default("active"),
    configuration: jsonb("configuration").notNull().default({}),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("whatsapp_flows_tenant_idx").on(table.tenantId),
  ],
);

/** Qualification AI follow-up rules per tenant. */
export const aiQualificationFollowUpRules = pgTable(
  "ai_qualification_followup_rules",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    trigger: text("trigger").notNull(),
    delayMinutes: integer("delay_minutes").notNull().default(120),
    maxAttempts: integer("max_attempts").notNull().default(3),
    minimumIntervalMinutes: integer("minimum_interval_minutes").notNull().default(60),
    allowedDays: jsonb("allowed_days").notNull().default([1, 2, 3, 4, 5]),
    allowedStartTime: text("allowed_start_time").notNull().default("08:00"),
    allowedEndTime: text("allowed_end_time").notNull().default("18:00"),
    timezone: text("timezone").notNull().default("America/Sao_Paulo"),
    messageMode: text("message_mode").notNull().default("fixed"),
    fixedMessage: text("fixed_message"),
    templateId: text("template_id"),
    stopConditions: jsonb("stop_conditions").notNull().default(["client_responded", "human_taken", "lead_closed", "sale_completed", "opt_out"]),
    destinationStatus: text("destination_status"),
    createdAt,
    updatedAt,
  },
  (table) => [index("ai_qualification_followup_tenant_idx").on(table.tenantId, table.enabled)],
);

/** MCP Tools permission and governance matrix. */
export const aiQualificationToolPermissions = pgTable(
  "ai_qualification_tool_permissions",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    toolName: text("tool_name").notNull(),
    category: text("category").notNull(),
    permission: text("permission").notNull().default("allowed"),
    allowedStageTransitions: jsonb("allowed_stage_transitions"),
    maxCallsPerSession: integer("max_calls_per_session").notNull().default(10),
    requiresHumanConfirmation: boolean("requires_human_confirmation").notNull().default(false),
    createdAt,
    updatedAt,
  },
  (table) => [uniqueIndex("ai_qualification_tool_perm_unique").on(table.tenantId, table.toolName)],
);

/** Destination and routing rules for qualified leads based on temperature. */
export const aiQualificationDestinationRules = pgTable(
  "ai_qualification_destination_rules",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    temperatureClass: text("temperature_class").notNull(),
    destinationType: text("destination_type").notNull(),
    destinationTargetId: text("destination_target_id"),
    priority: text("priority").notNull().default("normal"),
    slaMinutes: integer("sla_minutes").notNull().default(15),
    fallbackDestinationType: text("fallback_destination_type").notNull().default("manager"),
    criteriaConditions: jsonb("criteria_conditions"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt,
    updatedAt,
  },
  (table) => [index("ai_qualification_dest_tenant_idx").on(table.tenantId, table.temperatureClass)],
);

/** Broker eligibility profile and distribution limits. */
export const brokerEligibilityProfiles = pgTable(
  "broker_eligibility_profiles",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    allowedLeadTypes: jsonb("allowed_lead_types").notNull().default(["hot", "warm", "cold"]),
    specialties: jsonb("specialties").notNull().default(["individual", "familiar", "empresarial", "pme"]),
    operators: jsonb("operators").notNull().default(["unimed", "hapvida"]),
    maxSimultaneousCapacity: integer("max_simultaneous_capacity").notNull().default(15),
    dailyLimit: integer("daily_limit").notNull().default(40),
    participatesInDuty: boolean("participates_in_duty").notNull().default(true),
    receivesOffHours: boolean("receives_off_hours").notNull().default(false),
    active: boolean("active").notNull().default(true),
    paused: boolean("paused").notNull().default(false),
    createdAt,
    updatedAt,
  },
  (table) => [uniqueIndex("broker_eligibility_tenant_user_unique").on(table.tenantId, table.userId)],
);

/** Deterministic closing state tracker per qualification session. */
export const aiQualificationClosingStates = pgTable(
  "ai_qualification_closing_states",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    sessionId: text("session_id").notNull(),
    leadId: text("lead_id"),
    qualificationCompletedAt: timestamp("qualification_completed_at", { withTimezone: true }),
    closingMessageQueuedAt: timestamp("closing_message_queued_at", { withTimezone: true }),
    closingMessageSentAt: timestamp("closing_message_sent_at", { withTimezone: true }),
    closingMessageId: text("closing_message_id"),
    closingMessageStatus: text("closing_message_status").notNull().default("pending"),
    distributionExecutedAt: timestamp("distribution_executed_at", { withTimezone: true }),
    handoffCreatedAt: timestamp("handoff_created_at", { withTimezone: true }),
    postClosingNoticeSentAt: timestamp("post_closing_notice_sent_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (table) => [uniqueIndex("ai_qualification_closing_session_unique").on(table.tenantId, table.sessionId)],
);

/** Non-AI static system messages configured per tenant. */
export const aiQualificationSystemMessages = pgTable(
  "ai_qualification_system_messages",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    category: text("category").notNull(),
    messageText: text("message_text").notNull(),
    templateId: text("template_id"),
    variables: jsonb("variables"),
    active: boolean("active").notNull().default(true),
    createdAt,
    updatedAt,
  },
  (table) => [uniqueIndex("ai_qualification_sysmsg_tenant_cat_unique").on(table.tenantId, table.category)],
);

/** Operational alerts for integration, queues, errors and costs. */
export const aiQualificationAlerts = pgTable(
  "ai_qualification_alerts",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    alertType: text("alert_type").notNull(),
    level: text("level").notNull().default("warning"),
    status: text("status").notNull().default("active"),
    message: text("message").notNull(),
    suggestedAction: text("suggested_action"),
    createdAt,
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolvedBy: text("resolved_by"),
  },
  (table) => [index("ai_qualification_alerts_tenant_idx").on(table.tenantId, table.status)],
);

/** ─── Tenant Intelligence Layer Tables ────────────────────────────────────── **/

/** Company profile & intelligence settings per tenant. */
export const tenantIntelligenceProfiles = pgTable(
  "tenant_intelligence_profiles",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().unique().references(() => tenants.id, { onDelete: "cascade" }),
    tradeName: text("trade_name"),
    companyName: text("company_name"),
    cnpj: text("cnpj"),
    description: text("description"),
    segment: text("segment").default("Planos de Saúde e Odontológicos"),
    website: text("website"),
    phone: text("phone"),
    email: text("email"),
    addressStreet: text("address_street"),
    addressNumber: text("address_number"),
    addressComplement: text("address_complement"),
    addressCity: text("address_city"),
    addressState: text("address_state"),
    addressZip: text("address_zip"),
    positioning: jsonb("positioning").notNull().default({
      aboutUs: "",
      differentials: [],
      targetAudience: "",
      regionsServed: [],
      productsOffered: [],
      toneOfVoice: "professional",
    }),
    serviceConfig: jsonb("service_config").notNull().default({
      businessHours: "08:00 às 18:00",
      businessDays: "Segunda a Sexta",
      channels: ["WhatsApp", "Site", "Telefone"],
      slaMinutes: 15,
      supportEmail: "",
      supportPhone: "",
    }),
    commercialRules: jsonb("commercial_rules").notNull().default({
      operators: [],
      products: [],
      rulesSummary: "",
    }),
    createdAt,
    updatedAt,
  }
);

/** Structured intelligence profile per branch/unit. */
export const unitIntelligenceProfiles = pgTable(
  "unit_intelligence_profiles",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    branchId: text("branch_id").notNull().references(() => branches.id, { onDelete: "cascade" }),
    unitName: text("unit_name").notNull(),
    managerName: text("manager_name"),
    managerEmail: text("manager_email"),
    phone: text("phone"),
    addressStreet: text("address_street"),
    addressCity: text("address_city"),
    addressState: text("address_state"),
    businessHours: text("business_hours"),
    serviceRegions: jsonb("service_regions").notNull().default([]),
    createdAt,
    updatedAt,
  },
  (table) => [uniqueIndex("unit_intel_tenant_branch_unique").on(table.tenantId, table.branchId)]
);

/** Knowledge collections for grouping documents & sources. */
export const knowledgeCollections = pgTable(
  "knowledge_collections",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    description: text("description"),
    color: text("color").default("#3b82f6"),
    isSystem: boolean("is_system").notNull().default(false),
    createdAt,
    updatedAt,
  },
  (table) => [uniqueIndex("knowledge_coll_tenant_slug_unique").on(table.tenantId, table.slug)]
);

/** Original uploaded files / raw materials. */
export const knowledgeSources = pgTable(
  "knowledge_sources",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    fileName: text("file_name").notNull(),
    fileType: text("file_type").notNull(),
    fileSize: integer("file_size").notNull(),
    fileUrl: text("file_url").notNull(),
    hashMd5: text("hash_md5"),
    category: text("category").notNull().default("general"),
    status: text("status").notNull().default("uploaded"), // uploaded | parsing | parsed | error
    errorMessage: text("error_message"),
    uploadedBy: text("uploaded_by"),
    // Operator catalog (migration 0213): the read text and where the cataloguing stands.
    extractedText: text("extracted_text"),
    catalogStatus: text("catalog_status"), // pending | processing | cataloged | needs_review | failed | skipped
    catalogSummary: jsonb("catalog_summary").notNull().default({}),
    catalogAttempts: integer("catalog_attempts").notNull().default(0),
    documentType: text("document_type"),
    carrierId: text("carrier_id").references(() => tenantPrivateCarriers.id, { onDelete: "set null" }),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("knowledge_sources_tenant_idx").on(table.tenantId, table.status),
    // One operator-material file per tenant (migration 0205).
    uniqueIndex("knowledge_sources_operator_hash_unique")
      .on(table.tenantId, table.hashMd5)
      .where(sql`${table.category} = 'operator_material' and ${table.hashMd5} is not null`),
  ]
);

/** Canonical knowledge documents generated after ingestion. */
export const knowledgeDocuments = pgTable(
  "knowledge_documents",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    sourceId: text("source_id").references(() => knowledgeSources.id, { onDelete: "set null" }),
    collectionId: text("collection_id").references(() => knowledgeCollections.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    canonicalContent: text("canonical_content").notNull(),
    category: text("category").notNull().default("general"),
    authorityLevel: integer("authority_level").notNull().default(3), // 1 to 5
    version: integer("version").notNull().default(1),
    status: text("status").notNull().default("published"), // draft | review | published | archived
    validFrom: timestamp("valid_from", { withTimezone: true }),
    validUntil: timestamp("valid_until", { withTimezone: true }),
    /** Same operator + type + subject across versions (migration 0213). */
    documentKey: text("document_key"),
    supersededBy: text("superseded_by"),
    createdAt,
    updatedAt,
  },
  (table) => [index("knowledge_docs_tenant_status_idx").on(table.tenantId, table.status)]
);

/** Chunks generated for RAG vector & full-text search. */
export const knowledgeChunks = pgTable(
  "knowledge_chunks",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    documentId: text("document_id").notNull().references(() => knowledgeDocuments.id, { onDelete: "cascade" }),
    chunkIndex: integer("chunk_index").notNull(),
    text: text("text").notNull(),
    embedding: vector("embedding"),
    tokenCount: integer("token_count").notNull().default(0),
    authorityLevel: integer("authority_level").notNull().default(3),
    metadata: jsonb("metadata").notNull().default({}),
    version: integer("version").notNull().default(1),
    /** Same text across versions keeps its embedding (migration 0213). */
    contentHash: text("content_hash"),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("knowledge_chunks_tenant_doc_idx").on(table.tenantId, table.documentId),
    // Trigram index behind the term search (migration 0205).
    index("knowledge_chunks_text_fold_trgm_idx").using("gin", sql`ancora_fold(${table.text}) gin_trgm_ops`),
  ]
);

/** Suggestions for updating structured CRM data from uploaded materials. */
export const knowledgeSuggestions = pgTable(
  "knowledge_suggestions",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    sourceId: text("source_id").references(() => knowledgeSources.id, { onDelete: "set null" }),
    entityType: text("entity_type").notNull(), // company | unit | product | operator
    entityId: text("entity_id"),
    title: text("title").notNull(),
    currentData: jsonb("current_data").notNull().default({}),
    detectedData: jsonb("detected_data").notNull().default({}),
    diff: jsonb("diff").notNull().default([]),
    status: text("status").notNull().default("pending"), // pending | approved | rejected | ignored
    reviewedBy: text("reviewed_by"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (table) => [index("knowledge_sugg_tenant_status_idx").on(table.tenantId, table.status)]
);

/** Conflicting facts between official documents. */
export const knowledgeConflicts = pgTable(
  "knowledge_conflicts",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    docIdA: text("doc_id_a").notNull(),
    docIdB: text("doc_id_b").notNull(),
    topic: text("topic").notNull(),
    factA: text("fact_a").notNull(),
    factB: text("fact_b").notNull(),
    status: text("status").notNull().default("open"), // open | resolved | ignored
    resolvedBy: text("resolved_by"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (table) => [index("knowledge_conflicts_tenant_idx").on(table.tenantId, table.status)]
);

/**
 * Messages from operator groups captured for quoting material. They are never
 * leads or conversations. The author is stored only as a non-reversible hash.
 */
export const wahaGroupMessages = pgTable(
  "waha_group_messages",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    groupId: text("group_id").notNull(),
    providerMessageId: text("provider_message_id").notNull(),
    authorPhoneHash: text("author_phone_hash"),
    messageType: text("message_type").notNull().default("text"),
    body: text("body").notNull().default(""),
    fileName: text("file_name"),
    mimeType: text("mime_type"),
    knowledgeDocumentId: text("knowledge_document_id").references(() => knowledgeDocuments.id, { onDelete: "set null" }),
    // captured | duplicate_material | needs_ocr | too_large | error
    captureStatus: text("capture_status").notNull().default("captured"),
    createdAt,
  },
  (table) => [
    uniqueIndex("waha_group_messages_tenant_message_unique").on(table.tenantId, table.providerMessageId),
    index("waha_group_messages_tenant_group_idx").on(table.tenantId, table.groupId),
  ]
);

/**
 * Operator groups the dedicated company number reads for quoting material.
 * A group is captured only when it is active here; the tenant is the one whose
 * quote assistant receives the material.
 */
export const wahaGroupSources = pgTable(
  "waha_group_sources",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    wahaNumberId: text("waha_number_id").notNull().references(() => wahaNumbers.id, { onDelete: "cascade" }),
    groupId: text("group_id").notNull(),
    groupName: text("group_name"),
    active: boolean("active").notNull().default(false),
    lastListedAt: timestamp("last_listed_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("waha_group_sources_unique").on(table.tenantId, table.wahaNumberId, table.groupId),
    index("waha_group_sources_number_group_idx").on(table.wahaNumberId, table.groupId),
  ]
);

/** Operator catalog areas created beyond the system ones, which live in code (migration 0213). */
export const operatorCatalogAreas = pgTable(
  "operator_catalog_areas",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    label: text("label").notNull(),
    description: text("description"),
    fields: jsonb("fields").notNull().default([]),
    createdBy: text("created_by").references(() => user.id),
    createdAt,
    updatedAt,
  },
  (table) => [uniqueIndex("operator_catalog_areas_tenant_slug_unique").on(table.tenantId, table.slug)],
);

/** A new area or field the AI found in a material; it joins the catalog once approved. */
export const operatorCatalogSuggestions = pgTable(
  "operator_catalog_suggestions",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(), // area | field
    areaSlug: text("area_slug").notNull(),
    fieldKey: text("field_key").notNull().default(""),
    label: text("label").notNull(),
    description: text("description"),
    example: text("example"),
    occurrences: integer("occurrences").notNull().default(1),
    status: text("status").notNull().default("pending"), // pending | approved | rejected
    sourceId: text("source_id").references(() => knowledgeSources.id, { onDelete: "set null" }),
    reviewedBy: text("reviewed_by").references(() => user.id),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (table) => [uniqueIndex("operator_catalog_suggestions_unique").on(table.tenantId, table.kind, table.areaSlug, table.fieldKey)],
);

/** One catalogued piece of information: operator + plan + area + field + value, with validity and source. */
export const operatorCatalogFacts = pgTable(
  "operator_catalog_facts",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    carrierId: text("carrier_id").notNull().references(() => tenantPrivateCarriers.id, { onDelete: "cascade" }),
    planId: text("plan_id").references(() => tenantPrivatePlans.id, { onDelete: "set null" }),
    areaSlug: text("area_slug").notNull(),
    fieldKey: text("field_key").notNull(),
    valueText: text("value_text").notNull(),
    valueNumber: numeric("value_number", { precision: 14, scale: 2 }),
    unit: text("unit"),
    qualifiers: jsonb("qualifiers").notNull().default({}),
    factKey: text("fact_key").notNull(),
    origin: text("origin").notNull().default("material"), // material | quote
    status: text("status").notNull(), // current | pending_review | superseded | rejected
    replacesFactId: text("replaces_fact_id"),
    divergesFromFactId: text("diverges_from_fact_id"),
    validFrom: timestamp("valid_from", { withTimezone: true }),
    validUntil: timestamp("valid_until", { withTimezone: true }),
    sourceId: text("source_id").references(() => knowledgeSources.id, { onDelete: "set null" }),
    documentId: text("document_id").references(() => knowledgeDocuments.id, { onDelete: "set null" }),
    page: integer("page"),
    excerpt: text("excerpt"),
    confidence: real("confidence"),
    reviewedBy: text("reviewed_by").references(() => user.id),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("operator_catalog_facts_key_idx").on(table.tenantId, table.factKey, table.status),
    index("operator_catalog_facts_browse_idx").on(table.tenantId, table.carrierId, table.areaSlug, table.status),
    index("operator_catalog_facts_status_idx").on(table.tenantId, table.status),
    index("operator_catalog_facts_source_idx").on(table.sourceId),
  ],
);

/** Agent definitions created in Agent Builder. */
export const agentDefinitions = pgTable(
  "agent_definitions",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    objective: text("objective").notNull(),
    category: text("category").notNull().default("general"), // qualification | sales | documentation | quote | support
    modelProvider: text("model_provider").notNull().default("groq"),
    modelName: text("model_name").notNull().default("llama-3.3-70b-versatile"),
    temperature: numeric("temperature").notNull().default("0.7"),
    maxTokens: integer("max_tokens").notNull().default(1024),
    systemPrompt: text("system_prompt").notNull(),
    allowedTools: jsonb("allowed_tools").notNull().default([]),
    allowedCollectionIds: jsonb("allowed_collection_ids").notNull().default([]),
    memoryScope: text("memory_scope").notNull().default("conversation"), // none | conversation | session | lead
    outputFormat: text("output_format").notNull().default("markdown"), // markdown | json_schema | classification
    version: integer("version").notNull().default(1),
    active: boolean("active").notNull().default(true),
    createdAt,
    updatedAt,
  },
  (table) => [uniqueIndex("agent_def_tenant_slug_unique").on(table.tenantId, table.slug)]
);

/** Evaluation test cases for evaluating agent accuracy & hallucination. */
export const evaluationTestCases = pgTable(
  "evaluation_test_cases",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    agentId: text("agent_id").references(() => agentDefinitions.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    inputPrompt: text("input_prompt").notNull(),
    expectedOutput: text("expected_output").notNull(),
    forbiddenOutput: text("forbidden_output"),
    expectedTools: jsonb("expected_tools").notNull().default([]),
    createdAt,
    updatedAt,
  }
);

/** Evaluation runs comparing agent versions against test cases. */
export const agentEvaluationRuns = pgTable(
  "agent_evaluation_runs",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    agentId: text("agent_id").notNull().references(() => agentDefinitions.id, { onDelete: "cascade" }),
    agentVersion: integer("agent_version").notNull(),
    totalCases: integer("total_cases").notNull(),
    passedCases: integer("passed_cases").notNull(),
    accuracyRate: numeric("accuracy_rate").notNull(), // e.g. 94.0
    hallucinationRate: numeric("hallucination_rate").notNull(), // e.g. 1.2
    avgLatencyMs: integer("avg_latency_ms").notNull(),
    totalCostEst: numeric("total_cost_est").notNull().default("0.00"),
    runDetails: jsonb("run_details").notNull().default([]),
    createdAt,
  }
);

/** Anonymized conversation examples for few-shot & playbook extraction. */
export const conversationExamples = pgTable(
  "conversation_examples",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    channel: text("channel").default("whatsapp"),
    outcome: text("outcome").notNull().default("converted"), // converted | lost
    qualityRating: integer("quality_rating").notNull().default(5), // 1-5
    tags: jsonb("tags").notNull().default([]),
    anonymizedMessages: jsonb("anonymized_messages").notNull().default([]),
    extractedPlaybook: jsonb("extracted_playbook").notNull().default({}),
    createdAt,
    updatedAt,
  }
);

export type TenantRole = (typeof tenantRoleValues)[number];
export type TenantStatus = (typeof tenantStatusValues)[number];
export type PasswordResetRequestStatus = "requested" | "approved" | "rejected" | "completed";
export type ProposalStatus = (typeof proposalStatusValues)[number];
export type AutomationStatus = (typeof automationStatusValues)[number];
export type AutomationLogStatus = (typeof automationLogStatusValues)[number];

/** Attendance flows per queue (DEC-127). */
export const attendanceFlows = pgTable("attendance_flows", {
  id: text("id").primaryKey(),
  tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description"),
  builtinKey: text("builtin_key"),
  status: text("status", { enum: ["active", "archived"] }).notNull().default("active"),
  publishedVersionId: text("published_version_id"),
  createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const attendanceFlowVersions = pgTable("attendance_flow_versions", {
  id: text("id").primaryKey(),
  flowId: text("flow_id").notNull().references(() => attendanceFlows.id, { onDelete: "cascade" }),
  tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  version: integer("version").notNull(),
  status: text("status", { enum: ["draft", "published", "superseded"] }).notNull().default("draft"),
  definition: jsonb("definition").notNull(),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const attendanceRuns = pgTable("attendance_runs", {
  id: text("id").primaryKey(),
  tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  leadId: text("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
  flowVersionId: text("flow_version_id").notNull().references(() => attendanceFlowVersions.id),
  queueId: text("queue_id"),
  status: text("status", { enum: ["running", "waiting", "completed", "failed", "cancelled"] }).notNull(),
  currentNodeId: text("current_node_id"),
  waitingFor: text("waiting_for"),
  wakeAt: timestamp("wake_at", { withTimezone: true }),
  lastReply: text("last_reply"),
  error: text("error"),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  endedAt: timestamp("ended_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const attendanceRunSteps = pgTable("attendance_run_steps", {
  id: text("id").primaryKey(),
  runId: text("run_id").notNull().references(() => attendanceRuns.id, { onDelete: "cascade" }),
  tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  nodeId: text("node_id").notNull(),
  kind: text("kind").notNull(),
  status: text("status", { enum: ["done", "failed"] }).notNull(),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  detail: jsonb("detail"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// ─── Venda Automatizada (piloto, 12/11/2026, DEC-182) ─────────────────────────
// SQL: drizzle/0228_auto_sale.sql. Leitores toleram tabela ausente (42P01).

export const autoSaleDealStageValues = ["chosen", "confirming", "preferences", "quoted", "recommending", "objections", "closing", "documents", "manager_called", "handed_off", "won", "lost"] as const;
export const autoSaleDealStatusValues = ["active", "paused", "waiting_manager", "handed_off", "won", "lost", "cancelled"] as const;
export const autoSaleModeValues = ["simulation", "copilot", "autopilot"] as const;
export const autoSaleChannelValues = ["meta", "waha"] as const;
export const autoSaleOutboxStatusValues = ["draft", "simulated", "approved", "sending", "sent", "held", "failed", "cancelled"] as const;

export const autoSaleDeals = pgTable(
  "auto_sale_deals",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    leadId: text("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
    stage: text("stage", { enum: autoSaleDealStageValues }).notNull().default("chosen"),
    status: text("status", { enum: autoSaleDealStatusValues }).notNull().default("active"),
    mode: text("mode", { enum: autoSaleModeValues }).notNull().default("copilot"),
    channel: text("channel", { enum: autoSaleChannelValues }).notNull().default("meta"),
    wahaNumberId: text("waha_number_id").references(() => wahaNumbers.id, { onDelete: "set null" }),
    chosenBy: text("chosen_by").notNull().references(() => user.id),
    handedToUserId: text("handed_to_user_id").references(() => user.id, { onDelete: "set null" }),
    handedAt: timestamp("handed_at", { withTimezone: true }),
    facts: jsonb("facts").notNull().default({}),
    limits: jsonb("limits").notNull().default({}),
    managerCallReason: text("manager_call_reason"),
    managerCalledAt: timestamp("manager_called_at", { withTimezone: true }),
    misunderstoodCount: integer("misunderstood_count").notNull().default(0),
    followUpStep: integer("follow_up_step").notNull().default(0),
    nextFollowUpAt: timestamp("next_follow_up_at", { withTimezone: true }),
    replyDueAt: timestamp("reply_due_at", { withTimezone: true }),
    lastCustomerMessageAt: timestamp("last_customer_message_at", { withTimezone: true }),
    lastAgentMessageAt: timestamp("last_agent_message_at", { withTimezone: true }),
    firstQuoteAt: timestamp("first_quote_at", { withTimezone: true }),
    documentsRequestedAt: timestamp("documents_requested_at", { withTimezone: true }),
    aiCostUsd: numeric("ai_cost_usd", { precision: 10, scale: 6 }).notNull().default("0"),
    transcriptionCostUsd: numeric("transcription_cost_usd", { precision: 10, scale: 6 }).notNull().default("0"),
    aiConversationPaused: boolean("ai_conversation_paused").notNull().default(false),
    restoreState: jsonb("restore_state").notNull().default({}),
    endedReason: text("ended_reason"),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("auto_sale_deals_one_active_per_tenant").on(table.tenantId).where(sql`${table.status} in ('active', 'paused', 'waiting_manager')`),
    uniqueIndex("auto_sale_deals_one_active_per_lead").on(table.tenantId, table.leadId).where(sql`${table.status} in ('active', 'paused', 'waiting_manager')`),
    index("auto_sale_deals_tenant_created_idx").on(table.tenantId, table.createdAt),
    index("auto_sale_deals_reply_due_idx").on(table.replyDueAt).where(sql`${table.replyDueAt} is not null`),
    index("auto_sale_deals_follow_up_idx").on(table.nextFollowUpAt).where(sql`${table.nextFollowUpAt} is not null`),
  ],
);

export const autoSaleTurns = pgTable(
  "auto_sale_turns",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    dealId: text("deal_id").notNull().references(() => autoSaleDeals.id, { onDelete: "cascade" }),
    direction: text("direction", { enum: ["in", "out", "system"] }).notNull(),
    kind: text("kind").notNull(),
    providerMessageId: text("provider_message_id"),
    body: text("body"),
    intent: text("intent"),
    objection: text("objection"),
    facts: jsonb("facts"),
    decision: jsonb("decision"),
    guard: jsonb("guard"),
    model: text("model"),
    aiCostUsd: numeric("ai_cost_usd", { precision: 10, scale: 6 }),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    createdAt,
  },
  (table) => [
    uniqueIndex("auto_sale_turns_message_unique").on(table.tenantId, table.providerMessageId).where(sql`${table.providerMessageId} is not null`),
    index("auto_sale_turns_deal_created_idx").on(table.dealId, table.createdAt),
  ],
);

export const autoSaleOffers = pgTable(
  "auto_sale_offers",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    dealId: text("deal_id").notNull().references(() => autoSaleDeals.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    input: jsonb("input").notNull(),
    plans: jsonb("plans").notNull(),
    recommendedPlanId: text("recommended_plan_id"),
    recommendationReason: text("recommendation_reason"),
    relaxed: jsonb("relaxed"),
    previousOfferId: text("previous_offer_id"),
    release: text("release").notNull(),
    catalogDate: text("catalog_date").notNull(),
    pdfKey: text("pdf_key"),
    pdfSha256: text("pdf_sha256"),
    imageKeys: jsonb("image_keys").notNull().default([]),
    network: jsonb("network"),
    publicTokenHash: text("public_token_hash"),
    publicExpiresAt: timestamp("public_expires_at", { withTimezone: true }),
    publicRevokedAt: timestamp("public_revoked_at", { withTimezone: true }),
    publicViewCount: integer("public_view_count").notNull().default(0),
    publicLastViewedAt: timestamp("public_last_viewed_at", { withTimezone: true }),
    createdAt,
  },
  (table) => [
    uniqueIndex("auto_sale_offers_deal_version_unique").on(table.dealId, table.version),
    uniqueIndex("auto_sale_offers_public_token_unique").on(table.publicTokenHash).where(sql`${table.publicTokenHash} is not null`),
    index("auto_sale_offers_tenant_created_idx").on(table.tenantId, table.createdAt),
  ],
);

export const autoSaleOutbox = pgTable(
  "auto_sale_outbox",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    dealId: text("deal_id").notNull().references(() => autoSaleDeals.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["text", "document", "image"] }).notNull(),
    body: text("body"),
    mediaKey: text("media_key"),
    mediaFilename: text("media_filename"),
    mediaMime: text("media_mime"),
    offerId: text("offer_id").references(() => autoSaleOffers.id, { onDelete: "set null" }),
    status: text("status", { enum: autoSaleOutboxStatusValues }).notNull(),
    holdReason: text("hold_reason"),
    channel: text("channel", { enum: autoSaleChannelValues }).notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    approvedBy: text("approved_by").references(() => user.id, { onDelete: "set null" }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    providerMessageId: text("provider_message_id"),
    error: text("error"),
    attempts: integer("attempts").notNull().default(0),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("auto_sale_outbox_idempotency_unique").on(table.tenantId, table.idempotencyKey),
    index("auto_sale_outbox_status_idx").on(table.status, table.scheduledAt),
    index("auto_sale_outbox_deal_idx").on(table.dealId, table.createdAt),
  ],
);

export const autoSalePromotions = pgTable(
  "auto_sale_promotions",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    operator: text("operator").notNull(),
    title: text("title").notNull(),
    description: text("description").notNull(),
    startsOn: date("starts_on").notNull(),
    endsOn: date("ends_on").notNull(),
    active: boolean("active").notNull().default(true),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt,
    updatedAt,
  },
  (table) => [index("auto_sale_promotions_tenant_active_idx").on(table.tenantId, table.active, table.endsOn)],
);

// ERP operational facts. Values are entered/conferred facts, never inferred premiums or commissions.
export const erpModuleSettings = pgTable("erp_module_settings", {
  tenantId: text("tenant_id").notNull().references(() => tenants.id),
  moduleKey: text("module_key").notNull(),
  enabled: boolean("enabled").notNull().default(false),
  roles: text("roles").array().notNull().default(sql`ARRAY['director']::text[]`),
  maxImportRows: integer("max_import_rows").notNull().default(100),
  params: jsonb("params").$type<Record<string, unknown>>().notNull().default({}),
  version: integer("version").notNull().default(1),
  updatedBy: text("updated_by").notNull().references(() => user.id),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [primaryKey({ columns: [table.tenantId, table.moduleKey] }), check("erp_module_rows_limit", sql`${table.maxImportRows} BETWEEN 1 AND 500`)]);

export const erpEvents = pgTable("erp_events", {
  id: text("id").primaryKey(), tenantId: text("tenant_id").notNull().references(() => tenants.id),
  actorId: text("actor_id").notNull(), action: text("action").notNull(),
  entityType: text("entity_type").notNull(), entityId: text("entity_id").notNull(),
  metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("erp_events_tenant_created_idx").on(table.tenantId, table.createdAt), index("erp_events_tenant_entity_idx").on(table.tenantId, table.entityType, table.entityId, table.createdAt)]);

export const erpDocuments = pgTable("erp_documents", {
  id: text("id").primaryKey(), tenantId: text("tenant_id").notNull().references(() => tenants.id),
  branchId: text("branch_id").references(() => branches.id), ownerId: text("owner_id").notNull().references(() => user.id),
  moduleKey: text("module_key").notNull(), state: text("state").notNull().default("uploading"),
  leadId: text("lead_id").references(() => leads.id), financialEntryId: text("financial_entry_id").references((): AnyPgColumn => erpFinancialEntries.id),
  nativeDocumentId: text("native_document_id").references(() => leadDocuments.id),
  saleId: text("sale_id").references(() => sales.id), payoutId: text("payout_id"), objectKey: text("object_key").notNull(),
  fileName: text("file_name").notNull(), contentType: text("content_type").notNull(),
  byteLength: integer("byte_length").notNull(), sha256: text("sha256").notNull(),
  createdBy: text("created_by").notNull().references(() => user.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [unique("erp_documents_tenant_id_unique").on(table.tenantId, table.id), uniqueIndex("erp_documents_tenant_native_unique").on(table.tenantId, table.nativeDocumentId), index("erp_documents_tenant_owner_idx").on(table.tenantId, table.ownerId), index("erp_documents_tenant_payout_idx").on(table.tenantId, table.payoutId).where(sql`${table.payoutId} IS NOT NULL`), index("erp_documents_tenant_lead_idx").on(table.tenantId, table.leadId).where(sql`${table.leadId} IS NOT NULL`), index("erp_documents_tenant_entry_idx").on(table.tenantId, table.financialEntryId).where(sql`${table.financialEntryId} IS NOT NULL`)]);

export const erpImports = pgTable("erp_imports", {
  id: text("id").primaryKey(), tenantId: text("tenant_id").notNull().references(() => tenants.id),
  domain: text("domain").notNull(), fileName: text("file_name").notNull(), sha256: text("sha256").notNull(),
  layoutVersion: integer("layout_version").notNull().default(1), status: text("status").notNull().default("preview"),
  payload: jsonb("payload").$type<unknown>().notNull(), rowCount: integer("row_count").notNull(),
  branchIds: text("branch_ids").array().notNull().default(sql`ARRAY[]::text[]`), containsUnassigned: boolean("contains_unassigned").notNull().default(true),
  createdBy: text("created_by").notNull().references(() => user.id), reviewedBy: text("reviewed_by").references(() => user.id),
  reviewReason: text("review_reason"), version: integer("version").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(), reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
}, (table) => [uniqueIndex("erp_imports_tenant_hash_domain_unique").on(table.tenantId, table.sha256, table.domain), index("erp_imports_tenant_created_idx").on(table.tenantId, table.createdAt)]);

export const erpImplantations = pgTable("erp_implantations", {
  id: text("id").primaryKey(), tenantId: text("tenant_id").notNull().references(() => tenants.id),
  leadId: text("lead_id").notNull().references(() => leads.id), saleId: text("sale_id").references(() => sales.id), branchId: text("branch_id").references(() => branches.id),
  brokerId: text("broker_id").notNull().references(() => user.id), status: text("status").notNull().default("review"),
  reference: text("reference").notNull().default(""), policyNumber: text("policy_number").notNull().default(""),
  coverageStartsOn: date("coverage_starts_on"), evidenceDocumentId: text("evidence_document_id").references(() => erpDocuments.id),
  reason: text("reason").notNull().default(""), version: integer("version").notNull().default(1),
  createdBy: text("created_by").notNull().references(() => user.id), updatedBy: text("updated_by").notNull().references(() => user.id),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex("erp_implantations_tenant_sale_unique").on(table.tenantId, table.saleId), uniqueIndex("erp_implantations_tenant_lead_unique").on(table.tenantId, table.leadId), index("erp_implantations_tenant_status_idx").on(table.tenantId, table.status)]);

export const erpFinancialEntries = pgTable("erp_financial_entries", {
  id: text("id").primaryKey(), tenantId: text("tenant_id").notNull().references(() => tenants.id),
  kind: text("kind").notNull(), reference: text("reference").notNull(), requestId: text("request_id").notNull(),
  saleId: text("sale_id").references(() => sales.id), branchId: text("branch_id").references(() => branches.id),
  beneficiaryId: text("beneficiary_id").references(() => user.id), ownerId: text("owner_id").notNull().references(() => user.id),
  description: text("description").notNull(), currency: text("currency").notNull().default("BRL"),
  amountCents: bigint("amount_cents", { mode: "number" }).notNull(), dueOn: date("due_on").notNull(), competence: text("competence").notNull(),
  status: text("status").notNull().default("submitted"), evidenceDocumentId: text("evidence_document_id").references(() => erpDocuments.id),
  originCommissionId: text("origin_commission_id").references(() => commissionSchedule.id),
  createdBy: text("created_by").notNull().references(() => user.id), approvedBy: text("approved_by").references(() => user.id),
  approvedAt: timestamp("approved_at", { withTimezone: true }), version: integer("version").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  unique("erp_financial_entries_tenant_id_unique").on(table.tenantId, table.id),
  uniqueIndex("erp_financial_entries_tenant_request_unique").on(table.tenantId, table.requestId),
  uniqueIndex("erp_financial_entries_tenant_reference_kind_unique").on(table.tenantId, table.reference, table.kind),
  uniqueIndex("erp_financial_entries_origin_commission_unique").on(table.tenantId, table.originCommissionId),
  index("erp_financial_entries_tenant_due_idx").on(table.tenantId, table.dueOn),
  index("erp_financial_entries_tenant_kind_status_idx").on(table.tenantId, table.kind, table.status, table.competence), index("erp_financial_entries_tenant_created_idx").on(table.tenantId, table.createdAt), index("erp_financial_entries_tenant_status_due_idx").on(table.tenantId, table.status, table.dueOn),
  check("erp_financial_entries_positive_amount", sql`${table.amountCents} > 0 AND ${table.amountCents} <= 100000000000`),
  check("erp_financial_entries_independent_approval", sql`${table.approvedBy} IS NULL OR ${table.approvedBy} <> ${table.createdBy}`),
]);

/**
 * Despesa que se repete todo mês (migração 0242). A despesa-origem fica imutável depois de aprovada, por isso a regra
 * mora fora dela. Cada mês gerado entra em `erp_recurring_expense_runs`, único por regra e competência.
 */
export const erpRecurringExpenses = pgTable("erp_recurring_expenses", {
  id: text("id").primaryKey(), tenantId: text("tenant_id").notNull().references(() => tenants.id),
  originEntryId: text("origin_entry_id").notNull().references(() => erpFinancialEntries.id),
  status: text("status").notNull().default("active"), startsCompetence: text("starts_competence").notNull(),
  createdBy: text("created_by").notNull().references(() => user.id), createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  stoppedBy: text("stopped_by").references(() => user.id), stoppedAt: timestamp("stopped_at", { withTimezone: true }),
}, (table) => [
  uniqueIndex("erp_recurring_expenses_tenant_origin_unique").on(table.tenantId, table.originEntryId),
  index("erp_recurring_expenses_tenant_status_idx").on(table.tenantId, table.status),
  check("erp_recurring_expenses_status_check", sql`${table.status} IN ('active', 'stopped')`),
]);
export const erpRecurringExpenseRuns = pgTable("erp_recurring_expense_runs", {
  id: text("id").primaryKey(), tenantId: text("tenant_id").notNull().references(() => tenants.id),
  recurringId: text("recurring_id").notNull().references(() => erpRecurringExpenses.id),
  competence: text("competence").notNull(), entryId: text("entry_id").notNull().references(() => erpFinancialEntries.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("erp_recurring_expense_runs_rule_competence_unique").on(table.tenantId, table.recurringId, table.competence),
  uniqueIndex("erp_recurring_expense_runs_entry_unique").on(table.tenantId, table.entryId),
]);

export const erpSettlements = pgTable("erp_settlements", {
  id: text("id").primaryKey(), tenantId: text("tenant_id").notNull().references(() => tenants.id),
  entryId: text("entry_id").notNull(), requestId: text("request_id").notNull(),
  kind: text("kind").notNull().default("payment"), reversesId: text("reverses_id"),
  amountCents: bigint("amount_cents", { mode: "number" }).notNull(), occurredOn: date("occurred_on").notNull(),
  evidenceDocumentId: text("evidence_document_id").notNull().references(() => erpDocuments.id), reason: text("reason").notNull(),
  status: text("status").notNull().default("pending"), createdBy: text("created_by").notNull().references(() => user.id),
  reviewedBy: text("reviewed_by").references(() => user.id), reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  payoutId: text("payout_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  unique("erp_settlements_tenant_id_unique").on(table.tenantId, table.id),
  uniqueIndex("erp_settlements_tenant_request_unique").on(table.tenantId, table.requestId),
  uniqueIndex("erp_settlements_reversal_unique").on(table.tenantId, table.reversesId).where(sql`${table.status} <> 'rejected'`),
  foreignKey({ columns: [table.tenantId, table.entryId], foreignColumns: [erpFinancialEntries.tenantId, erpFinancialEntries.id] }),
  index("erp_settlements_tenant_entry_idx").on(table.tenantId, table.entryId),
  index("erp_settlements_tenant_payout_idx").on(table.tenantId, table.payoutId).where(sql`${table.payoutId} IS NOT NULL`), index("erp_settlements_tenant_status_idx").on(table.tenantId, table.status),
  check("erp_settlements_positive_amount", sql`${table.amountCents} > 0 AND ${table.amountCents} <= 100000000000`),
  check("erp_settlements_independent_approval", sql`${table.reviewedBy} IS NULL OR ${table.reviewedBy} <> ${table.createdBy}`),
]);

export const erpClosings = pgTable("erp_closings", {
  id: text("id").primaryKey(), tenantId: text("tenant_id").notNull().references(() => tenants.id), competence: text("competence").notNull(),
  status: text("status").notNull().default("pending"), snapshot: jsonb("snapshot").$type<unknown>().notNull(),
  reason: text("reason").notNull(), preparedBy: text("prepared_by").notNull().references(() => user.id),
  closedBy: text("closed_by").references(() => user.id),
  closedAt: timestamp("closed_at", { withTimezone: true }).notNull().defaultNow(), version: integer("version").notNull().default(1),
}, (table) => [uniqueIndex("erp_closings_tenant_competence_unique").on(table.tenantId, table.competence)]);

export const erpOffsets = pgTable("erp_offsets", {
  id: text("id").primaryKey(), tenantId: text("tenant_id").notNull().references(() => tenants.id),
  advanceEntryId: text("advance_entry_id").notNull(), commissionEntryId: text("commission_entry_id").notNull(),
  requestId: text("request_id").notNull(), kind: text("kind").notNull().default("allocation"), reversesId: text("reverses_id"),
  amountCents: bigint("amount_cents", { mode: "number" }).notNull(), occurredOn: date("occurred_on").notNull(), reason: text("reason").notNull(),
  status: text("status").notNull().default("pending"), createdBy: text("created_by").notNull().references(() => user.id),
  reviewedBy: text("reviewed_by").references(() => user.id), reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  unique("erp_offsets_tenant_id_unique").on(table.tenantId, table.id),
  uniqueIndex("erp_offsets_tenant_request_unique").on(table.tenantId, table.requestId),
  uniqueIndex("erp_offsets_tenant_reversal_unique").on(table.tenantId, table.reversesId).where(sql`${table.status} <> 'rejected'`),
  index("erp_offsets_tenant_advance_idx").on(table.tenantId, table.advanceEntryId),
  index("erp_offsets_tenant_commission_idx").on(table.tenantId, table.commissionEntryId),
  index("erp_offsets_tenant_status_idx").on(table.tenantId, table.status),
  foreignKey({ columns: [table.tenantId, table.advanceEntryId], foreignColumns: [erpFinancialEntries.tenantId, erpFinancialEntries.id] }),
  foreignKey({ columns: [table.tenantId, table.commissionEntryId], foreignColumns: [erpFinancialEntries.tenantId, erpFinancialEntries.id] }),
  check("erp_offsets_positive_amount", sql`${table.amountCents} > 0 AND ${table.amountCents} <= 100000000000`),
  check("erp_offsets_independent_approval", sql`${table.reviewedBy} IS NULL OR ${table.reviewedBy} <> ${table.createdBy}`),
]);

export const erpPayouts = pgTable("erp_payouts", {
  id: text("id").primaryKey(), tenantId: text("tenant_id").notNull().references(() => tenants.id), requestId: text("request_id").notNull(),
  beneficiaryId: text("beneficiary_id").notNull().references(() => user.id), branchId: text("branch_id").references(() => branches.id), competence: text("competence").notNull(),
  status: text("status").notNull().default("prepared"), grossCents: bigint("gross_cents", { mode: "number" }).notNull(), netCents: bigint("net_cents", { mode: "number" }).notNull(),
  evidenceDocumentId: text("evidence_document_id").references(() => erpDocuments.id), occurredOn: date("occurred_on"), reason: text("reason").notNull().default(""),
  receipt: jsonb("receipt").$type<unknown>(), receiptNumber: text("receipt_number"), receiptDigest: text("receipt_digest"),
  preparedBy: text("prepared_by").notNull().references(() => user.id), approvedBy: text("approved_by").references(() => user.id), approvedAt: timestamp("approved_at", { withTimezone: true }),
  paidBy: text("paid_by").references(() => user.id), settledBy: text("settled_by").references(() => user.id), settledAt: timestamp("settled_at", { withTimezone: true }),
  version: integer("version").notNull().default(1), createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  unique("erp_payouts_tenant_id_unique").on(table.tenantId, table.id),
  uniqueIndex("erp_payouts_tenant_request_unique").on(table.tenantId, table.requestId),
  uniqueIndex("erp_payouts_tenant_receipt_unique").on(table.tenantId, table.receiptNumber).where(sql`${table.receiptNumber} IS NOT NULL`),
  index("erp_payouts_tenant_beneficiary_idx").on(table.tenantId, table.beneficiaryId, table.competence),
  index("erp_payouts_tenant_created_idx").on(table.tenantId, table.createdAt), index("erp_payouts_tenant_status_idx").on(table.tenantId, table.status),
  check("erp_payouts_positive", sql`${table.netCents} > 0 AND ${table.grossCents} >= ${table.netCents} AND ${table.grossCents} <= 100000000000`),
  check("erp_payouts_independent_approval", sql`${table.approvedBy} IS NULL OR ${table.approvedBy} <> ${table.preparedBy}`),
  check("erp_payouts_independent_settlement", sql`${table.settledBy} IS NULL OR ${table.settledBy} <> ${table.paidBy}`),
]);

export const erpPayoutItems = pgTable("erp_payout_items", {
  tenantId: text("tenant_id").notNull().references(() => tenants.id), payoutId: text("payout_id").notNull(), entryId: text("entry_id").notNull(),
  balanceCents: bigint("balance_cents", { mode: "number" }).notNull(),
}, (table) => [
  primaryKey({ columns: [table.payoutId, table.entryId] }),
  index("erp_payout_items_entry_idx").on(table.tenantId, table.entryId),
  foreignKey({ columns: [table.tenantId, table.payoutId], foreignColumns: [erpPayouts.tenantId, erpPayouts.id] }),
  foreignKey({ columns: [table.tenantId, table.entryId], foreignColumns: [erpFinancialEntries.tenantId, erpFinancialEntries.id] }),
  check("erp_payout_items_balance_cents_check", sql`${table.balanceCents} > 0`),
]);

export const erpReferrals = pgTable("erp_referrals", {
  id: text("id").primaryKey(), tenantId: text("tenant_id").notNull().references(() => tenants.id), requestId: text("request_id").notNull(),
  referrerName: text("referrer_name").notNull(), referrerUserId: text("referrer_user_id").references(() => user.id), referrerContact: text("referrer_contact").notNull().default(""),
  channel: text("channel").notNull(), referredName: text("referred_name").notNull(), referredPhone: text("referred_phone").notNull(), phoneDigits: text("phone_digits").notNull(),
  consent: boolean("consent").notNull().default(false), notes: text("notes").notNull().default(""),
  branchId: text("branch_id").references(() => branches.id), ownerId: text("owner_id").notNull().references(() => user.id), leadId: text("lead_id").references(() => leads.id),
  status: text("status").notNull().default("registered"), lostReason: text("lost_reason").notNull().default(""), version: integer("version").notNull().default(1),
  createdBy: text("created_by").notNull().references(() => user.id), updatedBy: text("updated_by").notNull().references(() => user.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(), updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("erp_referrals_tenant_request_unique").on(table.tenantId, table.requestId),
  index("erp_referrals_tenant_phone_idx").on(table.tenantId, table.phoneDigits),
  index("erp_referrals_tenant_status_idx").on(table.tenantId, table.status, table.createdAt),
  uniqueIndex("erp_referrals_tenant_active_lead_unique").on(table.tenantId, table.leadId).where(sql`${table.leadId} IS NOT NULL AND ${table.status} NOT IN ('lost','duplicate')`),
]);

export const erpIncentiveCampaigns = pgTable("erp_incentive_campaigns", {
  id: text("id").primaryKey(), tenantId: text("tenant_id").notNull().references(() => tenants.id), name: text("name").notNull(), regulation: text("regulation").notNull(),
  metric: text("metric").notNull(), startsOn: date("starts_on").notNull(), endsOn: date("ends_on").notNull(),
  branchIds: text("branch_ids").array().notNull().default(sql`ARRAY[]::text[]`), prize: text("prize").notNull().default(""), showNames: boolean("show_names").notNull().default(false),
  status: text("status").notNull().default("draft"), reason: text("reason").notNull().default(""), version: integer("version").notNull().default(1),
  createdBy: text("created_by").notNull().references(() => user.id), approvedBy: text("approved_by").references(() => user.id), approvedAt: timestamp("approved_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("erp_incentive_campaigns_tenant_idx").on(table.tenantId, table.status, table.startsOn),
  check("erp_incentive_period", sql`${table.endsOn} >= ${table.startsOn}`),
  check("erp_incentive_independent_approval", sql`${table.approvedBy} IS NULL OR ${table.approvedBy} <> ${table.createdBy}`),
]);

export const erpIncentiveResults = pgTable("erp_incentive_results", {
  id: text("id").primaryKey(), tenantId: text("tenant_id").notNull().references(() => tenants.id), campaignId: text("campaign_id").notNull().references(() => erpIncentiveCampaigns.id),
  kind: text("kind").notNull().default("preliminary"), campaignVersion: integer("campaign_version").notNull(),
  snapshot: jsonb("snapshot").$type<unknown>().notNull(), digest: text("digest").notNull(),
  createdBy: text("created_by").notNull().references(() => user.id), createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("erp_incentive_results_campaign_idx").on(table.tenantId, table.campaignId, table.createdAt)]);

/**
 * Pedidos ao Sasá agêntico (fase 2, 19/11/2026; migration 0233). Um por pedido (texto ou voz), único por
 * corretor e `client_command_id`: o reenvio com internet ruim devolve a resposta guardada em vez de executar
 * de novo. Áudio nunca é guardado (D4); a transcrição e a resposta são apagadas depois de 90 dias (D5) pelo
 * job `/api/internal/jobs/sasa-cleanup`. Plano: docs/implementations/active/2026-11-19-sasa-agentica.md.
 */
export const sasaCommands = pgTable(
  "sasa_commands",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    clientCommandId: text("client_command_id").notNull(),
    /** text | voice */
    origin: text("origin").notNull(),
    /** O que o corretor disse ou escreveu; null depois da limpeza de 90 dias. */
    transcript: text("transcript"),
    audioSeconds: numeric("audio_seconds", { precision: 8, scale: 2 }),
    tool: text("tool"),
    /** rules | ai */
    via: text("via"),
    /** transcribed | answered | done | failed | not_command | limited */
    status: text("status").notNull(),
    pickedLeadId: text("picked_lead_id"),
    reply: jsonb("reply").$type<Record<string, unknown>>(),
    purgedAt: timestamp("purged_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("sasa_commands_user_client_unique").on(table.userId, table.clientCommandId),
    index("sasa_commands_tenant_user_created_idx").on(table.tenantId, table.userId, table.createdAt),
    index("sasa_commands_purge_idx").on(table.createdAt).where(sql`${table.purgedAt} IS NULL`),
  ],
);

/**
 * Ações do Agente IA do diretor (21/11/2026; migration 0235). Uma linha por chamada de ferramenta de escrita: pedido,
 * entrada com ids resolvidos, aprovação, resultado e Desfazer. Única por usuário e `tool_call_id` (idempotência).
 * `request_text` é apagado depois de 90 dias pelo job de limpeza do Sasá. Plano: docs/implementations/active/2026-11-21-agente-diretor.md.
 */
export const agentActions = pgTable(
  "agent_actions",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    toolCallId: text("tool_call_id").notNull(),
    tool: text("tool").notNull(),
    /** Frase do diretor que gerou a chamada; null depois da limpeza de 90 dias. */
    requestText: text("request_text"),
    input: jsonb("input").$type<Record<string, unknown>>().notNull(),
    /** auto | user */
    approval: text("approval").notNull(),
    /** done | failed | undone */
    status: text("status").notNull(),
    message: text("message").notNull(),
    undo: jsonb("undo").$type<{ tool: string; input: Record<string, unknown>; label: string } | null>(),
    undoneAt: timestamp("undone_at", { withTimezone: true }),
    durationMs: integer("duration_ms"),
    purgedAt: timestamp("purged_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("agent_actions_user_call_unique").on(table.userId, table.toolCallId),
    index("agent_actions_tenant_user_created_idx").on(table.tenantId, table.userId, table.createdAt),
  ],
);

/**
 * Listas de importação do supervisor (24/11/2026, DEC-191; migration 0236). Cada importação vira uma lista própria,
 * como uma pasta de leads. O `id` é o mesmo `importId` gravado em `leads.source_metadata`. O vínculo do lead
 * (`leads.import_list_id`) fica fora de `schema.leads` de propósito, em `lead-import/list-schema.ts`, para o resto do
 * sistema funcionar antes e depois da migration.
 */
export const supervisorLeadLists = pgTable(
  "supervisor_lead_lists",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    branchId: text("branch_id").references(() => branches.id, { onDelete: "set null" }),
    supervisorId: text("supervisor_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    importedCount: integer("imported_count").notNull().default(0),
    duplicateCount: integer("duplicate_count").notNull().default(0),
    rejectedCount: integer("rejected_count").notNull().default(0),
    /** "Importações anteriores": leads antigos sem importação conhecida. */
    legacy: boolean("legacy").notNull().default(false),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("supervisor_lead_lists_owner_created_idx").on(table.tenantId, table.supervisorId, table.createdAt),
  ],
);

/**
 * Toques de recuperação (fase 2 do plano de recuperação, 21/11/2026; migration 0234). Um por toque: passo, canal,
 * resultado, resposta e custo estimado. Lido pelo funil de recuperação e escrito pelo turbo, pelo follow-up de
 * silêncio e pela cadência única. Plano: docs/implementations/active/2026-11-21-recuperacao-de-leads.md.
 */
export const leadRecoveryTouches = pgTable(
  "lead_recovery_touches",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    leadId: text("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
    /** never_replied | stopped_midway | warm | call_queue | nurture */
    segment: text("segment").notNull(),
    /** t1..t4, s1..s6, call, n1..n3 */
    step: text("step").notNull(),
    attempt: integer("attempt").notNull().default(1),
    /** meta | waha | call */
    channel: text("channel"),
    template: text("template"),
    /** sent | skipped | failed | held */
    status: text("status").notNull(),
    reason: text("reason"),
    errorCode: text("error_code"),
    outboundId: text("outbound_id"),
    messageId: text("message_id"),
    costBrl: numeric("cost_brl", { precision: 10, scale: 4 }).notNull().default("0"),
    controlGroup: boolean("control_group").notNull().default(false),
    repliedAt: timestamp("replied_at", { withTimezone: true }),
    createdAt,
  },
  (table) => [
    uniqueIndex("lead_recovery_touches_once_unique").on(table.tenantId, table.leadId, table.step, table.attempt),
    index("lead_recovery_touches_tenant_created_idx").on(table.tenantId, table.createdAt),
    index("lead_recovery_touches_lead_idx").on(table.leadId, table.createdAt),
  ],
);

/**
 * Pedidos do titular (LGPD, 26/11/2026; migration 0240). Um por pedido de exportar ou anonimizar, com o prazo de
 * 15 dias corridos. Exportar e anonimizar na ficha do lead concluem o pedido aberto ou gravam um já concluído;
 * "Registrar pedido" em /settings guarda o que chegou por e-mail ou telefone e ainda não foi atendido.
 * O motivo é o que o diretor escreve; nenhum dado pessoal do titular é copiado para cá.
 */
export const lgpdRequests = pgTable(
  "lgpd_requests",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    leadId: text("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["export", "anonymize"] }).notNull(),
    reason: text("reason"),
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull(),
    dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    completedBy: text("completed_by").references(() => user.id, { onDelete: "set null" }),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("lgpd_requests_tenant_due_idx").on(table.tenantId, table.completedAt, table.dueAt),
    index("lgpd_requests_tenant_lead_idx").on(table.tenantId, table.leadId, table.kind),
  ],
);

/**
 * Histórico do "Prompt e comportamento" da IA de qualificação (migration 0241). Cada salvar grava uma linha com os
 * campos editáveis; restaurar cria uma versão nova igual à antiga (nunca apaga). Só o diretor vê e restaura.
 */
export const aiQualificationConfigVersions = pgTable(
  "ai_qualification_config_versions",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    snapshot: jsonb("snapshot").notNull(),
    changedFields: jsonb("changed_fields").notNull().default([]),
    restoredFromVersion: integer("restored_from_version"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt,
  },
  (table) => [uniqueIndex("ai_qualification_config_versions_tenant_version_unique").on(table.tenantId, table.version)],
);

/** Playbooks situacionais da IA fora de custom_instructions (migration 0241). Sem a tabela, seguem no texto antigo. */
export const aiQualificationPlaybooks = pgTable("ai_qualification_playbooks", {
  tenantId: text("tenant_id").primaryKey().references(() => tenants.id, { onDelete: "cascade" }),
  playbooks: jsonb("playbooks").notNull(),
  updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
  updatedAt,
});

/**
 * Perguntas para a direção (migration 0246, 26/11/2026): o que a IA de qualificação não soube responder ao lead.
 * A IA responde "Vou confirmar isso com a equipe e já te retorno" e a pergunta espera o diretor aqui. A resposta pode
 * ir ao lead pelo canal da conversa e virar conhecimento da IA (knowledge_documents). Sem a tabela, a IA segue como antes.
 */
export const aiDirectionQuestions = pgTable(
  "ai_direction_questions",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    leadId: text("lead_id").references(() => leads.id, { onDelete: "cascade" }),
    conversationId: text("conversation_id").references(() => aiConversations.id, { onDelete: "set null" }),
    phone: text("phone"),
    transport: text("transport").notNull().default("meta"), // meta | waha | openwa
    communicationChannelId: text("communication_channel_id"),
    wahaRunId: text("waha_run_id"),
    question: text("question").notNull(),
    normalizedQuestion: text("normalized_question").notNull(),
    excerpt: jsonb("excerpt").notNull().default([]),
    status: text("status").notNull().default("open"), // open | answered
    answer: text("answer"),
    answeredBy: text("answered_by").references(() => user.id, { onDelete: "set null" }),
    answeredAt: timestamp("answered_at", { withTimezone: true }),
    sentToLeadAt: timestamp("sent_to_lead_at", { withTimezone: true }),
    taughtDocumentId: text("taught_document_id").references(() => knowledgeDocuments.id, { onDelete: "set null" }),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("ai_direction_questions_tenant_status_idx").on(table.tenantId, table.status, table.createdAt),
    index("ai_direction_questions_conversation_idx").on(table.conversationId),
  ],
);

/**
 * Financeiro › Produção (02/12/2026): produção mensal por corretor importada de planilha, sem lead.
 * Um lote por envio; reenviar o mesmo mês substitui as linhas dele (o lote antigo fica como "replaced").
 * SQL em drizzle/0251_broker_production_imports.sql.
 */
export const brokerProductionImports = pgTable(
  "broker_production_imports",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    competence: text("competence").notNull(),
    fileName: text("file_name").notNull(),
    sha256: text("sha256").notNull(),
    rowCount: integer("row_count").notNull().default(0),
    linkedCount: integer("linked_count").notNull().default(0),
    monthlyCents: bigint("monthly_cents", { mode: "number" }).notNull().default(0),
    contracts: integer("contracts").notNull().default(0),
    lives: integer("lives").notNull().default(0),
    status: text("status").$type<"active" | "replaced">().notNull().default("active"),
    createdBy: text("created_by").notNull().references(() => user.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("broker_production_imports_tenant_competence_idx").on(table.tenantId, table.competence, table.createdAt)],
);

export const brokerProductionEntries = pgTable(
  "broker_production_entries",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    importId: text("import_id").notNull().references(() => brokerProductionImports.id, { onDelete: "cascade" }),
    competence: text("competence").notNull(),
    externalCode: text("external_code").notNull(),
    externalName: text("external_name").notNull(),
    supervisorCode: text("supervisor_code"),
    supervisorName: text("supervisor_name"),
    brokerId: text("broker_id").references(() => user.id, { onDelete: "set null" }),
    monthlyCents: bigint("monthly_cents", { mode: "number" }).notNull().default(0),
    taxesCents: bigint("taxes_cents", { mode: "number" }).notNull().default(0),
    contracts: integer("contracts").notNull().default(0),
    lives: integer("lives").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("broker_production_entries_tenant_competence_code_unique").on(table.tenantId, table.competence, table.externalCode),
    index("broker_production_entries_tenant_broker_idx").on(table.tenantId, table.brokerId, table.competence),
  ],
);

/**
 * ERP › Solicitações (03/12/2026): pedido de comissão ou adiantamento do corretor, com proposta e comprovante em PDF.
 * Fluxo: rascunho → supervisor → financeiro (→ gerente) → aprovada → paga; devolvida volta ao corretor.
 * SQL em drizzle/0252_commission_requests.sql.
 */
export const commissionRequestKindValues = ["advance", "commission"] as const;
export const commissionRequestStatusValues = ["draft", "supervisor_review", "finance_review", "manager_review", "approved", "paid", "returned", "cancelled"] as const;

export const commissionRequests = pgTable(
  "commission_requests",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    brokerId: text("broker_id").notNull().references(() => user.id),
    supervisorId: text("supervisor_id").references(() => user.id, { onDelete: "set null" }),
    branchId: text("branch_id").references(() => branches.id, { onDelete: "set null" }),
    kind: text("kind", { enum: commissionRequestKindValues }).notNull().default("advance"),
    status: text("status", { enum: commissionRequestStatusValues }).notNull().default("draft"),
    leadId: text("lead_id").references(() => leads.id, { onDelete: "set null" }),
    clientId: text("client_id").references(() => clients.id, { onDelete: "set null" }),
    saleId: text("sale_id").references(() => sales.id, { onDelete: "set null" }),
    leadLink: text("lead_link"),
    clientName: text("client_name").notNull().default(""),
    proposalKey: text("proposal_key"),
    proposalName: text("proposal_name"),
    proofKey: text("proof_key"),
    proofName: text("proof_name"),
    extracted: jsonb("extracted").$type<unknown>(),
    reviewed: jsonb("reviewed").$type<unknown>(),
    amountCents: bigint("amount_cents", { mode: "number" }).notNull().default(0),
    paymentDueDate: date("payment_due_date", { mode: "string" }),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    authorizerRole: text("authorizer_role"),
    returnedCategory: text("returned_category"),
    returnedReason: text("returned_reason"),
    returnedStage: text("returned_stage"),
    saleError: text("sale_error"),
    version: integer("version").notNull().default(1),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("commission_requests_tenant_status_idx").on(table.tenantId, table.status, table.submittedAt),
    index("commission_requests_tenant_due_idx").on(table.tenantId, table.paymentDueDate).where(sql`${table.paymentDueDate} IS NOT NULL`),
    index("commission_requests_supervisor_idx").on(table.tenantId, table.supervisorId, table.status),
    index("commission_requests_broker_idx").on(table.tenantId, table.brokerId, table.createdAt),
  ],
);

export const commissionRequestEvents = pgTable(
  "commission_request_events",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    requestId: text("request_id").notNull().references(() => commissionRequests.id, { onDelete: "cascade" }),
    actorId: text("actor_id").notNull().references(() => user.id),
    stage: text("stage").notNull(),
    action: text("action").notNull(),
    category: text("category"),
    reason: text("reason"),
    paymentDueDate: date("payment_due_date", { mode: "string" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("commission_request_events_request_idx").on(table.requestId, table.createdAt)],
);

/** Código do corretor na planilha da operadora/supervisão (890, 7185...) ligado ao usuário do sistema. */
export const brokerExternalCodes = pgTable(
  "broker_external_codes",
  {
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    brokerId: text("broker_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.tenantId, table.code] })],
);
