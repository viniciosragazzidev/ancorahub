import { Suspense } from "react";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { LightPageSkeleton } from "@/components/light/light-page-skeleton";
import { buildLeadClientInfo, formatLeadBeneficiaryDetails } from "@/features/leads/client-info";
import { readPublicFormAnswers } from "@/features/public-form/lead-answers";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

import { DashboardHeader } from "@/components/dashboard-header";
import { BrokerProfileLink } from "@/components/broker-profile-link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/ui/user-avatar";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { LeadStatusSelector } from "@/features/leads/components/lead-status-selector";
import { SendClosingNoticesRecoveryButton } from "@/features/leads/components/send-closing-notices-recovery-button";
import { AwaitingReplyBanner } from "@/features/leads/components/awaiting-reply-banner";
import { KeepStageButton } from "@/features/leads/components/keep-stage-button";
import { canManagementRegisterSale } from "@/features/post-sale/register-sale-access";
import { aiSalePrompt, aiSalePromptCopy, aiSaleRegistrationPending } from "@/features/conversation-intelligence/sale-detection-core";
import { cargoAllowsRegisterSale } from "@/features/post-sale/register-sale-access-server";
import { RegisterSaleButton } from "./register-sale-button";
import { LeadTimeline } from "@/features/leads/components/lead-timeline";
import { LeadTasks } from "@/features/leads/components/lead-tasks";
import { LeadChat } from "@/features/leads/components/lead-chat";
import { LEAD_STATUS_LABELS, LEAD_STATUS_ORDER } from "@/features/leads/lead-status-constants";
import { getLeadTimeline } from "@/features/leads/queries";
import { getLeadProductLabel, readMetaLeadDisplayDetails } from "@/features/leads/meta-lead-display";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { hasPermission } from "@/shared/auth/permissions";
import { hasEffectiveCapability } from "@/features/custom-roles/service";
import { closingStageNoticeKey, CLOSING_STAGE_STATUSES } from "@/features/leads/closing-stage-notice-core";
import { closingDirectorAlertKey } from "@/features/leads/closing-director-alert-core";
import { getClosingDirectorRecipients } from "@/features/leads/closing-director-alert";
import { formatClosingNoticePreview, hasPendingClosingNoticeDelivery, type ClosingNoticeAttempt } from "@/features/leads/closing-notices-recovery-core";
import { pendingClosingOutcome } from "@/features/leads/closing-outcome-core";
import { getDatabase, schema } from "@/shared/db";
import { brokerGreeting, greetingFactsFromLead } from "@/features/leads/broker-greeting";
import { StartServiceButton } from "./start-service-button";
import { MarkLeadInServiceButton } from "@/features/leads/components/mark-lead-in-service-button";
import { canDirectorMarkLeadInService } from "@/features/leads/director-service-start";
import { SupervisionPanel } from "./supervision-panel";
import { LeadPerfil1a1 } from "./lead-perfil-1a1";
import { isOutsideManagerScope } from "@/features/manager-scope/manager-routes";
import type { TimelineEvent } from "./lead-perfil-1a1-client";
import { LeadJourneyCard } from "@/features/lead-journey/components/lead-journey-card";
import { getLeadJourneyRow } from "@/features/lead-journey/queries";
import litePageStyles from "../leads-lite-page.module.css";
import { isDirectorLitePageOnServer } from "@/features/director-lite/style-flag";
import { DeleteLeadControl } from "./delete-lead-control";
import { LeadDataSubjectMenu } from "@/features/leads/lgpd/lead-data-subject-menu";
import { isLeadAnonymized } from "@/features/leads/lgpd/data-subject";
import { getExperienceMode } from "@/features/broker-workspace/experience-mode";
import { LightLeadDetail, type LightLeadDetailData } from "@/features/broker-workspace/components/light-lead-detail";
import { lightContactFields, redactClientInfo } from "@/features/broker-workspace/lead-contact-privacy";
import { listLeadObservations } from "@/features/leads/lead-observations";
import { importedFirstContactDueAt, importedFirstContactHours, isTeamListLead } from "@/features/broker-workspace/imported-first-contact";
import { StartQualificationButton } from "@/app/(dashboard)/leads/_components/qualifying-lead-actions";
import { AiConversationInsightCard } from "@/features/conversation-intelligence";
import { AiInsightLite } from "./ai-insight-lite";
import type { AiAutoMove } from "@/features/conversation-intelligence/ai-move";
import { buildLeadConversationScript } from "@/features/broker-workspace/chat/lead-script";
import { isOutboundMessage } from "@/features/broker-workspace/chat/intelligence";
import { LeadConversation } from "@/features/broker-workspace/chat/lead-conversation";
import { isAiPotentialSale } from "@/features/leads/ai-potential-sale";
import { buildWhatsAppUrl } from "@/lib/whatsapp-url";
import { readLeadIntelligence } from "@/features/broker-workspace/chat/intelligence";
import { getLiteAudience } from "@/features/broker-workspace/lite-audience";
import { SupervisorLeadDetail } from "@/features/supervisor-workspace/supervisor-lead-detail";
import { buildTeamLeadLightDetail, getTeamLeadPresentationSupplements } from "@/features/supervisor-workspace/team-lead-detail-presentation";
import { ManagerLiteLeadDetailPage } from "@/features/manager-workspace/manager-lite-leads";

import { getRequirementsForLead, getLeadDocuments, getLeadDocumentChecklist } from "@/features/documents/actions";
import { LeadDocumentsSection } from "@/features/documents/components/lead-documents-section";
import { LeadActionHub } from "@/features/leads/components/lead-action-hub";
import { getFeatureFlag, getSystemSetting } from "@/features/system-settings/queries";
import { FEATURE_FLAGS } from "@/shared/feature-flags/catalog";
import { QUICK_SALE_PARAM } from "@/features/broker-workspace/quick-sale";
import { isBrokerQuickSaleEnabled } from "@/features/broker-workspace/quick-sale-flag";
import { listAvailableCatalogPlans } from "@/features/global-catalog/queries";
import { getCachedLegacyPlans } from "@/features/leads/reference-data";
import { LeadQuotesSection } from "@/features/leads/components/lead-quotes-section";
import { legacyLeadLivesCount, resolveLeadCommercialValues } from "@/features/leads/commercial-values";

import { loadBrokerAdContext } from "@/features/leads/broker-ad-context.server";
import { buildLeadScopeWhere } from "@/features/leads/lead-authorization";
import { BeneficiariesSection } from "./beneficiaries-section";
import { getLeadBeneficiaries } from "@/features/post-sale/queries";
import { maskPhone, maskName } from "@/features/quotes/utils";
import Link from "next/link";
import { Phone, Clock, Share, Buildings, UserPlus, LockKey, ChatCircleText } from "@/components/huge-icons";
import { PersonRecordDetails } from "@/features/customer-record/components/person-record-details";
import { notStatusBroadcastSql } from "@/features/conversations/status-broadcast";
import { brokerVisibleMessageCondition } from "@/features/conversations/broker-message-visibility";
import {
  resolveLeadNextBestAction,
  NextBestActionCard,
  type LeadActionContext,
} from "@/features/next-best-action";
import { shouldShowExpiredOfferLanding } from "@/features/lead-distribution/expired-offer-landing";
import { ExpiredOfferLandingScreen } from "@/features/lead-distribution/components/expired-offer-landing-screen";
import { UnavailableLeadView } from "@/features/broker-workspace/components/light-lead-detail/unavailable-view";
import { PostSaleLeadCard } from "@/features/post-sale-audit/components/post-sale-lead-card";
import { SaleDetailsCard } from "@/features/leads/components/sale-details-card";

function getCurrentTimestamp() {
  return Date.now();
}

export default async function LeadDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ficha?: string; [QUICK_SALE_PARAM]?: string }> }) {
  const [{ id }, { ficha, [QUICK_SALE_PARAM]: quickSaleParam }] = await Promise.all([params, searchParams]);
  const context = await getRequiredTenantContext();
  if (context.role === "broker") {
    const db = getDatabase();
    const [leadAccess] = await db
      .select({ ownerId: schema.leads.corretorId })
      .from(schema.leads)
      .where(and(
        eq(schema.leads.id, id),
        eq(schema.leads.tenantId, context.tenantId),
        isNull(schema.leads.deletedAt),
      ))
      .limit(1);

    if (!leadAccess) notFound();
    if (leadAccess.ownerId !== context.userId) {
      const [latestOffer] = await db
        .select({ brokerId: schema.leadOffers.brokerId, status: schema.leadOffers.status, acceptedAt: schema.leadOffers.acceptedAt })
        .from(schema.leadOffers)
        .where(and(
          eq(schema.leadOffers.tenantId, context.tenantId),
          eq(schema.leadOffers.leadId, id),
          eq(schema.leadOffers.brokerId, context.userId),
        ))
        .orderBy(desc(schema.leadOffers.offeredAt), desc(schema.leadOffers.createdAt))
        .limit(1);

      if (shouldShowExpiredOfferLanding({
        role: context.role,
        brokerId: context.userId,
        currentLeadOwnerId: leadAccess.ownerId,
        latestOffer: latestOffer ?? null,
      })) {
        return <ExpiredOfferLandingScreen />;
      }
      // A non-owner broker only opens a lead through an offer still open (PENDING). A former owner
      // (ACCEPTED) in the Light app gets the redistributed notice straight from the server, before any
      // lead data (name, messages, history) is loaded; anyone else gets a 404.
      if (latestOffer?.status === "ACCEPTED" && (await getExperienceMode(context)) === "LIGHT") {
        const [membership] = await db
          .select({ availabilityStatus: schema.tenantMemberships.availabilityStatus })
          .from(schema.tenantMemberships)
          .where(and(eq(schema.tenantMemberships.tenantId, context.tenantId), eq(schema.tenantMemberships.userId, context.userId)))
          .limit(1);
        return <UnavailableLeadView availabilityStatus={membership?.availabilityStatus ?? "available"} />;
      }
      if (latestOffer?.status !== "PENDING") notFound();
    }
  }
  if (context.role === "manager" && (await getLiteAudience(context)) === "manager") {
    return <ManagerLiteLeadDetailPage leadId={id} />;
  }
  // The Light app streams its own skeleton while the lead loads; the Full screen is unchanged.
  if (context.role === "broker" && (await getExperienceMode(context)) === "LIGHT") {
    return (
      <Suspense fallback={<LightPageSkeleton variant="detail" />}>
        <LeadDetailContent id={id} ficha={ficha === "1"} quickSaleRequested={quickSaleParam === "1"} />
      </Suspense>
    );
  }
  return <LeadDetailContent id={id} />;
}

async function LeadDetailContent({ id, ficha = false, quickSaleRequested = false }: { id: string; ficha?: boolean; quickSaleRequested?: boolean }) {
  const context = await getRequiredTenantContext();
  const isMarketing = context.jobTitle === "marketing";
  const brokerInternalChatEnabled =
    context.role !== "broker" ||
    (await getSystemSetting("feature_waha_connections_enabled")) !== "false";
  const db = getDatabase();

  const [lead] = await db
    .select({
      id: schema.leads.id,
      nome: schema.leads.nome,
      stageBeforeAwaiting: schema.leads.stageBeforeAwaiting,
      telefone: schema.leads.telefone,
      email: schema.leads.email,
      origem: schema.leads.origem,
      sourceCampaign: schema.leads.sourceCampaign,
      sourceAd: schema.leads.sourceAd,
      sourceForm: schema.leads.sourceForm,
      sourceChannel: schema.leads.sourceChannel,
      sourceMetadata: schema.leads.sourceMetadata,
      capturedAt: schema.leads.capturedAt,
      metaCampaignId: schema.leads.metaCampaignId,
      metaAdSetId: schema.leads.metaAdSetId,
      metaAdId: schema.leads.metaAdId,
      metaFormId: schema.leads.metaFormId,
      metaPageId: schema.leads.metaPageId,
      tipo: schema.leads.tipo,
      status: schema.leads.status,
      qualificationStatus: schema.leads.qualificationStatus,
      qualificationState: schema.leads.qualificationState,
      formData: schema.leads.formData,
      qualificationDetails: schema.leads.qualificationDetails,
      monthlyValue: schema.leads.monthlyValue,
      livesCount: schema.leads.livesCount,
      proposalMonthlyValue: sql<string | null>`(select ${schema.proposals.totalMonthly} from ${schema.proposals} where ${schema.proposals.tenantId} = ${schema.leads.tenantId} and ${schema.proposals.leadId} = ${schema.leads.id} and ${schema.proposals.status} in ('rascunho', 'em_revisao', 'enviada', 'visualizada', 'negociacao', 'aprovada') order by ${schema.proposals.createdAt} desc limit 1)`,
      proposalLivesCount: sql<number | null>`(select ${schema.proposals.beneficiaryCount} from ${schema.proposals} where ${schema.proposals.tenantId} = ${schema.leads.tenantId} and ${schema.proposals.leadId} = ${schema.leads.id} and ${schema.proposals.status} in ('rascunho', 'em_revisao', 'enviada', 'visualizada', 'negociacao', 'aprovada') order by ${schema.proposals.createdAt} desc limit 1)`.mapWith(schema.proposals.beneficiaryCount),
      activeSaleMonthlyValue: sql<string | null>`(select coalesce(nullif(${schema.sales.approvedValue}, 0), ${schema.sales.saleValue}) from ${schema.sales} where ${schema.sales.tenantId} = ${schema.leads.tenantId} and ${schema.sales.leadId} = ${schema.leads.id} and ${schema.sales.status} = 'active' order by ${schema.sales.createdAt} desc limit 1)`,
      activeSaleExists: sql<boolean>`exists (select 1 from ${schema.sales} where ${schema.sales.tenantId} = ${schema.leads.tenantId} and ${schema.sales.leadId} = ${schema.leads.id} and ${schema.sales.status} = 'active')`.mapWith(Boolean),
      corretorId: schema.leads.corretorId,
      branchId: schema.leads.branchId,
      planId: schema.leads.planId,
      motivoPerda: schema.leads.motivoPerda,
      lossCategory: schema.leads.lossCategory,
      slaBreachedAt: schema.leads.slaBreachedAt,
      firstContactLatencySeconds: schema.leads.firstContactLatencySeconds,
      consentimentoLgpd: schema.leads.consentimentoLgpd,
      createdAt: schema.leads.createdAt,
      assignedAt: schema.leads.assignedAt,
      serviceStartedAt: schema.leads.serviceStartedAt,
      stageEnteredAt: schema.leads.stageEnteredAt,
      stageHoldUntil: schema.leads.stageHoldUntil,
      corretorNome: schema.user.name,
      corretorImage: schema.user.image,
      branchNome: schema.branches.name,
      productName: schema.carrierPlans.name,
      // The plantão that handed the lead out ("PME", "PRESENCIAL TARDE").
      dutyScheduleName: schema.unitDutySchedules.name,
      // Perfil 1:1 (28/11/2026): 1º contato e fila na faixa e nos dados do lead.
      firstContactAt: schema.leads.firstContactAt,
      queueName: sql<string | null>`(select ${schema.leadQueues.name} from ${schema.leadQueues} where ${schema.leadQueues.id} = ${schema.leads.queueId} and ${schema.leadQueues.tenantId} = ${schema.leads.tenantId} limit 1)`,
    })
    .from(schema.leads)
    .leftJoin(schema.user, eq(schema.leads.corretorId, schema.user.id))
    .leftJoin(schema.branches, eq(schema.leads.branchId, schema.branches.id))
    .leftJoin(schema.carrierPlans, eq(schema.leads.planId, schema.carrierPlans.id))
    .leftJoin(schema.unitDutySchedules, and(eq(schema.unitDutySchedules.id, schema.leads.dutyScheduleId), eq(schema.unitDutySchedules.tenantId, schema.leads.tenantId)))
    .where(and(
      eq(schema.leads.id, id),
      isNull(schema.leads.deletedAt),
      buildLeadScopeWhere(context),
    ))
    .limit(1);

  if (!lead) notFound();

  const canManageClosingNotices = (context.role === "director" || context.role === "manager")
    && CLOSING_STAGE_STATUSES.has(lead.status)
    && (context.role === "director" || Boolean(context.branchId && lead.branchId === context.branchId))
    && await hasEffectiveCapability({
      tenantId: context.tenantId,
      role: context.role,
      jobTitle: context.jobTitle,
      customRoleId: context.customRoleId ?? null,
      permission: "alterar_status_lead",
    });
  let showClosingNoticesRecoveryAction = false;
  let closingNoticesSummary = "";
  let closingNoticesAllRegistered = false;
  let closingNoticesAllSent = false;
  if (canManageClosingNotices) {
    const directorRecipients = await getClosingDirectorRecipients(context.tenantId);
    const brokerKey = lead.corretorId ? closingStageNoticeKey(lead.id, lead.corretorId) : null;
    const directorKeys = directorRecipients.map((phone) => ({ phone, key: closingDirectorAlertKey(lead.id, phone) }));
    const allKeys = [...(brokerKey ? [brokerKey] : []), ...directorKeys.map(({ key }) => key)];
    const rows = allKeys.length > 0
      ? await db.select({
        idempotencyKey: schema.whatsappOutboundMessages.idempotencyKey,
        status: schema.whatsappOutboundMessages.status,
        sentAt: schema.whatsappOutboundMessages.sentAt,
        queuedAt: schema.whatsappOutboundMessages.queuedAt,
        failedAt: schema.whatsappOutboundMessages.failedAt,
        createdAt: schema.whatsappOutboundMessages.createdAt,
      }).from(schema.whatsappOutboundMessages).where(and(
        eq(schema.whatsappOutboundMessages.tenantId, context.tenantId),
        inArray(schema.whatsappOutboundMessages.idempotencyKey, allKeys),
      )).limit(allKeys.length)
      : [];
    const byKey = new Map(rows.map((row) => [row.idempotencyKey, row as ClosingNoticeAttempt & { idempotencyKey: string }]));
    const congratulations = brokerKey ? byKey.get(brokerKey) ?? null : null;
    const directorAttempts = directorKeys.map(({ phone, key }) => ({
      label: `final ${phone.slice(-4)}`,
      attempt: byKey.get(key) ?? null,
    }));
    const existingKeys = new Set(rows.map((row) => row.idempotencyKey));
    const hasTarget = Boolean(brokerKey) || directorKeys.length > 0;
    showClosingNoticesRecoveryAction = hasTarget;
    closingNoticesAllRegistered = hasTarget && !hasPendingClosingNoticeDelivery({
      brokerKey,
      directorKeys: directorKeys.map(({ key }) => key),
      existingKeys,
    });
    closingNoticesAllSent = Boolean(brokerKey && congratulations?.status === "sent")
      && directorAttempts.length > 0
      && directorAttempts.every(({ attempt }) => attempt?.status === "sent");
    closingNoticesSummary = formatClosingNoticePreview({ congratulations, directorRecipients: directorAttempts });
  }
  if (context.role === "supervisor" && (await getLiteAudience(context)) === "supervisor") {
    const [timeline, supplements, adContext] = await Promise.all([
      getLeadTimeline(id),
      getTeamLeadPresentationSupplements(context, id, lead.corretorId),
      loadBrokerAdContext(context.tenantId, lead),
    ]);
    if (!supplements) notFound();
    const lightLead = buildTeamLeadLightDetail({
      id: lead.id,
      name: lead.nome,
      phone: lead.telefone,
      email: lead.email,
      status: lead.status,
      qualificationStatus: lead.qualificationStatus,
      qualificationState: lead.qualificationState,
      qualificationDetails: lead.qualificationDetails,
      formData: lead.formData,
      consentimentoLgpd: lead.consentimentoLgpd,
      tipo: lead.tipo,
      origem: lead.origem,
      sourceCampaign: lead.sourceCampaign,
      sourceChannel: lead.sourceChannel,
      sourceMetadata: lead.sourceMetadata,
      createdAt: lead.createdAt,
      assignedAt: lead.assignedAt,
      ownerId: lead.corretorId,
      ownerName: lead.corretorNome,
      ownerImage: lead.corretorImage,
      branchName: lead.branchNome,
      planName: lead.productName,
    }, supplements.beneficiaries, adContext);
    return <SupervisorLeadDetail
      lead={{ id: lead.id, name: lead.nome, status: lead.status, ownerId: lead.corretorId, ownerName: lead.corretorNome, ownerImage: lead.corretorImage, productName: lead.productName, assignedAt: lead.assignedAt, branchName: lead.branchNome }}
      lightLead={lightLead}
      requirements={supplements.requirements}
      leadDocuments={supplements.documents}
      conversation={supplements.conversation}
      brokerWhatsAppConnected={supplements.brokerWhatsAppConnected}
      timeline={timeline ?? []}
      now={new Date().toISOString()}
      viewerId={context.userId}
    />;
  }
  const commercialValuesEnabled = (await getSystemSetting(FEATURE_FLAGS.LEAD_COMMERCIAL_VALUES.key)) !== "false";
  const quotePlans = commercialValuesEnabled
    ? await Promise.all([listAvailableCatalogPlans(context), getCachedLegacyPlans(context.tenantId)]).then(([available, legacy]) => [
        ...available.map((plan) => ({ id: plan.planId, name: plan.planName })),
        ...legacy.map((plan) => ({ id: plan.id, name: plan.name })),
      ])
    : [];
  const commercialValues = resolveLeadCommercialValues({
    lead: { monthlyValue: lead.monthlyValue, livesCount: lead.livesCount ?? legacyLeadLivesCount(lead.qualificationDetails) },
    proposalMonthlyValue: lead.proposalMonthlyValue,
    proposalLivesCount: lead.proposalLivesCount,
    activeSaleMonthlyValue: lead.activeSaleMonthlyValue,
  });
  // Lite broker: resolved once per request (cached); the Meta names below only feed the full screen.
  const isLightBroker = context.role === "broker" && (await getExperienceMode(context)) === "LIGHT";
  const saleRegistrationV2Enabled = isLightBroker
    ? (await getSystemSetting(FEATURE_FLAGS.BROKER_SALE_REGISTRATION_V2.key).catch(() => null)) === "true"
    : false;
  // Registrar venda em dois toques: `?registrar-venda=1` abre o registro na tela do lead; chave desligada, é ignorado.
  const openSaleOnLoad = isLightBroker && quickSaleRequested && await isBrokerQuickSaleEnabled();
  const [metaCampaign, metaAd, metaForm] = isLightBroker ? [[], [], []] : await Promise.all([
    lead.metaCampaignId
      ? db.select({ name: schema.metaCampaigns.name }).from(schema.metaCampaigns)
        .where(and(eq(schema.metaCampaigns.tenantId, context.tenantId), eq(schema.metaCampaigns.campaignId, lead.metaCampaignId))).limit(1)
      : Promise.resolve([]),
    lead.metaAdId
      ? db.select({ name: schema.metaAds.name }).from(schema.metaAds)
        .where(and(eq(schema.metaAds.tenantId, context.tenantId), eq(schema.metaAds.adId, lead.metaAdId))).limit(1)
      : Promise.resolve([]),
    lead.metaFormId
      ? db.select({ name: schema.metaLeadForms.name }).from(schema.metaLeadForms)
        .where(and(eq(schema.metaLeadForms.tenantId, context.tenantId), eq(schema.metaLeadForms.formId, lead.metaFormId))).limit(1)
      : Promise.resolve([]),
  ]);
  const metaCampaignName = metaCampaign[0]?.name ?? null;
  const metaAdName = metaAd[0]?.name ?? null;
  const metaFormName = metaForm[0]?.name ?? null;
  const metaLeadDetails = readMetaLeadDisplayDetails(lead.sourceChannel, lead.sourceMetadata);
  const qualificationDetails = readQualificationDetails(lead.qualificationDetails);
  const beneficiaryDetails = formatLeadBeneficiaryDetails(lead.qualificationDetails, qualificationDetails.individualAges);

  // Only the Lite screen shows the redistribution notice: it loads with the rest of that screen.
  const redistributionNoticePromise = isLightBroker
    ? db
      .select({ reason: schema.leadDistributionEvents.reason, createdAt: schema.leadDistributionEvents.createdAt })
      .from(schema.leadDistributionEvents)
      .where(and(
        eq(schema.leadDistributionEvents.tenantId, context.tenantId),
        eq(schema.leadDistributionEvents.leadId, lead.id),
        eq(schema.leadDistributionEvents.previousOwnerId, context.userId),
        eq(schema.leadDistributionEvents.source, "redistribution"),
      ))
      .orderBy(desc(schema.leadDistributionEvents.createdAt))
      .limit(1)
    : Promise.resolve([]);

  // Aguardando retorno (05/11): faixa e "Manter na etapa" para o corretor do lead e a gestão.
  const awaitingPreviousLabel = lead.stageBeforeAwaiting ? (LEAD_STATUS_LABELS[lead.stageBeforeAwaiting] ?? null) : null;
  const canKeepStage = lead.corretorId === context.userId || context.role === "director" || (context.role === "manager" && lead.branchId === context.branchId);
  const awaitingBanner = lead.status === "awaiting_reply" ? <AwaitingReplyBanner leadId={lead.id} previousLabel={awaitingPreviousLabel} canKeep={canKeepStage} /> : null;

  if (isLightBroker) {
    // Phone and e-mail leave the server only after this broker accepted the lead.
    const lightContact = lightContactFields(lead, { status: lead.status, isCurrentBroker: lead.corretorId === context.userId });
    // "De onde veio" (10/11): plano anunciado e o que o cliente viu; nunca nome de campanha, IDs ou verba.
    // O lead já passou pela consulta autorizada acima (escopo do corretor ou oferta pendente para ele).
    const adContextPromise = loadBrokerAdContext(context.tenantId, lead);
    // One wave for the whole Lite screen: the record (?ficha=1) needs the broker's
    // name; the conversation needs the timeline and the WhatsApp mirror.
    const [[redistributionNotice], brokerUserRows, lightBeneficiaries, lightRequirements, lightLeadDocs, lightCarriers, timelineRows, waMessages, lightObservations] = await Promise.all([
      redistributionNoticePromise,
      ficha
        ? db
          .select({ name: schema.user.name })
          .from(schema.user)
          .where(eq(schema.user.id, context.userId))
          .limit(1)
        : Promise.resolve([] as { name: string }[]),
      getLeadBeneficiaries(id),
      getRequirementsForLead(id),
      getLeadDocuments(id),
      db.select({ id: schema.carriers.id, name: schema.carriers.name })
        .from(schema.carriers)
        .where(and(eq(schema.carriers.tenantId, context.tenantId), eq(schema.carriers.status, "active")))
        .orderBy(schema.carriers.name),
      ficha ? Promise.resolve(null) : getLeadTimeline(id),
      // WhatsApp mirror only for the lead's own broker, after accepting it (same rule as the phone).
      !ficha && lightContact.reveal
        ? db.select({ id: schema.whatsappMessages.id, body: schema.whatsappMessages.body, direction: schema.whatsappMessages.direction, sentAt: schema.whatsappMessages.sentAt, senderRole: schema.whatsappMessages.senderRole, mediaKind: schema.whatsappMessages.mediaKind })
          .from(schema.whatsappMessages)
          .where(and(eq(schema.whatsappMessages.tenantId, context.tenantId), eq(schema.whatsappMessages.leadId, lead.id), notStatusBroadcastSql(schema.whatsappMessages.messageId), sql`not (${schema.whatsappMessages.mediaKind} is null and lower(trim(coalesce(${schema.whatsappMessages.body}, ''))) in ('', '[text]'))`, context.role === "broker" ? brokerVisibleMessageCondition(context.userId) : undefined))
          .orderBy(desc(schema.whatsappMessages.sentAt))
          .limit(100)
        : Promise.resolve([]),
      // Histórico de observações (25/11): só para o corretor responsável; a consulta refaz o escopo sozinha.
      lead.corretorId === context.userId
        ? listLeadObservations({ tenantId: context.tenantId, userId: context.userId }, lead.id).catch(() => undefined)
        : Promise.resolve(undefined),
    ]);
    const [brokerUser] = brokerUserRows;
    const adContext = await adContextPromise;

    const lightFormData = readFormData(lead.formData);
    const companyName = (await db.select({ name: schema.tenants.name }).from(schema.tenants).where(eq(schema.tenants.id, context.tenantId)).limit(1))[0]?.name ?? null;
    const greeting = brokerGreeting({
      leadName: lead.nome,
      brokerName: lead.corretorNome,
      companyName,
      tipo: lead.tipo,
      planName: lead.productName,
      ...greetingFactsFromLead({ tipo: lead.tipo, sourceChannel: lead.sourceChannel, sourceMetadata: lead.sourceMetadata, qualificationDetails: lead.qualificationDetails, formData: lead.formData }),
    });

    const lightLead: LightLeadDetailData = {
      contactedStageEnabled: (await getFeatureFlag(FEATURE_FLAGS.LEAD_CONTACTED_STAGE).catch(() => "true")) !== "false",
      id: lead.id,
      nome: lead.nome,
      telefone: lightContact.telefone,
      email: lightContact.email,
      status: lead.status,
      qualificationStatus: lead.qualificationStatus,
      qualificationState: lead.qualificationState,
      corretorId: lead.corretorId,
      corretorNome: lead.corretorNome,
      brokerGreeting: greeting,
      branchName: lead.branchNome,
      summary: qualificationDetails?.resumoAtendimento || qualificationDetails?.resumoNecessidade || null,
      planName: lead.productName,
      livesCount: commercialValues.livesCount,
      hasActiveSale: Boolean(lead.activeSaleExists),
      monthlyValue: commercialValues.monthlyValue == null ? null : String(commercialValues.monthlyValue),
      commercialValueSource: commercialValues.source,
      urgency: qualificationDetails?.urgenciaContratacao || null,
      city: qualificationDetails?.cidade || (typeof (lead.qualificationDetails as Record<string, unknown> | null)?.city === "string" ? String((lead.qualificationDetails as Record<string, unknown>).city) : null),
      // The creation date is when it reached the brokerage; the broker only gets the assignment.
      createdAt: lead.assignedAt ?? lead.createdAt,
      assignedAt: lead.assignedAt,
      dutyName: lead.dutyScheduleName,
      slaFirstContactMinutes: 15,
      observations: lightObservations,
      // Lista da equipe (25/11): o primeiro contato só vira pendência depois do prazo da importação.
      firstContactDueAt: isTeamListLead(lead.sourceChannel) ? importedFirstContactDueAt(lead.assignedAt, importedFirstContactHours(lead.sourceMetadata)) : null,
      isCurrentBroker: lead.corretorId === context.userId,
      tipo: lead.tipo,
      origem: null,
      sourceCampaign: null,
      adContext,
      tipoCnpj: metaLeadDetails.tipoCnpj,
      beneficiaries: lightBeneficiaries.map((b) => ({
        id: b.id,
        name: b.name,
        birthDate: b.birthDate,
        age: b.age,
        cpf: b.cpf,
        hasCpf: b.hasCpf,
        relationship: b.relationship,
        isHolder: b.isHolder,
      })),
      formData: lightFormData,
      consentimentoLgpd: lead.consentimentoLgpd,
      aiIntelligence: (lead.qualificationDetails as Record<string, unknown> | null)?.aiIntelligence ?? null,
      aiPolicyResult: (lead.qualificationDetails as Record<string, unknown> | null)?.aiPolicyResult ?? null,
      aiLastAutoMove: (lead.qualificationDetails as { aiLastAutoMove?: AiAutoMove } | null)?.aiLastAutoMove ?? null,
      aiSalePrompt: aiSalePrompt(lead.status, lead.qualificationDetails),
      clientInfo: (() => {
        const info = buildLeadClientInfo({
          email: lightContact.email,
          tipo: lead.tipo,
          sourceChannel: lead.sourceChannel,
          sourceMetadata: lead.sourceMetadata,
          qualificationDetails: lead.qualificationDetails,
          formData: lead.formData,
        });
        return lightContact.reveal ? info : redactClientInfo(info);
      })(),
      closingOutcome: (() => {
        const outcome = pendingClosingOutcome({ status: lead.status, stageEnteredAt: lead.stageEnteredAt, holdUntil: lead.stageHoldUntil, now: new Date() });
        return { pending: outcome.pending, daysInClosing: outcome.daysInClosing, heldUntil: outcome.heldUntil?.toISOString() ?? null };
      })(),
      redistributionNotice: redistributionNotice ? {
        reason: redistributionNotice.reason,
        createdAt: redistributionNotice.createdAt,
      } : null,
    };

    // Broker app (2026-10-09 chat redesign): the lead is a conversation; ?ficha=1 keeps the full record.
    if (!ficha) {
      const timeline = timelineRows ?? [];
      const intelligence = readLeadIntelligence(lead.qualificationDetails);
      const now = new Date();
      const script = buildLeadConversationScript({
        lead: {
          id: lead.id,
          nome: lead.nome,
          status: lead.status,
          telefone: lightContact.telefone,
          tipo: lead.tipo,
          // The broker never sees the origin or the campaign the lead came from.
          origem: null,
          sourceCampaign: null,
          livesCount: lightLead.livesCount,
          city: lightLead.city,
          urgency: lightLead.urgency,
          summary: lightLead.summary,
          branchName: lead.branchNome,
          dutyName: lead.dutyScheduleName,
          motivoPerda: lead.motivoPerda,
          // The creation date is when it reached the brokerage; the broker only gets the assignment.
          createdAt: lead.assignedAt ?? lead.createdAt,
          assignedAt: lead.assignedAt,
          slaFirstContactMinutes: lightLead.slaFirstContactMinutes ?? 15,
          isCurrentBroker: lightLead.isCurrentBroker,
          potentialSale: isAiPotentialSale(lead.qualificationDetails).isPotentialSale,
          clientInfo: lightLead.clientInfo,
        },
        events: timeline.map((event) => ({ id: event.id, tipo: event.tipo, conteudo: event.conteudo ?? "", userId: event.userId, userName: event.userName, createdAt: event.createdAt })),
        viewerId: context.userId,
        hideArrival: true,
        // The columns beside the chat show the data, the next step and the AI suggestion (no repeats).
        panel: true,
        now,
        whatsappUrl: buildWhatsAppUrl(lightContact.telefone, greeting),
        // Voice notes have no text: they stay in the history as a player.
        messages: waMessages.filter((message) => (message.body || message.mediaKind === "audio") && message.sentAt).map((message) => ({ id: message.id, body: message.body ?? "", direction: message.direction, sentAt: new Date(message.sentAt as Date | string), senderRole: message.senderRole, mediaKind: message.mediaKind })),
        advice: lightContact.reveal ? { nextBestAction: intelligence.nextBestAction, pendingFrom: intelligence.pendingFrom } : null,
      });
      const leadInitials = lead.nome.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toLocaleUpperCase("pt-BR") ?? "").join("") || "?";
      // The whole lead on one screen (2026-10-17): arrival, next step and client data beside the conversation.
      const lastClient = waMessages.find((message) => message.sentAt && !isOutboundMessage(message.direction));
      const lastBroker = waMessages.find((message) => message.sentAt && isOutboundMessage(message.direction) && message.senderRole !== "assistant");
      return (
        <>
        {awaitingBanner}
        <LightLeadDetail
          variant="panel"
          lead={lightLead}
          requirements={lightRequirements.map((req) => ({
            id: req.id,
            name: req.name,
            description: req.description,
            required: Boolean(req.required),
            appliesPerBeneficiary: Boolean(req.appliesPerBeneficiary),
          }))}
          documents={lightLeadDocs.map((doc) => ({ id: doc.id, filename: doc.filename, status: doc.status, category: doc.category, requirementId: doc.requirementId, requirementName: doc.requirementName, beneficiaryId: doc.beneficiaryId }))}
          carriers={lightCarriers}
          activity={{
            lastClientAt: lastClient?.sentAt ? new Date(lastClient.sentAt as Date | string) : null,
            lastBrokerAt: lastBroker?.sentAt ? new Date(lastBroker.sentAt as Date | string) : null,
            nextAction: intelligence.nextBestAction,
            now,
          }}
          conversation={<LeadConversation leadId={lead.id} name={lead.nome} initials={leadInitials} canWrite={lightLead.isCurrentBroker} script={script} />}
          commercialValuesEnabled={commercialValuesEnabled}
          quotePlans={quotePlans}
          saleRegistrationV2Enabled={saleRegistrationV2Enabled}
          openSaleOnLoad={openSaleOnLoad}
        />
        </>
      );
    }

    return (
      <>
      {awaitingBanner}
      <LightLeadDetail
        lead={lightLead}
        brokerName={brokerUser?.name || "Corretor"}
        requirements={lightRequirements.map((req) => ({
          id: req.id,
          name: req.name,
          description: req.description,
          required: Boolean(req.required),
          appliesPerBeneficiary: Boolean(req.appliesPerBeneficiary),
        }))}
        documents={lightLeadDocs.map((doc) => ({
          id: doc.id,
          filename: doc.filename,
          status: doc.status,
          category: doc.category,
          requirementId: doc.requirementId,
          requirementName: doc.requirementName,
          beneficiaryId: doc.beneficiaryId,
        }))}
        carriers={lightCarriers}
        commercialValuesEnabled={commercialValuesEnabled}
        quotePlans={quotePlans}
          saleRegistrationV2Enabled={saleRegistrationV2Enabled}
        openSaleOnLoad={openSaleOnLoad}
      />
      </>
    );
  }
  const formData = readFormData(lead.formData);
  const slaMinutes = Number((await getDatabase().select({ minutes: schema.tenants.slaFirstContactMinutes }).from(schema.tenants).where(eq(schema.tenants.id, context.tenantId)).limit(1))[0]?.minutes ?? 15);
  const elapsedMinutes = Math.max(0, Math.round((getCurrentTimestamp() - lead.stageEnteredAt.getTime()) / 60000));
  const remainingMinutes = Math.max(0, slaMinutes - elapsedMinutes);
  const slaUrgent = remainingMinutes <= Math.max(5, Math.round(slaMinutes * 0.25));

  // CRITICAL: data needed for the page to render
  const [interactions, tasks, leadDocs] = await Promise.all([
    getLeadTimeline(id),
    getDatabase().select({ id: schema.leadTasks.id, title: schema.leadTasks.title, description: schema.leadTasks.description, priority: schema.leadTasks.priority, dueAt: schema.leadTasks.dueAt, completedAt: schema.leadTasks.completedAt, createdAt: schema.leadTasks.createdAt, assignedTo: schema.leadTasks.assignedTo, assigneeName: schema.user.name })
      .from(schema.leadTasks).leftJoin(schema.user, eq(schema.leadTasks.assignedTo, schema.user.id)).where(and(eq(schema.leadTasks.tenantId, context.tenantId), eq(schema.leadTasks.leadId, id)))
      .orderBy(schema.leadTasks.completedAt, schema.leadTasks.dueAt, schema.leadTasks.createdAt),
    getLeadDocuments(id),
  ]);

  // OPTIONAL: secondary data that can degrade independently
  const [requirementsResult, checklistResult, beneficiariesResult, carriersResult] = await Promise.allSettled([
    getRequirementsForLead(id),
    getLeadDocumentChecklist(id),
    getLeadBeneficiaries(id),
    getDatabase().select({ id: schema.carriers.id, name: schema.carriers.name })
      .from(schema.carriers)
      .where(and(eq(schema.carriers.tenantId, context.tenantId), eq(schema.carriers.status, "active")))
      .orderBy(schema.carriers.name),
  ]);
  const requirements = requirementsResult.status === "fulfilled" ? requirementsResult.value : [];
  const checklist = checklistResult.status === "fulfilled" ? checklistResult.value : [];
  const beneficiaries = beneficiariesResult.status === "fulfilled" ? beneficiariesResult.value : [];
  const carriers = carriersResult.status === "fulfilled" ? carriersResult.value : [];
  // Director and manager register the sale of a broker's lead (04/11); the broker keeps the status selector.
  // Convertido pela IA sem venda registrada (10/11): corretor e gestão completam o "Registrar venda".
  const aiSalePending = aiSaleRegistrationPending(lead.status, lead.qualificationDetails);
  const salePrompt = aiSalePrompt(lead.status, lead.qualificationDetails);
  const salePromptCopy = salePrompt ? aiSalePromptCopy(salePrompt) : null;
  const canRegisterSaleForBroker = canManagementRegisterSale({ role: context.role, userId: context.userId, branchId: context.branchId, lead: { corretorId: lead.corretorId, branchId: lead.branchId, status: lead.status }, aiSalePending })
    && (await cargoAllowsRegisterSale(context));
  const saleDocuments = leadDocs.map((document) => ({ id: document.id, filename: document.filename, status: document.status }));

  if (!interactions) notFound();


  const brokers = (context.role === "manager" || context.role === "director") && lead.branchId
    ? await getDatabase().select({ id: schema.user.id, name: schema.user.name }).from(schema.tenantMemberships)
      .innerJoin(schema.user, eq(schema.tenantMemberships.userId, schema.user.id))
      .where(and(eq(schema.tenantMemberships.tenantId, context.tenantId), eq(schema.tenantMemberships.branchId, lead.branchId!), eq(schema.tenantMemberships.role, "broker"), eq(schema.tenantMemberships.jobTitle, "broker"), eq(schema.tenantMemberships.status, "active"), eq(schema.user.active, true)))
    : [];

  const isManagement = context.role === "manager" || context.role === "director";
  const postSaleEnabled = isManagement && await getFeatureFlag(FEATURE_FLAGS.POST_SALE_AUDIT).catch(() => "false") === "true";
  // Brokers never see when the lead arrived or which campaign/source it came from.
  const isBrokerRole = context.role === "broker";
  const shouldMask = isMarketing && lead.branchId !== context.branchId;

  // A broker sees contact data only as the current owner, after starting the attendance ("distributed"
  // means not started yet). A former owner or a pending offer opens the lead without phone or e-mail.
  const canSeePersonalData = (context.role !== "broker" || (lead.corretorId === context.userId && lead.status !== "distributed")) && !shouldMask;
  const maskedPhone = maskPhone(lead.telefone);
  const maskedEmail = lead.email ? maskEmail(lead.email) : "Não informado";
  const stageRank = LEAD_STATUS_ORDER[lead.status] ?? 0;
  const defaultLeadTab = lead.status === "converted" || lead.status === "lost"
    ? "history"
    : stageRank >= 6
      ? "documents"
      : "service";

  if (shouldMask) {
    lead.nome = maskName(lead.nome);
  }

  // Visual Lite das telas internas (mesma regra do useDirectorLitePage, no servidor): o perfil sai no Lite com as mesmas peças.
  const directorLitePage = await isDirectorLitePageOnServer(context, `/leads/${id}`);
  if (directorLitePage) {
    // Etapa do lead (plano de recuperação §8.1): régua, etapa atual e próximo passo no topo da ficha.
    const leadJourney = await getLeadJourneyRow(context.tenantId, lead.id).catch(() => null);
    const qualDetails = lead.qualificationDetails as { status?: string; score?: number } | null;
    const leadNextBestAction = resolveLeadNextBestAction({
      id: lead.id,
      name: lead.nome,
      status: lead.status,
      qualificationStatus: qualDetails?.status ?? null,
      score: qualDetails?.score ?? null,
      phone: lead.telefone,
      hasSlaBreach: Boolean(lead.slaBreachedAt),
      documentsPendingCount: leadDocs.filter((d) => d.status === "pending" || d.status === "rejected").length,
      documentsApprovedCount: leadDocs.filter((d) => d.status === "approved").length,
      totalDocumentsRequired: leadDocs.length,
      hasCompletedSale: lead.status === "converted",
      firstContactCompleted: lead.status !== "new" && lead.status !== "distributed",
    }, context.role, context.jobTitle);
    // Perfil 1:1 (28/11/2026): mensagens recentes do WhatsApp e cotações para a linha do tempo e a faixa de números.
    const [recentMessages, quotesCountRows] = await Promise.all([
      hasPermission(context.role, "acessar_conversas") && !shouldMask
        ? getDatabase().select({ id: schema.whatsappMessages.id, body: schema.whatsappMessages.body, direction: schema.whatsappMessages.direction, sentAt: schema.whatsappMessages.sentAt, senderRole: schema.whatsappMessages.senderRole, mediaKind: schema.whatsappMessages.mediaKind })
          .from(schema.whatsappMessages)
          .where(and(eq(schema.whatsappMessages.tenantId, context.tenantId), eq(schema.whatsappMessages.leadId, lead.id), notStatusBroadcastSql(schema.whatsappMessages.messageId), sql`not (${schema.whatsappMessages.mediaKind} is null and lower(trim(coalesce(${schema.whatsappMessages.body}, ''))) in ('', '[text]'))`))
          .orderBy(desc(schema.whatsappMessages.sentAt))
          .limit(60)
          .catch(() => [])
        : Promise.resolve([]),
      getDatabase().select({ total: sql<number>`count(*)::int` }).from(schema.quotes).where(and(eq(schema.quotes.tenantId, context.tenantId), eq(schema.quotes.leadId, lead.id))).catch(() => [{ total: 0 }]),
    ]);
    const datedMessages = recentMessages.filter((message) => message.sentAt);
    const lastMsg = datedMessages[0];
    const messageEvents: TimelineEvent[] = datedMessages.map((message) => {
      const out = isOutboundMessage(message.direction);
      return {
        id: `wa-${message.id}`,
        type: "msg",
        label: out ? (message.senderRole === "assistant" ? "Atendente virtual" : (lead.corretorNome ?? "Equipe")) : lead.nome,
        text: message.body || (message.mediaKind === "audio" ? "Áudio" : message.mediaKind ? "Anexo" : ""),
        at: new Date(message.sentAt as Date | string).toISOString(),
        by: null,
        dir: out ? "out" : "in",
      };
    });
    const interactionLabel: Record<string, { type: TimelineEvent["type"]; label: string }> = {
      status_change: { type: "stage", label: "Etapa" },
      service_started: { type: "stage", label: "Atendimento iniciado" },
      note: { type: "note", label: "Nota" },
      system_alert: { type: "system", label: "Aviso do sistema" },
      document_upload: { type: "doc", label: "Documento enviado" },
      document_review: { type: "doc", label: "Documento revisado" },
      quote_generated: { type: "quote", label: "Cotação" },
      whatsapp_msg: { type: "msg", label: "WhatsApp" },
    };
    const interactionEvents: TimelineEvent[] = interactions
      // As mensagens vêm do WhatsApp; o registro antigo de mensagem só entra quando não há conversa carregada.
      .filter((interaction) => interaction.tipo !== "whatsapp_msg" || datedMessages.length === 0)
      .map((interaction) => {
        const kind = interactionLabel[interaction.tipo] ?? { type: "system" as const, label: "Registro" };
        const assignment = kind.type === "system" && /atribu|distribu|redistribu/i.test(interaction.conteudo ?? "");
        return {
          id: `int-${interaction.id}`,
          type: assignment ? "assign" : kind.type,
          label: assignment ? "Atribuição" : kind.label,
          text: interaction.conteudo ?? "",
          at: new Date(interaction.createdAt).toISOString(),
          by: interaction.userName ?? null,
        };
      });
    const taskEvents: TimelineEvent[] = tasks.map((task) => ({
      id: `task-${task.id}`,
      type: "task",
      label: task.completedAt ? "Tarefa concluída" : "Tarefa criada",
      text: `${task.title}${task.dueAt && !task.completedAt ? ` · prazo ${new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Sao_Paulo" }).format(task.dueAt).replace(",", " às")}` : ""}`,
      at: (task.completedAt ?? task.createdAt).toISOString(),
      by: task.assigneeName ?? null,
    }));
    // Gestor de unidade (10/11): não abre /leads nem /conversas; o voltar leva para a Equipe.
    const unitManager = isOutsideManagerScope(context.role, context.jobTitle);
    const timelineEvents = [...messageEvents, ...interactionEvents, ...taskEvents].sort((left, right) => right.at.localeCompare(left.at));
    const openTasks = tasks.filter((task) => !task.completedAt);
    const nextOpenTask = [...openTasks].sort((left, right) => (left.dueAt?.getTime() ?? Infinity) - (right.dueAt?.getTime() ?? Infinity))[0] ?? null;
    return (
      <>
        <main className={litePageStyles.page}>
          <LeadPerfil1a1
            now={new Date(getCurrentTimestamp())}
            temperature={qualDetails?.status ?? lead.qualificationStatus ?? null}
            queueName={lead.queueName ?? null}
            dutyScheduleName={lead.dutyScheduleName ?? null}
            firstContactAt={lead.firstContactAt ?? null}
            assignedAt={lead.assignedAt ?? null}
            lastMessage={lastMsg ? { at: new Date(lastMsg.sentAt as Date | string), fromClient: !isOutboundMessage(lastMsg.direction) } : null}
            nextTask={nextOpenTask ? { title: nextOpenTask.title, dueAt: nextOpenTask.dueAt } : null}
            quotesCount={quotesCountRows[0]?.total ?? 0}
            events={timelineEvents}
            canWriteNote={!shouldMask}
            isManagement={isManagement}
            whatsappHref={canSeePersonalData ? buildWhatsAppUrl(lead.telefone, "") : null}
            backHref={unitManager ? "/equipe" : "/leads"}
            backLabel={unitManager ? "Equipe" : "Leads"}
            tabsData={{
              tasks: tasks.map((task) => ({ id: task.id, title: task.title, description: task.description, priority: task.priority, assigneeName: task.assigneeName ?? null, dueAt: task.dueAt?.toISOString() ?? null, completedAt: task.completedAt?.toISOString() ?? null })),
              assignees: brokers,
              documents: { leadId: lead.id, requirements, documents: leadDocs, checklist, beneficiaries: beneficiaries.map((beneficiary) => ({ id: beneficiary.id, name: beneficiary.name, isHolder: beneficiary.isHolder })) },
              quotes: commercialValuesEnabled && !shouldMask ? {
                leadId: lead.id,
                leadName: lead.nome,
                leadPhone: canSeePersonalData ? lead.telefone : null,
                beneficiaryCount: commercialValues.livesCount ?? null,
                plans: quotePlans,
                monthlyValue: commercialValues.monthlyValue == null ? null : String(commercialValues.monthlyValue),
                livesCount: commercialValues.livesCount ?? null,
                commercialValueSource: commercialValues.source ?? null,
                canDeleteQuotes: context.role !== "broker",
              } : null,
              people: { people: beneficiaries, consent: Boolean(lead.consentimentoLgpd) },
            }}
            menuGroups={[
              {
                id: "etapa",
                label: "Etapa",
                content: (lead.corretorId ? (context.userId === lead.corretorId && lead.status !== "distributed") : (context.role !== "broker"))
                  || (lead.status === "awaiting_reply" && canKeepStage)
                  || canDirectorMarkLeadInService({ role: context.role, corretorId: lead.corretorId, status: lead.status })
                  || showClosingNoticesRecoveryAction ? (
                  <>
                    {(lead.corretorId ? (context.userId === lead.corretorId && lead.status !== "distributed") : (context.role !== "broker")) ? (
                      <LeadStatusSelector
                        leadId={lead.id}
                        currentStatus={lead.status}
                        role={context.role}
                        isOwner={context.userId === lead.corretorId}
                        isSameBranch={context.branchId === lead.branchId}
                        qualificationDetails={lead.qualificationDetails}
                        documents={leadDocs.map((document) => ({ id: document.id, filename: document.filename, status: document.status }))}
                        carriers={carriers}
                      />
                    ) : null}
                    {lead.status === "awaiting_reply" && canKeepStage ? <KeepStageButton leadId={lead.id} previousLabel={awaitingPreviousLabel} size="xs" /> : null}
                    {canDirectorMarkLeadInService({ role: context.role, corretorId: lead.corretorId, status: lead.status }) ? <MarkLeadInServiceButton leadId={lead.id} brokerName={lead.corretorNome} /> : null}
                    {showClosingNoticesRecoveryAction ? (
                      <SendClosingNoticesRecoveryButton leadId={lead.id} brokerName={lead.corretorNome} summary={closingNoticesSummary} allRegistered={closingNoticesAllRegistered} allSent={closingNoticesAllSent} />
                    ) : null}
                  </>
                ) : null,
              },
              {
                id: "qualificacao",
                label: "Qualificação",
                content: lead.status !== "distributed" && lead.qualificationState !== "QUALIFIED" && (!lead.qualificationStatus || ["pending", "qualifying"].includes(lead.qualificationStatus))
                  ? <StartQualificationButton leadId={lead.id} leadName={lead.nome} variant="outline" size="xs" />
                  : null,
              },
              { id: "venda", label: "Venda", content: canRegisterSaleForBroker ? <RegisterSaleButton leadId={lead.id} documents={saleDocuments} carriers={carriers} size="xs" /> : null },
              { id: "lgpd", label: "Dados e LGPD", content: context.role === "director" ? <LeadDataSubjectMenu leadId={lead.id} anonymized={isLeadAnonymized(lead)} /> : null },
              { id: "excluir", label: "Excluir", danger: true, content: context.role === "director" ? <DeleteLeadControl leadId={lead.id} leadName={lead.nome} /> : null },
            ].filter((group) => group.content)}
            lead={{
              id: lead.id,
              nome: lead.nome,
              telefone: lead.telefone,
              email: lead.email,
              status: lead.status,
              tipo: lead.tipo,
              origem: lead.origem,
              sourceCampaign: lead.sourceCampaign,
              sourceAd: lead.sourceAd,
              sourceForm: lead.sourceForm,
              sourceChannel: lead.sourceChannel,
              sourceMetadata: lead.sourceMetadata,
              capturedAt: lead.capturedAt,
              createdAt: lead.createdAt,
              metaCampaignId: lead.metaCampaignId,
              metaAdId: lead.metaAdId,
              metaFormId: lead.metaFormId,
              branchNome: lead.branchNome,
              corretorNome: lead.corretorNome,
              corretorId: lead.corretorId,
              motivoPerda: lead.motivoPerda,
              lossCategory: lead.lossCategory,
            }}
            meta={{
              campaignName: metaCampaignName,
              adName: metaAdName,
              formName: metaFormName,
              entry: metaLeadDetails.entry ?? null,
              adsLabel: metaLeadDetails.adsLabel ?? null,
              tipoCnpj: metaLeadDetails.tipoCnpj ?? null,
              tipoPlano: metaLeadDetails.tipoPlano ?? null,
              tipoPlanoStatus: metaLeadDetails.tipoPlanoStatus ?? null,
              operadora: metaLeadDetails.operadora ?? null,
              productLabel: getLeadProductLabel({ tipo: lead.tipo, sourceChannel: lead.sourceChannel, sourceMetadata: lead.sourceMetadata }),
            }}
            qualification={qualificationDetails}
            formData={formData}
            publicFormAnswers={readPublicFormAnswers(lead.sourceChannel, lead.sourceMetadata, lead.formData)}
            canSeePersonalData={canSeePersonalData}
            shouldMask={shouldMask}
            viewerRole={context.role}
            maskedPhone={maskedPhone}
            maskedEmail={maskedEmail}
            stageRank={stageRank}
            defaultTab={defaultLeadTab}
            documentsCount={leadDocs.length}
            openTasksCount={tasks.filter((t) => !t.completedAt).length}
            canAccessConversas={hasPermission(context.role, "acessar_conversas") && !unitManager}
            sla={{
              urgent: slaUrgent,
              label: lead.status === "distributed" ? `SLA: ${remainingMinutes > 0 ? `expira em ${remainingMinutes}min` : "expirado"}` : "SLA em acompanhamento",
            }}
            slots={{
              actions: (
                <>
                  {lead.status !== "distributed" && lead.qualificationState !== "QUALIFIED" && (!lead.qualificationStatus || ["pending", "qualifying"].includes(lead.qualificationStatus)) ? (
                    <StartQualificationButton leadId={lead.id} leadName={lead.nome} variant="outline" size="xs" />
                  ) : null}
                  {context.role === "director" ? <DeleteLeadControl leadId={lead.id} leadName={lead.nome} /> : null}
                  {/* Pedido do titular (LGPD, 26/11): exportar e anonimizar, só o diretor; as actions conferem papel e empresa. */}
                  {context.role === "director" ? <LeadDataSubjectMenu leadId={lead.id} anonymized={isLeadAnonymized(lead)} /> : null}
                  {canDirectorMarkLeadInService({ role: context.role, corretorId: lead.corretorId, status: lead.status }) ? (
                    <MarkLeadInServiceButton leadId={lead.id} brokerName={lead.corretorNome} />
                  ) : null}
                  {showClosingNoticesRecoveryAction ? (
                    <SendClosingNoticesRecoveryButton
                      leadId={lead.id}
                      brokerName={lead.corretorNome}
                      summary={closingNoticesSummary}
                      allRegistered={closingNoticesAllRegistered}
                      allSent={closingNoticesAllSent}
                    />
                  ) : null}
                  {lead.status === "awaiting_reply" && canKeepStage ? <KeepStageButton leadId={lead.id} previousLabel={awaitingPreviousLabel} size="xs" /> : null}
                  {(lead.corretorId ? (context.userId === lead.corretorId && lead.status !== "distributed") : (context.role !== "broker")) ? (
                    <LeadStatusSelector
                      leadId={lead.id}
                      currentStatus={lead.status}
                      role={context.role}
                      isOwner={context.userId === lead.corretorId}
                      isSameBranch={context.branchId === lead.branchId}
                      qualificationDetails={lead.qualificationDetails}
                      documents={leadDocs.map((document) => ({ id: document.id, filename: document.filename, status: document.status }))}
                      carriers={carriers}
                    />
                  ) : null}
                  {canRegisterSaleForBroker ? <RegisterSaleButton leadId={lead.id} documents={saleDocuments} carriers={carriers} size="xs" /> : null}
                </>
              ),
              nextBestAction: <>{leadJourney ? <LeadJourneyCard journey={leadJourney.journey} /> : null}<NextBestActionCard action={leadNextBestAction} /></>,
              postSale: postSaleEnabled ? <PostSaleLeadCard leadId={lead.id} /> : null,
              saleDetails: <SaleDetailsCard leadId={lead.id} />,
              supervision: isManagement ? (
                <SupervisionPanel
                  leadId={lead.id}
                  currentStatus={lead.status}
                  currentOwner={lead.corretorNome}
                  currentOwnerId={lead.corretorId}
                  assignedAt={lead.assignedAt}
                  stageEnteredAt={lead.stageEnteredAt}
                  serviceStartedAt={lead.serviceStartedAt}
                  brokers={brokers}
                  slaFirstContactMinutes={slaMinutes}
                  tasks={tasks}
                  isLost={lead.status === "lost"}
                  currentUserId={context.userId}
                />
              ) : null,
              insight: (
                <AiInsightLite
                  leadId={lead.id}
                  assessment={(qualificationDetails as any).aiIntelligence}
                  policyResult={(qualificationDetails as any).aiPolicyResult}
                  lastAnalyzedAt={(qualificationDetails as any).aiLastAnalyzedAt}
                  autoMove={(qualificationDetails as any).aiLastAutoMove}
                  leadStatus={lead.status}
                  canManage={context.role !== "broker" || lead.corretorId === context.userId}
                />
              ),
              commercial: commercialValuesEnabled && !shouldMask ? (
                <LeadQuotesSection
                  leadId={lead.id}
                  leadName={lead.nome}
                  leadPhone={canSeePersonalData ? lead.telefone : null}
                  beneficiaryCount={commercialValues.livesCount}
                  plans={quotePlans}
                  monthlyValue={commercialValues.monthlyValue == null ? null : String(commercialValues.monthlyValue)}
                  livesCount={commercialValues.livesCount}
                  commercialValueSource={commercialValues.source}
                  canDeleteQuotes={context.role !== "broker"}
                />
              ) : null,
              startQualification: <StartQualificationButton leadId={lead.id} leadName={lead.nome} variant="default" size="sm" />,
              person: <PersonRecordDetails kind="lead" hideRegistrationDate={false} createdAt={lead.createdAt} consentimentoLgpd={lead.consentimentoLgpd} dependents={beneficiaries} documentCount={leadDocs.length} formData={formData} />,
              beneficiaries: <BeneficiariesSection leadId={lead.id} contactName={lead.nome} initialBeneficiaries={beneficiaries} />,
              chat: hasPermission(context.role, "acessar_conversas") ? <LeadChat leadId={lead.id} phone={canSeePersonalData ? lead.telefone : null} /> : null,
              documents: <LeadDocumentsSection leadId={lead.id} requirements={requirements} documents={leadDocs} checklist={checklist} beneficiaries={beneficiaries.map((beneficiary) => ({ id: beneficiary.id, name: beneficiary.name, isHolder: beneficiary.isHolder }))} />,
              timeline: <LeadTimeline leadId={lead.id} interactions={interactions} viewerId={context.userId} />,
              tasks: <LeadTasks assignees={brokers} leadId={lead.id} tasks={tasks.map((task) => ({ ...task, dueAt: task.dueAt?.toISOString() ?? null, completedAt: task.completedAt?.toISOString() ?? null }))} />,
            }}
          />
        </main>
      </>
    );
  }

  return (
    <>
      <DashboardHeader breadcrumb="Operação comercial" title="Perfil do Lead" />
      <main className="mx-auto flex min-h-full w-full max-w-[1400px] flex-col gap-5 bg-background p-(--mobile-page-padding) sm:gap-6 sm:p-6 lg:p-8">

        {/* Profile Cover & Header Card */}
        <Card variant="overview" className="border-border/60 bg-card/80 p-5 shadow-none dark:border-border/80 dark:bg-card sm:p-6" data-onboarding="lead-profile">
          <div className="flex flex-col gap-5 xl:flex-row xl:items-center xl:justify-between">
            <div className="flex items-start gap-4">
              <UserAvatar seed={lead.email || lead.nome} name={lead.nome} className="size-12 rounded-[var(--radius-card)] shrink-0 border border-border/50" />

              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className={`truncate text-xl font-bold tracking-tight text-foreground sm:text-2xl ${shouldMask ? "blur-[3px] select-none" : ""}`}>
                    {lead.nome}
                  </h1>
                  <Badge variant={lead.status === "lost" ? "destructive" : "outline"} className="capitalize font-medium">
                    {lead.status === "in_contact" ? "Em atendimento" : (LEAD_STATUS_LABELS as Record<string, string>)[lead.status] ?? lead.status}
                  </Badge>
                </div>
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
                  {isBrokerRole ? null : (
                    <>
                      <span>Criado em {new Intl.DateTimeFormat("pt-BR", { dateStyle: "long", timeZone: "America/Sao_Paulo" }).format(lead.createdAt)}</span>
                      <span>•</span>
                    </>
                  )}
                  <span>Unidade: <strong className="font-semibold text-foreground">{lead.branchNome ?? "Geral / Matriz"}</strong></span>
                </div>
                <div className="flex max-w-full flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  <span className="inline-flex min-w-0 items-center gap-1.5">
                    <Phone className="size-3.5 shrink-0 text-muted-foreground/80" />
                    {canSeePersonalData ? (
                      <a className="truncate text-primary hover:underline font-medium" href={`tel:${lead.telefone.replace(/\D/g, "")}`}>{lead.telefone}</a>
                    ) : maskedPhone}
                  </span>
                  <span className="hidden text-border sm:inline">•</span>
                  <span className="inline-flex min-w-0 items-center gap-1.5">
                    <Share className="size-3 shrink-0 text-muted-foreground/80" />
                    {canSeePersonalData && lead.email ? (
                      <a className="max-w-[220px] truncate text-primary hover:underline font-medium" href={`mailto:${lead.email}`}>{lead.email}</a>
                    ) : canSeePersonalData ? "Não informado" : maskedEmail}
                  </span>
                  {isBrokerRole ? null : (
                    <>
                      <span className="hidden text-border sm:inline">•</span>
                      <span className="inline-flex items-center gap-1.5">
                        <Buildings className="size-3.5 shrink-0 text-muted-foreground/80" />
                        {lead.sourceCampaign || (lead.origem === "manual" ? "Manual" : "Webhook")}
                      </span>
                    </>
                  )}
                  <span className="hidden text-border sm:inline">•</span>
                  <span className="inline-flex items-center gap-1.5">
                    <UserPlus className="size-3.5 shrink-0 text-muted-foreground/80" />
                    {lead.corretorNome ? <BrokerProfileLink brokerId={lead.corretorId} name={lead.corretorNome} viewerRole={context.role} /> : "Aguardando distribuição"}
                  </span>
                </div>
              </div>
            </div>

            {/* Quick Header Actions */}
            <div id="lead-actions" className="flex flex-wrap items-center gap-2 xl:justify-end">
              {hasPermission(context.role, "acessar_conversas") ? (
                <Button className="h-10 text-xs gap-1.5" render={<Link href={`/conversas?leadId=${lead.id}&draft=broker_intro`} />} variant="outline">
                  <ChatCircleText className="size-3.5 text-primary" />
                  Conversas
                </Button>
              ) : null}
              {lead.status !== "distributed" && lead.qualificationState !== "QUALIFIED" && (!lead.qualificationStatus || ["pending", "qualifying"].includes(lead.qualificationStatus)) ? (
                <StartQualificationButton leadId={lead.id} leadName={lead.nome} variant="outline" size="xs" />
              ) : null}
              {context.role === "director" ? <DeleteLeadControl leadId={lead.id} leadName={lead.nome} /> : null}
              {context.role === "broker" && context.userId === lead.corretorId && lead.status === "distributed" && (
                <StartServiceButton leadId={lead.id} />
              )}
              {canDirectorMarkLeadInService({ role: context.role, corretorId: lead.corretorId, status: lead.status }) ? (
                <MarkLeadInServiceButton leadId={lead.id} brokerName={lead.corretorNome} />
              ) : null}
              {showClosingNoticesRecoveryAction ? (
                <SendClosingNoticesRecoveryButton
                  leadId={lead.id}
                  brokerName={lead.corretorNome}
                  summary={closingNoticesSummary}
                  allRegistered={closingNoticesAllRegistered}
                  allSent={closingNoticesAllSent}
                />
              ) : null}
              {lead.status === "awaiting_reply" && canKeepStage ? <KeepStageButton leadId={lead.id} previousLabel={awaitingPreviousLabel} /> : null}
              <Badge className={slaUrgent ? "border-warning/30 bg-warning/[0.08] text-warning" : "border-border/80"} variant="outline">
                {lead.status === "distributed" ? `SLA: ${remainingMinutes > 0 ? `expira em ${remainingMinutes}min` : "expirado"}` : "SLA em acompanhamento"}
              </Badge>
              {/* Render status selector if allowed */}
              {(lead.corretorId
                ? (context.userId === lead.corretorId && lead.status !== "distributed")
                : (context.role !== "broker")) ? (
                <LeadStatusSelector
                  leadId={lead.id}
                  currentStatus={lead.status}
                  role={context.role}
                  isOwner={context.userId === lead.corretorId}
                  isSameBranch={context.branchId === lead.branchId}
                  qualificationDetails={lead.qualificationDetails}
                  documents={leadDocs.map((document) => ({
                    id: document.id,
                    filename: document.filename,
                    status: document.status,
                  }))}
                  carriers={carriers}
                />
              ) : null}
              {canRegisterSaleForBroker ? <RegisterSaleButton leadId={lead.id} documents={saleDocuments} carriers={carriers} /> : null}
              {salePromptCopy && context.userId === lead.corretorId ? (
                <div className="flex w-full flex-col gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3">
                  <p className="text-sm font-medium">{salePromptCopy.title}</p>
                  <p className="text-xs text-muted-foreground">{salePromptCopy.body}</p>
                  <RegisterSaleButton leadId={lead.id} documents={saleDocuments} carriers={carriers} />
                </div>
              ) : null}
            </div>
          </div>
        </Card>

        {/* SLA Diagnostic & Loss Audit Card */}
        {lead.status === "lost" || lead.lossCategory ? (
          <Card className="border-destructive/30 bg-destructive/5 shadow-none">
            <CardHeader className="pb-2">
              <div className="flex items-center gap-2">
                <Badge variant="destructive">
                  {lead.lossCategory === "unattended_sla"
                    ? "Estouro de SLA"
                    : lead.lossCategory === "response_delay"
                      ? "Atraso no Atendimento"
                      : "Lead Perdido"}
                </Badge>
                <CardTitle className="text-sm font-semibold text-foreground">
                  {lead.lossCategory === "unattended_sla"
                    ? "Perda por Falta de Atendimento (SLA Expirado)"
                    : lead.lossCategory === "response_delay"
                      ? "Perda por Demora de Resposta"
                      : "Lead Encerrado sem Venda"}
                </CardTitle>
              </div>
              <CardDescription className="text-xs">
                {lead.motivoPerda ? `Motivo: ${lead.motivoPerda}` : "Atendimento não iniciado a tempo ou sem resposta oportuna ao cliente."}
              </CardDescription>
            </CardHeader>
          </Card>
        ) : null}

        {/* Main operational 2-column layout */}
        <div className="grid min-w-0 gap-6 xl:grid-cols-[minmax(0,1fr)_340px] xl:items-start">
          <section className="min-w-0 space-y-6">
            {(() => {
              const qualDetails = lead.qualificationDetails as { status?: string; score?: number } | null;
              const leadActionCtx: LeadActionContext = {
                id: lead.id,
                name: lead.nome,
                status: lead.status,
                qualificationStatus: qualDetails?.status ?? null,
                score: qualDetails?.score ?? null,
                phone: lead.telefone,
                hasSlaBreach: Boolean(lead.slaBreachedAt),
                documentsPendingCount: leadDocs.filter((d) => d.status === "pending" || d.status === "rejected").length,
                documentsApprovedCount: leadDocs.filter((d) => d.status === "approved").length,
                totalDocumentsRequired: leadDocs.length,
                hasCompletedSale: lead.status === "converted",
                firstContactCompleted: lead.status !== "new" && lead.status !== "distributed",
              };
              const leadNextBestAction = resolveLeadNextBestAction(leadActionCtx, context.role, context.jobTitle);
              return <NextBestActionCard action={leadNextBestAction} className="mb-2" />;
            })()}

            <Tabs defaultValue={defaultLeadTab} variant="segment" className="min-h-0 min-w-0 gap-5 overflow-hidden">
              <TabsList aria-label="Etapas do atendimento" id="tabs-lead-page" className="flex h-auto w-full snap-x snap-mandatory flex-nowrap gap-1 overflow-x-auto rounded-[var(--radius-card)] border border-border/60 bg-muted/20 p-1.5">
                <TabsTrigger value="service" className="min-h-(--mobile-touch-target) min-w-[130px] shrink-0 snap-start justify-start px-3 py-2 text-left sm:flex-1">
                  <span className="flex flex-col items-start gap-0.5">
                    <span className="font-semibold text-xs">Atendimento</span>
                    <span className="text-[11px] font-normal text-muted-foreground">Contato & Operação</span>
                  </span>
                </TabsTrigger>
                <TabsTrigger value="documents" disabled={stageRank < 5} className="min-h-(--mobile-touch-target) min-w-[130px] shrink-0 snap-start justify-start px-3 py-2 text-left sm:flex-1">
                  {stageRank < 5 ? <LockKey className="size-3.5 text-muted-foreground mr-1 shrink-0" /> : null}
                  <span className="flex flex-col items-start gap-0.5">
                    <span className="font-semibold text-xs">Documentos {leadDocs.length > 0 ? `(${leadDocs.length})` : ""}</span>
                    <span className="text-[11px] font-normal text-muted-foreground">Análise cadastral</span>
                  </span>
                </TabsTrigger>
                <TabsTrigger value="history" className="min-h-(--mobile-touch-target) min-w-[130px] shrink-0 snap-start justify-start px-3 py-2 text-left sm:flex-1">
                  <span className="flex flex-col items-start gap-0.5">
                    <span className="font-semibold text-xs">Histórico</span>
                    <span className="text-[11px] font-normal text-muted-foreground">Linha do tempo</span>
                  </span>
                </TabsTrigger>
                <TabsTrigger value="tasks" className="min-h-(--mobile-touch-target) min-w-[130px] shrink-0 snap-start justify-start px-3 py-2 text-left sm:flex-1">
                  <span className="flex flex-col items-start gap-0.5">
                    <span className="font-semibold text-xs">Tarefas ({tasks.filter(t => !t.completedAt).length})</span>
                    <span className="text-[11px] font-normal text-muted-foreground">Próximas ações</span>
                  </span>
                </TabsTrigger>
              </TabsList>

              <TabsContent value="service" className="mt-4 space-y-5">
                {postSaleEnabled ? <PostSaleLeadCard leadId={lead.id} /> : null}
                <SaleDetailsCard leadId={lead.id} />
                {isManagement && (
                  <SupervisionPanel
                    leadId={lead.id}
                    currentStatus={lead.status}
                    currentOwner={lead.corretorNome}
                    currentOwnerId={lead.corretorId}
                    assignedAt={lead.assignedAt}
                    stageEnteredAt={lead.stageEnteredAt}
                    serviceStartedAt={lead.serviceStartedAt}
                    brokers={brokers}
                    slaFirstContactMinutes={slaMinutes}
                    tasks={tasks}
                    isLost={lead.status === "lost"}
                    currentUserId={context.userId}
                  />
                )}
                {!isManagement && (
                  <LeadActionHub
                    hasPendingDocuments={leadDocs.some((document) => document.status === "pending" || document.status === "rejected")}
                    leadId={lead.id}
                    currentOwner={lead.corretorNome}
                    nextTask={(() => { const task = tasks.find((item) => !item.completedAt); return task ? { title: task.title, dueAt: task.dueAt?.toISOString() ?? null, priority: task.priority, assigneeName: task.assigneeName } : null; })()}
                    status={lead.status}
                    isOwner={context.userId === lead.corretorId}
                    phone={canSeePersonalData ? lead.telefone : null}
                    canSeePersonalData={canSeePersonalData}
                    canAccessConversas={
                      hasPermission(context.role, "acessar_conversas") && brokerInternalChatEnabled
                    }
                    showFeedback={context.role === "broker" && context.userId === lead.corretorId && lead.status !== "lost" && lead.status !== "converted"}
                  />
                )}

                <AiConversationInsightCard
                  leadId={lead.id}
                  assessment={(qualificationDetails as any).aiIntelligence}
                  policyResult={(qualificationDetails as any).aiPolicyResult}
                  lastAnalyzedAt={(qualificationDetails as any).aiLastAnalyzedAt}
                  autoMove={(qualificationDetails as any).aiLastAutoMove}
                  leadStatus={lead.status}
                  canManage={context.role !== "broker" || lead.corretorId === context.userId}
                />

                <Card className="border-amber-500/20 bg-amber-500/5 shadow-none">
                  <CardHeader className="pb-3">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <CardTitle className="text-sm font-semibold flex items-center gap-1.5 text-foreground">
                          Qualificação por Agente de IA
                        </CardTitle>
                        <CardDescription className="text-xs">
                          Ideal para leads antigos ou importados. Clique para disparar o template oficial de qualificação no WhatsApp.
                        </CardDescription>
                      </div>
                      <StartQualificationButton leadId={lead.id} leadName={lead.nome} variant="default" size="sm" />
                    </div>
                  </CardHeader>
                </Card>

                {(qualificationDetails.numberOfLives || qualificationDetails.averageAge || qualificationDetails.individualAges || beneficiaryDetails.value) && (
                  <Card className="border-border/60 bg-card/80 shadow-none dark:border-border dark:bg-card">
                    <CardHeader className="pb-3">
                      <CardTitle className="text-sm">Dados da qualificação</CardTitle>
                      <CardDescription>Dados coletados pelo agente, separados entre atendimento individual e empresarial.</CardDescription>
                    </CardHeader>
                    <CardContent className="grid gap-3 text-sm sm:grid-cols-3">
                      <div><p className="text-xs text-muted-foreground">Vidas</p><p className="mt-1 font-medium">{qualificationDetails.numberOfLives ?? "Não informado"}</p></div>
                      {lead.tipo === "PME" ? (
                        qualificationDetails.individualAges
                          ? <div><p className="text-xs text-muted-foreground">Idades do grupo</p><p className="mt-1 font-medium">{qualificationDetails.individualAges}</p></div>
                          : <div><p className="text-xs text-muted-foreground">Média de idade do grupo</p><p className="mt-1 font-medium">{qualificationDetails.averageAge ? `${qualificationDetails.averageAge} anos` : "Não informada"}</p></div>
                      ) : (
                        <div><p className="text-xs text-muted-foreground">{beneficiaryDetails.label}</p><p className="mt-1 font-medium">{beneficiaryDetails.value ?? qualificationDetails.individualAges ?? "Não informadas"}</p></div>
                      )}
                      {lead.tipo !== "PME" && beneficiaryDetails.raw ? <div><p className="text-xs text-muted-foreground">O cliente escreveu:</p><p className="mt-1 font-medium">{beneficiaryDetails.raw}</p></div> : null}
                      <div><p className="text-xs text-muted-foreground">Tipo de atendimento</p><p className="mt-1 font-medium">{metaLeadDetails.tipoPlanoStatus === "not_provided" ? "Não informado" : lead.tipo === "PME" ? "Empresa / PME" : lead.tipo === "PJ" ? "Pessoa jurídica" : "Pessoa física"}</p></div>
                      {qualificationDetails.neighborhood ? <div><p className="text-xs text-muted-foreground">Bairro</p><p className="mt-1 font-medium">{qualificationDetails.neighborhood}</p></div> : null}
                      {qualificationDetails.currentPlan ? <div><p className="text-xs text-muted-foreground">Plano atual</p><p className="mt-1 font-medium">{qualificationDetails.currentPlan}</p></div> : null}
                    </CardContent>
                  </Card>
                )}

                {/* ── Dados adicionais do formulário (PF / PME) ──────────────── */}
                {(lead.tipo === "PF" && (formData.dependentes || formData.mediaIdades)) && (
                  <Card className="border-border/60 bg-card/80 shadow-none dark:border-border dark:bg-card">
                    <CardHeader className="pb-3">
                      <CardTitle className="text-sm">Dados informados no cadastro</CardTitle>
                      <CardDescription>Informações adicionais coletadas durante a criação do lead.</CardDescription>
                    </CardHeader>
                    <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
                      {formData.dependentes && (
                        <div><p className="text-xs text-muted-foreground">Dependentes</p><p className="mt-1 font-medium">{formData.dependentes}</p></div>
                      )}
                      {formData.mediaIdades && (
                        <div><p className="text-xs text-muted-foreground">Média de idades</p><p className="mt-1 font-medium">{formData.mediaIdades} anos</p></div>
                      )}
                    </CardContent>
                  </Card>
                )}
                {(lead.tipo === "PME" && (formData.razaoSocial || formData.cnpj || formData.funcionarios)) && (
                  <Card className="border-border/60 bg-card/80 shadow-none dark:border-border dark:bg-card">
                    <CardHeader className="pb-3">
                      <CardTitle className="text-sm">Dados da empresa (PME)</CardTitle>
                      <CardDescription>Informações da pessoa jurídica contratante.</CardDescription>
                    </CardHeader>
                    <CardContent className="grid gap-3 text-sm sm:grid-cols-3">
                      {formData.razaoSocial && (
                        <div><p className="text-xs text-muted-foreground">Razão social</p><p className="mt-1 font-medium">{formData.razaoSocial}</p></div>
                      )}
                      {formData.cnpj && (
                        <div><p className="text-xs text-muted-foreground">CNPJ</p><p className="mt-1 font-medium">{formData.cnpj}</p></div>
                      )}
                      {formData.funcionarios && (
                        <div><p className="text-xs text-muted-foreground">Funcionários</p><p className="mt-1 font-medium">{formData.funcionarios}</p></div>
                      )}
                    </CardContent>
                  </Card>
                )}

                {/* ── Origem Meta Ads ──────────────── */}
                {!isBrokerRole && (lead.origem === "webhook" || lead.sourceCampaign || lead.metaCampaignId) && (
                  <Card className="border-primary/20 bg-primary/8 shadow-none">
                    <CardHeader className="pb-2">
                      <div className="flex items-center gap-2">
                        <span className="flex size-6 items-center justify-center rounded-[var(--radius-card)] bg-primary text-primary-foreground text-xs font-semibold">f</span>
                        <CardTitle className="text-sm font-semibold">Origem Meta Ads</CardTitle>
                      </div>
                      <CardDescription className="text-xs">Rastreabilidade completa do anúncio até este lead.</CardDescription>
                    </CardHeader>
                    <CardContent className="grid gap-3 text-xs sm:grid-cols-3 pt-2">
                      <div><p className="text-muted-foreground">Origem</p><p className="font-semibold text-foreground mt-0.5">Meta Ads (Lead Ads / Click to WhatsApp)</p></div>
                      <div><p className="text-muted-foreground">Campanha</p><p className="font-semibold text-foreground mt-0.5">{metaCampaignName || lead.sourceCampaign || lead.metaCampaignId || "Campanha Meta"}</p>{lead.metaCampaignId && metaCampaignName ? <p className="font-mono text-[10px] text-muted-foreground">ID: {lead.metaCampaignId}</p> : null}</div>
                      <div><p className="text-muted-foreground">Anúncio</p><p className="font-semibold text-foreground mt-0.5">{metaAdName || lead.sourceAd || lead.metaAdId || "Anúncio Padrão"}</p>{lead.metaAdId && metaAdName ? <p className="font-mono text-[10px] text-muted-foreground">ID: {lead.metaAdId}</p> : null}</div>
                      {metaLeadDetails.entry === "whatsapp" ? <div><p className="text-muted-foreground">Entrada</p><p className="font-semibold text-foreground mt-0.5">WhatsApp (anúncio){metaLeadDetails.adsLabel ? ` · ${metaLeadDetails.adsLabel}` : ""}</p></div> : <div><p className="text-muted-foreground">Formulário</p><p className="font-semibold text-foreground mt-0.5">{metaFormName || lead.sourceForm || lead.metaFormId || "Formulário Direct"}</p>{lead.metaFormId && metaFormName ? <p className="font-mono text-[10px] text-muted-foreground">ID: {lead.metaFormId}</p> : null}</div>}
                      {metaLeadDetails.tipoCnpj ? <div><p className="text-muted-foreground">Tipo de CNPJ</p><p className="font-semibold text-foreground mt-0.5">{metaLeadDetails.tipoCnpj}</p></div> : null}
                      {metaLeadDetails.tipoPlano ? <div><p className="text-muted-foreground">Plano / Produto</p><p className="font-semibold text-foreground mt-0.5">{metaLeadDetails.tipoPlano}</p></div> : metaLeadDetails.tipoPlanoStatus === "not_provided" ? <div><p className="text-muted-foreground">Plano / Produto</p><p className="font-semibold text-foreground mt-0.5">{getLeadProductLabel({ tipo: lead.tipo, sourceChannel: lead.sourceChannel, sourceMetadata: lead.sourceMetadata })}</p></div> : null}
                      {metaLeadDetails.operadora ? <div><p className="text-muted-foreground">Operadora</p><p className="font-semibold text-foreground mt-0.5">{metaLeadDetails.operadora}</p></div> : null}
                      <div><p className="text-muted-foreground font-medium">Data de Captura</p><p className="font-mono text-foreground mt-0.5">{lead.capturedAt ? new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(lead.capturedAt) : new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(lead.createdAt)}</p></div>
                    </CardContent>
                  </Card>
                )}

                <div className="grid gap-4 lg:grid-cols-2">
                  <PersonRecordDetails kind="lead" hideRegistrationDate={isBrokerRole} createdAt={lead.createdAt} consentimentoLgpd={lead.consentimentoLgpd} dependents={beneficiaries} documentCount={leadDocs.length} formData={formData} />
                  <BeneficiariesSection leadId={lead.id} contactName={lead.nome} initialBeneficiaries={beneficiaries} />
                </div>

                {commercialValuesEnabled && !shouldMask ? (
                  <LeadQuotesSection
                    leadId={lead.id}
                    leadName={lead.nome}
                    leadPhone={canSeePersonalData ? lead.telefone : null}
                    beneficiaryCount={commercialValues.livesCount}
                    plans={quotePlans}
                    monthlyValue={commercialValues.monthlyValue == null ? null : String(commercialValues.monthlyValue)}
                    livesCount={commercialValues.livesCount}
                    commercialValueSource={commercialValues.source}
                    canDeleteQuotes={context.role !== "broker"}
                  />
                ) : null}

                {hasPermission(context.role, "acessar_conversas") ? (
                  <LeadChat leadId={lead.id} phone={canSeePersonalData ? lead.telefone : null} />
                ) : null}
              </TabsContent>

              <TabsContent value="documents" className="mt-4">
                <Card className="border-border/60 bg-card/80 shadow-none dark:border-border dark:bg-card" id="documentos">
                  <CardHeader className="pb-3 border-b border-border/40">
                    <CardTitle className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Documentação do atendimento</CardTitle>
                    <CardDescription className="text-xs">Anexe documentos opcionais por titular ou beneficiário. A aprovação é acompanhada pela fila central de Documentos.</CardDescription>
                  </CardHeader>
                  <CardContent className="pt-4">
                    <LeadDocumentsSection leadId={lead.id} requirements={requirements} documents={leadDocs} checklist={checklist} beneficiaries={beneficiaries.map((beneficiary) => ({ id: beneficiary.id, name: beneficiary.name, isHolder: beneficiary.isHolder }))} />
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="history" className="mt-4">
                <Card className="border-border/60 bg-card/80 shadow-none dark:border-border dark:bg-card" data-onboarding="lead-timeline">
                  <CardContent className="pt-6">
                    <LeadTimeline leadId={lead.id} interactions={interactions} viewerId={context.userId} />
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="tasks" className="mt-4" id="tarefas">
                <Card className="border-border/60 bg-card/80 shadow-none dark:border-border dark:bg-card" data-onboarding="create-follow-up">
                  <CardContent className="pt-6">
                    <LeadTasks assignees={context.role === "broker" ? [{ id: context.userId, name: lead.corretorNome ?? "Eu" }] : brokers} leadId={lead.id} tasks={tasks.map((task) => ({ ...task, dueAt: task.dueAt?.toISOString() ?? null, completedAt: task.completedAt?.toISOString() ?? null }))} />
                  </CardContent>
                </Card>
              </TabsContent>
            </Tabs>
          </section>

          {/* Persistent sticky sidebar with lead context */}
          <aside className="space-y-4 xl:sticky xl:top-24">
            <Card className="border-border/60 bg-card/80 shadow-none dark:border-border/80 dark:bg-card">
              <CardHeader className="border-b border-border/60 pb-3">
                <CardTitle className="text-sm font-semibold">Dados do lead</CardTitle>
                <CardDescription className="text-xs">Informações sempre visíveis durante o atendimento.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 pt-4">
                <div className="flex items-start gap-3">
                  <div className="flex size-8 shrink-0 items-center justify-center rounded-[var(--radius-card)] bg-muted text-muted-foreground">
                    <Phone className="size-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Telefone</p>
                    <p className={`mt-0.5 truncate text-sm font-medium ${shouldMask ? "blur-[3px] select-none" : ""}`}>
                      {canSeePersonalData ? (
                        <a className="font-semibold text-primary hover:underline" href={`tel:${lead.telefone.replace(/\D/g, "")}`}>{lead.telefone}</a>
                      ) : maskedPhone}
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <div className="flex size-8 shrink-0 items-center justify-center rounded-[var(--radius-card)] bg-muted text-muted-foreground">
                    <Clock className="size-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">E-mail</p>
                    <p className={`mt-0.5 truncate text-sm font-medium ${shouldMask ? "blur-[3px] select-none" : ""}`}>
                      {canSeePersonalData && lead.email ? (
                        <a className="font-semibold text-primary hover:underline" href={`mailto:${lead.email}`}>{lead.email}</a>
                      ) : canSeePersonalData ? "Não informado" : maskedEmail}
                    </p>
                  </div>
                </div>

                {isBrokerRole ? null : (
                  <div className="flex items-start gap-3">
                    <div className="flex size-8 shrink-0 items-center justify-center rounded-[var(--radius-card)] bg-muted text-muted-foreground">
                      <Share className="size-4" />
                    </div>
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Origem</p>
                      <p className="mt-0.5 text-sm font-medium">{lead.sourceCampaign || (lead.origem === "manual" ? "Manual" : "Webhook")}</p>
                    </div>
                  </div>
                )}

                <div className="flex items-start gap-3">
                  <div className="flex size-8 shrink-0 items-center justify-center rounded-[var(--radius-card)] bg-muted text-muted-foreground">
                    <Buildings className="size-4" />
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Unidade</p>
                    <p className="mt-0.5 text-sm font-semibold text-primary">{lead.branchNome ?? "Geral / Matriz"}</p>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <div className="flex size-8 shrink-0 items-center justify-center rounded-[var(--radius-card)] bg-muted text-muted-foreground">
                    <UserPlus className="size-4" />
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Responsável</p>
                    <p className="mt-0.5 text-sm font-medium">{lead.corretorNome ? <BrokerProfileLink brokerId={lead.corretorId} name={lead.corretorNome} viewerRole={context.role} /> : "Aguardando distribuição"}</p>
                  </div>
                </div>

                {lead.motivoPerda && (
                  <div className="rounded-[var(--radius-card)] border border-destructive/20 bg-destructive/5 p-3 text-xs text-destructive">
                    <p className="font-semibold uppercase tracking-wider text-[10px]">Motivo da perda</p>
                    <p className="mt-1 font-medium">{lead.motivoPerda}</p>
                  </div>
                )}

                {!canSeePersonalData && (
                  <div className="rounded-[var(--radius-card)] border border-amber-300/20 bg-amber-300/5 p-3 text-xs leading-relaxed text-muted-foreground">
                    O telefone e o e-mail serão liberados quando você iniciar o atendimento.
                  </div>
                )}
              </CardContent>
            </Card>
          </aside>
        </div>

      </main>
    </>
  );
}

function maskEmail(email: string) {
  const [local, domain] = email.split("@");
  if (!local || !domain) return "••••";
  return `${local.slice(0, 1)}${"•".repeat(Math.max(2, local.length - 1))}@${domain}`;
}

function readQualificationDetails(value: unknown) {
  const details = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const read = (key: string) => typeof details[key] === "string" || typeof details[key] === "number" ? String(details[key]) : null;
  const validRelations = new Set(["titular", "conjuge", "filho", "pai_mae", "neto", "outro"]);
  const beneficiaries = Array.isArray(details.beneficiarios) ? details.beneficiarios.flatMap((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const record = item as Record<string, unknown>;
    const rawAge = record.idade;
    const age = typeof rawAge === "number" && Number.isFinite(rawAge) ? rawAge : typeof rawAge === "string" && /^\d{1,3}$/.test(rawAge) ? Number(rawAge) : null;
    const rawRelation = typeof record.parentesco === "string" && validRelations.has(record.parentesco) ? record.parentesco : null;
    return [{ age, relation: rawRelation, text: typeof record.texto === "string" ? record.texto : null }];
  }) : [];
  const legacyRelation = typeof details.beneficiaryRelation === "string" ? details.beneficiaryRelation : null;
  return {
    numberOfLives: read("numberOfLives") ?? read("qtdVidas"),
    qtdVidas: read("qtdVidas") ?? read("numberOfLives"),
    averageAge: read("averageAge") ?? read("mediaIdades"),
    individualAges: read("individualAges"),
    cidade: read("cidade") ?? read("city"),
    neighborhood: read("neighborhood"),
    currentPlan: read("currentPlan"),
    resumoAtendimento: read("resumoAtendimento"),
    resumoNecessidade: read("resumoNecessidade"),
    urgenciaContratacao: read("urgenciaContratacao") ?? read("urgency"),
    beneficiaries: beneficiaries.length || !legacyRelation ? beneficiaries : [{ age: null, relation: "outro", text: legacyRelation }],
    beneficiaryRaw: typeof details.beneficiaryRaw === "string" ? details.beneficiaryRaw : legacyRelation,
  };
}

function readFormData(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {} as Record<string, string | null>;
  const data = value as Record<string, unknown>;
  return {
    dependentes: typeof data.dependentes === "string" ? data.dependentes : null,
    mediaIdades: typeof data.mediaIdades === "string" ? data.mediaIdades : null,
    razaoSocial: typeof data.razaoSocial === "string" ? data.razaoSocial : null,
    cnpj: typeof data.cnpj === "string" ? data.cnpj : null,
    funcionarios: typeof data.funcionarios === "string" ? data.funcionarios : null,
  };
}
