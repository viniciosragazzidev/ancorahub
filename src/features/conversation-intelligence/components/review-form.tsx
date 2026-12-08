"use client";

/**
 * Revisão de um caso da IA (07/12/2026), 1:1 com a gaveta do artifact "IA · Treinar a IA" (quadros Main, Gaveta e
 * Conversa): o que a IA fez, os trechos, a segunda leitura e "A IA acertou?". Usada em /ia/treinar e na conversa.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";

import { LiteActionButton, LiteSelect } from "@/components/lite/controls";
import { LEAD_STATUS_LABELS } from "@/features/leads/lead-status-constants";
import { AI_FEEDBACK_REASONS } from "../feedback-core";
import { moveToReviewedStageAction, resolveReviewCaseAction } from "../training-actions";
import type { ReviewCaseView } from "../training-screen";

import t from "./treinar.module.css";

const REASON_LABEL = new Map<string, string>(AI_FEEDBACK_REASONS.map((reason) => [reason.value, reason.label]));
const STATUS_OPTIONS = Object.entries(LEAD_STATUS_LABELS).map(([value, label]) => ({ value, label }));
const REASON_OPTIONS = AI_FEEDBACK_REASONS.map((reason) => ({ value: reason.value, label: reason.label }));

/** "12 min", "3h", "ontem", "2 dias", "04/11". */
export function reviewWhen(iso: string, now: Date = new Date()): string {
  const at = new Date(iso);
  const minutes = Math.max(1, Math.round((now.getTime() - at.getTime()) / 60000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.round(minutes / 60);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (at.getTime() >= startOfToday) return `${hours}h`;
  const days = Math.ceil((startOfToday - at.getTime()) / 86400000);
  if (days <= 1) return "ontem";
  if (days < 30) return `${days} dias`;
  return at.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

export function reviewAgo(iso: string) {
  const when = reviewWhen(iso);
  return when === "ontem" || when.includes("/") ? when : `há ${when}`;
}

const percent = (value: number | null) => (value == null ? null : `${Math.round(value * 100)}%`);

export function moveShort(review: ReviewCaseView) {
  return `${review.fromLabel ?? "Etapa anterior"} → ${review.targetLabel ?? "outra etapa"}`;
}

export function howShort(review: ReviewCaseView) {
  return [review.autoMoved ? "Moveu sozinha" : "Sugeriu", percent(review.confidence)].filter(Boolean).join(" · ");
}

function describeMove(review: ReviewCaseView) {
  const from = review.fromLabel ?? "a etapa anterior";
  const to = review.targetLabel ?? "outra etapa";
  const sure = percent(review.confidence);
  return `${review.autoMoved ? "Moveu sozinha de" : "Sugeriu mover de"} ${from} para ${to}${sure ? `, com ${sure} de certeza` : ""}.${afterMove(review)}`;
}

/** A mudança da IA pode ter sido desfeita depois (reavaliação da venda, corretor): diz onde o lead está hoje. */
export function afterMove(review: Pick<ReviewCaseView, "autoMoved" | "targetStatus" | "fromStatus" | "leadStatus" | "leadStatusLabel">) {
  if (!review.autoMoved || !review.targetStatus || review.leadStatus === review.targetStatus) return "";
  return review.leadStatus === review.fromStatus ? ` Depois o lead voltou para ${review.leadStatusLabel}.` : ` Hoje o lead está em ${review.leadStatusLabel}.`;
}

function clock(iso: string) {
  return new Intl.DateTimeFormat("pt-BR", { hour: "numeric", minute: "2-digit" }).format(new Date(iso)).replace(":", "h");
}

export function verdictText(review: ReviewCaseView) {
  if (review.verdict === "right") return "Certo";
  const reason = review.reasonCode ? REASON_LABEL.get(review.reasonCode) : null;
  return reason ? `Errado: ${reason.charAt(0).toLowerCase()}${reason.slice(1)}` : "Errado";
}

export function ReviewedNotice({ review }: { review: ReviewCaseView }) {
  const who = review.resolvedByName?.split(" ")[0] ?? null;
  const at = review.resolvedAt ? clock(review.resolvedAt) : null;
  return (
    <p className={`${t.notice} ${t.num}`}>
      {who && at ? `Este caso já foi revisado por ${who} às ${at}. ` : "Este caso já foi revisado. "}
      {`Marcou ${verdictText(review)}.`}
      {review.verdict === "wrong" && review.correctStatus ? ` A etapa certa era ${LEAD_STATUS_LABELS[review.correctStatus] ?? review.correctStatus}.` : ""}
    </p>
  );
}

export function ReviewFacts({ review }: { review: ReviewCaseView }) {
  return (
    <>
      <section className={t.section}>
        <h3 className={t.h3}>O que a IA fez</h3>
        <p className={`${t.text} ${t.num}`}>{describeMove(review)}</p>
        {review.aiReason ? <p className={t.text}>“{review.aiReason}”</p> : null}
      </section>
      <section className={t.section}>
        <h3 className={t.h3}>Trechos que a IA usou</h3>
        {review.evidence.length ? review.evidence.map((quote, index) => <p key={index} className={t.quote}>{quote}</p>) : <p className={t.muted}>A IA não citou trechos.</p>}
      </section>
      {review.secondOpinion ? (
        <section className={t.section}>
          <h3 className={t.h3}>Segunda leitura</h3>
          <p className={t.text}>{review.secondOpinion.agree ? "Concordou" : "Discordou"}{review.secondOpinion.reason ? `: ${review.secondOpinion.reason}` : "."}</p>
        </section>
      ) : null}
    </>
  );
}

export type SavedReview = { review: ReviewCaseView; message: string };

/**
 * Corpo e rodapé da revisão pendente. `onSaved` recebe o caso já resolvido (para sair de "Para revisar") e a
 * mensagem do servidor. O formulário continua preenchido se falhar.
 */
export function ReviewForm({ review, onSaved, onSkip, footerLink }: {
  review: ReviewCaseView;
  onSaved: (saved: SavedReview) => void;
  onSkip?: () => void;
  footerLink?: ReactNode;
}) {
  const [verdict, setVerdict] = useState<"right" | "wrong" | null>(null);
  const [reasonCode, setReasonCode] = useState("");
  const [correctStatus, setCorrectStatus] = useState(review.fromStatus ?? "");
  const [revert, setRevert] = useState(true);
  const [note, setNote] = useState("");
  const backTo = LEAD_STATUS_LABELS[correctStatus] ?? review.fromLabel ?? "a etapa certa";
  const showRevert = verdict === "wrong" && Boolean(correctStatus) && correctStatus !== review.leadStatus;

  async function save() {
    if (!verdict) return { ok: false as const, reason: "Marque Certo ou Errado." };
    const result = await resolveReviewCaseAction({
      caseId: review.id,
      verdict,
      correctStatus: verdict === "wrong" && correctStatus ? correctStatus : undefined,
      reasonCode: verdict === "wrong" && reasonCode ? reasonCode : undefined,
      note: verdict === "wrong" && note.trim() ? note.trim() : undefined,
      revertLead: showRevert && revert,
    });
    if (!result.ok) return { ok: false as const, reason: result.reason };
    const reverted = result.message.includes("etapa certa");
    onSaved({
      message: result.message,
      review: {
        ...review,
        status: "resolved",
        verdict,
        reasonCode: verdict === "wrong" ? reasonCode || null : null,
        correctStatus: verdict === "wrong" ? correctStatus || null : null,
        reasonNote: verdict === "wrong" ? note.trim() || null : null,
        resolvedAt: new Date().toISOString(),
        leadStatus: reverted ? correctStatus || review.fromStatus || review.leadStatus : review.leadStatus,
        canRevert: reverted ? false : review.canRevert,
      },
    });
    return { ok: true as const };
  }

  return (
    <>
      <div className={t.body}>
        <ReviewFacts review={review} />
        <div className={t.divider} />
        <section className={t.form}>
          <h3 className={t.h3Big}>A IA acertou?</h3>
          <div role="radiogroup" aria-label="A IA acertou?" className={t.segmented}>
            <button type="button" role="radio" aria-checked={verdict === "right"} className={t.segment} onClick={() => setVerdict("right")}>Certo</button>
            <button type="button" role="radio" aria-checked={verdict === "wrong"} className={t.segment} onClick={() => setVerdict("wrong")}>Errado</button>
          </div>
          {verdict === "right" ? <p className={t.muted}>O lead fica onde está. O acerto também vira exemplo.</p> : null}
          {verdict === "wrong" ? (
            <>
              <LiteSelect label="Por que a IA errou?" value={reasonCode} options={REASON_OPTIONS} onChange={setReasonCode} placeholder="Escolha o motivo" />
              <LiteSelect label="Etapa certa" value={correctStatus} options={STATUS_OPTIONS} onChange={setCorrectStatus} placeholder="Escolha a etapa" />
              {showRevert ? (
                <button type="button" role="switch" aria-checked={revert} className={t.switchRow} onClick={() => setRevert((value) => !value)}>
                  <span className={t.switch} aria-hidden="true" />
                  {review.canRevert ? "Voltar" : "Mover"} o lead para {backTo}
                </button>
              ) : correctStatus && correctStatus === review.leadStatus ? (
                <p className={t.muted}>O lead já está em {review.leadStatusLabel}. A revisão conta para o treino.</p>
              ) : null}
              <label className={t.field}>
                <span>Observação <span className={t.optional}>opcional</span></span>
                <textarea className={t.textarea} value={note} maxLength={400} onChange={(event) => setNote(event.target.value)} placeholder="O que a IA não percebeu" />
              </label>
            </>
          ) : null}
        </section>
      </div>
      <div className={t.footer}>
        {footerLink}
        {onSkip ? <button type="button" className={`${t.ghost} ${t.push}`} onClick={onSkip}>Pular</button> : null}
        <LiteActionButton
          className={onSkip ? undefined : t.push}
          buttonClassName={t.primary}
          busyLabel="Salvando"
          doneLabel="Salvo"
          keeps="O que você marcou continua aqui."
          errorFallback="Não consegui salvar a revisão agora."
          disabled={!verdict}
          onAction={save}
        >
          Salvar revisão
        </LiteActionButton>
      </div>
    </>
  );
}

/**
 * Revisado como Errado e o lead ainda fora da etapa certa: o botão leva o lead para ela. Depois de mover, a tela
 * recarrega (etapa no topo da conversa) e `onMoved` atualiza o caso aberto.
 */
export function MoveToReviewedStage({ review, onMoved }: { review: ReviewCaseView; onMoved?: (status: string) => void }) {
  const router = useRouter();
  const target = review.verdict === "wrong" ? review.correctStatus : null;
  const [moved, setMoved] = useState(false);
  if (!target || (target === review.leadStatus && !moved)) return null;
  const label = LEAD_STATUS_LABELS[target] ?? target;
  return (
    <LiteActionButton
      className={t.push}
      buttonClassName={t.primary}
      busyLabel="Movendo"
      doneLabel="Movido"
      keeps="O lead continua onde está."
      errorFallback="Não consegui mover o lead agora."
      disabled={moved}
      onAction={async () => {
        const result = await moveToReviewedStageAction(review.id);
        if (!result.ok) return { ok: false as const, reason: result.reason };
        setMoved(true);
        onMoved?.(target);
        router.refresh();
        return { ok: true as const };
      }}
    >
      {`Mover para ${label}`}
    </LiteActionButton>
  );
}

export function OpenConversationLink({ leadId }: { leadId: string }) {
  return <Link href={`/conversas?leadId=${encodeURIComponent(leadId)}`} className={t.link}>Abrir conversa</Link>;
}
