import "server-only";

import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, notInArray, isNull, sql } from "drizzle-orm";
import { getDatabase, schema } from "@/shared/db";
import { decryptChannelSecret } from "./secret-crypto";
import { META_CLOUD_PROVIDER } from "./types";
import {
  fetchWabaMessageTemplates,
  createWabaMessageTemplate,
  deleteWabaMessageTemplate,
  sendMetaCloudTemplateTest,
  type MetaGraphTemplateComponent,
  type MetaGraphTemplateItem,
  type MetaTemplateCategory,
} from "./meta-graph-templates-client";
import {
  isBrokerLeadTemplatePurpose,
  isBrokerWelcomeEventKey,
  isCanonicalBrokerInvitationTemplateName,
  isCanonicalBrokerLeadTemplateName,
} from "./broker-lead-template-contract";
import { META_WHATSAPP_TEMPLATE_PURPOSES, type MetaWhatsAppTemplatePurpose } from "./templates";

export type EventKey =
  | "FIRST_CONTACT"
  | "BROKER_WELCOME"
  | "DUTY_PRESENCE_CONFIRMATION"
  | "LEAD_ASSIGNMENT"
  | "LEAD_OFFER"
  | "LEAD_ASSIGNMENT_CONFIRMED"
  | "LEAD_ASSIGNMENT_UNAVAILABLE"
  | "LEAD_ASSIGNMENT_EXPIRED"
  | "LEAD_FEEDBACK_REMINDER"
  | "QUOTE_READY"
  | "TASK_REMINDER"
  | "CLIENT_NOTICE"
  | "POST_SALE_INTRODUCTION";

export const CRM_EVENT_LABEL_MAP: Record<EventKey, string> = {
  FIRST_CONTACT: "Primeiro contato da qualificação",
  BROKER_WELCOME: "Cadastro de Corretor / Primeiro Acesso",
  DUTY_PRESENCE_CONFIRMATION: "Confirmação de presença no plantão",
  LEAD_ASSIGNMENT: "Novo Lead Atribuído",
  LEAD_OFFER: "Oferta de Lead para Aceite",
  LEAD_ASSIGNMENT_CONFIRMED: "Confirmação de Aceite pelo Corretor",
  LEAD_ASSIGNMENT_UNAVAILABLE: "Lead Indisponível / Já Resgatado",
  LEAD_ASSIGNMENT_EXPIRED: "Expiração de Fila de Plantão",
  LEAD_FEEDBACK_REMINDER: "Lembrete de feedback do atendimento",
  QUOTE_READY: "Cotação / Proposta Concluída",
  TASK_REMINDER: "Lembrete de Tarefa Comercial",
  CLIENT_NOTICE: "Aviso Geral ao Cliente",
  POST_SALE_INTRODUCTION: "Apresentação da pesquisa de pós-venda",
};

export async function resolveMetaChannelCredentials(tenantId: string) {
  const db = getDatabase();
  const [channel] = await db
    .select({
      id: schema.communicationChannels.id,
      wabaId: schema.communicationChannels.wabaId,
      phoneNumberId: schema.communicationChannels.phoneNumberId,
      displayPhoneNumber: schema.communicationChannels.displayPhoneNumber,
      accessTokenCiphertext: schema.communicationChannels.accessTokenCiphertext,
      status: schema.communicationChannels.status,
      registrationStatus: schema.communicationChannels.registrationStatus,
    })
    .from(schema.communicationChannels)
    .where(
      and(
        eq(schema.communicationChannels.tenantId, tenantId),
        inArray(schema.communicationChannels.provider, [META_CLOUD_PROVIDER, "meta_cloud_api", "meta_cloud"]),
        eq(schema.communicationChannels.status, "active"),
        isNull(schema.communicationChannels.branchId),
      ),
    )
    .orderBy(desc(schema.communicationChannels.isDefault), desc(schema.communicationChannels.updatedAt))
    .limit(1);

  if (!channel || !channel.wabaId || !channel.accessTokenCiphertext) {
    throw new Error("Nenhum canal corporativo ativo do WhatsApp foi configurado para este tenant.");
  }

  const encryptionKey =
    process.env.META_WHATSAPP_TOKEN_ENCRYPTION_KEY?.trim() ||
    process.env.INVITATION_TOKEN_ENCRYPTION_KEY?.trim();
  if (!encryptionKey) {
    throw new Error("Chave de criptografia de tokens do WhatsApp não configurada.");
  }

  const accessToken = decryptChannelSecret(channel.accessTokenCiphertext, encryptionKey);
  return {
    channelId: channel.id,
    wabaId: channel.wabaId,
    phoneNumberId: channel.phoneNumberId,
    displayPhoneNumber: channel.displayPhoneNumber,
    accessToken,
  };
}

function parseComponents(components: MetaGraphTemplateComponent[] = []) {
  let headerType = "NONE";
  let bodyText = "";
  let footerText = "";
  const variables: string[] = [];
  const buttons: any[] = [];

  for (const c of components) {
    if (c.type === "HEADER") {
      headerType = c.format || "TEXT";
      if (c.text) bodyText += c.text + " ";
    } else if (c.type === "BODY") {
      if (c.text) {
        bodyText += c.text;
        const matches = c.text.match(/\{\{(\d+|[a-zA-Z0-9_]+)\}\}/g);
        if (matches) {
          matches.forEach((m) => {
            const v = m.replace(/[\{\}]/g, "");
            if (!variables.includes(v)) variables.push(v);
          });
        }
      }
    } else if (c.type === "FOOTER") {
      footerText = c.text || "";
    } else if (c.type === "BUTTONS" && c.buttons) {
      c.buttons.forEach((b) => buttons.push(b));
    }
  }

  return { headerType, bodyText: bodyText.trim(), footerText, variables, buttons };
}

/** Every active Meta channel of the tenant, one per WABA (default channel first). Token stays encrypted. */
async function listTenantMetaWabas(tenantId: string) {
  return (await listTenantMetaWabaNumbers(tenantId)).map(({ wabaId, ciphertext }) => ({ wabaId, ciphertext }));
}

/** Como `listTenantMetaWabas`, com os números (exibição) de cada WABA, para a tela mostrar "em quais números". */
export async function listTenantMetaWabaNumbers(tenantId: string) {
  const db = getDatabase();
  const channels = await db
    .select({
      wabaId: schema.communicationChannels.wabaId,
      accessTokenCiphertext: schema.communicationChannels.accessTokenCiphertext,
      displayPhoneNumber: schema.communicationChannels.displayPhoneNumber,
      verifiedName: schema.communicationChannels.verifiedName,
    })
    .from(schema.communicationChannels)
    .where(and(
      eq(schema.communicationChannels.tenantId, tenantId),
      inArray(schema.communicationChannels.provider, [META_CLOUD_PROVIDER, "meta_cloud_api", "meta_cloud"]),
      eq(schema.communicationChannels.status, "active"),
    ))
    .orderBy(desc(schema.communicationChannels.isDefault), desc(schema.communicationChannels.updatedAt));
  const byWaba = new Map<string, { wabaId: string; ciphertext: string; numbers: string[] }>();
  for (const channel of channels) {
    if (!channel.wabaId || !channel.accessTokenCiphertext) continue;
    const label = channel.displayPhoneNumber?.trim() || channel.verifiedName?.trim() || null;
    const existing = byWaba.get(channel.wabaId);
    if (existing) {
      if (label && !existing.numbers.includes(label)) existing.numbers.push(label);
      continue;
    }
    byWaba.set(channel.wabaId, { wabaId: channel.wabaId, ciphertext: channel.accessTokenCiphertext, numbers: label ? [label] : [] });
  }
  return [...byWaba.values()];
}

export type WabaTemplateSubmission = {
  wabaId: string;
  numbers: string[];
  created: string[];
  alreadyThere: string[];
  failed: Array<{ name: string; error: string }>;
};

/**
 * Cria modelos em todas as WABAs ativas da empresa (10/12/2026, pós-venda para todos os leads). `pick` diz, por WABA,
 * quais modelos faltam ali. Uma WABA que falha não para as outras; nome repetido na Meta conta como já enviado.
 * Depois sincroniza tudo para o CRM ver a situação de cada número.
 */
export async function createTemplatesOnEveryWaba(
  tenantId: string,
  userId: string,
  pick: (wabaId: string) => Array<{ name: string; language: string; category: MetaTemplateCategory; components: MetaGraphTemplateComponent[]; parameter_format?: "NAMED" | "POSITIONAL" }>,
  isDuplicateError: (message: string) => boolean,
): Promise<WabaTemplateSubmission[]> {
  const encryptionKey =
    process.env.META_WHATSAPP_TOKEN_ENCRYPTION_KEY?.trim() ||
    process.env.INVITATION_TOKEN_ENCRYPTION_KEY?.trim();
  if (!encryptionKey) throw new Error("Chave de criptografia de tokens do WhatsApp não configurada.");
  const wabas = await listTenantMetaWabaNumbers(tenantId);
  if (!wabas.length) throw new Error("Nenhum número oficial do WhatsApp ativo nesta empresa.");
  const results: WabaTemplateSubmission[] = [];
  for (const waba of wabas) {
    const result: WabaTemplateSubmission = { wabaId: waba.wabaId, numbers: waba.numbers, created: [], alreadyThere: [], failed: [] };
    results.push(result);
    const wanted = pick(waba.wabaId);
    if (!wanted.length) continue;
    let accessToken: string;
    try {
      accessToken = decryptChannelSecret(waba.ciphertext, encryptionKey);
    } catch {
      for (const input of wanted) result.failed.push({ name: input.name, error: "O token deste número não abriu. Reconecte o número em Integrações." });
      continue;
    }
    for (const input of wanted) {
      try {
        await createWabaMessageTemplate(waba.wabaId, accessToken, input);
        result.created.push(input.name);
      } catch (error) {
        const message = error instanceof Error ? error.message : "A Meta recusou o modelo.";
        if (isDuplicateError(message)) result.alreadyThere.push(input.name);
        else result.failed.push({ name: input.name, error: message.slice(0, 200) });
      }
    }
  }
  await syncTenantTemplates(tenantId).catch((error) => console.error("[meta-templates] sync_after_create_failed", { tenantId, error: error instanceof Error ? error.message.slice(0, 160) : "unknown" }));
  const created = results.flatMap((result) => result.created.map((name) => `${result.wabaId}:${name}`));
  if (created.length) {
    await getDatabase().insert(schema.auditLogs).values({
      id: randomUUID(), userId, entidade: "meta_whatsapp_template", entidadeId: created.slice(0, 20).join(",").slice(0, 250),
      acao: "criou_template_meta", createdAt: new Date(),
    });
  }
  return results;
}

/**
 * Runs one sync per WABA. A WABA whose token does not decrypt or whose sync fails is logged (never the
 * token) and skipped; the others still sync. Only when every WABA fails, or there is none, it throws.
 */
export async function syncEachWaba<R extends { syncedCount: number; syncedAt: Date }>(
  wabas: readonly { wabaId: string; ciphertext: string }[],
  decrypt: (ciphertext: string) => string,
  syncOne: (credentials: { wabaId: string; accessToken: string }) => Promise<R>,
  onFailure: (wabaId: string, error: unknown) => void,
) {
  if (!wabas.length) throw new Error("Nenhum canal corporativo ativo do WhatsApp foi configurado para este tenant.");
  let syncedCount = 0;
  let syncedAt = new Date();
  let failures = 0;
  for (const waba of wabas) {
    try {
      const result = await syncOne({ wabaId: waba.wabaId, accessToken: decrypt(waba.ciphertext) });
      syncedCount += result.syncedCount;
      syncedAt = result.syncedAt;
    } catch (error) {
      failures += 1;
      onFailure(waba.wabaId, error);
    }
  }
  if (failures === wabas.length) throw new Error("Não foi possível sincronizar os templates da Meta.");
  return { syncedCount, syncedAt };
}

/**
 * Syncs the templates of every WABA the tenant uses (06/11: before, only the default channel's
 * WABA was read, so templates of the other official numbers never reached the CRM).
 */
export async function syncTenantTemplates(tenantId: string) {
  const encryptionKey =
    process.env.META_WHATSAPP_TOKEN_ENCRYPTION_KEY?.trim() ||
    process.env.INVITATION_TOKEN_ENCRYPTION_KEY?.trim();
  if (!encryptionKey) throw new Error("Chave de criptografia de tokens do WhatsApp não configurada.");
  return syncEachWaba(
    await listTenantMetaWabas(tenantId),
    (ciphertext) => decryptChannelSecret(ciphertext, encryptionKey),
    (credentials) => syncWabaTemplates(tenantId, credentials),
    (wabaId, error) => console.error("[meta-templates] waba_sync_failed", { tenantId, wabaId, error: error instanceof Error ? error.message.slice(0, 160) : "unknown" }),
  );
}

async function syncWabaTemplates(tenantId: string, credentials: { wabaId: string; accessToken: string }) {
  const db = getDatabase();
  const { data: remoteTemplates } = await fetchWabaMessageTemplates(
    credentials.wabaId,
    credentials.accessToken,
  );

  const now = new Date();
  const remoteMetaIds = new Set<string>();

  for (const t of remoteTemplates) {
    remoteMetaIds.add(t.name);
    const parsed = parseComponents(t.components);

    const [existing] = await db
      .select({ id: schema.metaWhatsAppTemplates.id })
      .from(schema.metaWhatsAppTemplates)
      .where(
        and(
          eq(schema.metaWhatsAppTemplates.tenantId, tenantId),
          eq(schema.metaWhatsAppTemplates.wabaId, credentials.wabaId),
          eq(schema.metaWhatsAppTemplates.name, t.name),
          eq(schema.metaWhatsAppTemplates.language, t.language),
        ),
      )
      .limit(1);

    const values = {
      tenantId,
      wabaId: credentials.wabaId,
      metaTemplateId: t.id,
      name: t.name,
      language: t.language,
      category: t.category as MetaTemplateCategory,
      status: t.status,
      qualityRating: t.quality_score?.score ?? "UNKNOWN",
      componentsJson: (t.components as any) ?? [],
      headerType: parsed.headerType,
      bodyText: parsed.bodyText,
      footerText: parsed.footerText,
      variablesJson: parsed.variables,
      buttonsJson: parsed.buttons,
      origin: existing ? undefined : "META",
      rejectedReason: t.rejected_reason ?? null,
      lastSyncedAt: now,
      updatedAt: now,
      deletedAt: null,
    };

    if (existing) {
      await db
        .update(schema.metaWhatsAppTemplates)
        .set(values)
        .where(eq(schema.metaWhatsAppTemplates.id, existing.id));
    } else {
      await db.insert(schema.metaWhatsAppTemplates).values({
        id: randomUUID(),
        ...values,
        createdAt: now,
      });
    }
  }

  // Mark local templates not returned by Meta as soft deleted
  if (remoteMetaIds.size > 0) {
    const names = Array.from(remoteMetaIds);
    await db
      .update(schema.metaWhatsAppTemplates)
      .set({ deletedAt: now, status: "DELETED", updatedAt: now })
      .where(
        and(
          eq(schema.metaWhatsAppTemplates.tenantId, tenantId),
          eq(schema.metaWhatsAppTemplates.wabaId, credentials.wabaId),
          isNull(schema.metaWhatsAppTemplates.deletedAt),
          notInArray(schema.metaWhatsAppTemplates.name, names)
        ),
      );
  }

  return { syncedCount: remoteTemplates.length, syncedAt: now };
}

export async function listTenantTemplates(
  tenantId: string,
  filters?: { status?: string; category?: string; search?: string },
) {
  const db = getDatabase();
  const credentials = await resolveMetaChannelCredentials(tenantId);
  const conditions = [
    eq(schema.metaWhatsAppTemplates.tenantId, tenantId),
    eq(schema.metaWhatsAppTemplates.wabaId, credentials.wabaId),
    isNull(schema.metaWhatsAppTemplates.deletedAt),
  ];

  if (filters?.status && filters.status !== "ALL") {
    conditions.push(eq(schema.metaWhatsAppTemplates.status, filters.status));
  }
  if (filters?.category && filters.category !== "ALL") {
    conditions.push(eq(schema.metaWhatsAppTemplates.category, filters.category));
  }

  const templates = await db
    .select()
    .from(schema.metaWhatsAppTemplates)
    .where(and(...conditions))
    .orderBy(sql`${schema.metaWhatsAppTemplates.name} ASC`);

  if (filters?.search) {
    const q = filters.search.toLowerCase();
    return templates.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        (t.bodyText && t.bodyText.toLowerCase().includes(q)),
    );
  }

  return templates;
}

/** Example values Meta approved for the body ({{1}}..{{n}} or named), or placeholders when missing. */
export function templateExampleValues(componentsJson: unknown, variablesJson: unknown): string[] {
  const components = Array.isArray(componentsJson) ? componentsJson as Array<Record<string, any>> : [];
  const body = components.find((component) => String(component.type).toUpperCase() === "BODY");
  const named = body?.example?.body_text_named_params as Array<{ example?: string }> | undefined;
  if (named?.length) return named.map((param, index) => param.example?.trim() || `Exemplo ${index + 1}`);
  const positional = body?.example?.body_text?.[0] as string[] | undefined;
  const count = Array.isArray(variablesJson) ? variablesJson.length : positional?.length ?? 0;
  return Array.from({ length: count }, (_, index) => positional?.[index]?.trim() || `Exemplo ${index + 1}`);
}

export async function sendTenantTemplateTestMessage(
  tenantId: string,
  userId: string,
  templateId: string,
  destinationPhone: string,
  variables?: string[],
) {
  const db = getDatabase();
  const [template] = await db
    .select()
    .from(schema.metaWhatsAppTemplates)
    .where(
      and(
        eq(schema.metaWhatsAppTemplates.id, templateId),
        eq(schema.metaWhatsAppTemplates.tenantId, tenantId),
      ),
    )
    .limit(1);

  if (!template) throw new Error("Template não encontrado.");
  if (template.status !== "APPROVED") {
    throw new Error("Apenas templates em status 'APPROVED' podem ser enviados para teste.");
  }

  const credentials = await resolveMetaChannelCredentials(tenantId);
  if (!credentials.phoneNumberId) throw new Error("Número de telefone não configurado na conexão.");

  const components: any[] = [];
  // The test button sends no values: fill the body variables with the example approved by Meta,
  // otherwise Meta refuses with #132000 (number of parameters does not match).
  if (!variables?.length) variables = templateExampleValues(template.componentsJson, template.variablesJson);
  if (variables && variables.length > 0) {
    const rawComponents = (template.componentsJson as any[]) || [];
    const bodyComp = rawComponents.find((c: any) => c.type === "BODY" || c.type === "body");
    const namedParams = bodyComp?.example?.body_text_named_params as Array<{ param_name: string }> | undefined;

    if (namedParams && namedParams.length > 0) {
      components.push({
        type: "body",
        parameters: variables.map((v, i) => ({
          type: "text",
          parameter_name: namedParams[i]?.param_name || String(i + 1),
          text: v,
        })),
      });
    } else {
      components.push({
        type: "body",
        parameters: variables.map((v) => ({ type: "text", text: v })),
      });
    }
  }

  const response = await sendMetaCloudTemplateTest(
    credentials.phoneNumberId,
    credentials.accessToken,
    destinationPhone,
    template.name,
    template.language,
    components,
  );

  const wamid = response.messages?.[0]?.id;

  await db.insert(schema.auditLogs).values({
    id: randomUUID(),
    userId,
    entidade: "meta_whatsapp_template",
    entidadeId: templateId,
    acao: "enviou_teste_template_meta",
  });

  return { success: true, wamid };
}

export async function createTenantTemplate(
  tenantId: string,
  userId: string,
  input: {
    name: string;
    language: string;
    category: MetaTemplateCategory;
    components: MetaGraphTemplateComponent[];
    parameter_format?: "NAMED" | "POSITIONAL";
  },
) {
  const credentials = await resolveMetaChannelCredentials(tenantId);
  const response = await createWabaMessageTemplate(credentials.wabaId, credentials.accessToken, input);
  await syncTenantTemplates(tenantId);
  await getDatabase().insert(schema.auditLogs).values({
    id: randomUUID(), userId, entidade: "meta_whatsapp_template", entidadeId: response.id ?? input.name,
    acao: "criou_template_meta", createdAt: new Date(),
  });
  return { success: true as const, id: response.id ?? null, status: response.status ?? "PENDING" };
}

export async function deleteTenantTemplate(tenantId: string, userId: string, templateId: string) {
  const db = getDatabase();
  const credentials = await resolveMetaChannelCredentials(tenantId);
  const [template] = await db.select({
    id: schema.metaWhatsAppTemplates.id,
    wabaId: schema.metaWhatsAppTemplates.wabaId,
    name: schema.metaWhatsAppTemplates.name,
    metaTemplateId: schema.metaWhatsAppTemplates.metaTemplateId,
  }).from(schema.metaWhatsAppTemplates).where(and(
    eq(schema.metaWhatsAppTemplates.id, templateId),
    eq(schema.metaWhatsAppTemplates.tenantId, tenantId),
    eq(schema.metaWhatsAppTemplates.wabaId, credentials.wabaId),
    isNull(schema.metaWhatsAppTemplates.deletedAt),
  )).limit(1);
  if (!template) throw new Error("Template não encontrado na WABA ativa.");

  try {
    const [policy] = await db.select({ id: schema.communicationEventMessagePolicies.id })
      .from(schema.communicationEventMessagePolicies)
      .where(and(
        eq(schema.communicationEventMessagePolicies.tenantId, tenantId),
        eq(schema.communicationEventMessagePolicies.metaTemplateId, template.id),
        eq(schema.communicationEventMessagePolicies.active, true),
      )).limit(1);
    if (policy) throw new Error("Remova este template das situações ativas antes de excluí-lo.");
  } catch (error) {
    if (!(typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === "42P01")) throw error;
  }

  await deleteWabaMessageTemplate(credentials.wabaId, credentials.accessToken, template);
  const now = new Date();
  await db.update(schema.metaWhatsAppTemplates).set({ deletedAt: now, status: "DELETED", updatedAt: now })
    .where(and(eq(schema.metaWhatsAppTemplates.id, template.id), eq(schema.metaWhatsAppTemplates.tenantId, tenantId)));
  await db.insert(schema.auditLogs).values({
    id: randomUUID(), userId, entidade: "meta_whatsapp_template", entidadeId: template.id,
    acao: "excluiu_template_meta", createdAt: now,
  });
  return { success: true as const };
}

/** Dynamic Event-to-Template Resolver with Built-in Legacy Fallbacks */
export class WhatsAppTemplateResolver {
  static async resolveTemplateForEvent(
    tenantId: string,
    purpose: MetaWhatsAppTemplatePurpose | string,
    /** The sending number's WABA: templates approved on another account cannot be sent from it. */
    wabaId: string | null = null,
  ): Promise<{ name: string; language: string; isCustom: boolean } | null> {
    // Map purpose string to eventKey
    let eventKey: EventKey | null = null;
    if (purpose === "leadQualification" || purpose === "lead_qualification") eventKey = "FIRST_CONTACT";
    else if (purpose === "brokerInvitation") eventKey = "BROKER_WELCOME";
    else if (purpose === "brokerLeadNotification") eventKey = "LEAD_ASSIGNMENT";
    else if (purpose === "newLeadAssignment") eventKey = "LEAD_OFFER";
    else if (purpose === "leadAssignmentConfirmed") eventKey = "LEAD_ASSIGNMENT_CONFIRMED";
    else if (purpose === "leadAssignmentUnavailable") eventKey = "LEAD_ASSIGNMENT_UNAVAILABLE";
    else if (purpose === "leadAssignmentExpired") eventKey = "LEAD_ASSIGNMENT_EXPIRED";
    else if (purpose === "leadFeedbackReminder") eventKey = "LEAD_FEEDBACK_REMINDER";
    else if (purpose === "taskReminder") eventKey = "TASK_REMINDER";
    else if (purpose === "clientNotice") eventKey = "CLIENT_NOTICE";
    else if (purpose === "postSaleSurvey") eventKey = "POST_SALE_INTRODUCTION";

    try {
      const db = getDatabase();
      if (eventKey) {
        const [usage] = await db
          .select({
            templateName: schema.metaWhatsAppTemplates.name,
            language: schema.metaWhatsAppTemplates.language,
            status: schema.metaWhatsAppTemplates.status,
          })
          .from(schema.metaWhatsAppTemplateUsages)
          .innerJoin(
            schema.metaWhatsAppTemplates,
            eq(schema.metaWhatsAppTemplateUsages.templateId, schema.metaWhatsAppTemplates.id),
          )
          .where(
            and(
              eq(schema.metaWhatsAppTemplateUsages.tenantId, tenantId),
              eq(schema.metaWhatsAppTemplateUsages.eventKey, eventKey),
              eq(schema.metaWhatsAppTemplateUsages.active, true),
              eq(schema.metaWhatsAppTemplates.status, "APPROVED"),
              isNull(schema.metaWhatsAppTemplates.deletedAt),
              wabaId ? eq(schema.metaWhatsAppTemplates.wabaId, wabaId) : undefined,
            ),
          )
          .limit(1);

        if (usage
          && !(isBrokerLeadTemplatePurpose(purpose) && !isCanonicalBrokerLeadTemplateName(usage.templateName))
          && !(isBrokerWelcomeEventKey(eventKey) && !isCanonicalBrokerInvitationTemplateName(usage.templateName))) {
          return { name: usage.templateName, language: usage.language, isCustom: true };
        }
      }

      const fallback = META_WHATSAPP_TEMPLATE_PURPOSES[purpose as MetaWhatsAppTemplatePurpose];
      if (fallback) {
        const [synced] = await db
          .select({ name: schema.metaWhatsAppTemplates.name, language: schema.metaWhatsAppTemplates.language })
          .from(schema.metaWhatsAppTemplates)
          .where(
            and(
              eq(schema.metaWhatsAppTemplates.tenantId, tenantId),
              eq(schema.metaWhatsAppTemplates.name, fallback.name),
              ...(purpose === "dutyPresenceConfirmation" ? [eq(schema.metaWhatsAppTemplates.status, "APPROVED")] : []),
              isNull(schema.metaWhatsAppTemplates.deletedAt),
              wabaId ? eq(schema.metaWhatsAppTemplates.wabaId, wabaId) : undefined,
            ),
          )
          .limit(1);

        if (synced) {
          return { name: synced.name, language: synced.language, isCustom: false };
        }
      }
    } catch {
      // Ignora erro se tabelas meta_whatsapp_templates ou meta_whatsapp_template_usages nao existirem no DB
    }

    // This lifecycle reminder is not eligible for a legacy/static fallback:
    // the tenant must have the approved Meta resource synchronized locally.
    if (purpose === "dutyPresenceConfirmation") return null;

    // Built-in legacy fallback guarantee with dynamic language detection from synced WABA templates
    const fallback = META_WHATSAPP_TEMPLATE_PURPOSES[purpose as MetaWhatsAppTemplatePurpose];
    if (fallback) {
      return { name: fallback.name, language: fallback.language, isCustom: false };
    }

    return { name: String(purpose), language: "pt_BR", isCustom: false };
  }
}
