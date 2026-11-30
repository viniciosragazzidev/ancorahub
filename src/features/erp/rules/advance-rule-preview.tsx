"use client";
/**
 * Prévia da regra no formulário "Novo adiantamento" (30/11/2026): com a venda ligada, mostra o limite e, quando o
 * valor passa dele (ou a regra não permite adiantamento), o bloqueio. O diretor pode escrever o motivo da exceção, que
 * segue no formulário como `advanceException`. A decisão de verdade é do servidor ao preparar.
 */
import { useEffect, useState } from "react";
import Link from "next/link";

import { IconTile } from "@/components/lite/vivo";

import { parseMoneyCents } from "../contracts";
import { EXCEPTION_MAX, EXCEPTION_MIN } from "./advance-rules";
import { previewAdvanceForSaleAction, type AdvancePreview } from "./advance-rules-actions";
import s from "./rules.module.css";

function centsOf(text: string): number | null {
  if (!text.trim()) return null;
  try {
    return parseMoneyCents(text);
  } catch {
    return null;
  }
}

/** `fixture`: só na prévia de desenvolvimento (sem servidor). */
export function AdvanceRulePreview({ saleId, beneficiaryId, amountText, fixture }: { saleId: string | null; beneficiaryId: string | null; amountText: string; fixture?: AdvancePreview }) {
  const [preview, setPreview] = useState<AdvancePreview | null>(fixture ?? null);
  const [error, setError] = useState<string | null>(null);
  const amountCents = centsOf(amountText);

  useEffect(() => {
    if (!saleId || fixture) return;
    let alive = true;
    const timer = window.setTimeout(() => {
      void previewAdvanceForSaleAction({ saleId, beneficiaryId, amountCents }).then((result) => {
        if (!alive) return;
        if (result.ok) {
          setPreview(result.data);
          setError(null);
        } else {
          setPreview(null);
          setError(result.message);
        }
      });
    }, 300);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [saleId, beneficiaryId, amountCents, fixture]);

  if (!saleId) {
    return (
      <div className={s.preview}>
        <IconTile tone="neutral"><span style={{ fontSize: 13 }}>i</span></IconTile>
        <span className={s.previewText}><span className={s.previewSub}>Sem venda ligada, as regras de adiantamento não se aplicam. Ligue a venda para conferir o limite.</span></span>
      </div>
    );
  }
  if (error) return <p className={`${s.feedback} ${s.feedbackError}`} role="alert">{error}</p>;
  if (!preview) return <p className={s.feedback} role="status">Conferindo a regra desta venda…</p>;

  const blocked = preview.status === "bloqueado";
  if (preview.saleWithoutCarrier) {
    return (
      <div className={s.preview} role="status" aria-live="polite">
        <IconTile tone="neutral"><span style={{ fontSize: 13 }}>i</span></IconTile>
        <span className={s.previewText}>
          <span>Esta venda não tem operadora identificada: as regras não se aplicam e o valor é livre.</span>
          <span className={s.previewSub}>
            Informe a operadora e o plano na venda para a regra valer. <Link className={s.inlineLink} href={`/vendas/${encodeURIComponent(preview.saleId)}`}>Abrir a venda</Link>
          </span>
        </span>
      </div>
    );
  }
  const bondHint = preview.bondLabel
    ? <span className={s.previewSub}>Corretor {preview.bondLabel}.</span>
    : (
      <span className={s.previewSub}>
        Corretor sem vínculo definido: valem só as regras para todos.
        {preview.canSetBond && preview.bondUserId ? <> <Link className={s.inlineLink} href={`/equipe/${encodeURIComponent(preview.bondUserId)}`}>Definir o vínculo</Link></> : " A direção ou a gestão define o vínculo no perfil do corretor."}
      </span>
    );
  return (
    <>
      <div className={s.preview} role="status" aria-live="polite">
        <IconTile tone="blue"><span style={{ fontSize: 13 }}>R</span></IconTile>
        <span className={s.previewText}>
          <span>{preview.description}</span>
          {preview.carrierSourceNote ? <span className={s.previewSub}>{preview.carrierSourceNote}</span> : null}
          {bondHint}
        </span>
      </div>
      {blocked ? (
        <div className={`${s.preview} ${s.blocked}`} style={{ flexDirection: "column", gap: 10 }}>
          <span className={s.blockedTitle}>{preview.blockedReason}</span>
          {preview.canException ? (
            <label className={s.field}>
              Motivo da exceção (fica registrado no lançamento)
              <textarea className={s.textarea} name="advanceException" required minLength={EXCEPTION_MIN} maxLength={EXCEPTION_MAX} placeholder="Por que este adiantamento passa da regra" />
            </label>
          ) : (
            <span className={s.previewSub}>Só o diretor libera uma exceção, escrevendo o motivo. Ajuste o valor ou peça a liberação.</span>
          )}
        </div>
      ) : null}
    </>
  );
}
