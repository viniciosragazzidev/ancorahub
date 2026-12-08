"use client";

/**
 * "Treinar a IA" dentro da conversa (07/12/2026), 1:1 com os quadros Conversa e ConversaEstados do artifact
 * "IA · Treinar a IA": o ícone no topo (com ponto quando há decisão sem revisão), o aviso no meio das mensagens, o
 * painel no lugar do perfil (computador) e a gaveta de baixo (celular). Só diretor e gestor.
 */
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { toast } from "@/components/ui/sonner";
import { LEAD_STATUS_LABELS } from "@/features/leads/lead-status-constants";
import { loadConversationReviewAction, type ConversationReviewResult } from "../training-actions";
import { MoveToReviewedStage, reviewAgo, ReviewedNotice, ReviewFacts, ReviewForm, type SavedReview } from "./review-form";
import { CloseIcon, ReviewSheet } from "./review-sheet";

import t from "./treinar.module.css";

type Entry = ConversationReviewResult | { ok: "loading" };

/** Estado da revisão de cada conversa aberta. Ao abrir a conversa só consulta; `openReview` cria o caso se preciso. */
export function useConversationReview(leadId: string | null, enabled: boolean) {
  const [entries, setEntries] = useState<Record<string, Entry>>({});
  const usable = Boolean(enabled && leadId && !leadId.startsWith("unassigned-"));
  const entry = usable && leadId ? entries[leadId] ?? null : null;

  useEffect(() => {
    if (!usable || !leadId || entries[leadId]) return;
    let alive = true;
    setEntries((current) => ({ ...current, [leadId]: { ok: "loading" } }));
    void loadConversationReviewAction(leadId).then((result) => {
      if (alive) setEntries((current) => ({ ...current, [leadId]: result }));
    });
    return () => { alive = false; };
  }, [usable, leadId]); // eslint-disable-line react-hooks/exhaustive-deps

  const openReview = useCallback(async () => {
    if (!usable || !leadId) return;
    setEntries((current) => ({ ...current, [leadId]: { ok: "loading" } }));
    const result = await loadConversationReviewAction(leadId, { open: true });
    setEntries((current) => ({ ...current, [leadId]: result }));
  }, [usable, leadId]);

  const markSaved = useCallback((saved: SavedReview) => {
    setEntries((current) => ({ ...current, [saved.review.leadId]: { ok: true, state: "reviewed", review: saved.review } }));
  }, []);

  /** O usuário pode revisar (marketing e financeiro recebem a recusa e o botão some). */
  const allowed = usable && !(entry && entry.ok === false && entry.reason.startsWith("Só diretor"));
  const waiting = Boolean(entry && entry.ok === true && (entry.state === "fresh" || entry.state === "pending"));
  const note = entry && entry.ok === true
    ? entry.state === "fresh"
      ? { label: entry.move.targetLabel, at: entry.move.at, backLabel: entry.move.backLabel, backAt: entry.move.backAt }
      : entry.state === "pending" && entry.review.autoMoved && entry.review.targetLabel
        ? { label: entry.review.targetLabel, at: entry.review.decidedAt, backLabel: entry.review.leadStatus === entry.review.targetStatus ? null : entry.review.leadStatusLabel, backAt: entry.review.leadStatus === entry.review.targetStatus ? null : entry.review.leadStageAt }
        : null
    : null;
  /** "Mover para a etapa certa" deu certo: o caso aberto passa a mostrar a etapa nova. */
  const markMoved = useCallback((status: string) => {
    if (!leadId) return;
    setEntries((current) => {
      const found = current[leadId];
      if (!found || found.ok !== true || found.state !== "reviewed") return current;
      return { ...current, [leadId]: { ...found, review: { ...found.review, leadStatus: status, leadStatusLabel: LEAD_STATUS_LABELS[status] ?? status, leadStageAt: new Date().toISOString() } } };
    });
  }, [leadId]);
  return { entry, allowed, waiting, note, openReview, markSaved, markMoved };
}

export type ConversationReviewState = ReturnType<typeof useConversationReview>;

export function TrainIcon() {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 9l10-5 10 5-10 5z" /><path d="M6 11v5c3 2 9 2 12 0v-5" /></svg>;
}

/** Ícone do topo da conversa, na classe do botão redondo da conversa (`className`). */
export function ConversationTrainButton({ review, pressed, onClick, className }: { review: ConversationReviewState; pressed: boolean; onClick: () => void; className: string }) {
  if (!review.allowed) return null;
  return (
    <button type="button" className={`${className} ${t.trainBtn}`} aria-label="Treinar a IA nesta conversa" aria-pressed={pressed} title="Treinar a IA" onClick={onClick}>
      <TrainIcon />
      {review.waiting ? <span className={t.dot} aria-hidden="true" /> : null}
    </button>
  );
}

/** Aviso no meio das mensagens, no ponto em que a IA mudou a etapa. */
export function AiMoveReviewNote({ label, onReview }: { label: string; onReview: () => void }) {
  return (
    <span className={t.reviewNote} role="note">
      A IA moveu para {label}
      <button type="button" className={t.reviewNoteBtn} onClick={onReview}>Revisar</button>
    </span>
  );
}

/** Segundo aviso, no ponto em que a mudança da IA foi desfeita: onde o lead está de verdade. */
export function AiMoveCorrectedNote({ label }: { label: string }) {
  return <span className={`${t.reviewNote} ${t.reviewNotePlain}`} role="note">Corrigido: o lead voltou para {label}</span>;
}

function ReviewContent({ review, onSaved }: { review: ConversationReviewState; onSaved: (saved: SavedReview) => void }) {
  const entry = review.entry;
  const isFresh = Boolean(entry && entry.ok === true && entry.state === "fresh");
  const { openReview } = review;
  // Painel aberto noutra conversa: a mudança que ninguém revisou vira caso assim que aparece aqui.
  useEffect(() => {
    if (isFresh) void openReview();
  }, [isFresh, openReview]);
  if (!entry || entry.ok === "loading") {
    return (
      <div className={t.body} role="status" aria-label="Carregando a decisão da IA">
        <span className={t.bar} style={{ width: "70%" }} />
        <span className={t.bar} style={{ width: "90%" }} />
        <span className={t.bar} style={{ width: "50%" }} />
      </div>
    );
  }
  if (entry.ok === false) {
    return (
      <div className={t.panelEmpty}>
        <p className={t.emptyTitle}>Não consegui abrir a revisão</p>
        <p className={t.emptyText}>{entry.reason}</p>
        <button type="button" className={t.ghost} onClick={() => void review.openReview()}>Tentar de novo</button>
      </div>
    );
  }
  if (entry.state === "unavailable") {
    return (
      <div className={t.panelEmpty}>
        <p className={t.emptyTitle}>A fila ainda não está ligada</p>
        <p className={t.emptyText}>Falta rodar a migração 0259 neste servidor.</p>
      </div>
    );
  }
  if (entry.state === "none") {
    return (
      <div className={t.panelEmpty}>
        <p className={t.emptyTitle}>Nada para revisar aqui</p>
        <p className={t.emptyText}>A IA ainda não mudou a etapa deste lead. Quando mudar, a decisão aparece aqui.</p>
      </div>
    );
  }
  if (entry.state === "fresh") {
    return (
      <div className={t.body} role="status" aria-label="Carregando a decisão da IA">
        <span className={t.bar} style={{ width: "70%" }} />
      </div>
    );
  }
  if (entry.state === "reviewed") {
    return (
      <>
        <div className={t.body}>
          <ReviewFacts review={entry.review} />
          <ReviewedNotice review={entry.review} />
        </div>
        <div className={t.footer}><Link href="/ia/treinar" className={t.link}>Ver todos os casos</Link><MoveToReviewedStage review={entry.review} onMoved={review.markMoved} /></div>
      </>
    );
  }
  return <ReviewForm key={entry.review.id} review={entry.review} onSaved={onSaved} footerLink={<Link href="/ia/treinar" className={t.link}>Ver todos os casos</Link>} />;
}

function subtitle(review: ConversationReviewState) {
  const entry = review.entry;
  if (!entry || entry.ok !== true) return null;
  if (entry.state === "pending" || entry.state === "reviewed") return `Última decisão da IA nesta conversa · ${reviewAgo(entry.review.decidedAt)}`;
  return null;
}

function useSaved(review: ConversationReviewState) {
  return useCallback((saved: SavedReview) => {
    review.markSaved(saved);
    toast.success(saved.message);
  }, [review]);
}

/** Computador: no lugar do perfil, 440px. */
export function ConversationReviewPanel({ review, onClose }: { review: ConversationReviewState; onClose: () => void }) {
  const onSaved = useSaved(review);
  const sub = subtitle(review);
  return (
    <div className={t.panel} style={{ width: "100%", height: "100%", borderLeft: 0 }} aria-label="Treinar a IA nesta conversa">
      <div className={t.sheetHead}>
        <div className={t.sheetTitleWrap}>
          <h2 className={t.sheetTitle}>Treinar a IA</h2>
          {sub ? <p className={`${t.sheetSub} ${t.num}`}>{sub}</p> : null}
        </div>
        <button type="button" className={t.close} aria-label="Fechar" onClick={onClose}><CloseIcon /></button>
      </div>
      <ReviewContent review={review} onSaved={onSaved} />
    </div>
  );
}

/** Celular e telas médias: a mesma revisão na gaveta. */
export function ConversationReviewSheet({ review, open, onOpenChange }: { review: ConversationReviewState; open: boolean; onOpenChange: (open: boolean) => void }) {
  const onSaved = useSaved(review);
  return (
    <ReviewSheet open={open} onOpenChange={onOpenChange} title="Treinar a IA" subtitle={subtitle(review)}>
      <ReviewContent review={review} onSaved={onSaved} />
    </ReviewSheet>
  );
}
