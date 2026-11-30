import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

import {
  createTenantAccessAction,
  resetTenantOperationalDataAction,
  getPurgeJobStatusAction,
  setTenantStatusAction,
  updateCleanUiOperationalLegacyTenantAction,
  updateLiveStatusPilotAction,
  updateBrokerAdContextPilotAction,
  updateAcceptHandoffPilotAction,
  updateDutyShiftReminderPilotAction,
  updateAiAudioTranscriptionAction,
  updateSasaDynamicAiAction,
  updateAgentDirectorWritesAction,
  updateCustomerWaitingModeAction,
  updateQualificationContextAnalysisTenantAction,
  updateQualificationContextAnalysisQueueAction,
  updateMetaLeadAdsPilotAction,
  updateTenantCustomRolesPilotAction,
} from "../../actions";
import { CreateTenantAccessForm } from "./_components/create-tenant-access-form";
import { ResetTenantDataCard } from "./_components/reset-tenant-data-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PlatformAdminHeader } from "@/components/platform-admin-header";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getPlatformTenant, getTenantBranches, getTenantMembers } from "@/features/platform-admin/service";
import { ArrowRight } from "@/components/huge-icons";
import { getSystemSettings } from "@/features/system-settings/queries";
import { directorLiteStyleSettingKey } from "@/features/director-lite/style-flag";
import { liveStatusSettingKey } from "@/features/live-status/flag";
import { brokerAdContextSettingKey } from "@/features/leads/broker-ad-context-flag";
import { acceptHandoffSettingKey } from "@/features/broker-workspace/whatsapp-handoff/flag";
import { customerWaitingSettingKey, parseCustomerWaitingMode } from "@/features/customer-waiting/flag";
import { dutyShiftReminderSettingKey } from "@/features/lead-distribution/duty-shift-reminder-flag";
import { aiAudioTranscriptionSettingKey } from "@/features/ai-agent/audio-transcription/flag";
import { sasaDynamicAiSettingKey } from "@/features/sasa/dynamic-ai-flag";
import { agentDirectorWritesSettingKey } from "@/features/agent/settings";
import { AutoSaleSuperAdminCard } from "@/features/auto-sale/components/super-admin-card";
import { qualificationContextAnalysisSettingKeys } from "@/features/ai-agent/qualification-context-analysis-settings";
import { CLEAN_UI_FEATURE, getCleanUiOperationalLegacyTenantIds } from "@/features/clean-ui/feature";
import { getMetaLeadAdsPilotTenantIds } from "@/features/communication-channels/meta-lead-ads-platform";
import { getDatabase, schema } from "@/shared/db";
import { eq } from "drizzle-orm";

const roleLabel = { director: "Diretor", manager: "Gestor", supervisor: "Supervisor", broker: "Corretor" } as const;

type MissingRelationError = { code?: string; cause?: { code?: string } };

function isMissingCustomRolesSchema(error: unknown) {
  if (!error || typeof error !== "object") return false;
  const databaseError = error as MissingRelationError;
  return databaseError.code === "42P01" || databaseError.cause?.code === "42P01";
}

async function getCustomRolesPilotState(tenantId: string) {
  try {
    const [setting] = await getDatabase()
      .select({ enabled: schema.tenantCustomRoleSettings.enabled })
      .from(schema.tenantCustomRoleSettings)
      .where(eq(schema.tenantCustomRoleSettings.tenantId, tenantId))
      .limit(1);

    return { available: true, enabled: setting?.enabled === true };
  } catch (error) {
    if (isMissingCustomRolesSchema(error)) return { available: false, enabled: false };
    throw error;
  }
}

function operationalState(globalEnabled: boolean, tenantEnabled: boolean) {
  if (globalEnabled && tenantEnabled) return { label: "Disponível", variant: "success" as const };
  if (tenantEnabled) return { label: "Aguardando liberação global", variant: "warning" as const };
  return { label: "Não liberado", variant: "outline" as const };
}

export default async function SuperAdminTenantDetailPage({
  params,
}: {
  params: Promise<{ tenantId: string }>;
}) {
  const { tenantId: rawTenantId } = await params;
  const tenantId = z.string().uuid().safeParse(rawTenantId);
  if (!tenantId.success) notFound();

  const [tenant, members, branches, settings, metaLeadAdsPilotTenantIds, cleanUiLegacyTenantIds, customRolesPilot, queues] = await Promise.all([
    getPlatformTenant(tenantId.data),
    getTenantMembers(tenantId.data),
    getTenantBranches(tenantId.data),
    getSystemSettings([
      "feature_meta_lead_ads_enabled",
      CLEAN_UI_FEATURE,
      "feature_custom_roles_enabled",
      directorLiteStyleSettingKey(tenantId.data),
      liveStatusSettingKey(tenantId.data),
      brokerAdContextSettingKey(tenantId.data),
      acceptHandoffSettingKey(tenantId.data),
      dutyShiftReminderSettingKey(tenantId.data),
      aiAudioTranscriptionSettingKey(tenantId.data),
      sasaDynamicAiSettingKey(tenantId.data),
      agentDirectorWritesSettingKey(tenantId.data),
      customerWaitingSettingKey(tenantId.data),
      qualificationContextAnalysisSettingKeys(tenantId.data).tenant,
    ]),
    getMetaLeadAdsPilotTenantIds(),
    getCleanUiOperationalLegacyTenantIds(),
    getCustomRolesPilotState(tenantId.data),
    getDatabase().select({ id: schema.leadQueues.id, name: schema.leadQueues.name, aiQualificationEnabled: schema.leadQueues.aiQualificationEnabled })
      .from(schema.leadQueues).where(eq(schema.leadQueues.tenantId, tenantId.data)),
  ]);

  if (!tenant) notFound();

  const queueSettingKeys = queues.map((queue) => qualificationContextAnalysisSettingKeys(tenant.id, queue.id).queue!).filter(Boolean);
  const queueSettings = queueSettingKeys.length ? await getSystemSettings(queueSettingKeys) : [];
  const settingMap = new Map([...settings, ...queueSettings].map((setting) => [setting.key, setting.value]));
  const metaLeadAdsGlobalEnabled = settingMap.get("feature_meta_lead_ads_enabled") === "true";
  const cleanUiGlobalEnabled = settingMap.get(CLEAN_UI_FEATURE) !== "false";
  const customRolesGlobalEnabled = settingMap.get("feature_custom_roles_enabled") === "true";
  const liveStatusEnabled = settingMap.get(liveStatusSettingKey(tenant.id)) === "true";
  const brokerAdContextEnabled = settingMap.get(brokerAdContextSettingKey(tenant.id)) === "true";
  const acceptHandoffEnabled = settingMap.get(acceptHandoffSettingKey(tenant.id)) === "true";
  const dutyShiftReminderEnabled = settingMap.get(dutyShiftReminderSettingKey(tenant.id)) === "true";
  const aiAudioEnabled = settingMap.get(aiAudioTranscriptionSettingKey(tenant.id)) === "true";
  const sasaDynamicAiEnabled = settingMap.get(sasaDynamicAiSettingKey(tenant.id)) !== "false";
  const agentWritesEnabled = settingMap.get(agentDirectorWritesSettingKey(tenant.id)) !== "false";
  const customerWaitingObserving = parseCustomerWaitingMode(settingMap.get(customerWaitingSettingKey(tenant.id))) === "observe";
  const contextAnalysisTenantKey = qualificationContextAnalysisSettingKeys(tenant.id).tenant;
  const contextAnalysisTenantEnabled = settingMap.get(contextAnalysisTenantKey) !== "false";
  const metaLeadAdsPilotEnabled = metaLeadAdsPilotTenantIds.includes(tenant.id);
  const usingLegacyLayout = cleanUiLegacyTenantIds.includes(tenant.id);
  const metaLeadAdsState = operationalState(metaLeadAdsGlobalEnabled, metaLeadAdsPilotEnabled);
  const customRolesState = operationalState(customRolesGlobalEnabled, customRolesPilot.enabled);
  const metaLeadAdsAction = updateMetaLeadAdsPilotAction.bind(null, tenant.id);
  const cleanUiAction = updateCleanUiOperationalLegacyTenantAction.bind(null, tenant.id);
  const customRolesAction = updateTenantCustomRolesPilotAction.bind(null, tenant.id);
  const liveStatusAction = updateLiveStatusPilotAction.bind(null, tenant.id);
  const brokerAdContextAction = updateBrokerAdContextPilotAction.bind(null, tenant.id);
  const acceptHandoffAction = updateAcceptHandoffPilotAction.bind(null, tenant.id);
  const dutyShiftReminderAction = updateDutyShiftReminderPilotAction.bind(null, tenant.id);
  const aiAudioAction = updateAiAudioTranscriptionAction.bind(null, tenant.id);
  const sasaDynamicAiAction = updateSasaDynamicAiAction.bind(null, tenant.id);
  const agentWritesAction = updateAgentDirectorWritesAction.bind(null, tenant.id);
  const customerWaitingAction = updateCustomerWaitingModeAction.bind(null, tenant.id);
  const contextAnalysisTenantAction = updateQualificationContextAnalysisTenantAction.bind(null, tenant.id);

  return (
    <>
      <PlatformAdminHeader breadcrumb="Super administração / Empresas" title={tenant.name} />

      <main className="flex flex-1 flex-col gap-6 p-4 lg:p-6">
        <Link className="inline-flex w-fit items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground" href="/super-admin/tenants">
          <ArrowRight className="size-3.5 rotate-180" /> Voltar para Empresas
        </Link>

        <section className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
          <Card>
            <CardHeader>
              <CardTitle>{tenant.name}</CardTitle>
              <CardDescription>{tenant.legalName ?? "Razão social não informada"}</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-3">
              <div>
                <p className="text-xs text-muted-foreground">CNPJ</p>
                <p className="mt-1 text-sm font-medium">{tenant.cnpj ?? "—"}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Plano</p>
                <p className="mt-1 text-sm font-medium">{tenant.subscriptionPlan}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Situação</p>
                <Badge className="mt-1" variant={tenant.status === "active" ? "success" : "outline"}>
                  {tenant.status === "active" ? "Ativa" : "Inativa"}
                </Badge>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Licença da empresa</CardTitle>
              <CardDescription>Interromper o acesso não apaga dados, integrações ou histórico.</CardDescription>
            </CardHeader>
            <CardContent>
              <form action={setTenantStatusAction} className="flex flex-wrap items-center justify-between gap-3">
                <input name="tenantId" type="hidden" value={tenant.id} />
                <input name="status" type="hidden" value={tenant.status === "active" ? "inactive" : "active"} />
                <span className="text-sm text-muted-foreground">{tenant.status === "active" ? "A empresa pode acessar o CRM." : "O acesso da empresa está suspenso."}</span>
                <Button type="submit" variant={tenant.status === "active" ? "outline" : "default"}>
                  {tenant.status === "active" ? "Suspender acesso" : "Reativar acesso"}
                </Button>
              </form>
            </CardContent>
          </Card>
        </section>

        <section aria-labelledby="tenant-controls-title" className="space-y-4">
          <div>
            <h2 id="tenant-controls-title" className="text-lg font-semibold tracking-tight">Pilotos e permissões</h2>
            <p className="mt-1 text-sm text-muted-foreground">Estas liberações valem somente para {tenant.name}. Regras globais continuam em Configurações da plataforma.</p>
          </div>

          <Card>
            <CardContent className="divide-y divide-border p-0">
              <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="max-w-2xl">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-medium">Visual Lite das telas internas</h3>
                    <Badge variant="success">Sempre ligado</Badge>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">Desde 20/11/2026 o Lite é a versão oficial e única das telas internas, em todas as empresas. Não há mais interruptor.</p>
                </div>
              </div>
              <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="max-w-2xl">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-medium">Status vivos (Agora na operação)</h3>
                    <Badge variant={liveStatusEnabled ? "success" : "outline"}>{liveStatusEnabled ? "Ligado" : "Desligado"}</Badge>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">Mostra no Painel e na Distribuição a faixa com o que o sistema faz sozinho agora: frios e próxima requalificação, qualificação pela IA, ofertas, primeiro contato, plantão e fila do WhatsApp. Cada papel vê só o que já vê hoje.</p>
                </div>
                <form action={liveStatusAction}>
                  <input name="enabled" type="hidden" value={liveStatusEnabled ? "false" : "true"} />
                  <Button type="submit" variant={liveStatusEnabled ? "outline" : "default"}>
                    {liveStatusEnabled ? "Desligar" : "Ligar"}
                  </Button>
                </form>
              </div>
              <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="max-w-2xl">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-medium">Corretor vê o anúncio do lead</h3>
                    <Badge variant={brokerAdContextEnabled ? "success" : "outline"}>{brokerAdContextEnabled ? "Ligado" : "Desligado"}</Badge>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">Mostra ao corretor, no lead, o cartão "De onde veio": o plano anunciado escrito pela gestão na campanha e o título, o texto e a imagem do anúncio. Nunca o nome da campanha, IDs ou verba.</p>
                </div>
                <form action={brokerAdContextAction}>
                  <input name="enabled" type="hidden" value={brokerAdContextEnabled ? "false" : "true"} />
                  <Button type="submit" variant={brokerAdContextEnabled ? "outline" : "default"}>
                    {brokerAdContextEnabled ? "Desligar" : "Ligar"}
                  </Button>
                </form>
              </div>
              <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="max-w-2xl">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-medium">Aceite com contador (Lite)</h3>
                    <Badge variant={acceptHandoffEnabled ? "success" : "outline"}>{acceptHandoffEnabled ? "Ligado" : "Desligado"}</Badge>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">Ao aceitar o lead, o corretor vê nome, o que o cliente quer, plano e vidas, e o WhatsApp abre sozinho em 30 segundos (ou na hora, tocando no botão).</p>
                </div>
                <form action={acceptHandoffAction}>
                  <input name="enabled" type="hidden" value={acceptHandoffEnabled ? "false" : "true"} />
                  <Button type="submit" variant={acceptHandoffEnabled ? "outline" : "default"}>
                    {acceptHandoffEnabled ? "Desligar" : "Ligar"}
                  </Button>
                </form>
              </div>
              <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="max-w-2xl">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-medium">Lembrete de plantão 24 h antes</h3>
                    <Badge variant={dutyShiftReminderEnabled ? "success" : "outline"}>{dutyShiftReminderEnabled ? "Ligado" : "Desligado"}</Badge>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">Envia ao corretor com conta uma mensagem pelo WhatsApp corporativo. A confirmação de presença sai 1 hora antes e, se ainda não houver resposta, de novo 30 min antes.</p>
                </div>
                <form action={dutyShiftReminderAction}>
                  <input name="enabled" type="hidden" value={dutyShiftReminderEnabled ? "false" : "true"} />
                  <Button type="submit" variant={dutyShiftReminderEnabled ? "outline" : "default"}>
                    {dutyShiftReminderEnabled ? "Desligar" : "Ligar"}
                  </Button>
                </form>
              </div>
              <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="max-w-2xl">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-medium">IA dinâmica do Sasá</h3>
                    <Badge variant={sasaDynamicAiEnabled ? "success" : "outline"}>{sasaDynamicAiEnabled ? "Ligado" : "Desligado"}</Badge>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">Responde perguntas abertas do corretor ("qual lead priorizar?", "como foi minha semana?") combinando até 4 leituras dos dados dele, em até 15 s. Desligada, o Sasá continua com as respostas diretas (comissões, vendas, plantões, agenda), sem custo de IA.</p>
                </div>
                <form action={sasaDynamicAiAction}>
                  <input name="enabled" type="hidden" value={sasaDynamicAiEnabled ? "false" : "true"} />
                  <Button type="submit" variant={sasaDynamicAiEnabled ? "outline" : "default"}>
                    {sasaDynamicAiEnabled ? "Desligar" : "Ligar"}
                  </Button>
                </form>
              </div>
              <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="max-w-2xl">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-medium">Ações do Agente IA do diretor</h3>
                    <Badge variant={agentWritesEnabled ? "success" : "outline"}>{agentWritesEnabled ? "Ligado" : "Desligado"}</Badge>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">O agente do diretor passa a mexer na escala (dar cadeiras, escalar e tirar de plantões), com confirmação, trilha e Desfazer por 10 min. Desligado, ele só consulta.</p>
                </div>
                <form action={agentWritesAction}>
                  <input name="enabled" type="hidden" value={agentWritesEnabled ? "false" : "true"} />
                  <Button type="submit" variant={agentWritesEnabled ? "outline" : "default"}>
                    {agentWritesEnabled ? "Desligar" : "Ligar"}
                  </Button>
                </form>
              </div>
              <AutoSaleSuperAdminCard tenantId={tenant.id} />
              <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="max-w-2xl">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-medium">IA ouve áudio na qualificação</h3>
                    <Badge variant={aiAudioEnabled ? "success" : "outline"}>{aiAudioEnabled ? "Ligado" : "Desligado"}</Badge>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">A IA transcreve os 2 primeiros áudios de cada lead em qualificação (até 2 minutos) e responde ao que foi dito. Os demais, e os de leads fora da qualificação, seguem como hoje; a IA pede para escrever. A transcrição aparece embaixo do áudio na conversa.</p>
                </div>
                <form action={aiAudioAction}>
                  <input name="enabled" type="hidden" value={aiAudioEnabled ? "false" : "true"} />
                  <Button type="submit" variant={aiAudioEnabled ? "outline" : "default"}>
                    {aiAudioEnabled ? "Desligar" : "Ligar"}
                  </Button>
                </form>
              </div>
              <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="max-w-2xl">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-medium">Cliente aguardando o corretor</h3>
                    <Badge variant={customerWaitingObserving ? "success" : "outline"}>{customerWaitingObserving ? "Observando" : "Desligado"}</Badge>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">Mede a espera do cliente sem resposta do corretor em horas úteis e mostra na Negociações. Em observação, só registra o que faria (IA acolhe, cobranças, troca de corretor) a partir de agora; não envia nada.</p>
                </div>
                <form action={customerWaitingAction}>
                  <input name="mode" type="hidden" value={customerWaitingObserving ? "off" : "observe"} />
                  <Button type="submit" variant={customerWaitingObserving ? "outline" : "default"}>
                    {customerWaitingObserving ? "Desligar" : "Ligar observação"}
                  </Button>
                </form>
              </div>
              <div className="flex flex-col gap-4 p-5">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="max-w-2xl">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-medium">Análise contextual da qualificação</h3>
                      <Badge variant={contextAnalysisTenantEnabled ? "success" : "outline"}>{contextAnalysisTenantEnabled ? "Ligada" : "Desligada"}</Badge>
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">O interpretador auxilia a leitura das respostas, mantendo perguntas e textos determinísticos. Desligar aqui prevalece sobre as filas.</p>
                  </div>
                  <form action={contextAnalysisTenantAction}>
                    <input name="enabled" type="hidden" value={contextAnalysisTenantEnabled ? "false" : "true"} />
                    <Button type="submit" variant={contextAnalysisTenantEnabled ? "outline" : "default"}>
                      {contextAnalysisTenantEnabled ? "Desligar para a empresa" : "Ligar para a empresa"}
                    </Button>
                  </form>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  {queues.map((queue) => {
                    const queueSettingKey = qualificationContextAnalysisSettingKeys(tenant.id, queue.id).queue!;
                    const queueEnabled = settingMap.get(queueSettingKey) !== "false";
                    const queueAction = updateQualificationContextAnalysisQueueAction.bind(null, tenant.id, queue.id);
                    return (
                      <div key={queue.id} className="flex items-center justify-between gap-3 rounded-lg bg-muted/50 p-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">{queue.name}</p>
                          <p className="text-xs text-muted-foreground">{!contextAnalysisTenantEnabled ? "Desligada pela empresa" : queue.aiQualificationEnabled === false ? "Qualificação por IA pausada nesta fila" : queueEnabled ? "Análise contextual ligada" : "Análise contextual desligada"}</p>
                        </div>
                        <form action={queueAction}>
                          <input name="enabled" type="hidden" value={queueEnabled ? "false" : "true"} />
                          <Button className="min-h-11 shrink-0" type="submit" size="sm" variant={queueEnabled ? "outline" : "default"}>
                            {queueEnabled ? "Desligar" : "Ligar"}
                          </Button>
                        </form>
                      </div>
                    );
                  })}
                  {queues.length === 0 && <p className="text-sm text-muted-foreground">Nenhuma fila cadastrada.</p>}
                </div>
              </div>
              <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="max-w-2xl">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-medium">Facebook Lead Ads</h3>
                    <Badge variant={metaLeadAdsState.variant}>{metaLeadAdsState.label}</Badge>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">Libera o Diretor para descobrir e conectar Páginas autorizadas em Integrações Meta.</p>
                  {!metaLeadAdsGlobalEnabled && <p className="mt-2 text-xs text-warning">O piloto pode ser preparado agora, mas só funciona quando o Lead Ads global estiver ativo.</p>}
                </div>
                <form action={metaLeadAdsAction}>
                  <input name="enabled" type="hidden" value={metaLeadAdsPilotEnabled ? "false" : "true"} />
                  <Button type="submit" variant={metaLeadAdsPilotEnabled ? "outline" : "default"}>
                    {metaLeadAdsPilotEnabled ? "Remover do piloto" : "Liberar Lead Ads"}
                  </Button>
                </form>
              </div>

              <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="max-w-2xl">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-medium">Nova interface operacional</h3>
                    <Badge variant={usingLegacyLayout ? "warning" : "success"}>{usingLegacyLayout ? "Layout anterior" : "Layout novo"}</Badge>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">Define se esta empresa usa a experiência nova ou retorna temporariamente ao layout anterior.</p>
                  {!cleanUiGlobalEnabled && <p className="mt-2 text-xs text-warning">A interface nova está desligada globalmente; esta preferência será aplicada quando ela for reativada.</p>}
                </div>
                <form action={cleanUiAction}>
                  <input name="enabled" type="hidden" value={usingLegacyLayout ? "false" : "true"} />
                  <Button type="submit" variant={usingLegacyLayout ? "default" : "outline"}>
                    {usingLegacyLayout ? "Usar interface nova" : "Usar layout anterior"}
                  </Button>
                </form>
              </div>

              <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="max-w-2xl">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-medium">Cargos personalizados</h3>
                    <Badge variant={customRolesState.variant}>{customRolesPilot.available ? customRolesState.label : "Indisponível"}</Badge>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">Permite ao Diretor configurar cargos delegáveis sem alterar os papéis protegidos do sistema.</p>
                  {!customRolesGlobalEnabled && customRolesPilot.available && <p className="mt-2 text-xs text-warning">O piloto pode ser preparado agora, mas depende da liberação global de cargos personalizados.</p>}
                  {!customRolesPilot.available && <p className="mt-2 text-xs text-warning">A estrutura de cargos ainda não está disponível neste ambiente.</p>}
                </div>
                {customRolesPilot.available && (
                  <form action={customRolesAction}>
                    <input name="enabled" type="hidden" value={customRolesPilot.enabled ? "false" : "true"} />
                    <Button type="submit" variant={customRolesPilot.enabled ? "outline" : "default"}>
                      {customRolesPilot.enabled ? "Remover do piloto" : "Liberar piloto"}
                    </Button>
                  </form>
                )}
              </div>
            </CardContent>
          </Card>
        </section>

        <section className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
          <Card>
            <CardHeader>
              <CardTitle>Membros com acesso</CardTitle>
              <CardDescription>Logins vinculados a esta corretora e seus papéis atuais.</CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-5">Nome</TableHead>
                    <TableHead>E-mail</TableHead>
                    <TableHead>Papel</TableHead>
                    <TableHead>Filial</TableHead>
                    <TableHead className="pr-5">Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {members.map((member) => (
                    <TableRow key={member.id}>
                      <TableCell className="pl-5 text-xs font-semibold">{member.name}</TableCell>
                      <TableCell className="text-xs">{member.email}</TableCell>
                      <TableCell className="text-xs">{roleLabel[member.role]}</TableCell>
                      <TableCell className="text-xs">{member.branchName ?? "—"}</TableCell>
                      <TableCell className="pr-5"><Badge variant={member.status === "active" ? "success" : "outline"} className="text-[10px]">{member.status === "active" ? "Ativo" : "Inativo"}</Badge></TableCell>
                    </TableRow>
                  ))}
                  {members.length === 0 && (
                    <TableRow><TableCell colSpan={5} className="py-8 text-center text-xs text-muted-foreground">Nenhum membro cadastrado para esta empresa.</TableCell></TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <div className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle>Filiais</CardTitle>
                <CardDescription>{branches.length > 0 ? branches.map((branch) => branch.name).join(", ") : "Nenhuma filial cadastrada."}</CardDescription>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Adicionar acesso</CardTitle>
                <CardDescription>Cria um login inicial vinculado a esta empresa.</CardDescription>
              </CardHeader>
              <CardContent>
                <CreateTenantAccessForm action={createTenantAccessAction} branches={branches.map((branch) => ({ id: branch.id, name: branch.name }))} tenantId={tenant.id} />
              </CardContent>
            </Card>

            <ResetTenantDataCard
              action={resetTenantOperationalDataAction}
              getPurgeStatus={getPurgeJobStatusAction}
              tenantId={tenant.id}
              tenantName={tenant.name}
            />
          </div>
        </section>
      </main>
    </>
  );
}
