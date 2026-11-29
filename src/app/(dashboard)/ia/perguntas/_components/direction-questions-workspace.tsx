"use client";

/**
 * Perguntas para a direção (/ia/perguntas), 1:1 com o artifact "Crescimento: IA acompanhar" (29/11/2026): faixa com
 * abertas, respondidas e ensinadas, tabela com abas Abertas e Respondidas e a gaveta com a pergunta, o trecho da conversa
 * em balões e o campo da resposta. "Enviar ao lead" usa o canal da conversa; "Ensinar a IA" guarda a resposta na base de
 * conhecimento. Sucesso só depois do servidor (FEEDBACK.md, nível 1).
 */
import { useId, useMemo, useState } from "react";
import Link from "next/link";

import { PlSheet } from "@/app/(dashboard)/leads/distribuicao/plantao/_components/plantoes-1a1-kit";
import { LiteActionButton, LiteMenu } from "@/components/lite/controls";
import { formatLiteDate } from "@/components/lite/format/date";
import { ScrollArea } from "@/components/ui/scroll-area";
import { FilterTabs } from "@/features/comercial-lite/comercial-kit";
import cm from "@/features/comercial-lite/comercial-1a1.module.css";
import { answerDirectionQuestionAction } from "@/features/ai-qualification/direction-questions-actions";
import {
  DIRECTION_ANSWER_MAX,
  EXCERPT_SPEAKER,
  describeDirectionOutcome,
  directionChannelLabel,
  directionQuestionsForTab,
  directionStatusView,
  type DirectionQuestionRow,
  type DirectionQuestionTab,
} from "@/features/ai-qualification/direction-questions-core";
import { cn } from "@/lib/utils";

import ia from "../../_components/ia-1a1.module.css";
import { IaBadge, IaStrip } from "../../_components/ia-kit";

export type DirectionQuestionsServices = {
  answer: (input: { id: string; answer: string; sendToLead: boolean; teach: boolean }) => Promise<{ ok: true; row: DirectionQuestionRow | null } | { ok: false; error: string }>;
};

const defaultServices: DirectionQuestionsServices = { answer: answerDirectionQuestionAction };

const COLUMNS = "130px minmax(0, 0.8fr) minmax(0, 2fr) 110px 36px";

function when(value: string | null) {
  return formatLiteDate(value, { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }, "Sem data");
}

function hour(value: string | null) {
  return formatLiteDate(value, { hour: "2-digit", minute: "2-digit" }, "");
}

function leadLabel(row: DirectionQuestionRow) {
  return row.leadName?.trim() || "Lead sem nome";
}

function StatusBadge({ status }: { status: DirectionQuestionRow["status"] }) {
  const view = directionStatusView(status);
  return <IaBadge tone={view.tone}>{view.label}</IaBadge>;
}

/** `canTeach`: só o diretor ensina a IA (26/11); o gestor da unidade responde e envia ao lead. */
export function DirectionQuestionsWorkspace({ initialRows, canTeach = true, services = defaultServices }: { initialRows: DirectionQuestionRow[]; canTeach?: boolean; services?: DirectionQuestionsServices }) {
  const [rows, setRows] = useState(initialRows);
  const [tab, setTab] = useState<DirectionQuestionTab>("open");
  const [openId, setOpenId] = useState<string | null>(null);
  const [answer, setAnswer] = useState("");
  const [sendToLead, setSendToLead] = useState(true);
  const [teach, setTeach] = useState(canTeach);
  // Respondida pela gaveta: o botão fica mostrando o resultado até a gaveta fechar.
  const [answeredHere, setAnsweredHere] = useState<string | null>(null);
  const answerId = useId();

  const openCount = rows.filter((row) => row.status === "open").length;
  const taughtCount = rows.filter((row) => row.taught).length;
  const visible = useMemo(() => directionQuestionsForTab(rows, tab), [rows, tab]);
  const open = openId ? rows.find((row) => row.id === openId) ?? null : null;

  const openRow = (row: DirectionQuestionRow) => {
    setOpenId(row.id);
    setAnswer("");
    setSendToLead(Boolean(row.leadId));
    setTeach(canTeach);
    setAnsweredHere(null);
  };

  const submit = async (row: DirectionQuestionRow) => {
    const result = await services.answer({ id: row.id, answer, sendToLead: sendToLead && Boolean(row.leadId), teach: canTeach && teach });
    if (!result.ok) return { ok: false as const, message: result.error };
    const updated: DirectionQuestionRow = result.row ?? {
      ...row,
      status: "answered",
      answer: answer.trim(),
      answeredAt: new Date().toISOString(),
      sentToLeadAt: sendToLead ? new Date().toISOString() : null,
      taught: canTeach && teach,
    };
    setRows((current) => current.map((item) => (item.id === row.id ? updated : item)));
    setAnsweredHere(row.id);
    return { ok: true as const };
  };

  const menu = (row: DirectionQuestionRow) => (
    <LiteMenu
      label={`Ações da pergunta de ${leadLabel(row)}`}
      items={[
        { id: "open", label: row.status === "open" ? "Responder" : "Ver resposta", onSelect: () => openRow(row) },
        ...(row.leadId ? [{ id: "lead", label: "Abrir lead", href: `/leads/${row.leadId}` }] : []),
      ]}
    />
  );

  const empty = (
    <div className={cm.empty}>
      <p className={cm.emptyTitle}>{tab === "open" ? "Nenhuma pergunta aberta" : "Nenhuma pergunta respondida ainda"}</p>
      <p className={cm.emptyText}>{tab === "open" ? "A IA está sabendo responder." : "Quando você responder uma pergunta, ela aparece aqui."}</p>
    </div>
  );

  const answering = open && (open.status === "open" || answeredHere === open.id);
  const locked = open ? answeredHere === open.id : false;

  return (
    <>
      <IaStrip items={[
        { label: "Abertas", value: openCount, detail: "o lead espera a resposta" },
        { label: "Respondidas", value: rows.length - openCount, detail: "até agora" },
        { label: "Ensinadas à IA", shortLabel: "Ensinadas", value: taughtCount, detail: "a IA já sabe responder" },
      ]} />

      <section className={cm.card} aria-label="Perguntas para a direção">
        <div className={ia.tabsTop}>
          <FilterTabs<DirectionQuestionTab> label="Situação" value={tab} onChange={setTab} items={[
            { value: "open", label: "Abertas", count: openCount },
            { value: "answered", label: "Respondidas", count: rows.length - openCount },
          ]} />
        </div>
        <div className={cm.desktopOnly}>
          <ScrollArea orientation="horizontal">
            <div role="table" aria-label="Perguntas para a direção">
              <div className={cn(cm.row, cm.th)} role="row" style={{ gridTemplateColumns: COLUMNS }}>
                <span role="columnheader">Quando</span><span role="columnheader">Lead</span><span role="columnheader">Pergunta</span><span role="columnheader">Situação</span><span role="columnheader"><span className="sr-only">Ações</span></span>
              </div>
              {visible.length ? visible.map((row) => (
                <div
                  key={row.id}
                  className={cm.row}
                  role="row"
                  tabIndex={0}
                  style={{ gridTemplateColumns: COLUMNS, paddingTop: 16, paddingBottom: 16 }}
                  onClick={() => openRow(row)}
                  onKeyDown={(event) => { if (event.key === "Enter" && event.target === event.currentTarget) openRow(row); }}
                >
                  <span role="cell" className={cm.num}>{when(row.createdAt)}</span>
                  <span role="cell" className={cm.cell}>{leadLabel(row)}</span>
                  <span role="cell" className={cn(ia.q2, ia.clamp2)}>{row.question}</span>
                  <span role="cell"><StatusBadge status={row.status} /></span>
                  <span role="cell" onClick={(event) => event.stopPropagation()}>{menu(row)}</span>
                </div>
              )) : empty}
            </div>
          </ScrollArea>
        </div>
        <div className={cm.mobileOnly}>
          {visible.map((row) => (
            <button key={row.id} type="button" className={cn(cm.mRow, ia.mButton, ia.mStack)} onClick={() => openRow(row)}>
              <span className={ia.mCol}>
                <span className={ia.mTop}><span>{leadLabel(row)} · {when(row.createdAt)}</span><StatusBadge status={row.status} /></span>
                <span className={cn(ia.q2, ia.clamp2)}>{row.question}</span>
              </span>
            </button>
          ))}
          {visible.length ? null : empty}
        </div>
        <p className={ia.footNote}>Quando a IA não sabe algo, ela diz ao lead que vai confirmar com a equipe e a pergunta chega aqui.</p>
      </section>

      <PlSheet
        open={Boolean(open)}
        onOpenChange={(value) => { if (!value) { setOpenId(null); setAnsweredHere(null); } }}
        title={open ? `Pergunta de ${leadLabel(open)}` : "Pergunta"}
        description={open ? `${when(open.createdAt)} · ${directionChannelLabel(open.transport)}` : undefined}
        badges={open ? <StatusBadge status={open.status} /> : null}
        footer={open ? (
          <>
            {answering ? (
              <LiteActionButton
                className={ia.footGrow}
                busyLabel={sendToLead ? "Enviando…" : "Salvando…"}
                doneLabel={locked ? describeDirectionOutcome(open) : "Respondida"}
                keeps="A pergunta continua aberta."
                errorFallback="Não deu para responder agora."
                disabled={answer.trim().length < 2 && !locked}
                onAction={() => submit(open)}
              >
                Responder
              </LiteActionButton>
            ) : null}
            {open.leadId ? <Link href={`/leads/${open.leadId}`} className={cn(cm.pill, answering ? cm.quiet : cm.primary, !answering && ia.footGrow)}>Abrir lead</Link> : null}
          </>
        ) : undefined}
      >
        {open ? (
          <>
            <section className={ia.block}>
              <h3 className={ia.bt}>Pergunta</h3>
              <p className={ia.question}>{open.question}</p>
            </section>
            <section className={ia.block}>
              <h3 className={ia.bt}>Trecho da conversa</h3>
              {open.excerpt.length ? (
                <div className={ia.msgs}>
                  {open.excerpt.map((line, index) => (
                    <p key={`${line.at ?? "sem-data"}-${index}`} className={cn(ia.msg, line.from === "lead" ? ia.msgIn : ia.msgOut)}>
                      <small>{EXCERPT_SPEAKER[line.from]}{line.at ? ` · ${hour(line.at)}` : ""}</small>
                      {line.text}
                    </p>
                  ))}
                </div>
              ) : (
                <p className={ia.bx}>Sem mensagens guardadas desta conversa.</p>
              )}
            </section>
            {open.status === "answered" && !locked ? (
              <section className={ia.block}>
                <h3 className={ia.bt}>Resposta</h3>
                <p className={ia.bx}>{open.answer}</p>
                <p className={ia.bm}>
                  {describeDirectionOutcome(open)} {open.answeredByName ? `Por ${open.answeredByName}` : ""}{open.answeredAt ? ` em ${when(open.answeredAt)}.` : ""}
                </p>
              </section>
            ) : null}
            {answering ? (
              <section className={ia.block}>
                <label className={ia.lbl} htmlFor={answerId}>Sua resposta</label>
                <textarea
                  id={answerId}
                  className={ia.ta}
                  value={locked ? open.answer ?? answer : answer}
                  onChange={(event) => setAnswer(event.target.value)}
                  maxLength={DIRECTION_ANSWER_MAX}
                  readOnly={locked}
                  placeholder="Ex.: Sim, a Amil cobre o hospital no plano S450."
                />
                <label className={ia.chk}>
                  <input type="checkbox" checked={sendToLead && Boolean(open.leadId)} disabled={!open.leadId || locked} onChange={(event) => setSendToLead(event.target.checked)} />
                  <span>Enviar ao lead pelo {directionChannelLabel(open.transport)}</span>
                </label>
                {canTeach ? (
                  <label className={ia.chk}>
                    <input type="checkbox" checked={teach} disabled={locked} onChange={(event) => setTeach(event.target.checked)} />
                    <span>Ensinar a IA para as próximas vezes</span>
                  </label>
                ) : null}
              </section>
            ) : null}
          </>
        ) : null}
      </PlSheet>
    </>
  );
}
