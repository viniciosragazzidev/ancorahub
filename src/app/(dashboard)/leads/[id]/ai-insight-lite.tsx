"use client";

/**
 * Análise da IA no cartão "Qualificação" do perfil do lead (Lite, 28/11/2026). Empilhada para caber na coluna
 * lateral: ícone e título numa linha, frase curta, blocos curtos e o botão em largura cheia. Sem cartão dentro de
 * cartão. Mesmas ações do cartão antigo (analisar, aceitar ou recusar a sugestão, desfazer a mudança da IA).
 */
import { useState } from "react";
import { useRouter } from "next/navigation";

import { LiteActionButton, LiteSelect } from "@/components/lite/controls";
import { AI_FEEDBACK_REASONS } from "@/features/conversation-intelligence/feedback-core";
import { LEAD_STATUS_LABELS } from "@/features/leads/lead-status-constants";
import {
  acceptAiSuggestedTransitionAction,
  rejectAiSuggestionAction,
  triggerManualConversationAnalysisAction,
  undoAiMoveAction,
} from "@/features/conversation-intelligence/actions";
import { canUndoAiMove, type AiAutoMove } from "@/features/conversation-intelligence/ai-move";
import type { ConversationAssessment } from "@/features/conversation-intelligence/types";

import styles from "./ai-insight-lite.module.css";

const SENTIMENT: Record<string, string> = { POSITIVE: "Sentimento positivo", NEUTRAL: "Sentimento neutro", NEGATIVE: "Sentimento negativo" };
const INTENT: Record<string, string> = { VERY_HIGH: "Intenção altíssima", HIGH: "Alta intenção", MEDIUM: "Intenção média", LOW: "Baixa intenção", NONE: "Sem interesse", UNKNOWN: "Intenção a confirmar" };
const STAGE: Record<string, string> = {
  INITIAL_CONTACT: "1º contato", DISCOVERY: "Descoberta", QUALIFICATION: "Qualificação", QUOTE_PREPARATION: "Montando cotação",
  QUOTE_PRESENTED: "Cotação apresentada", NEGOTIATION: "Negociação", DOCUMENT_COLLECTION: "Documentos", ANALYSIS: "Análise da operadora",
  CLOSING: "Fechamento", POST_SALE: "Pós-venda", UNKNOWN: "Em andamento",
};
const statusLabel = (status: string | null | undefined) => (status ? LEAD_STATUS_LABELS[status] ?? status : "");
const SparkIcon = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18" /></svg>;

type Outcome = { ok: true } | { ok: false; reason: string };
const outcome = (res: { success: boolean; error?: string }, fallback: string): Outcome => (res.success ? { ok: true } : { ok: false, reason: res.error || fallback });

export function AiInsightLite({ leadId, assessment, policyResult, lastAnalyzedAt, autoMove, leadStatus, canManage = true }: {
  leadId: string;
  assessment?: ConversationAssessment | null;
  policyResult?: { action: string; confidence: number; targetStatus?: string | null; reason?: string } | null;
  lastAnalyzedAt?: string | null;
  autoMove?: AiAutoMove | null;
  leadStatus?: string;
  canManage?: boolean;
}) {
  const router = useRouter();
  const done = () => router.refresh();
  // Treinamento ativo (07/12): o motivo da correção ensina a IA. Opcional, para não travar quem tem pressa.
  const [undoReason, setUndoReason] = useState("");
  const [rejectReason, setRejectReason] = useState("");
  const reasonOptions = AI_FEEDBACK_REASONS.map((reason) => ({ value: reason.value, label: reason.label }));

  const head = (
    <div className={styles.head}>
      <span className={styles.icon}><SparkIcon /></span>
      <span className={styles.title}>Análise da IA</span>
      {assessment ? <span className={styles.badge}>{STAGE[assessment.conversationStage] ?? assessment.conversationStage}</span> : null}
    </div>
  );

  if (!assessment) {
    return (
      <div className={styles.root}>
        {head}
        <p className={styles.text}>Analisa as mensagens do WhatsApp a cada conversa com o corretor.</p>
        {canManage ? (
          <LiteActionButton
            size="sm"
            tone="secondary"
            className={styles.full}
            busyLabel="Analisando…"
            doneLabel="Análise pronta"
            keeps="O lead continua como estava."
            onAction={async () => outcome(await triggerManualConversationAnalysisAction(leadId), "Não deu para analisar agora.")}
            onDone={done}
          >
            Analisar agora
          </LiteActionButton>
        ) : null}
      </div>
    );
  }

  const suggestion = policyResult?.action === "SUGGEST" && policyResult.targetStatus ? policyResult : null;
  const targetLabel = statusLabel(suggestion?.targetStatus);
  const undoable = Boolean(leadStatus) && canUndoAiMove(autoMove, leadStatus!);
  const objections = (assessment.objections ?? []).slice(0, 3);
  const signals = (assessment.buyingSignals ?? []).slice(0, 3);
  const analyzed = lastAnalyzedAt ? new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Sao_Paulo" }).format(new Date(lastAnalyzedAt)).replace(",", " às") : null;

  return (
    <div className={styles.root}>
      {head}
      <div className={styles.chips}>
        <span className={styles.chip}>{SENTIMENT[assessment.sentiment] ?? assessment.sentiment}</span>
        <span className={styles.chip}>{INTENT[assessment.customerIntent] ?? assessment.customerIntent}</span>
      </div>
      {assessment.summary ? <p className={styles.summary}>{assessment.summary}</p> : null}
      {objections.length ? (
        <div className={styles.block}>
          <p className={styles.blockTitle} data-tone="warn">Objeções</p>
          <ul className={styles.list}>{objections.map((item, index) => <li key={index}>{item}</li>)}</ul>
        </div>
      ) : null}
      {signals.length ? (
        <div className={styles.block}>
          <p className={styles.blockTitle} data-tone="good">Sinais de compra</p>
          <ul className={styles.list}>{signals.map((item, index) => <li key={index}>{item}</li>)}</ul>
        </div>
      ) : null}
      {assessment.nextBestAction ? (
        <div className={styles.block}>
          <p className={styles.blockTitle}>Próximo passo do corretor</p>
          <p className={styles.text}>{assessment.nextBestAction}</p>
        </div>
      ) : null}
      {undoable && autoMove ? (
        <div className={styles.callout}>
          <p className={styles.calloutTitle}>A IA moveu de {statusLabel(autoMove.fromStatus)} para {statusLabel(autoMove.toStatus)}</p>
          <p className={styles.meta}>Confiança de {(autoMove.confidence * 100).toFixed(0)}%{assessment.statusReason ? ` · ${assessment.statusReason}` : ""}</p>
          {canManage ? <LiteSelect label="Por que a IA errou?" value={undoReason} options={reasonOptions} onChange={setUndoReason} placeholder="Escolha o motivo (opcional)" searchPlaceholder="Buscar motivo" /> : null}
          {canManage ? (
            <LiteActionButton size="sm" tone="secondary" className={styles.full} busyLabel="Desfazendo…" doneLabel="Mudança desfeita" keeps="O lead continua na etapa atual." onAction={async () => outcome(await undoAiMoveAction(leadId, { reasonCode: undoReason || undefined }), "Não deu para desfazer.")} onDone={done}>
              Desfazer
            </LiteActionButton>
          ) : null}
        </div>
      ) : null}
      {suggestion ? (
        <div className={styles.callout}>
          <p className={styles.calloutTitle}>Sugestão: mover para {targetLabel}</p>
          <p className={styles.meta}>Confiança de {(suggestion.confidence * 100).toFixed(0)}%{assessment.statusReason || suggestion.reason ? ` · ${assessment.statusReason || suggestion.reason}` : ""}</p>
          {canManage ? <LiteSelect label="Se for recusar, por quê?" value={rejectReason} options={reasonOptions} onChange={setRejectReason} placeholder="Escolha o motivo (opcional)" searchPlaceholder="Buscar motivo" /> : null}
          {canManage ? (
            <div className={styles.row}>
              <LiteActionButton size="sm" tone="secondary" busyLabel="Recusando…" doneLabel="Recusada" keeps="O lead continua na etapa atual." onAction={async () => outcome(await rejectAiSuggestionAction(leadId, { reasonCode: rejectReason || undefined }), "Não deu para recusar.")} onDone={done}>
                Recusar
              </LiteActionButton>
              <LiteActionButton size="sm" busyLabel="Movendo…" doneLabel="Lead movido" keeps="O lead continua na etapa atual." onAction={async () => outcome(await acceptAiSuggestedTransitionAction({ leadId, suggestedStatus: suggestion.targetStatus! }), "Não deu para mover.")} onDone={done}>
                Mover
              </LiteActionButton>
            </div>
          ) : null}
        </div>
      ) : null}
      {analyzed ? <p className={styles.meta}>Analisado em {analyzed}</p> : null}
    </div>
  );
}
