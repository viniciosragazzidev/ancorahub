/**
 * Telas do Atendimento IA na moldura real (?tela=ia, ia-alertas, ia-execucoes, ia-perguntas, ia-qualificacao), com
 * dados de exemplo do artifact "Crescimento: IA acompanhar" (29/11/2026). Só desenvolvimento, montado no servidor.
 */
import Link from "next/link";
import { FlaskConical } from "@/components/icons";

import { AiHubView } from "@/app/(dashboard)/ia/_components/ai-hub-view";
import cm from "@/features/comercial-lite/comercial-1a1.module.css";
import { cn } from "@/lib/utils";
import { AlertsWorkspace } from "@/app/(dashboard)/ia/alertas/_components/alerts-workspace";
import { RunsWorkspace } from "@/app/(dashboard)/ia/execucoes/_components/runs-workspace";
import { DirectionQuestionsWorkspace } from "@/app/(dashboard)/ia/perguntas/_components/direction-questions-workspace";
import { buildAiHubSections, buildAiHubSummary } from "@/features/ai-qualification/ai-area-hub";
import type { AiRunRow } from "@/features/ai-qualification/ai-runs-service";
import type { AlertRow } from "@/features/ai-qualification/alerts-view";
import type { DirectionQuestionRow } from "@/features/ai-qualification/direction-questions-core";
import { ComercialPage } from "@/features/comercial-lite/comercial-kit";

import { IaQualificacaoPreview } from "./ia-qualificacao-screen";

const DIRECTOR = { roleKey: "director" as const, jobTitle: "director", permissions: ["acessar_qualificacao_ia", "acessar_ferramentas", "acessar_leads"] };

export function IaShellScreen() {
  const summary = buildAiHubSummary({ enabled: true, activeQualifications: 8, activeAlerts: 1, failures24h: 26, criticalAlerts: 1, runs24h: 412 });
  const sections = buildAiHubSections(DIRECTOR, { activeQualifications: 8, activeAlerts: 1, failures24h: 26, openQuestions: 3 });
  return (
    <ComercialPage
      title="Atendimento IA"
      summary="IA ligada · 8 leads em qualificação agora"
      actions={<Link href="/qualificacao?tab=simulator" className={cn(cm.pill, cm.quiet)}><FlaskConical aria-hidden="true" />Testar no simulador</Link>}
    >
      <AiHubView summary={summary} sections={sections} pulse={{ enabled: true, runs24h: 412, failures24h: 26, activeQualifications: 8, activeAlerts: 1, openQuestions: 3 }} />
    </ComercialPage>
  );
}

// Chamadas por hora (exemplo): 24 colunas, a hora atual por último.
const RUNS_BY_HOUR = Array.from({ length: 24 }, (_, index) => {
  const hour = (index + 14) % 24;
  const total = hour < 6 ? 2 + (hour % 3) : 8 + ((hour * 7) % 19);
  const failed = hour % 5 === 0 ? 3 : hour % 4 === 0 ? 1 : 0;
  return { key: `h${index}`, label: `${hour}h`, primary: total - failed, secondary: failed };
});

const ALERTS: AlertRow[] = [
  { id: "a1", alertType: "queue_no_broker", level: "critical", status: "active", message: "3 leads quentes da Fila Tatiana estão há mais de 15 minutos sem corretor.", suggestedAction: "Abra a distribuição e veja se há corretor em plantão nessa fila. Se não houver, atribua os leads à mão.", createdAt: "2026-11-29T17:32:00.000Z", resolvedAt: null, live: true, href: "/distribuicao" },
  { id: "a2", alertType: "ai_send_failed", level: "warning", status: "active", message: "A IA falhou 5 vezes seguidas na última hora ao responder leads do WhatsApp oficial.", suggestedAction: null, createdAt: "2026-11-29T16:05:00.000Z", resolvedAt: null, live: false, href: "/ia/execucoes?falhas=1" },
  { id: "a3", alertType: "whatsapp_latency_spike", level: "info", status: "active", message: "As mensagens do WhatsApp estão levando mais de 2 minutos para sair.", suggestedAction: null, createdAt: "2026-11-28T21:40:00.000Z", resolvedAt: null, live: false, href: null },
  { id: "a4", alertType: "ai_send_failed", level: "warning", status: "resolved", message: "A IA falhou 3 vezes seguidas.", suggestedAction: null, createdAt: "2026-11-27T12:00:00.000Z", resolvedAt: "2026-11-27T13:00:00.000Z", live: false, href: null },
];

export function IaAlertasShellScreen() {
  return (
    <ComercialPage title="Alertas" summary="3 alertas abertos">
      <AlertsWorkspace initialRows={ALERTS} />
    </ComercialPage>
  );
}

const RUN = (id: string, minutes: number, leadName: string | null, purpose: string, model: string, status: string, latencyMs: number, errorMessage: string | null = null): AiRunRow => ({
  id, createdAt: new Date(Date.UTC(2026, 10, 29, 17, 58 - minutes)).toISOString(), leadId: leadName ? `lead-${id}` : null, leadName, purpose, model, status, latencyMs, totalTokens: 1284, estimatedCost: "0.002", errorMessage,
});

const RUNS: AiRunRow[] = [
  RUN("r1", 0, "Mariana Costa", "openrouter", "claude-haiku-5-5", "success", 1800),
  RUN("r2", 7, "Rafael Albuquerque", "deterministic_qualification", "regra fixa", "success", 100),
  RUN("r3", 11, "Juliana Prado", "openrouter", "claude-haiku-5-5", "failed", 30000, "Request timed out after 30000 ms"),
  RUN("r4", 18, "Eduardo Lins", "openrouter", "claude-sonnet-5-5", "success", 4200),
  RUN("r5", 25, "Patrícia Moura", "openrouter", "claude-haiku-5-5", "delivery_failed", 400),
  RUN("r6", 38, "Bruno Teixeira", "openrouter", "claude-haiku-5-5", "success", 2100),
  RUN("r7", 46, null, "openrouter", "claude-haiku-5-5", "success", 1600),
];

export function IaExecucoesShellScreen() {
  return (
    <ComercialPage title="Execuções" summary="26 de 412 falharam nas últimas 24 h">
      <RunsWorkspace rows={RUNS} onlyFailures={false} page={1} totalPages={17} totalItems={412} pageSize={25} total24h={412} failed24h={26} byHour={RUNS_BY_HOUR} />
    </ComercialPage>
  );
}

const QUESTIONS: DirectionQuestionRow[] = [
  {
    id: "p1", createdAt: "2026-11-29T17:21:00.000Z", leadId: "lead-p1", leadName: "Carla Mendes", question: "A Amil cobre parto no Hospital São Luiz no plano S450 para quem já está grávida?", status: "open", answer: null, answeredAt: null, answeredByName: null, sentToLeadAt: null, taught: false, transport: "meta",
    excerpt: [
      { from: "lead", text: "Estou grávida de 3 meses e queria entrar num plano agora.", at: "2026-11-29T17:19:00.000Z" },
      { from: "ia", text: "Parabéns! Posso te ajudar. Qual hospital você prefere para o parto?", at: "2026-11-29T17:20:00.000Z" },
      { from: "lead", text: "A Amil cobre parto no São Luiz no S450 para quem já está grávida?", at: "2026-11-29T17:21:00.000Z" },
      { from: "ia", text: "Vou confirmar com a equipe e já te respondo.", at: "2026-11-29T17:21:00.000Z" },
    ],
  },
  { id: "p2", createdAt: "2026-11-29T14:08:00.000Z", leadId: "lead-p2", leadName: "Rodrigo Nunes", question: "Consigo incluir meu pai de 72 anos no mesmo plano PME da minha empresa?", status: "open", answer: null, answeredAt: null, answeredByName: null, sentToLeadAt: null, taught: false, transport: "waha", excerpt: [] },
  { id: "p3", createdAt: "2026-11-28T20:45:00.000Z", leadId: "lead-p3", leadName: "Luana Ferreira", question: "Vocês aceitam portabilidade de carência vindo da Unimed Rio?", status: "open", answer: null, answeredAt: null, answeredByName: null, sentToLeadAt: null, taught: false, transport: "meta", excerpt: [] },
  { id: "p4", createdAt: "2026-11-27T20:45:00.000Z", leadId: "lead-p4", leadName: "Mário Dias", question: "O plano cobre fisioterapia?", status: "answered", answer: "Sim, com 20 sessões por ano.", answeredAt: "2026-11-27T21:00:00.000Z", answeredByName: "Vinicios", sentToLeadAt: "2026-11-27T21:00:00.000Z", taught: true, transport: "meta", excerpt: [] },
];

export function IaPerguntasShellScreen() {
  return (
    <ComercialPage title="Perguntas para a direção" summary="3 perguntas abertas">
      <DirectionQuestionsWorkspace initialRows={QUESTIONS} />
    </ComercialPage>
  );
}

export function IaQualificacaoShellScreen() {
  return (
    <ComercialPage title="Leads na qualificação" summary="15 leads · últimos 7 dias · todas as filas">
      <IaQualificacaoPreview />
    </ComercialPage>
  );
}
