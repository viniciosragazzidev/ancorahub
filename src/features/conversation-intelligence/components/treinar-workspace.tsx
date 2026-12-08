"use client";

/**
 * Tela "Treinar a IA" (/ia/treinar), 1:1 com o artifact "IA · Treinar a IA" (07/12/2026): abas Para revisar e
 * Revisados, taxa de acerto, tabela e gaveta da revisão. Depois de salvar, a gaveta abre o próximo caso.
 */
import Link from "next/link";
import { useMemo, useState } from "react";

import { LiteSelect } from "@/components/lite/controls";
import { toast } from "@/components/ui/sonner";
import type { ReviewCaseView, ReviewScreenData } from "../training-screen";
import { howShort, moveShort, MoveToReviewedStage, OpenConversationLink, reviewAgo, ReviewedNotice, ReviewFacts, ReviewForm, reviewWhen, verdictText, type SavedReview } from "./review-form";
import { ReviewSheet } from "./review-sheet";

import t from "./treinar.module.css";

type Tab = "pending" | "resolved";
const ALL = "__all__";

function BackIcon() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>;
}

export function TreinarHeader({ children }: { children?: React.ReactNode }) {
  return (
    <div className={t.head}>
      <Link href="/ia" className={t.back} aria-label="Voltar para IA"><BackIcon /></Link>
      <div className={t.headText}>
        <h1 className={t.title}>Treinar a IA</h1>
        <p className={t.lede}>Diga se a IA acertou. Cada revisão vira exemplo na próxima leitura.</p>
      </div>
      {children}
    </div>
  );
}

export function TreinarEmpty({ icon, title, text, action }: { icon?: "list" | "check" | "alert"; title: string; text: string; action?: React.ReactNode }) {
  return (
    <div className={t.empty}>
      {icon ? (
        <span className={t.emptyIcon}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {icon === "list" ? <path d="M4 7h16M4 12h10M4 17h6" /> : icon === "check" ? <path d="M5 12.5l4.5 4.5L19 7.5" /> : <><path d="M12 7v6M12 17h.01" /><circle cx="12" cy="12" r="9" /></>}
          </svg>
        </span>
      ) : null}
      <p className={t.emptyTitle}>{title}</p>
      <p className={t.emptyText}>{text}</p>
      {action}
    </div>
  );
}

export function TreinarWorkspace({ data }: { data: ReviewScreenData }) {
  const [tab, setTab] = useState<Tab>("pending");
  const [pending, setPending] = useState(data.pending);
  const [resolved, setResolved] = useState(data.resolved);
  const [pendingTotal, setPendingTotal] = useState(data.pendingTotal);
  const [resolvedTotal, setResolvedTotal] = useState(data.resolvedTotal);
  const [accuracy, setAccuracy] = useState(data.accuracy);
  const [unit, setUnit] = useState(ALL);
  const [openId, setOpenId] = useState<string | null>(null);
  const [reviewedEver, setReviewedEver] = useState(data.resolvedTotal > 0);

  const inUnit = (row: ReviewCaseView) => unit === ALL || row.branchId === unit;
  const rows = useMemo(() => (tab === "pending" ? pending : resolved).filter(inUnit), [tab, pending, resolved, unit]); // eslint-disable-line react-hooks/exhaustive-deps
  const open = openId ? [...pending, ...resolved].find((row) => row.id === openId) ?? null : null;
  const unitOptions = [{ value: ALL, label: "Todas as unidades" }, ...data.units.map((item) => ({ value: item.id, label: item.name }))];

  function nextAfter(id: string) {
    const list = pending.filter(inUnit);
    const index = list.findIndex((row) => row.id === id);
    return list[index + 1] ?? list[index - 1] ?? null;
  }

  function saved({ review, message }: SavedReview) {
    const next = nextAfter(review.id);
    setPending((list) => list.filter((row) => row.id !== review.id));
    setPendingTotal((total) => Math.max(0, total - 1));
    setResolved((list) => [review, ...list]);
    setResolvedTotal((total) => total + 1);
    setAccuracy((current) => ({ right: current.right + (review.verdict === "right" ? 1 : 0), total: current.total + 1 }));
    setReviewedEver(true);
    toast.success(message);
    setOpenId(next?.id ?? null);
  }

  function skip(id: string) {
    setOpenId(nextAfter(id)?.id ?? null);
  }

  const shown = tab === "pending" ? pendingTotal : resolvedTotal;
  const footText = tab === "pending"
    ? shown > pending.length
      ? `Mostrando os ${pending.length} mais novos de ${shown}. Revise e os próximos aparecem.`
      : `${shown} ${shown === 1 ? "caso" : "casos"} para revisar. Os mais novos primeiro.`
    : shown > resolved.length
      ? `Mostrando as ${resolved.length} revisões mais recentes de ${shown}.`
      : `${shown} ${shown === 1 ? "revisão" : "revisões"}. As mais recentes primeiro.`;

  return (
    <div className={t.page}>
      <TreinarHeader>
        {data.units.length > 1 ? (
          <div className={t.unit}><LiteSelect label="Unidade" hideLabel value={unit} options={unitOptions} onChange={setUnit} /></div>
        ) : null}
      </TreinarHeader>

      <div className={t.card}>
        <div className={t.cardHead}>
          <div role="tablist" aria-label="Casos" className={t.tabs}>
            <button type="button" role="tab" aria-selected={tab === "pending"} className={`${t.tab} ${t.num}`} onClick={() => setTab("pending")}>
              Para revisar <span className={t.tabCount}>{pendingTotal}</span>
            </button>
            <button type="button" role="tab" aria-selected={tab === "resolved"} className={`${t.tab} ${t.num}`} onClick={() => setTab("resolved")}>
              Revisados <span className={t.tabCount}>{resolvedTotal}</span>
            </button>
          </div>
          {accuracy.total ? (
            <p className={`${t.accuracy} ${t.num}`}>A IA acertou <strong>{accuracy.right} de {accuracy.total}</strong> revisões nos últimos 30 dias</p>
          ) : null}
        </div>

        {rows.length ? (
          <>
            <div className={t.cols} aria-hidden="true">
              <span>Lead</span><span>O que a IA fez</span><span>{tab === "pending" ? "Por que entrou na fila" : "Revisão"}</span><span>Quando</span>
            </div>
            {rows.map((row) => {
              const who = [row.branchName, row.brokerName].filter(Boolean).join(" · ");
              const third = tab === "pending" ? row.triggerLabel : verdictText(row);
              const when = reviewWhen(tab === "pending" ? row.decidedAt : row.resolvedAt ?? row.decidedAt);
              return (
                <div key={row.id}>
                  <button type="button" className={t.row} aria-current={openId === row.id ? "true" : undefined} onClick={() => setOpenId(row.id)}>
                    <span className={t.cell}><span className={t.strong}>{row.leadName}</span><span className={t.sub}>{who || "Sem unidade"}</span></span>
                    <span className={t.cell}><span className={t.plain}>{moveShort(row)}</span><span className={`${t.sub} ${t.num}`}>{howShort(row)}</span></span>
                    <span className={t.why}>{third}</span>
                    <span className={`${t.when} ${t.num}`}>{when}</span>
                  </button>
                  <button type="button" className={t.mRow} aria-current={openId === row.id ? "true" : undefined} onClick={() => setOpenId(row.id)}>
                    <span className={t.mTop}><span className={t.strong}>{row.leadName}</span><span className={`${t.mWhen} ${t.num}`}>{when}</span></span>
                    <span className={t.mMove}>{moveShort(row)}</span>
                    <span className={t.sub}>{third}</span>
                  </button>
                </div>
              );
            })}
            <div className={`${t.foot} ${t.num}`}>{footText}</div>
          </>
        ) : tab === "pending" ? (
          reviewedEver
            ? <TreinarEmpty icon="check" title="Tudo revisado" text="A IA já está usando as suas correções." />
            : <TreinarEmpty icon="list" title="Nada para revisar" text="Os casos aparecem quando a IA move um lead para fechamento ou venda." />
        ) : (
          <TreinarEmpty icon="list" title="Nenhuma revisão ainda" text="As revisões salvas aparecem aqui." />
        )}
      </div>

      <ReviewSheet
        open={Boolean(open)}
        onOpenChange={(next) => { if (!next) setOpenId(null); }}
        title={open?.leadName ?? ""}
        subtitle={open ? [open.branchName, open.brokerName, reviewAgo(open.decidedAt)].filter(Boolean).join(" · ") : null}
      >
        {open ? (
          open.status === "pending" ? (
            <ReviewForm key={open.id} review={open} onSaved={saved} onSkip={() => skip(open.id)} footerLink={<OpenConversationLink leadId={open.leadId} />} />
          ) : (
            <>
              <div className={t.body}>
                <ReviewedNotice review={open} />
                <ReviewFacts review={open} />
              </div>
              <div className={t.footer}><OpenConversationLink leadId={open.leadId} /><MoveToReviewedStage review={open} /></div>
            </>
          )
        ) : null}
      </ReviewSheet>
    </div>
  );
}
