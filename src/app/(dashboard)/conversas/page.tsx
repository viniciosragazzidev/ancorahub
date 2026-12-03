import { redirect } from "next/navigation";
import { TEAM_LIST_SOURCE } from "@/features/supervisor-workspace/lead-import/team-list-sql";
import { isBrokerAcquisitionConversation } from "./conversation-filters";
import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, exists, gte, inArray, isNotNull, isNull, like, lte, notInArray, or, sql } from "drizzle-orm";

import "@/components/arc/venancor-scope.css";

import { ConversationsFrame } from "./conversations-frame";
import type { ConversationItem, ConversationMessage } from "./conversations-workspace";
import type { OfficialBrokerConversation, OfficialBrokerMessage } from "./official-broker-conversations";
import { getLeadTagsByLead, listLeadTags } from "@/features/lead-tags/service";
import { canManageLeadTags } from "@/features/lead-tags/rules";
import { isMetaCloudWhatsAppEnabled, samePhone } from "@/features/communication-channels/service";
import { formatMetaSourceChannelUnavailableMessage } from "@/features/communication-channels/meta-channel-routing-domain";
import { isMediaKindSupported } from "@/features/conversations/media-kinds";
import { buildConversationLeadScope } from "@/features/conversations/lead-scope";
import { canSeeUnlinkedConversations } from "@/features/manager-scope/unit-scope";
import { shouldCreateSyntheticCustomerConversation } from "@/features/communication-channels/conversation-classification";
import { resolveTemplateTextBody } from "@/features/communication-channels/outbound-service";
import { renderTemplatePreview } from "@/features/communication-channels/template-preview";
import { describeOwnerTransition } from "@/features/conversations/owner-transitions";
import { CONVERSATION_NOTE_ACTIONS, describeConversationNote } from "@/features/conversations/guard-notes";
import { handleLeadOfferWebhookResponse } from "@/features/lead-distribution/offers";
import { META_CLOUD_PROVIDER } from "@/features/communication-channels/types";
import { companyPhoneList, isOfficialBrokerChannelInbound, officialBrokerPhoneSuffix } from "@/features/conversations/official-broker-channel";
import { notStatusBroadcastSql } from "@/features/conversations/status-broadcast";
import { samePhoneSubscriber } from "@/features/waha-cadence/phone-matching";
import { getDirectorFacingMetaDeliveryFailure } from "@/features/communication-channels/meta-delivery-failure";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { getDatabase, schema } from "@/shared/db";
import { getExperienceMode } from "@/features/broker-workspace/experience-mode";
import { getSystemSetting } from "@/features/system-settings/queries";
import { hasPermission } from "@/shared/auth/permissions";
import { brokerWhatsAppMessageSourceCondition, isRecentWhatsAppReplyFilter } from "@/features/dashboard/whatsapp-activity-query";
import { loadedLeadMessageScope } from "@/features/conversations/loaded-lead-message-scope";
import { OPEN_THREAD_MESSAGE_LIMIT, pickMessageIdsToLoad, summarizeIndexRows, type MessageIndexRow } from "@/features/conversations/message-window";
import { buildConversationMessageIndexQuery, mapConversationMessageIndexResult } from "@/features/conversations/message-index-query";
import { pickConversationSnapshotCursor } from "@/features/conversations/incremental-sync";
import { resolveConversationTab } from "@/features/conversations/conversation-tab";
import { inContextUnit } from "@/shared/auth/unit-scope";

// Não gerar estaticamente — a página depende de sessão e executa queries pesadas de AI
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const RECENT_CONVERSATION_LOOKBACK_MS = 30 * 24 * 60 * 60 * 1000;

export default async function ConversationsPage({
  searchParams,
}: {
  searchParams: Promise<{ leadId?: string; lead?: string; tab?: string; brokerId?: string; respondeu?: string }>;
}) {
  const { leadId: leadIdParam, lead: leadAlias, tab, brokerId: brokerIdParam, respondeu: respondeuParam } = await searchParams;
  // WhatsApp offer/assignment messages link here with `?lead=`.
  const leadId = leadIdParam ?? leadAlias;
  const brokerId = typeof brokerIdParam === "string" && brokerIdParam.length <= 128 && brokerIdParam.trim() ? brokerIdParam : null;
  const invalidBrokerId = brokerIdParam !== undefined && !brokerId;
  const repliedLast7Days = isRecentWhatsAppReplyFilter(respondeuParam);
  const invalidReplyFilter = respondeuParam !== undefined && !repliedLast7Days;
  const context = await getRequiredTenantContext();
  if (!hasPermission(context.role, "acessar_conversas")) {
    redirect("/minha-fila");
  }

  // "Aceitar Lead" in the text-fallback offer message is this very link: opening
  // it as the offered broker is the acceptance (no-op if there is no active offer).
  if (leadAlias && context.role === "broker") {
    await handleLeadOfferWebhookResponse({
      tenantId: context.tenantId,
      brokerId: context.userId,
      leadId: leadAlias,
      buttonText: "aceitar",
    }).catch((error) => console.error("[conversas] accept via link failed", error));
  }

  // A experiência Lite conectada é exclusiva do corretor. Enquanto o controle
  // global estiver desligado, o corretor não pode cair na central geral, pois ela
  // não é a superfície de atendimento dele.
  if (context.role === "broker" && (await getExperienceMode(context)) === "LIGHT") {
    if ((await getSystemSetting("feature_waha_connections_enabled")) === "false") {
      redirect("/minha-fila");
    }
    const params = new URLSearchParams();
    if (leadId) params.set("leadId", leadId);
    redirect(params.size ? `/conversas/broker?${params}` : "/conversas/broker");
  }

  const db = getDatabase();
  const now = new Date();
  let initialSyncCursor = { sentAt: now.toISOString(), id: "" };
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

  const isDirector = context.role === "director";
  const canSeeBrokerTab = isDirector || (context.role === "manager" && Boolean(context.branchId));
  // Numbers connected in coexistence (the WhatsApp Business app and the CRM
  // on the same number): their conversations get a tab of their own.
  const coexChannels = canSeeBrokerTab
    ? await db.select({ id: schema.communicationChannels.id, displayPhoneNumber: schema.communicationChannels.displayPhoneNumber })
      .from(schema.communicationChannels)
      .where(and(eq(schema.communicationChannels.tenantId, context.tenantId), eq(schema.communicationChannels.onboardingMode, "coexistence")))
    : [];
  const currentTab = resolveConversationTab(tab, canSeeBrokerTab, coexChannels.length > 0);
  const officialBrokerTab = currentTab === "corretores";
  const distributedLeadsTab = currentTab === "distribuidos";
  const coexTab = currentTab === "coex";
  const leadTags = officialBrokerTab ? [] : await listLeadTags(context.tenantId);
  const coexLabel = coexChannels.length
    ? `WhatsApp coex · ${coexChannels.map((channel) => String(channel.displayPhoneNumber ?? "").replace(/\D/g, "").slice(-4)).filter(Boolean).join(", ")}`
    : null;
  const scope = buildConversationLeadScope(context);

  let finalConversations: ConversationItem[] = [];
  let branches: { id: string; name: string }[] = [];

  if (!officialBrokerTab) {
    // The leads that talked most recently come first in the list: ordered by stage alone, a
    // lead that answered today but changed stage weeks ago was left out of it (22/10).
    const recentConversationLeadIds = (await db
      .select({ leadId: schema.whatsappMessages.leadId })
      .from(schema.whatsappMessages)
      .where(and(
        eq(schema.whatsappMessages.tenantId, context.tenantId),
        isNotNull(schema.whatsappMessages.leadId),
        gte(schema.whatsappMessages.sentAt, new Date(now.getTime() - RECENT_CONVERSATION_LOOKBACK_MS)),
      ))
      .groupBy(schema.whatsappMessages.leadId)
      .orderBy(desc(sql`max(${schema.whatsappMessages.sentAt})`))
      .limit(isDirector ? 600 : 200))
      .map((row) => row.leadId!)
      .filter(Boolean);
    const [leads, branchRows, brokerPhoneRows] = await Promise.all([
      db
        .select({
          id: schema.leads.id,
          nome: schema.leads.nome,
          telefone: schema.leads.telefone,
          email: schema.leads.email,
          status: schema.leads.status,
          qualificationStatus: schema.leads.qualificationStatus,
          origem: schema.leads.origem,
          branchId: schema.leads.branchId,
          queueName: schema.leadQueues.name,
          sourceChannel: schema.leads.sourceChannel,
          corretorId: schema.leads.corretorId,
          corretorNome: schema.user.name,
          branchName: schema.branches.name,
          consentimentoLgpd: schema.leads.consentimentoLgpd,
          createdAt: schema.leads.createdAt,
          assignedAt: schema.leads.assignedAt,
          stageEnteredAt: schema.leads.stageEnteredAt,
          planName: schema.carrierPlans.name,
          carrierName: schema.carriers.name,
          qualificationDetails: schema.leads.qualificationDetails,
        })
        .from(schema.leads)
        .leftJoin(schema.user, eq(schema.leads.corretorId, schema.user.id))
        .leftJoin(schema.branches, eq(schema.leads.branchId, schema.branches.id))
        .leftJoin(
          schema.leadQueues,
          and(
            eq(schema.leads.queueId, schema.leadQueues.id),
            eq(schema.leadQueues.tenantId, context.tenantId),
          ),
        )
        .leftJoin(schema.carrierPlans, eq(schema.leads.planId, schema.carrierPlans.id))
        .leftJoin(schema.carriers, eq(schema.carrierPlans.carrierId, schema.carriers.id))
        .where(
          and(
            eq(schema.leads.tenantId, context.tenantId),
            isNull(schema.leads.deletedAt),
            isNull(schema.leads.archivedAt),
            ...(scope ? [scope] : []),
            ...(distributedLeadsTab ? [isNotNull(schema.leads.corretorId)] : []),
            ...(invalidBrokerId || invalidReplyFilter ? [sql`false`] : brokerId ? [eq(schema.leads.corretorId, brokerId)] : []),
            ...(repliedLast7Days ? [exists(db.select({ value: sql`1` }).from(schema.whatsappMessages).where(and(
              eq(schema.whatsappMessages.tenantId, context.tenantId),
              eq(schema.whatsappMessages.leadId, schema.leads.id),
              inArray(schema.whatsappMessages.direction, ["incoming", "inbound"]),
              gte(schema.whatsappMessages.sentAt, sevenDaysAgo),
              lte(schema.whatsappMessages.sentAt, now),
              notStatusBroadcastSql(schema.whatsappMessages.messageId),
              sql`not (${schema.whatsappMessages.mediaKind} is null and lower(trim(coalesce(${schema.whatsappMessages.body}, ''))) in ('', '[text]'))`,
              brokerWhatsAppMessageSourceCondition({
                tenantId: context.tenantId,
                brokerUserId: schema.leads.corretorId,
                message: schema.whatsappMessages,
              }),
            )))] : []),
          ),
        )
        .orderBy(
          // The lead opened by link (?leadId=, "Abrir conversa") comes first, so it fits inside the list
          // limit (250, or 800 for directors) even when it has no recent message (06/11). Scope and
          // filters still apply.
          ...(leadId ? [sql`case when ${schema.leads.id} = ${leadId} then 0 else 1 end`] : []),
          ...(recentConversationLeadIds.length ? [sql`case when ${inArray(schema.leads.id, recentConversationLeadIds)} then 0 else 1 end`] : []),
          // Leads in Fechamento (Documentação/Em análise) always load, even without recent messages, so the
          // "Fechamento" filter shows all of them (09/11).
          // Only broker leads: leads in a director's name are registrations by the direction (Vigia, 09/11).
          sql`case when ${schema.leads.status} in ('documentation_pending', 'under_analysis') and not exists (
            select 1 from ${schema.tenantMemberships} closing_owner
            where closing_owner.tenant_id = ${schema.leads.tenantId} and closing_owner.user_id = ${schema.leads.corretorId} and closing_owner.role = 'director'
          ) then 0 else 1 end`,
          desc(schema.leads.stageEnteredAt),
        )
        .limit(isDirector ? 800 : 250),
      isDirector
        ? db
            .select({ id: schema.branches.id, name: schema.branches.name })
            .from(schema.branches)
            .where(
              and(
                eq(schema.branches.tenantId, context.tenantId),
                eq(schema.branches.status, "active"),
              ),
            )
            .orderBy(asc(schema.branches.name))
        : Promise.resolve([] as { id: string; name: string }[]),
      db
        .select({ phone: schema.brokerProfiles.phone })
        .from(schema.brokerProfiles)
        .where(eq(schema.brokerProfiles.tenantId, context.tenantId)),
    ]);

    branches = branchRows;
    // Leads in a director's name are registrations by the direction, not a broker's closing (09/11).
    const directorIds = new Set((await db.select({ userId: schema.tenantMemberships.userId }).from(schema.tenantMemberships)
      .where(and(eq(schema.tenantMemberships.tenantId, context.tenantId), eq(schema.tenantMemberships.role, "director")))).map((row) => row.userId));
    const leadIds = leads.map((lead) => lead.id);
    // Gestor de unidade (28/11): só mensagens dos leads da unidade; nada do índice da empresa toda.
    const unlinkedAllowed = canSeeUnlinkedConversations(context);
    const scopeMessagesToLoadedLeads = Boolean(brokerId || repliedLast7Days || distributedLeadsTab) || !unlinkedAllowed;
    // With more than one official number, every message says which number
    // received or sent it (the reply goes out on the number the customer wrote to).
    const officialChannels = await db
      .select({
        id: schema.communicationChannels.id,
        displayPhoneNumber: schema.communicationChannels.displayPhoneNumber,
        status: schema.communicationChannels.status,
        registrationStatus: schema.communicationChannels.registrationStatus,
        phoneNumberId: schema.communicationChannels.phoneNumberId,
        hasCredentials: sql<boolean>`${schema.communicationChannels.accessTokenCiphertext} is not null`.as("has_credentials"),
      })
      .from(schema.communicationChannels)
      .where(and(eq(schema.communicationChannels.tenantId, context.tenantId), inArray(schema.communicationChannels.provider, [META_CLOUD_PROVIDER, "meta_cloud_api"])));
    const channelLabelOf = describeMessageChannel(officialChannels);
    const channelById = new Map(officialChannels.map((channel) => [channel.id, channel]));
    const sourceChannelFailure = (channelId: string | null | undefined) => {
      if (!channelId) return null;
      const channel = channelById.get(channelId);
      if (channel && channel.status === "active" && channel.registrationStatus === "registered" && channel.phoneNumberId && channel.hasCredentials) return null;
      return {
        code: "META_SOURCE_CHANNEL_UNAVAILABLE",
        title: "Número de WhatsApp desconectado",
        message: formatMetaSourceChannelUnavailableMessage(channel),
      };
    };

    // Egress (26/10): a lista lê só este índice leve das mesmas mensagens; texto e mídia vêm depois,
    // por id, só para as últimas de cada conversa e o histórico da conversa aberta (message-window.ts).
    const fullMessageColumns = {
      id: schema.whatsappMessages.id,
      leadId: schema.whatsappMessages.leadId,
      clientId: schema.whatsappMessages.clientId,
      phone: schema.whatsappMessages.phone,
      body: schema.whatsappMessages.body,
      direction: schema.whatsappMessages.direction,
      senderRole: schema.whatsappMessages.senderRole,
      providerStatus: schema.whatsappMessages.providerStatus,
      messageId: schema.whatsappMessages.messageId,
      communicationChannelId: schema.whatsappMessages.communicationChannelId,
      provider: schema.whatsappMessages.provider,
      sentAt: schema.whatsappMessages.sentAt,
      mediaKind: schema.whatsappMessages.mediaKind,
      mediaMimeType: schema.whatsappMessages.mediaMimeType,
      mediaFilename: schema.whatsappMessages.mediaFilename,
      mediaSizeBytes: schema.whatsappMessages.mediaSizeBytes,
      mediaStorageKey: schema.whatsappMessages.mediaStorageKey,
    };
    const loadMessagesById = async (ids: string[]) => {
      const chunks: string[][] = [];
      for (let start = 0; start < ids.length; start += 1000) chunks.push(ids.slice(start, start + 1000));
      const rows = (await Promise.all(chunks.map((chunk) => db
        .select(fullMessageColumns)
        .from(schema.whatsappMessages)
        .where(and(eq(schema.whatsappMessages.tenantId, context.tenantId), inArray(schema.whatsappMessages.id, chunk)))))).flat();
      return rows.sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime());
    };
    const loadMessageIndex = (scope: ReturnType<typeof loadedLeadMessageScope> | undefined, limit: number) => db
            .select({
              id: schema.whatsappMessages.id,
              leadId: schema.whatsappMessages.leadId,
              clientId: schema.whatsappMessages.clientId,
              phone: schema.whatsappMessages.phone,
              direction: schema.whatsappMessages.direction,
              sentAt: schema.whatsappMessages.sentAt,
              communicationChannelId: schema.whatsappMessages.communicationChannelId,
            })
            .from(schema.whatsappMessages)
            .where(and(
              eq(schema.whatsappMessages.tenantId, context.tenantId),
              ...(scope ? [scope] : []),
              // WhatsApp Status/stories (status@broadcast) are nobody writing to the company.
              notStatusBroadcastSql(schema.whatsappMessages.messageId),
              // Contentless "[text]" rows are WhatsApp protocol events (deleted message, reaction,
              // call log): no "Mensagem sem texto" bubble and no "[text]" preview in the list.
              sql`not (${schema.whatsappMessages.mediaKind} is null and lower(trim(coalesce(${schema.whatsappMessages.body}, ''))) in ('', '[text]'))`,
              // The WhatsApp Business app history imported when a number was
              // connected in coexistence (sent before the connection) belongs
              // to the team's old chats: it only shows for a lead or a client,
              // never as a new conversation nor crowding out real messages.
              sql`not (${schema.whatsappMessages.leadId} is null and ${schema.whatsappMessages.clientId} is null and exists (
                select 1 from communication_channels history_channel
                where history_channel.id = ${schema.whatsappMessages.communicationChannelId}
                  and history_channel.onboarding_mode = 'coexistence'
                  and history_channel.activated_at is not null
                  and ${schema.whatsappMessages.sentAt} < history_channel.activated_at
              ))`,
            ))
            .orderBy(desc(schema.whatsappMessages.sentAt))
            .limit(limit);

    const loadedLeadsScope = loadedLeadMessageScope({
      message: schema.whatsappMessages,
      leads: leads.map((lead) => ({ id: lead.id, phone: lead.telefone })),
      brokerViewerId: context.role === "broker" ? context.userId : null,
    });
    const [listIndexResult, documentRows, aiConversationRows] = leadIds.length
      ? await Promise.all([
          db.execute(buildConversationMessageIndexQuery({
            tenantId: context.tenantId,
            loadedLeadScope: loadedLeadsScope,
            includeGlobalRecent: !scopeMessagesToLoadedLeads,
            loadedMessageLimit: scopeMessagesToLoadedLeads ? 2_000 : 4_000,
            coexChannelIds: coexChannels.map((channel) => channel.id),
          }))
            .then(mapConversationMessageIndexResult),
          db
            .select({
              id: schema.leadDocuments.id,
              leadId: schema.leadDocuments.leadId,
              filename: schema.leadDocuments.filename,
              fileUrl: schema.leadDocuments.fileUrl,
              status: schema.leadDocuments.status,
              requirementName: schema.documentRequirements.name,
              createdAt: schema.leadDocuments.createdAt,
            })
            .from(schema.leadDocuments)
            .leftJoin(
              schema.documentRequirements,
              eq(schema.leadDocuments.requirementId, schema.documentRequirements.id),
            )
            .where(
              and(
                eq(schema.leadDocuments.tenantId, context.tenantId),
                inArray(schema.leadDocuments.leadId, leadIds),
              ),
            )
            .orderBy(desc(schema.leadDocuments.createdAt)),
          db
            .select({
              id: schema.aiConversations.id,
              leadId: schema.aiConversations.leadId,
              status: schema.aiConversations.status,
              aiModel: schema.aiConversations.aiModel,
              transferReason: schema.aiConversations.transferReason,
              qualificationSummary: schema.aiConversations.qualificationSummary,
              assignedUserId: schema.aiConversations.assignedUserId,
            })
            .from(schema.aiConversations)
            .where(
              and(
                eq(schema.aiConversations.tenantId, context.tenantId),
                inArray(schema.aiConversations.leadId, leadIds),
              ),
            ),
        ])
      : ([{ rows: [], cursor: null }, [], []] as const);

    const listIndexRows = listIndexResult.rows;

    // Texto e mídia só do que a tela mostra: prévia de cada conversa e o histórico da aberta (?leadId=).
    const openLead = leadId ? leads.find((lead) => lead.id === leadId) : undefined;
    // 03/11 (egress): sem ?leadId nenhuma conversa abre sozinha. O histórico completo só vem
    // para a conversa que a pessoa clicou; antes, toda entrada e toda recarga traziam as 300
    // mensagens da conversa mais nova mesmo sem ninguém olhar para ela.
    const openThread = leadId?.startsWith("unassigned-")
      ? unlinkedAllowed ? { leadId: null, phone: leadId.slice("unassigned-".length) } : null
      : openLead
        ? { leadId: openLead.id, phone: openLead.telefone }
        : null;
    // The open conversation reads its own index (28/10): the shared one keeps only the newest
    // messages of the company, so an older lead showed just its last messages.
    const openThreadIndexRows = openThread
      ? await loadMessageIndex(
          openThread.leadId
            ? loadedLeadMessageScope({ message: schema.whatsappMessages, leads: [{ id: openThread.leadId, phone: openThread.phone }], brokerViewerId: context.role === "broker" ? context.userId : null })
            : and(
                isNull(schema.whatsappMessages.leadId),
                sql`right(regexp_replace(coalesce(${schema.whatsappMessages.phone}, ''), '[^0-9]', '', 'g'), 8) = ${String(openThread.phone ?? "").replace(/\D/g, "").slice(-8)}`,
              ),
          OPEN_THREAD_MESSAGE_LIMIT,
        )
      : [];
    const listIndexIds = new Set((listIndexRows as MessageIndexRow[]).map((row) => row.id));
    const indexRows = [...(listIndexRows as MessageIndexRow[]), ...openThreadIndexRows.filter((row) => !listIndexIds.has(row.id))];
    const listConversationKeys = new Set((listIndexRows as MessageIndexRow[]).map((row) => row.conversationKey).filter((key): key is string => Boolean(key)));
    const openRowsWithoutListAggregate = openThreadIndexRows.filter((row) => {
      const key = row.leadId
        ? `lead:${row.leadId}`
        : `phone:${normalizePhone(row.phone ?? "").slice(-8)}`;
      return key !== "phone:" && !listConversationKeys.has(key);
    });
    initialSyncCursor = pickConversationSnapshotCursor(
      listIndexResult.cursor,
      openRowsWithoutListAggregate.map(({ id, sentAt }) => ({ id, sentAt })),
      now,
    );
    const messageRows = await loadMessagesById(pickMessageIdsToLoad(indexRows, { openThread, previewPerConversation: 0 }));
    const fullMessageById = new Map(messageRows.map((message) => [message.id, message]));

    const failedMessageEventKeys = isDirector
      ? Array.from(
          new Set(
            messageRows
              .filter((message) => message.providerStatus === "failed" || message.providerStatus === "deleted")
              .flatMap((message) =>
                message.messageId
                  ? [`${message.messageId}:failed`, `${message.messageId}:deleted`]
                  : [],
              ),
          ),
        )
      : [];

    const failedDeliveryEvents = failedMessageEventKeys.length
      ? await db
          .select({
            externalEventId: schema.communicationChannelWebhookEvents.externalEventId,
            errorCode: schema.communicationChannelWebhookEvents.errorCode,
          })
          .from(schema.communicationChannelWebhookEvents)
          .innerJoin(
            schema.communicationChannels,
            eq(
              schema.communicationChannelWebhookEvents.channelId,
              schema.communicationChannels.id,
            ),
          )
          .where(
            and(
              eq(schema.communicationChannels.tenantId, context.tenantId),
              inArray(
                schema.communicationChannelWebhookEvents.externalEventId,
                failedMessageEventKeys,
              ),
            ),
          )
      : [];

    const failureByProviderMessageId = new Map(
      failedDeliveryEvents.flatMap((event) => {
        if (!event.externalEventId || !event.errorCode) return [];
        const messageId = event.externalEventId.replace(/:(?:failed|deleted)$/, "");
        const failure = getDirectorFacingMetaDeliveryFailure(event.errorCode);
        return failure ? [[messageId, failure] as const] : [];
      }),
    );

    // Indexed once by lead and by the last 8 digits of the phone: the list matches
    // hundreds of leads against thousands of messages.
    type MessageRow = MessageIndexRow;
    const rowsByLeadId = new Map<string, MessageRow[]>();
    const rowsByPhoneSuffix = new Map<string, MessageRow[]>();
    const statsByLead = new Map<string, ReturnType<typeof summarizeIndexRows>>();
    const latestPreviewByLead = new Map<string, MessageIndexRow>();
    const addTo = (map: Map<string, MessageRow[]>, key: string, message: MessageRow) => {
      const list = map.get(key);
      if (list) list.push(message);
      else map.set(key, [message]);
    };
    for (const message of indexRows as MessageIndexRow[]) {
      if (message.leadId) addTo(rowsByLeadId, message.leadId, message);
      const suffix = normalizePhone(message.phone ?? "").slice(-8);
      if (suffix.length === 8) addTo(rowsByPhoneSuffix, suffix, message);
    }

    const messagesByLead = new Map<string, ConversationMessage[]>();
    const replyBlockedByLead = new Map<string, string | null>();
    for (const lead of leads) {
      const leadSuffix = normalizePhone(lead.telefone ?? "").slice(-8);
      const candidates = new Set([...(rowsByLeadId.get(lead.id) ?? []), ...(leadSuffix.length === 8 ? rowsByPhoneSuffix.get(leadSuffix) ?? [] : [])]);
      const matchedIndex = [...candidates].filter(
        (msg) =>
          msg.leadId === lead.id ||
          (Boolean(msg.phone && lead.telefone) && samePhone(msg.phone ?? "", lead.telefone)),
      );
      statsByLead.set(lead.id, summarizeIndexRows(matchedIndex));
      const latestPreview = [...matchedIndex].sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime())[0];
      if (latestPreview) latestPreviewByLead.set(lead.id, latestPreview);
      const rawMatched = matchedIndex
        .flatMap((row) => fullMessageById.get(row.id) ?? [])
        .sort((a, b) => a.sentAt.getTime() - b.sentAt.getTime());
      const latestInbound = [...rawMatched].reverse().find((message) =>
        ["incoming", "inbound"].includes(message.direction)
        && [META_CLOUD_PROVIDER, "meta_cloud_api"].includes(message.provider ?? ""),
      );
      const latestInboundIndex = [...matchedIndex]
        .filter((row) => row.latestInboundChannelId && row.latestInboundAt)
        .sort((a, b) => (b.latestInboundAt?.getTime() ?? 0) - (a.latestInboundAt?.getTime() ?? 0))[0];
      const latestInboundChannelId = latestInbound && latestInboundIndex
        ? latestInbound.sentAt.getTime() > (latestInboundIndex.latestInboundAt?.getTime() ?? 0)
          ? latestInbound.communicationChannelId
          : latestInboundIndex.latestInboundChannelId
        : latestInbound?.communicationChannelId ?? latestInboundIndex?.latestInboundChannelId;
      replyBlockedByLead.set(lead.id, sourceChannelFailure(latestInboundChannelId)?.message ?? null);

      const seenIds = new Set<string>();
      const seenContentKeys = new Set<string>();
      const deduplicated: ConversationMessage[] = [];

      for (const msg of rawMatched) {
        if (seenIds.has(msg.id)) continue;
        seenIds.add(msg.id);

        const normalizedBody = msg.body?.trim().toLowerCase() || "";
        const timeBucket = Math.floor(msg.sentAt.getTime() / 2000);
        const contentKey = `${msg.direction}:${normalizedBody}:${timeBucket}`;

        if (normalizedBody.length > 0 && seenContentKeys.has(contentKey)) {
          continue;
        }
        seenContentKeys.add(contentKey);

        const providerFailure = (msg.messageId ? failureByProviderMessageId.get(msg.messageId) : null)
          ?? (msg.providerStatus === "failed" ? sourceChannelFailure(msg.communicationChannelId) : null);

        deduplicated.push({
          id: msg.id,
          leadId: lead.id,
          body: msg.body,
          direction: msg.direction,
          senderRole: msg.senderRole,
          providerStatus: msg.providerStatus,
          providerFailure,
          channelLabel: channelLabelOf(msg),
          sentAt: msg.sentAt.toISOString(),
          ...(isMediaKindSupported(msg.mediaKind) && msg.mediaStorageKey
            ? {
                media: {
                  kind: msg.mediaKind as string,
                  mimeType: msg.mediaMimeType,
                  filename: msg.mediaFilename,
                  sizeBytes: msg.mediaSizeBytes,
                  url: `/api/conversations/media/${msg.id}`,
                },
              }
            : isMediaKindSupported(msg.mediaKind)
              ? {
                  media: {
                    kind: msg.mediaKind as string,
                    mimeType: msg.mediaMimeType,
                    filename: msg.mediaFilename,
                    sizeBytes: msg.mediaSizeBytes,
                    url: null,
                  },
                }
              : {}),
        });
      }

      messagesByLead.set(lead.id, deduplicated);
    }

    // Changes of broker become dividers in the conversation, so messages that
    // kept arriving on a former broker's WhatsApp read in context.
    const leadsWithMessages = [...messagesByLead.entries()].filter(([, list]) => list.length).map(([leadId]) => leadId);
    if (leadsWithMessages.length) {
      const ownerEvents = await db
        .select({
          id: schema.leadDistributionEvents.id,
          leadId: schema.leadDistributionEvents.leadId,
          previousOwnerId: schema.leadDistributionEvents.previousOwnerId,
          newOwnerId: schema.leadDistributionEvents.newOwnerId,
          createdAt: schema.leadDistributionEvents.createdAt,
        })
        .from(schema.leadDistributionEvents)
        .where(and(
          eq(schema.leadDistributionEvents.tenantId, context.tenantId),
          inArray(schema.leadDistributionEvents.leadId, leadsWithMessages),
          or(isNotNull(schema.leadDistributionEvents.previousOwnerId), isNotNull(schema.leadDistributionEvents.newOwnerId)),
        ))
        .orderBy(asc(schema.leadDistributionEvents.createdAt))
        .catch(() => []);
      const ownerIds = [...new Set(ownerEvents.flatMap((event) => [event.previousOwnerId, event.newOwnerId]).filter((id): id is string => Boolean(id)))];
      const ownerNames = new Map(ownerIds.length
        ? (await db.select({ id: schema.user.id, name: schema.user.name }).from(schema.user).where(inArray(schema.user.id, ownerIds))).map((row) => [row.id, row.name])
        : []);
      for (const event of ownerEvents) {
        const label = describeOwnerTransition(
          event.previousOwnerId ? ownerNames.get(event.previousOwnerId) ?? "corretor" : null,
          event.newOwnerId ? ownerNames.get(event.newOwnerId) ?? "corretor" : null,
        );
        const list = messagesByLead.get(event.leadId);
        if (!label || !list) continue;
        list.push({ id: `transition:${event.id}`, leadId: event.leadId, body: "", direction: "transition", transition: label, sentAt: event.createdAt.toISOString() });
      }
      // Avisos do vigia e a pergunta sobre o corretor viram notas na conversa (30/11). A pergunta não aparece para
      // o corretor: o pós-venda segue fora da visão dele (09/11).
      const noteActions = context.role === "broker"
        ? CONVERSATION_NOTE_ACTIONS.filter((action) => action !== "post_sale.r0.started")
        : [...CONVERSATION_NOTE_ACTIONS];
      const noteRows = await db
        .select({ id: schema.auditLogs.id, leadId: schema.auditLogs.entidadeId, action: schema.auditLogs.acao, metadata: schema.auditLogs.metadata, createdAt: schema.auditLogs.createdAt })
        .from(schema.auditLogs)
        .where(and(
          eq(schema.auditLogs.entidade, "lead"),
          inArray(schema.auditLogs.entidadeId, leadsWithMessages),
          inArray(schema.auditLogs.acao, noteActions),
        ))
        .orderBy(asc(schema.auditLogs.createdAt))
        .catch(() => []);
      const noteBrokerIds = [...new Set(noteRows.map((row) => (typeof row.metadata?.brokerId === "string" ? row.metadata.brokerId : null)).filter((id): id is string => Boolean(id) && !ownerNames.has(id!)))];
      if (noteBrokerIds.length) {
        for (const row of await db.select({ id: schema.user.id, name: schema.user.name }).from(schema.user).where(inArray(schema.user.id, noteBrokerIds))) ownerNames.set(row.id, row.name);
      }
      for (const row of noteRows) {
        const brokerId = typeof row.metadata?.brokerId === "string" ? row.metadata.brokerId : null;
        const label = describeConversationNote({ action: row.action, metadata: row.metadata ?? null, brokerName: brokerId ? ownerNames.get(brokerId) ?? null : null });
        const list = messagesByLead.get(row.leadId);
        if (!label || !list) continue;
        list.push({ id: `note:${row.id}`, leadId: row.leadId, body: "", direction: "transition", transition: label, sentAt: row.createdAt.toISOString() });
      }
      for (const list of messagesByLead.values()) list.sort((a, b) => new Date(a.sentAt).getTime() - new Date(b.sentAt).getTime());
    }

    const documentsByLead = new Map<
      string,
      {
        id: string;
        filename: string;
        fileUrl: string;
        status: string;
        requirementName: string | null;
        createdAt: string;
      }[]
    >();
    for (const doc of documentRows) {
      if (!doc.leadId) continue;
      const list = documentsByLead.get(doc.leadId) || [];
      list.push({
        id: doc.id,
        filename: doc.filename,
        fileUrl: doc.fileUrl,
        status: doc.status,
        requirementName: doc.requirementName,
        createdAt: doc.createdAt.toISOString(),
      });
      documentsByLead.set(doc.leadId, list);
    }

    const aiConversationByLead = new Map<string, {
      id: string;
      status: "NEW" | "AI_ACTIVE" | "WAITING_CUSTOMER" | "WAITING_HUMAN" | "HUMAN_ACTIVE" | "CLOSED" | "FAILED";
      aiModel: string | null;
      transferReason: string | null;
      qualificationSummary: string | null;
      assignedUserId: string | null;
    }>();
    for (const row of aiConversationRows) {
      if (!row.leadId) continue;
      aiConversationByLead.set(row.leadId, {
        id: row.id,
        status: row.status as "NEW" | "AI_ACTIVE" | "WAITING_CUSTOMER" | "WAITING_HUMAN" | "HUMAN_ACTIVE" | "CLOSED" | "FAILED",
        aiModel: row.aiModel,
        transferReason: row.transferReason,
        qualificationSummary: row.qualificationSummary,
        assignedUserId: row.assignedUserId,
      });
    }

    const unassignedSyntheticId = "00000000-0000-0000-0000-000000000000";
    const leadPhones = new Set<string>();
    const brokerPhones = brokerPhoneRows.map((profile) => profile.phone);
    for (const l of leads) {
      if (l.telefone) {
        leadPhones.add(l.telefone.replace(/\D/g, ""));
      }
    }

    const unlinkedMessages = messageRows.filter((msg) => {
      return unlinkedAllowed && shouldCreateSyntheticCustomerConversation(
        msg,
        leadPhones,
        brokerPhones,
      );
    });

    // Conversas sem lead: o índice traz a última prévia e contadores. Corpos completos ficam no chat aberto.
    const unlinkedStatsByPhone = new Map<string, ReturnType<typeof summarizeIndexRows>>();
    const unlinkedPreviewByPhone = new Map<string, MessageIndexRow>();
    {
      const unlinkedIndexByPhone = new Map<string, MessageIndexRow[]>();
      for (const row of indexRows as MessageIndexRow[]) {
        if (!unlinkedAllowed || !row.phone || !shouldCreateSyntheticCustomerConversation(row, leadPhones, brokerPhones)) continue;
        const key = row.phone.replace(/\D/g, "");
        unlinkedIndexByPhone.set(key, [...(unlinkedIndexByPhone.get(key) ?? []), row]);
        const currentPreview = unlinkedPreviewByPhone.get(key);
        if (!currentPreview || row.sentAt.getTime() > currentPreview.sentAt.getTime()) unlinkedPreviewByPhone.set(key, row);
      }
      for (const [phone, rows] of unlinkedIndexByPhone) unlinkedStatsByPhone.set(phone, summarizeIndexRows(rows));
    }

    const unlinkedOpenByPhone = new Map<string, typeof unlinkedMessages>();
    for (const msg of unlinkedMessages) {
      if (!msg.phone) continue;
      const key = msg.phone.replace(/\D/g, "");
      const current = unlinkedOpenByPhone.get(key) || [];
      current.push(msg);
      unlinkedOpenByPhone.set(key, current);
    }

    const syntheticLeadConversations: ConversationItem[] = [];
    for (const [phone, latestIndex] of unlinkedPreviewByPhone.entries()) {
      const msgs = unlinkedOpenByPhone.get(phone) ?? [];
      msgs.sort((a, b) => a.sentAt.getTime() - b.sentAt.getTime());
      const latest = msgs[msgs.length - 1];
      const latestInbound = [...msgs].reverse().find((message) =>
        ["incoming", "inbound"].includes(message.direction)
        && [META_CLOUD_PROVIDER, "meta_cloud_api"].includes(message.provider ?? ""),
      );
      const rawBody = latest?.body || "Conversa iniciada pelo WhatsApp";
      const snippet = rawBody.length > 80 ? `${rawBody.slice(0, 80)}...` : rawBody;
      const latestPreviewAt = latest && latest.sentAt.getTime() > latestIndex.sentAt.getTime() ? latest.sentAt : latestIndex.sentAt;
      const latestPreviewBody = latest && latest.sentAt.getTime() > latestIndex.sentAt.getTime()
        ? snippet
        : latestIndex.previewBody || snippet;
      const syntheticId = `unassigned-${phone}`;

      syntheticLeadConversations.push({
        id: syntheticId,
        nome: `Contato (${phone})`,
        telefone: phone,
        email: null,
        status: "new",
        qualificationStatus: "PENDING",
        origem: "whatsapp_unassigned",
        branchId: null,
        queueName: "Fila Geral WhatsApp",
        corretorId: unassignedSyntheticId,
        corretorNome: "Não atribuído",
        branchName: "Entrada Geral",
        consentimentoLgpd: false,
        createdAt: latestPreviewAt.toISOString(),
        stageEnteredAt: latestPreviewAt.toISOString(),
        planName: null,
        carrierName: null,
        messages: msgs.map((m) => ({
          id: m.id,
          leadId: syntheticId,
          body: m.body,
          direction: m.direction,
          senderRole: m.senderRole,
          providerStatus: m.providerStatus,
          providerFailure: (m.messageId ? failureByProviderMessageId.get(m.messageId) : null)
            ?? (m.providerStatus === "failed" ? sourceChannelFailure(m.communicationChannelId) : null),
          channelLabel: channelLabelOf(m),
          sentAt: m.sentAt.toISOString(),
          ...(m.mediaKind && m.mediaStorageKey
            ? {
                media: {
                  kind: m.mediaKind,
                  mimeType: m.mediaMimeType,
                  filename: m.mediaFilename,
                  sizeBytes: m.mediaSizeBytes,
                  url: `/api/conversations/media/${m.id}`,
                },
              }
            : {}),
        })),
        documents: [],
        replyBlockedMessage: sourceChannelFailure(latestInbound?.communicationChannelId ?? latestIndex.latestInboundChannelId ?? null)?.message ?? null,
        ...(unlinkedStatsByPhone.get(phone) ?? {}),
        latestMessage: {
          body: latestPreviewBody,
          direction: latest && latest.sentAt.getTime() > latestIndex.sentAt.getTime() ? latest.direction : latestIndex.direction,
          sentAt: latestPreviewAt.toISOString(),
        },
      });
    }

    const mappedLeadConversations: ConversationItem[] = leads.map((lead) => {
      const messages = messagesByLead.get(lead.id) || [];
      const documents = documentsByLead.get(lead.id) || [];
      const aiConversation = aiConversationByLead.get(lead.id) || null;
      const latestOpenMessage = messages.filter((message) => !message.transition).at(-1);
      const latestPreview = latestPreviewByLead.get(lead.id);
      const latestMessage = latestOpenMessage && (!latestPreview || Date.parse(latestOpenMessage.sentAt) >= latestPreview.sentAt.getTime())
        ? { body: latestOpenMessage.body, direction: latestOpenMessage.direction, sentAt: latestOpenMessage.sentAt }
        : latestPreview
          ? { body: latestPreview.previewBody ?? "", direction: latestPreview.direction, sentAt: latestPreview.sentAt.toISOString() }
          : null;

      return {
        id: lead.id,
        nome: lead.nome,
        telefone: lead.telefone,
        email: lead.email,
        status: lead.status,
        inClosing: (lead.status === "documentation_pending" || lead.status === "under_analysis") && !(lead.corretorId && directorIds.has(lead.corretorId)),
        qualificationStatus: lead.qualificationStatus,
        origem: context.role === "broker" ? "" : lead.origem,
        branchId: lead.branchId,
        // Supervisor (02/12/2026): sem filas; no lugar do nome da fila, Leads Empresa ou Leads Listagem (como em Leads).
        queueName: context.role === "supervisor" && !isBrokerAcquisitionConversation(lead) ? (lead.sourceChannel === TEAM_LIST_SOURCE ? "Leads Listagem" : "Leads Empresa") : lead.queueName,
        corretorId: lead.corretorId,
        corretorNome: lead.corretorNome,
        branchName: lead.branchName,
        consentimentoLgpd: lead.consentimentoLgpd,
        // For brokers the creation date is the assignment: when it reached the brokerage stays private.
        createdAt: (context.role === "broker" && lead.assignedAt ? lead.assignedAt : lead.createdAt).toISOString(),
        stageEnteredAt: lead.stageEnteredAt ? lead.stageEnteredAt.toISOString() : lead.createdAt.toISOString(),
        planName: lead.planName,
        carrierName: lead.carrierName,
        privateNotes: (() => {
          const details = lead.qualificationDetails;
          if (!details || typeof details !== "object" || Array.isArray(details)) return null;
          const notes = (details as Record<string, unknown>).privateNotes;
          if (!Array.isArray(notes)) return null;
          const aiNote = notes.find((note) => note && typeof note === "object" && (note as Record<string, unknown>).source === "ai_qualification") as Record<string, unknown> | undefined;
          return typeof aiNote?.summary === "string" ? aiNote.summary : null;
        })(),
        replyBlockedMessage: replyBlockedByLead.get(lead.id) ?? null,
        messages,
        ...(statsByLead.get(lead.id) ?? {}),
        documents,
        aiConversation,
        latestMessage,
      };
    });

    // A conversation only exists once at least one WhatsApp message is
    // persisted. Leads without history stay in Leads/Distribuição and must
    // not appear as empty rows in the Conversations workspace.
    const allConversations = [...mappedLeadConversations, ...(distributedLeadsTab ? [] : syntheticLeadConversations)]
      .filter((conversation) => (conversation.messageCount ?? 0) > 0 || conversation.messages.length > 0);
    const uniqueConversationsByPhone = new Map<string, ConversationItem>();

    for (const conv of allConversations) {
      const phone = conv.telefone ? conv.telefone.replace(/\D/g, "") : "";
      if (!phone) {
        uniqueConversationsByPhone.set(conv.id, conv);
        continue;
      }
      const existing = uniqueConversationsByPhone.get(phone);
      if (!existing) {
        uniqueConversationsByPhone.set(phone, conv);
      } else {
        const primary = existing.id.startsWith("unassigned-") ? conv : existing;
        const secondary = existing.id.startsWith("unassigned-") ? existing : conv;
        const mergedMessages = [...primary.messages];
        const seenMsgIds = new Set(primary.messages.map((m) => m.id));
        for (const msg of secondary.messages) {
          if (!seenMsgIds.has(msg.id)) {
            seenMsgIds.add(msg.id);
            mergedMessages.push(msg);
          }
        }
        mergedMessages.sort((a, b) => new Date(a.sentAt).getTime() - new Date(b.sentAt).getTime());

        uniqueConversationsByPhone.set(phone, {
          ...primary,
          messages: mergedMessages,
          latestMessage: [primary.latestMessage, secondary.latestMessage]
            .filter((item): item is NonNullable<typeof item> => Boolean(item))
            .sort((a, b) => Date.parse(a.sentAt) - Date.parse(b.sentAt))
            .at(-1) ?? primary.latestMessage,
          aiConversation: primary.aiConversation || secondary.aiConversation,
          messageCount: Math.max(primary.messageCount ?? 0, secondary.messageCount ?? 0) || undefined,
          hasIncoming: Boolean(primary.hasIncoming || secondary.hasIncoming),
        });
      }
    }

    finalConversations = Array.from(uniqueConversationsByPhone.values());
    finalConversations.sort((a, b) => {
      const timeA = a.latestMessage
        ? new Date(a.latestMessage.sentAt).getTime()
        : new Date(a.stageEnteredAt).getTime();
      const timeB = b.latestMessage
        ? new Date(b.latestMessage.sentAt).getTime()
        : new Date(b.stageEnteredAt).getTime();
      return timeB - timeA;
    });

    // Each lead's tags (the synthetic "unassigned-…" contacts have none).
    const tagsByLead = await getLeadTagsByLead(context.tenantId, finalConversations.map((conversation) => conversation.id).filter((id) => !id.startsWith("unassigned-")));
    finalConversations = finalConversations.map((conversation) => ({ ...conversation, tags: tagsByLead.get(conversation.id) ?? [] }));

    // "WhatsApp coex": only the conversations that went through a coexistence number.
    if (coexTab) {
      const coexChannelIds = new Set(coexChannels.map((channel) => channel.id));
      const coexMessages = (indexRows as MessageIndexRow[]).filter((message) => message.conversationHasCoex || (message.communicationChannelId && coexChannelIds.has(message.communicationChannelId)));
      const coexLeadIds = new Set(coexMessages.map((message) => message.leadId).filter((id): id is string => Boolean(id)));
      const phoneKey = (phone: string | null | undefined) => String(phone ?? "").replace(/\D/g, "").slice(-8);
      const coexPhones = new Set(coexMessages.map((message) => phoneKey(message.phone)).filter((key) => key.length === 8));
      finalConversations = finalConversations.filter((conversation) => coexLeadIds.has(conversation.id) || coexPhones.has(phoneKey(conversation.telefone)));
    }
  }

  let officialBrokerConversations: OfficialBrokerConversation[] = [];
  let officialBrokerMessagesEnabled = false;
  const internalBrokerDeliveryChannel = "meta" as const;

  if (officialBrokerTab) {
    officialBrokerMessagesEnabled = await isMetaCloudWhatsAppEnabled();

    if (officialBrokerMessagesEnabled) {
      const brokers = await db
        .select({
          id: schema.brokerProfiles.id,
          userId: schema.brokerProfiles.userId,
          name: schema.brokerProfiles.professionalName,
          phone: schema.brokerProfiles.phone,
          branchName: schema.branches.name,
        })
        .from(schema.brokerProfiles)
        .leftJoin(schema.user, eq(schema.brokerProfiles.userId, schema.user.id))
        .leftJoin(
          schema.tenantMemberships,
          and(
            eq(schema.tenantMemberships.userId, schema.user.id),
            eq(schema.tenantMemberships.tenantId, context.tenantId),
          ),
        )
        .leftJoin(
          schema.branches,
          and(
            eq(schema.tenantMemberships.branchId, schema.branches.id),
            eq(schema.branches.tenantId, context.tenantId),
          ),
        )
        .where(and(
          eq(schema.brokerProfiles.tenantId, context.tenantId),
          or(
            inArray(schema.brokerProfiles.lifecycleStatus, ["DRAFT", "INVITED", "INVITATION_EXPIRED", "ONBOARDING"]),
            and(
              eq(schema.tenantMemberships.role, "broker"),
              eq(schema.tenantMemberships.status, "active"),
              eq(schema.user.active, true),
              eq(schema.user.status, "active"),
            ),
          ),
          context.role === "manager" ? inContextUnit(schema.brokerProfiles.branchId, context) : undefined,
        ))
        .orderBy(asc(schema.brokerProfiles.professionalName));

      const brokerProfileIds = brokers.map((broker) => broker.id);
      const brokerUserIds = brokers.flatMap((broker) => broker.userId ? [broker.userId] : []);
      const brokerPhones = brokers.flatMap((broker) => {
        const phone = normalizePhone(broker.phone);
        return phone ? [phone] : [];
      });

      const [invitations, outboundMessages, inboundMessages, companyNumbers] = brokerProfileIds.length > 0
        ? await Promise.all([
            db
              .select({
                id: schema.brokerInvitations.id,
                brokerProfileId: schema.brokerInvitations.brokerProfileId,
                status: schema.brokerInvitations.status,
                deliveryStatus: schema.brokerInvitations.deliveryStatus,
                createdAt: schema.brokerInvitations.createdAt,
              })
              .from(schema.brokerInvitations)
              .where(and(eq(schema.brokerInvitations.tenantId, context.tenantId), inArray(schema.brokerInvitations.brokerProfileId, brokerProfileIds)))
              .orderBy(desc(schema.brokerInvitations.createdAt)),
            db
              .select({
                id: schema.whatsappOutboundMessages.id,
                recipientId: schema.whatsappOutboundMessages.recipientId,
                destinationPhone: schema.whatsappOutboundMessages.destinationPhone,
                purpose: schema.whatsappOutboundMessages.purpose,
                messageType: schema.whatsappOutboundMessages.messageType,
                templateName: schema.whatsappOutboundMessages.templateName,
                templateLanguage: schema.whatsappOutboundMessages.templateLanguage,
                variables: schema.whatsappOutboundMessages.variables,
                providerVariables: schema.whatsappOutboundMessages.providerVariables,
                templateVariableNames: schema.whatsappOutboundMessages.templateVariableNames,
                renderedBody: schema.whatsappOutboundMessages.renderedBody,
                wabaId: schema.communicationChannels.wabaId,
                status: schema.whatsappOutboundMessages.status,
                createdAt: schema.whatsappOutboundMessages.createdAt,
                sentAt: schema.whatsappOutboundMessages.sentAt,
                deliveredAt: schema.whatsappOutboundMessages.deliveredAt,
                readAt: schema.whatsappOutboundMessages.readAt,
                attempts: schema.whatsappOutboundMessages.attempts,
                deliveryRoute: schema.whatsappOutboundMessages.deliveryRoute,
                providerErrorMessage: schema.whatsappOutboundMessages.providerErrorMessage,
              })
              .from(schema.whatsappOutboundMessages)
              .leftJoin(
                schema.communicationChannels,
                and(
                  eq(schema.whatsappOutboundMessages.channelId, schema.communicationChannels.id),
                  eq(schema.communicationChannels.tenantId, context.tenantId),
                ),
              )
              .where(
                and(
                  eq(schema.whatsappOutboundMessages.tenantId, context.tenantId),
                  eq(schema.whatsappOutboundMessages.recipientType, "user"),
                  // Skipped (notice switched off) and cancelled rows never reached the
                  // broker: showing them made the chat display "Na fila" bubbles with
                  // only the broker's name.
                  notInArray(schema.whatsappOutboundMessages.status, ["skipped", "cancelled"]),
                  or(
                    inArray(schema.whatsappOutboundMessages.recipientId, [...brokerProfileIds, ...brokerUserIds]),
                    inArray(schema.whatsappOutboundMessages.destinationPhone, brokerPhones),
                  ),
                ),
              )
              .orderBy(desc(schema.whatsappOutboundMessages.createdAt))
              .limit(500),
            db
              .select({
                id: schema.whatsappMessages.id,
                messageId: schema.whatsappMessages.messageId,
                phone: schema.whatsappMessages.phone,
                body: schema.whatsappMessages.body,
                providerStatus: schema.whatsappMessages.providerStatus,
                sentAt: schema.whatsappMessages.sentAt,
                mediaKind: schema.whatsappMessages.mediaKind,
                mediaMimeType: schema.whatsappMessages.mediaMimeType,
                mediaFilename: schema.whatsappMessages.mediaFilename,
                mediaSizeBytes: schema.whatsappMessages.mediaSizeBytes,
                mediaStorageKey: schema.whatsappMessages.mediaStorageKey,
              })
              .from(schema.whatsappMessages)
              .where(
                and(
                  eq(schema.whatsappMessages.tenantId, context.tenantId),
                  eq(schema.whatsappMessages.direction, "incoming"),
                  // A broker's WhatsApp Status/story is not a message to the company.
                  notStatusBroadcastSql(schema.whatsappMessages.messageId),
                  sql`not (${schema.whatsappMessages.mediaKind} is null and lower(trim(coalesce(${schema.whatsappMessages.body}, ''))) in ('', '[text]'))`,
                  or(
                    inArray(schema.whatsappMessages.phone, brokerPhones),
                    ...brokerPhones.flatMap((phone) => {
                      const suffix = officialBrokerPhoneSuffix(phone);
                      return suffix ? [like(schema.whatsappMessages.phone, `%${suffix}`)] : [];
                    }),
                  ),
                ),
              )
              .orderBy(desc(schema.whatsappMessages.sentAt))
              .limit(500),
            // The tenant's own WAHA numbers (diretoria, materiais...): what one of
            // them sent to another is company chatter, not a broker writing.
            db
              .select({ phone: schema.wahaNumbers.displayPhoneNumber })
              .from(schema.wahaNumbers)
              .where(eq(schema.wahaNumbers.tenantId, context.tenantId)),
          ])
        : [[], [], [], []] as const;
      const companyPhones = companyPhoneList(companyNumbers.map((number) => number.phone));

      // The approved templates as synchronized from Meta, so each sent
      // template renders with its real header/body/buttons instead of a
      // hand-written approximation.
      const templateNames = [...new Set(outboundMessages.filter((m) => m.messageType === "template" && m.templateName).map((m) => m.templateName))];
      const syncedTemplates = templateNames.length
        ? await db
          .select({
            name: schema.metaWhatsAppTemplates.name,
            language: schema.metaWhatsAppTemplates.language,
            wabaId: schema.metaWhatsAppTemplates.wabaId,
            componentsJson: schema.metaWhatsAppTemplates.componentsJson,
          })
          .from(schema.metaWhatsAppTemplates)
          .where(and(
            eq(schema.metaWhatsAppTemplates.tenantId, context.tenantId),
            inArray(schema.metaWhatsAppTemplates.name, templateNames),
            isNull(schema.metaWhatsAppTemplates.deletedAt),
          ))
          .orderBy(desc(schema.metaWhatsAppTemplates.lastSyncedAt))
        : [];
      const findSyncedTemplate = (message: (typeof outboundMessages)[number]) => {
        // Only the sending number's account: a same-named template approved on
        // another WABA is not what the broker received (Meta rejects it).
        const candidates = syncedTemplates.filter((t) => t.name === message.templateName && (!message.wabaId || t.wabaId === message.wabaId));
        return candidates.find((t) => t.language === message.templateLanguage) ?? candidates[0];
      };

      const brokerByProfileId = new Map(brokers.map((b) => [b.id, b]));
      const brokerByUserId = new Map(brokers.filter((b) => b.userId).map((b) => [b.userId!, b]));
      const invitationToBrokerId = new Map(invitations.map((inv) => [inv.id, inv.brokerProfileId]));

      const brokerByPhone = new Map<string, (typeof brokers)[number]>();
      for (const broker of brokers) {
        const digits = normalizePhone(broker.phone);
        if (digits) {
          brokerByPhone.set(digits, broker);
          if (digits.length >= 11) brokerByPhone.set(digits.slice(-11), broker);
          if (digits.length >= 10) brokerByPhone.set(digits.slice(-10), broker);
        }
      }

      const findBroker = (recipientId: string | null, phone: string) => {
        if (recipientId) {
          if (brokerByProfileId.has(recipientId)) return brokerByProfileId.get(recipientId);
          if (brokerByUserId.has(recipientId)) return brokerByUserId.get(recipientId);
          const fromInv = invitationToBrokerId.get(recipientId);
          if (fromInv && brokerByProfileId.has(fromInv)) return brokerByProfileId.get(fromInv);
        }
        const digits = normalizePhone(phone);
        if (!digits) return undefined;
        return (
          brokerByPhone.get(digits) ??
          (digits.length >= 11 ? brokerByPhone.get(digits.slice(-11)) : undefined) ??
          (digits.length >= 10 ? brokerByPhone.get(digits.slice(-10)) : undefined) ??
          // WhatsApp still addresses many numbers without the 9th digit.
          brokers.find((broker) => samePhoneSubscriber(broker.phone, digits))
        );
      };

      const messagesByBroker = new Map<string, OfficialBrokerMessage[]>();
      const addMessage = (brokerId: string, message: OfficialBrokerMessage) => {
        const current = messagesByBroker.get(brokerId) ?? [];
        current.push(message);
        messagesByBroker.set(brokerId, current);
      };

      for (const message of outboundMessages) {
        const broker = findBroker(message.recipientId, message.destinationPhone);
        if (!broker) continue;
        // Sent through the company number (WAHA): the free-message text is what the broker got.
        const synced = message.messageType === "template" && message.deliveryRoute !== "waha_direct" ? findSyncedTemplate(message) : undefined;
        const template = synced
          ? renderTemplatePreview({
            purpose: message.purpose,
            componentsJson: synced.componentsJson,
            variables: message.variables,
            providerVariables: message.providerVariables,
            templateVariableNames: message.templateVariableNames,
          })
          : null;
        addMessage(broker.id, {
          id: `out:${message.id}`,
          direction: "outgoing",
          body: template?.body ?? message.renderedBody ?? formatOfficialOutboundBody(
            message.purpose,
            message.messageType,
            message.templateName,
            message.variables,
          ),
          template,
          sentAt: (message.sentAt ?? message.createdAt).toISOString(),
          status: normalizeOutboundStatus(message.status),
          purpose: message.purpose,
          templateName: message.templateName,
          attempts: message.attempts,
          error:
            message.status === "failed" || (message.status === "pending" && Boolean(message.providerErrorMessage))
              ? getOfficialBrokerDeliveryError(message.deliveryRoute, message.providerErrorMessage)
              : null,
        });
      }

      for (const message of inboundMessages) {
        if (!isOfficialBrokerChannelInbound(message, companyPhones)) continue;
        const broker = findBroker(null, message.phone);
        if (!broker) continue;
        const cleanBody = message.body?.trim();
        addMessage(broker.id, {
          id: `in:${message.id}`,
          direction: "incoming",
          body: cleanBody && cleanBody !== "[text]" ? cleanBody : "Mensagem recebida do corretor",
          sentAt: message.sentAt.toISOString(),
          status: "received",
          ...(message.mediaKind && message.mediaStorageKey
            ? {
                media: {
                  kind: message.mediaKind,
                  mimeType: message.mediaMimeType,
                  filename: message.mediaFilename,
                  sizeBytes: message.mediaSizeBytes,
                  url: `/api/conversations/media/${message.id}`,
                },
              }
            : {}),
        });
      }

      const invitationByBroker = new Map<string, (typeof invitations)[number]>();
      for (const inv of invitations) {
        if (!invitationByBroker.has(inv.brokerProfileId)) {
          invitationByBroker.set(inv.brokerProfileId, inv);
        }
      }

      officialBrokerConversations = brokers
        .map((broker) => {
          const invitation = invitationByBroker.get(broker.id);
          const brokerMsgs = (messagesByBroker.get(broker.id) ?? []).sort(
            (left, right) => new Date(left.sentAt).getTime() - new Date(right.sentAt).getTime(),
          );
          return {
            brokerProfileId: broker.id,
            name: broker.name,
            phoneMasked: maskPhone(broker.phone),
            phoneRaw: broker.phone,
            branchName: broker.branchName,
            invitationStatus: invitation?.status ?? null,
            invitationDeliveryStatus: invitation?.deliveryStatus ?? null,
            messages: brokerMsgs,
          };
        })
        .sort((a, b) => {
          const lastA = a.messages.at(-1)?.sentAt;
          const lastB = b.messages.at(-1)?.sentAt;
          const timeA = lastA ? new Date(lastA).getTime() : 0;
          const timeB = lastB ? new Date(lastB).getTime() : 0;
          if (timeA !== timeB) return timeB - timeA;
          return a.name.localeCompare(b.name, "pt-BR");
        });

      await db
        .insert(schema.auditLogs)
        .values({
          id: randomUUID(),
          // "Ver como": the audit names the real admin, not the broker being viewed.
          userId: context.viewAs?.adminUserId ?? context.userId,
          entidade: "official_broker_conversations",
          entidadeId: context.tenantId,
          acao: context.viewAs ? `consultou_historico_ver_como:${context.userId}` : "consultou_historico",
        });
    }
  }

  return (
    <ConversationsFrame
      role={context.role}
      branches={branches}
      conversations={finalConversations}
      initialSyncCursor={initialSyncCursor}
      initialLeadId={leadId}
      userId={context.userId}
      tenantId={context.tenantId}
      leadTags={leadTags}
      canManageTags={canManageLeadTags(context.role)}
      officialBrokerEnabled={officialBrokerMessagesEnabled}
      officialBrokerDeliveryChannel={internalBrokerDeliveryChannel}
      officialBrokerConversations={officialBrokerConversations}
      canSeeBrokerTab={canSeeBrokerTab}
      currentTab={currentTab}
      leadsCount={!officialBrokerTab && !distributedLeadsTab ? finalConversations.length : undefined}
      distributedCount={distributedLeadsTab ? finalConversations.length : undefined}
      coexLabel={coexLabel}
      officialBrokerTab={officialBrokerTab}
    />
  );
}

import { normalizePhone, maskPhone } from "@/shared/utils/phone";
function normalizeOutboundStatus(status: string): OfficialBrokerMessage["status"] {
  return ["pending", "queued", "sent", "delivered", "read", "failed"].includes(status)
    ? (status as OfficialBrokerMessage["status"])
    : "queued";
}
function getOfficialBrokerDeliveryError(deliveryRoute: string, providerErrorMessage: string | null) {
  if (deliveryRoute === "waha_direct") {
    return providerErrorMessage ?? "O WAHA não confirmou o envio. Verifique a conexão do número selecionado e tente novamente.";
  }
  return providerErrorMessage ?? "A Meta não confirmou a entrega. Consulte o status do canal e reenvie pelo fluxo de equipe.";
}
function formatOfficialOutboundBody(
  purpose: string,
  messageType: string,
  templateName: string,
  rawVariables: unknown,
): string {
  const variables = Array.isArray(rawVariables) ? (rawVariables as string[]) : [];

  if (messageType === "text" && variables[0]?.trim()) {
    return variables[0].trim();
  }

  const resolved = resolveTemplateTextBody(purpose, variables);
  if (resolved) return resolved;

  if (purpose === "brokerInvitation") return "Convite para criar o primeiro acesso no AncoraHub.";
  if (purpose === "newLeadAssignment") return "Oferta de novo lead enviada ao corretor.";
  if (purpose === "leadAssignmentConfirmed")
    return "Confirmação de lead atribuído enviada ao corretor.";
  return `Modelo oficial enviado: ${templateName}.`;
}

/**
 * "7276" for an official number (only when the tenant has more than one, so
 * a single-number tenant sees no noise) and "WAHA" for a WAHA number.
 */
function describeMessageChannel(channels: { id: string; displayPhoneNumber: string | null }[]) {
  const labels = new Map(channels.map((channel) => [channel.id, (channel.displayPhoneNumber ?? "").replace(/\D/g, "").slice(-4) || null]));
  const several = channels.length > 1;
  return (message: { provider?: string | null; communicationChannelId?: string | null }) => {
    if (message.provider === "waha") return "WAHA";
    if (!several || !message.communicationChannelId) return null;
    return labels.get(message.communicationChannelId) ?? null;
  };
}
