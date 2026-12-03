import { isBrokerMyWalletEnabled } from "@/features/customers/broker-my-wallet-flag";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { and, count, eq, inArray, isNull, sql } from "drizzle-orm";
import { AuthorizationError, AuthenticationError } from "@/shared/auth/errors";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { getUserDisplayInfo } from "@/shared/auth/actions";
import { AppShell } from "@/components/app-shell";
import { getManagerUnitSwitch } from "@/features/team/manager-active-unit";
import { ManagerUnitSwitch } from "@/features/team/components/manager-unit-switch";
import { brokerAiAccess } from "@/features/ai-gateway/broker-ai-pilot";
import { canEnterErpRoute } from "@/features/erp/route-access";
import { getErpNavigation } from "@/features/erp/navigation";
import { ContextualIllustrationsProvider } from "@/components/illustrations/contextual-illustration";
import { isLightRouteAllowed } from "@/components/light/light-routes";
import { isManagerRouteAllowed, isOutsideManagerScope, MANAGER_HOME_PATH } from "@/features/manager-scope/manager-routes";
import { getChatRailData } from "@/features/broker-workspace/chat/chat-rail-data";
import { getDatabase, schema } from "@/shared/db";
import { TenantOnboardingDialogLoader } from "@/features/onboarding/components/tenant-onboarding-dialog-loader";
import { DirectorWizardLoader } from "@/features/onboarding/components/director-wizard-loader";
import { RealtimeSyncProvider } from "@/components/providers/realtime-sync-provider";
import { NotificationCountProvider } from "@/components/providers/notification-count-provider";
import { FeedbackToastHandler } from "@/features/leads/components/feedback-toast-handler";
import { InternalChatToastHandler } from "@/features/internal-chat/internal-chat-toast-handler";
import { isInternalChatReady } from "@/features/internal-chat/readiness";
import { PasskeyToastHandler } from "@/components/passkey-toast-handler";
import { RouteOnboardingLoader } from "@/features/onboarding/components/route-onboarding-loader";
import { BrokerAvailabilityOnboardingLoader } from "@/features/broker-availability/components/broker-availability-onboarding-loader";
import { CommandPalette } from "@/components/command-palette";
import { DragScroll } from "@/components/lite/drag-scroll";
import { LiteMobileBar } from "@/components/lite/mobile-bar";
import { SystemFeedbackDrawer } from "@/components/system-feedback-drawer";
import { AgentDrawerProvider } from "@/components/agent-drawer/agent-drawer-provider";
import { AgentDrawer } from "@/components/agent-drawer/agent-drawer";
import { getRealtimeSyncTopic, isRealtimeSyncEnabled } from "@/features/notifications/realtime-sync";

import { getExperienceMode } from "@/features/broker-workspace/experience-mode";
import { isManagerLiteAvailable, isSupervisorLiteAvailable } from "@/features/broker-workspace/lite-audience";
import { isTeamManagementEnabled } from "@/features/team-management-ui/flag";
import { FEATURE_FLAGS } from "@/shared/feature-flags/catalog";
import { getFeatureFlag } from "@/features/system-settings/queries";
import { isAutoSaleEnabled } from "@/features/auto-sale/flag";
import { WhatsAppLinkHandler } from "@/components/whatsapp/whatsapp-link-handler";
import { hasPermission } from "@/shared/auth/permissions";
import { isCleanUiOperationalEnabled } from "@/features/clean-ui/feature";
import { getRouteDefinition } from "@/features/custom-roles/routes";
import { getEffectiveAccess, hasEffectiveRouteAccess } from "@/features/custom-roles/service";
import { canAccessRoute, firstAllowedPath, isAlwaysAllowedPath } from "@/features/custom-roles/effective-access";
import { shouldUseDirectorLiteStyle } from "@/features/director-lite/style-flag";
import { resolveNegotiationsRouteAccess } from "@/features/negotiations/route-access";
import { BrokerProfileViewerProvider } from "@/components/broker-profile-link";
import { getBrokerProfileTeamIds } from "@/features/team/broker-profile-team";
import { canUseCallAncora } from "@/features/call-ancora/visibility";
import { canUseDirectorAgent } from "@/features/agent/access";
import { getTwoFactorPolicy } from "@/features/security/two-factor-policy-server";
import { evaluateTwoFactorRequirement, isTwoFactorSetupPath, TWO_FACTOR_SETUP_HREF } from "@/features/security/two-factor-policy";
import { TwoFactorRequiredNotice } from "@/features/security/components/two-factor-required-notice";

export default async function DashboardLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  let context;
  try {
    context = await getRequiredTenantContext();
  } catch (error) {
    if (error instanceof AuthenticationError) redirect("/login");
    if (error instanceof AuthorizationError) redirect("/access-denied");
    throw error;
  }

  // These request-scoped reads are independent after the authenticated context
  // is resolved. Starting them together keeps client-side route transitions from
  // serializing the shell, preference, branding and pathname lookups.
  const experienceModePromise = getExperienceMode(context);
  const illustrationsPromise = ["director", "broker", "supervisor", "manager"].includes(context.role)
    ? getFeatureFlag(FEATURE_FLAGS.UI_CONTEXTUAL_ILLUSTRATIONS).catch(() => "false")
    : Promise.resolve("false");
  const brokerDutyCalendarFlagPromise = context.role === "broker"
    ? getFeatureFlag(FEATURE_FLAGS.BROKER_DUTY_CALENDAR)
    : Promise.resolve("false");
  const brokerJourneyFlagPromise = context.role === "broker"
    ? getFeatureFlag(FEATURE_FLAGS.BROKER_JOURNEY).catch(() => "false")
    : Promise.resolve("false");
  const brokerNavReorgFlagPromise = context.role === "broker"
    ? getFeatureFlag(FEATURE_FLAGS.BROKER_NAV_REORG).catch(() => FEATURE_FLAGS.BROKER_NAV_REORG.defaultValue)
    : Promise.resolve("false");
  const callAncoraFlagPromise = context.role === "broker"
    ? getFeatureFlag(FEATURE_FLAGS.CALL_ANCORA_VISUAL).catch(() => "false")
    : Promise.resolve("false");
  // Minha carteira (etapa 4a): mesma regra da página /clientes, para o título do header não divergir dela.
  const brokerMyWalletPromise = context.role === "broker"
    ? isBrokerMyWalletEnabled().catch(() => false)
    : Promise.resolve(false);
  // Botão flutuante do Sasá (fase 3): mesma liberação do Sasá com IA (piloto ou flag da empresa).
  const sasaVoicePromise = context.role === "broker"
    ? brokerAiAccess(context.userId).then((access) => access.enabled).catch(() => false)
    : Promise.resolve(false);
  const relationshipFlagPromise = context.role === "broker" || context.role === "supervisor"
    ? getFeatureFlag(FEATURE_FLAGS.RELATIONSHIP_CENTER).catch(() => "false")
    : Promise.resolve("false");
  const welcomeVideoFlagPromise = context.role === "broker"
    ? getFeatureFlag(FEATURE_FLAGS.WELCOME_VIDEO).catch(() => "false")
    : Promise.resolve("false");
  const teamRankingFlagPromise = context.role === "supervisor"
    ? getFeatureFlag(FEATURE_FLAGS.TEAM_RANKING).catch(() => "false")
    : Promise.resolve("false");
  const supervisorLitePromise = isSupervisorLiteAvailable(context);
  const managerLitePromise = isManagerLiteAvailable(context);
  const cleanUiPromise = isCleanUiOperationalEnabled(context.tenantId);
  // Visual Lite das telas internas: chave da empresa + modo normal (fora de um Lite próprio). Ver style-flag.ts.
  const directorLiteStylePromise = shouldUseDirectorLiteStyle(context).catch(() => false);
  // getFeatureFlag reads the shared getSystemSettings bulk cache used by the other layout flags.
  const negotiationsAreaPromise = context.role === "director" || context.role === "manager" || context.role === "supervisor"
    ? getFeatureFlag(FEATURE_FLAGS.NEGOTIATIONS_AREA).catch(() => "false")
    : Promise.resolve("false");
  // Gestor sem unidade: a página do pós-venda nega (escopo da unidade), então a aba nem aparece (20/11).
  const postSaleAuditFlagPromise = context.role === "director" || (context.role === "manager" && Boolean(context.branchId))
    ? getFeatureFlag(FEATURE_FLAGS.POST_SALE_AUDIT).catch(() => "false")
    : Promise.resolve("false");
  // Venda Automatizada (DEC-182): chave por empresa; a aba some com ela desligada.
  const autoSaleFlagPromise = context.role === "director" || context.role === "manager"
    ? isAutoSaleEnabled(context.tenantId).catch(() => false)
    : Promise.resolve(false);
  // Chat interno (30/11/2026): só liga com a chave E as tabelas no banco (SQL 0247). Sem as tabelas, nada de item no
  // menu nem aviso de mensagem: o resto do app segue normal até o SQL ser aplicado.
  const internalTeamChatFlagPromise = getFeatureFlag(FEATURE_FLAGS.INTERNAL_TEAM_CHAT).catch(() => "false")
    .then(async (flag) => (flag === "true" && await isInternalChatReady().catch(() => false) ? "true" : "false"));
  // Exigência de 2FA da equipe (26/11): vem do cache de system_settings, sem consulta a mais.
  const twoFactorPolicyPromise = getTwoFactorPolicy(context.tenantId);
  const headersPromise = headers();
  // Tenant branding, the signed-in user and their membership in one round trip:
  // the layout renders on every navigation and every realtime refresh, and the
  // production pool has only a handful of sockets for the whole team.
  const shellPromise = getDatabase()
    .select({
      tenantName: schema.tenants.name,
      brandColor: schema.tenants.brandColor,
      logoUrl: schema.tenants.logoUrl,
      userName: schema.user.name,
      userEmail: schema.user.email,
      isPlatformAdmin: schema.user.isPlatformAdmin,
      availabilityStatus: schema.tenantMemberships.availabilityStatus,
      leadToastEnabled: schema.tenantMemberships.leadToastEnabled,
      // Exigência de 2FA: o segundo fator (2FA ou chave de acesso) e a entrada na empresa vêm nesta mesma consulta.
      twoFactorEnabled: schema.user.twoFactorEnabled,
      hasPasskey: sql<boolean>`exists (select 1 from ${schema.passkey} where ${schema.passkey.userId} = ${context.userId})`,
      memberSince: schema.tenantMemberships.createdAt,
    })
    .from(schema.tenants)
    .leftJoin(schema.user, eq(schema.user.id, context.userId))
    .leftJoin(
      schema.tenantMemberships,
      and(
        eq(schema.tenantMemberships.tenantId, schema.tenants.id),
        eq(schema.tenantMemberships.userId, context.userId),
      ),
    )
    .where(eq(schema.tenants.id, context.tenantId))
    .limit(1);
  // Started now, not after the redirects below: each one is independent of the others.
  const pathnamePromise = headersPromise.then((list) => list.get("x-pathname") || "");
  // 04/11: papel ∩ cargo. Para quem tem cargo, rota fora do catálogo fica negada (fail closed).
  const effectiveAccessPromise = getEffectiveAccess({
    tenantId: context.tenantId,
    role: context.role,
    jobTitle: context.jobTitle,
    customRoleId: context.customRoleId ?? null,
  });
  const routeAccessPromise = pathnamePromise.then(async (pathname) => {
    const path = pathname.split("?")[0];
    if (path === "" || path === "/call-ancora" || isAlwaysAllowedPath(path)) return true;
    // Supervisor (1/12/2026): as telas da própria equipe são do papel, não do cargo.
    if (context.role === "supervisor") {
      const { isSupervisorOwnTeamPath } = await import("@/features/supervisor-scope/supervisor-routes");
      if (isSupervisorOwnTeamPath(path)) return true;
    }
    return canAccessRoute(await effectiveAccessPromise, getRouteDefinition(path));
  });
  const negotiationsRouteAccessPromise = resolveNegotiationsRouteAccess({
    featureSetting: negotiationsAreaPromise,
    role: context.role,
    getPathname: () => pathnamePromise,
    getCurrentRouteAccess: () => routeAccessPromise,
    checkRouteAccess: () => hasEffectiveRouteAccess({
      tenantId: context.tenantId,
      role: context.role,
      jobTitle: context.jobTitle,
      customRoleId: context.customRoleId ?? null,
      routeKey: "negociacoes",
      fallbackPermission: "ver_dashboard_equipe",
    }).catch(() => false),
  });
  // Leads waiting for this broker to accept: badge on the Fila tab of the app shell.
  const queueBadgeCountPromise = context.role === "broker"
    ? experienceModePromise.then(async (mode) => mode !== "LIGHT" ? 0 : Number((await getDatabase()
      .select({ total: count() })
      .from(schema.leads)
      .where(and(
        eq(schema.leads.tenantId, context.tenantId),
        eq(schema.leads.corretorId, context.userId),
        inArray(schema.leads.status, ["distributed", "new"]),
        isNull(schema.leads.archivedAt),
        isNull(schema.leads.deletedAt),
      )))[0]?.total ?? 0))
    : Promise.resolve(0);
  const realtimeSyncPromise = isRealtimeSyncEnabled();
  const teamManagementPromise = context.role === "manager" ? isTeamManagementEnabled() : Promise.resolve(false);
  // Keep a rejected early start from surfacing as unhandled when a redirect ends the render first.
  routeAccessPromise.catch(() => undefined);
  effectiveAccessPromise.catch(() => undefined);
  negotiationsRouteAccessPromise.catch(() => undefined);
  queueBadgeCountPromise.catch(() => undefined);
  realtimeSyncPromise.catch(() => undefined);
  teamManagementPromise.catch(() => undefined);

  const [
    experienceMode,
    headersList,
    shellRows,
    cleanUiEnabled,
    brokerDutyCalendarFlag,
    brokerJourneyFlag,
    brokerNavReorgFlag,
    relationshipFlag,
    teamRankingFlag,
    supervisorLiteAvailable,
    managerLiteAvailable,
    welcomeVideoFlag,
    directorLiteStyleEnabled,
    negotiationsAreaSetting,
    negotiationsRouteAccess,
    postSaleAuditFlag,
    illustrationsSetting,
    autoSaleFlag,
    internalTeamChatFlag,
    brokerMyWalletFlag,
    callAncoraSetting,
    sasaVoiceEnabled,
    twoFactorPolicy,
  ] = await Promise.all([
    experienceModePromise,
    headersPromise,
    shellPromise,
    cleanUiPromise,
    brokerDutyCalendarFlagPromise,
    brokerJourneyFlagPromise,
    brokerNavReorgFlagPromise,
    relationshipFlagPromise,
    teamRankingFlagPromise,
    supervisorLitePromise,
    managerLitePromise,
    welcomeVideoFlagPromise,
    directorLiteStylePromise,
    negotiationsAreaPromise,
    negotiationsRouteAccessPromise,
    postSaleAuditFlagPromise,
    illustrationsPromise,
    autoSaleFlagPromise,
    internalTeamChatFlagPromise,
    brokerMyWalletPromise,
    callAncoraFlagPromise,
    sasaVoicePromise,
    twoFactorPolicyPromise,
  ]);

  // Flag criada no G0 (feature_team_management_enabled): só libera o item Gestão do gestor Lite.
  const teamManagementFlag = await teamManagementPromise;
  const isLightBroker = context.role === "broker" && experienceMode === "LIGHT";
  // Supervisor Lite (S2): same chrome, team screens only.
  const isLightSupervisor = supervisorLiteAvailable && experienceMode === "LIGHT";
  const isLightManager = managerLiteAvailable && experienceMode === "LIGHT";
  const liteAudience = isLightManager ? "manager" as const : isLightSupervisor ? "supervisor" as const : "broker" as const;
  const initialChatRail = isLightManager ? await getChatRailData() : null;

  const pathname = headersList.get("x-pathname") || "";
  const erpRouteAllowed = await canEnterErpRoute(pathname.split("?")[0]);
  const erpLinks = await getErpNavigation();

  // Exigência de 2FA da equipe: depois da carência, quem não tem 2FA nem chave de acesso só usa as configurações
  // (onde ativa). Sair é do cliente e não passa por aqui. "Ver como" não trava o admin da plataforma.
  const [shellRow] = shellRows;
  const twoFactorRequirement = context.viewAs || !shellRow
    ? { state: "free" as const }
    : evaluateTwoFactorRequirement({
      policy: twoFactorPolicy,
      role: context.role,
      hasTwoFactor: Boolean(shellRow.twoFactorEnabled),
      hasPasskey: Boolean(shellRow.hasPasskey),
      memberSince: shellRow.memberSince,
    });
  if (twoFactorRequirement.state === "blocked" && pathname !== "" && !isTwoFactorSetupPath(pathname)) redirect(TWO_FACTOR_SETUP_HREF);

  if (isLightBroker && brokerJourneyFlag !== "true" && (pathname === "/jornada" || pathname === "/dashboard/c/jornada")) redirect("/dashboard");
  if (isLightBroker || isLightSupervisor || isLightManager) {
    if (!isLightRouteAllowed(pathname, liteAudience) && !erpRouteAllowed && pathname !== "") {
      redirect("/dashboard");
    }
  }

  // Gestor na versão antiga (10/11): só as rotas da gestão da unidade; o resto volta para a equipe.
  if (isOutsideManagerScope(context.role, context.jobTitle) && pathname !== "" && !isManagerRouteAllowed(pathname) && !erpRouteAllowed
    && !(pathname.split("?")[0] === "/call-ancora" && (context.viewAs || process.env.NODE_ENV === "development"))) {
    redirect(MANAGER_HOME_PATH);
  }

  // Supervisor no visual de gestão (1/12/2026): só as rotas da equipe dele; o resto volta para o Início da equipe.
  if (context.role === "supervisor" && pathname !== "" && !erpRouteAllowed) {
    const [{ isSupervisorManagementShell }, { isSupervisorRouteAllowed, SUPERVISOR_HOME_PATH }] = await Promise.all([
      import("@/features/broker-workspace/lite-audience"),
      import("@/features/supervisor-scope/supervisor-routes"),
    ]);
    if (!isSupervisorRouteAllowed(pathname) && await isSupervisorManagementShell(context).catch(() => false)) redirect(SUPERVISOR_HOME_PATH);
  }

  if (!hasPermission(context.role, "acessar_conversas")) {
    if (pathname === "/conversas" || pathname.startsWith("/conversas/")) {
      redirect("/minha-fila");
    }
  }

  if (context.jobTitle === "marketing") {
    const restrictedPrefixes = ["/conversas", "/tarefas", "/documentos", "/clientes", "/vendas", "/checklist", "/minha-fila", "/corretor", "/metas", "/relatorios", "/noc", "/filiais", "/unidades", "/gestor", "/diretor"];
    const isRestricted = restrictedPrefixes.some(prefix => pathname === prefix || pathname.startsWith(prefix + "/"));
    if (isRestricted) {
      redirect("/access-denied");
    }
  }

  if (!(await routeAccessPromise)) {
    // Quem tem cargo sem o Painel cai na primeira tela liberada, não na página de acesso negado.
    const access = await effectiveAccessPromise;
    const destino = access.hasCargo && (pathname === "/dashboard" || pathname === "/") ? firstAllowedPath(access) : null;
    redirect(destino ?? "/access-denied");
  }

  // Supervisor: nome de corretor só vira link para o perfil quando o corretor é da equipe dele.
  const [queueBadgeCount, realtimeSyncEnabled, brokerProfileTeamIds] = await Promise.all([queueBadgeCountPromise, realtimeSyncPromise, getBrokerProfileTeamIds(context)]);

  const [shell] = shellRows;
  const tenant = shell ? { name: shell.tenantName, brandColor: shell.brandColor, logoUrl: shell.logoUrl } : undefined;
  const currentUser = shell && shell.userName !== null ? { name: shell.userName, email: shell.userEmail, isPlatformAdmin: shell.isPlatformAdmin } : undefined;
  const callAncoraVisible = canUseCallAncora({
    role: context.role,
    featureEnabled: callAncoraSetting === "true",
    platformAdmin: Boolean(context.viewAs || currentUser?.isPlatformAdmin),
    development: process.env.NODE_ENV === "development",
  });
  // "Ver como": the real signed-in user is a platform admin (while viewing, context.viewAs says so).
  const viewAsState = {
    canViewAs: Boolean(context.viewAs) || Boolean(currentUser?.isPlatformAdmin),
    viewingAs: context.viewAs ? { name: currentUser?.name ?? "usuário", role: context.role } : null,
  };
  // "Ver como" bloqueia toda chamada POST, inclusive a que o menu usa para buscar o usuário: o menu
  // ficava sem áreas (gestor visto, 29/11). O servidor já entrega o usuário visto.
  const viewAsSidebarUser = context.viewAs ? await getUserDisplayInfo().catch(() => null) : null;
  // Gestor com mais de uma unidade (03/12/2026): seletor de unidade no menu; as telas seguem a unidade escolhida.
  const managerUnits = await getManagerUnitSwitch(context).catch(() => null);
  const membership = shell && shell.availabilityStatus !== null ? { availabilityStatus: shell.availabilityStatus, leadToastEnabled: shell.leadToastEnabled } : undefined;
  // With realtime switched off the server sends no signals; a null topic makes
  // the client fall back to periodic reconciliation instead of trusting a silent channel.
  // Agente IA (24/11): diretor com o agente liberado no cargo e ligado na ficha.
  const agentAllowed = await canUseDirectorAgent(context).catch(() => false);
  const syncTopic = realtimeSyncEnabled
    ? getRealtimeSyncTopic({ tenantId: context.tenantId, userId: context.userId })
    : null;

  return (
    <AgentDrawerProvider>
      <ContextualIllustrationsProvider
        enabled={illustrationsSetting === "true" && (isLightBroker || (context.role === "director" && directorLiteStyleEnabled))}
        assistantAvatarsEnabled={illustrationsSetting === "true" && (isLightBroker || isLightSupervisor || isLightManager || (context.role === "director" && directorLiteStyleEnabled))}
      >
      <AppShell
        viewAs={viewAsState}
        initialSidebarUser={viewAsSidebarUser}
        cleanUiEnabled={cleanUiEnabled}
        directorLiteEnabled={directorLiteStyleEnabled}
        negotiationsEnabled={negotiationsAreaSetting === "true" && negotiationsRouteAccess}
        postSaleAuditEnabled={postSaleAuditFlag === "true"}
        autoSaleEnabled={autoSaleFlag}
        internalChatEnabled={internalTeamChatFlag === "true"}
        erpLinks={erpLinks}
        isLightBroker={isLightBroker || isLightSupervisor || isLightManager}
        liteAudience={liteAudience}
        initialChatRail={initialChatRail}
        queueBadgeCount={queueBadgeCount}
        showQuoteSimulator={isLightBroker}
        journeyEnabled={isLightBroker && brokerJourneyFlag === "true"}
        homeV2Enabled={isLightBroker && brokerNavReorgFlag === "true"}
        callAncoraEnabled={callAncoraVisible}
        unitSwitch={managerUnits ? <ManagerUnitSwitch key={managerUnits.current} options={managerUnits.options} current={managerUnits.current} /> : undefined}
        brokerMyWalletEnabled={isLightBroker && brokerMyWalletFlag}
        welcomeVideoEnabled={isLightBroker && welcomeVideoFlag === "true" && (process.env.WELCOME_VIDEO_TENANT_ID ?? "").split(",").map((id) => id.trim()).filter(Boolean).includes(context.tenantId)}
        teamRankingEnabled={isLightSupervisor && teamRankingFlag === "true"}
        teamManagementEnabled={isLightManager && teamManagementFlag}
        showDutyCalendar={isLightBroker && brokerDutyCalendarFlag === "true"}
        showRelationship={(isLightBroker || isLightSupervisor) && relationshipFlag === "true"}
        sasaVoiceEnabled={isLightBroker && sasaVoiceEnabled}
        branding={{
          tenantName: tenant?.name ?? null,
          brandColor: tenant?.brandColor ?? null,
          logoUrl: tenant?.logoUrl ?? null,
        }}
        user={{
          name: currentUser?.name ?? null,
          email: currentUser?.email ?? null,
          role: context.role,
          jobTitle: context.jobTitle,
          isPlatformAdmin: currentUser?.isPlatformAdmin ?? false,
        }}
        initialAvailability={(membership?.availabilityStatus as "available" | "paused" | "offline") ?? "available"}
      >
        <TenantOnboardingDialogLoader />
        <DirectorWizardLoader />
        {/* Lite audiences skip route and availability onboarding dialogs. */}
        {isLightBroker || isLightSupervisor || isLightManager ? null : <RouteOnboardingLoader />}
        {isLightBroker || isLightSupervisor || isLightManager ? null : <BrokerAvailabilityOnboardingLoader />}
        <RealtimeSyncProvider
          tenantId={context.tenantId}
          userId={context.userId}
          role={context.role}
          syncTopic={syncTopic}
          leadToastEnabled={membership?.leadToastEnabled ?? true}
          leadNoticeStyle={isLightBroker ? "dynamic" : "toast"}
        >
          <NotificationCountProvider userId={context.userId} role={context.role}>
            <FeedbackToastHandler userId={context.userId} />
            <InternalChatToastHandler enabled={internalTeamChatFlag === "true"} />
            <PasskeyToastHandler userId={context.userId} />
            <DragScroll />
            <LiteMobileBar />
            <WhatsAppLinkHandler />
            {/* Aviso "WhatsApp para os leads do plantão a partir de 20/10" removido em 05/11: a conexão agora é pedida
                só ao confirmar presença no plantão (presence-callout). */}
            {!isLightManager && <CommandPalette />}
            {!isLightBroker && !isLightManager && <SystemFeedbackDrawer />}
            {agentAllowed && !isLightBroker && !isLightManager && !isOutsideManagerScope(context.role, context.jobTitle) && <AgentDrawer />}
            <TwoFactorRequiredNotice requirement={twoFactorRequirement} />
            <BrokerProfileViewerProvider viewerRole={context.role} teamBrokerIds={brokerProfileTeamIds}>{children}</BrokerProfileViewerProvider>
          </NotificationCountProvider>
        </RealtimeSyncProvider>
      </AppShell>
      </ContextualIllustrationsProvider>
    </AgentDrawerProvider>
  );
}
