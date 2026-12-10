"use client";

/**
 * Recuperação de senha 1:1 (28/11/2026, artifact "Equipe", prancheta Recuperações): faixa de quatro números, tabela
 * com busca, abas de status e paginação de 20, "Aprovar" e "Recusar" na linha e na gaveta do pedido, e uma linha curta
 * dizendo que o link vai pelo WhatsApp ao aprovar. Recusar abre a confirmação com a justificativa opcional.
 *
 * Mesmas Server Actions (approveResetAction, rejectResetAction). Feedback (FEEDBACK.md, nível 1): o botão mostra o
 * envio e a lista confirma depois do servidor, com a mensagem dele; a falha mostra a causa e "Tentar de novo".
 */
import { useMemo, useState } from "react";
import { CheckCircle2, Hourglass, KeyRound, XCircle } from "@/components/icons";

import { StatusDot } from "@/components/lite/vivo";

import { PlConfirm, PlSheet } from "@/app/(dashboard)/leads/distribuicao/plantao/_components/plantoes-1a1-kit";
import { formatLiteDate } from "@/components/lite/format/date";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ComercialPage, FilterTabs, ListFoot, SearchField, StatStrip, cm } from "@/features/comercial-lite/comercial-kit";
import { cn } from "@/lib/utils";

import t from "../../_components/team-1a1.module.css";
import x from "../../_components/equipe-sec-1a1.module.css";
import { approveResetAction, rejectResetAction, type RecoveryActionState } from "../actions";
import { ActionNote, BusyLabel, useActionStatus } from "./action-status-lite";

export type RecoveryLiteRequest = {
  id: string;
  userId: string;
  userEmail: string;
  status: string;
  createdAt: string;
  reviewedAt: string | null;
  directorNotes: string | null;
  userName: string;
};

const STATUS: Record<string, { label: string; tone?: "good" | "warn" }> = {
  requested: { label: "Pendente", tone: "warn" },
  approved: { label: "Aprovada", tone: "good" },
  rejected: { label: "Rejeitada" },
  completed: { label: "Concluída", tone: "good" },
};
const DATE_TIME = { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" } as const;
const PAGE_SIZE = 20;
const COLUMNS = "minmax(0,2.2fr) 170px 120px 170px 240px";

type StatusFilter = "all" | "requested" | "approved" | "rejected" | "completed";

function outcome(request: RecoveryLiteRequest) {
  if (request.status === "approved") return "Link enviado";
  if (request.status === "completed") return "Senha redefinida";
  if (request.status === "rejected") return request.directorNotes ? "Com justificativa" : "Sem justificativa";
  return "Sem análise";
}

function StatusBadge({ status }: { status: string }) {
  const info = STATUS[status];
  return <StatusDot tone={info?.tone === "good" ? "success" : info?.tone === "warn" ? "warning" : "neutral"}>{info?.label ?? status}</StatusDot>;
}

export function RecoveryLite({ requests }: { requests: RecoveryLiteRequest[] }) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [page, setPage] = useState(1);
  const [rejecting, setRejecting] = useState<RecoveryLiteRequest | null>(null);
  const [reason, setReason] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const { status: feedback, run: runAction, show } = useActionStatus();

  const counts = useMemo(() => {
    const by = (value: string) => requests.filter((request) => request.status === value).length;
    return { all: requests.length, requested: by("requested"), approved: by("approved"), rejected: by("rejected"), completed: by("completed") };
  }, [requests]);

  const rows = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("pt-BR");
    return requests
      .filter((request) => status === "all" || request.status === status)
      .filter((request) => !needle || [request.userName, request.userEmail].some((value) => value.toLocaleLowerCase("pt-BR").includes(needle)))
      // Mais recente primeiro: quem pediu agora é quem está esperando.
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [requests, status, query]);
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const current = Math.min(page, totalPages);
  const pageRows = rows.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const opened = openId ? requests.find((request) => request.id === openId) ?? null : null;

  const run = (action: typeof approveResetAction, data: FormData, request: RecoveryLiteRequest) => {
    const approving = action === approveResetAction;
    setPendingId(request.id);
    void runAction("list", async () => {
      const result: RecoveryActionState = await action({}, data);
      if (result.error) return { ok: false as const, error: result.error };
      return result;
    }, {
      done: approving ? `Pedido de ${request.userName} aprovado` : `Pedido de ${request.userName} rejeitado`,
      fallback: approving ? "Não deu para aprovar o pedido agora." : "Não deu para rejeitar o pedido agora.",
      keeps: "O pedido continua pendente.",
    }).then((result) => {
      // A mensagem do servidor (ex.: link enviado por WhatsApp) vira a confirmação na lista.
      if (result && "message" in result && result.message) show("list", { state: "done", label: result.message });
    }).finally(() => setPendingId(null));
  };

  const approve = (request: RecoveryLiteRequest) => {
    const data = new FormData();
    data.set("requestId", request.id);
    run(approveResetAction, data, request);
  };

  const confirmReject = () => {
    if (!rejecting) return;
    const data = new FormData();
    data.set("requestId", rejecting.id);
    if (reason) data.set("reason", reason);
    run(rejectResetAction, data, rejecting);
    setRejecting(null);
    setReason("");
  };

  const actionsOf = (request: RecoveryLiteRequest) => request.status === "requested" ? (
    <span className={x.rowActs} onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
      <button type="button" className={cn(cm.pill, cm.quiet)} disabled={pendingId === request.id} onClick={() => approve(request)}>
        <BusyLabel busy={pendingId === request.id} label="Aprovando…">Aprovar</BusyLabel>
      </button>
      <button type="button" className={cn(cm.pill, x.ghost)} aria-label={`Recusar a solicitação de ${request.userName}`} disabled={pendingId === request.id} onClick={() => setRejecting(request)}>Recusar</button>
    </span>
  ) : <span className={cn(cm.muted, x.right)} style={{ display: "block" }}>{outcome(request)}</span>;

  return (
    <ComercialPage title="Recuperação de senha" summary={`${counts.all.toLocaleString("pt-BR")} ${counts.all === 1 ? "pedido" : "pedidos"} · ${counts.requested.toLocaleString("pt-BR")} ${counts.requested === 1 ? "pendente" : "pendentes"}`}>
      <StatStrip vivo items={[
        { label: "Pendentes", value: counts.requested, detail: "aguardando análise", icon: <Hourglass aria-hidden="true" /> },
        { label: "Aprovadas", value: counts.approved, detail: "link enviado à pessoa", icon: <CheckCircle2 aria-hidden="true" /> },
        { label: "Rejeitadas", value: counts.rejected, detail: "pedidos recusados", icon: <XCircle aria-hidden="true" /> },
        { label: "Concluídas", value: counts.completed, detail: "senha redefinida", icon: <KeyRound aria-hidden="true" /> },
      ]} />

      <section className={cm.card} aria-label="Pedidos de recuperação">
        <div className={cm.bar}>
          <SearchField value={query} onChange={(value) => { setQuery(value); setPage(1); }} placeholder="Buscar por nome ou e-mail" label="Buscar solicitações" />
          <span className={x.barNote}>Ao aprovar, o link de acesso vai pelo WhatsApp da pessoa.</span>
        </div>
        {feedback.list?.state === "busy" ? null : <div className={t.noteRow}><ActionNote status={feedback.list} /></div>}
        <FilterTabs<StatusFilter> label="Status" value={status} onChange={(value) => { setStatus(value); setPage(1); }} items={[
          { value: "all", label: "Todas", count: counts.all },
          { value: "requested", label: "Pendentes", count: counts.requested },
          { value: "approved", label: "Aprovadas", count: counts.approved },
          { value: "rejected", label: "Rejeitadas", count: counts.rejected },
          { value: "completed", label: "Concluídas", count: counts.completed },
        ]} />
        <div className={cm.desktopOnly}>
          <ScrollArea orientation="horizontal">
            <div className={t.tableMin} role="table" aria-label="Solicitações de recuperação de senha">
              <div className={cn(cm.row, cm.th)} role="row" style={{ gridTemplateColumns: COLUMNS }}>
                <span role="columnheader">Pessoa</span><span role="columnheader">Quando</span><span role="columnheader">Status</span><span role="columnheader">Análise</span><span role="columnheader" className={x.right}>Ações</span>
              </div>
              {pageRows.length ? pageRows.map((request) => (
                <div key={request.id} className={cm.row} role="row" tabIndex={0} data-request={request.id} style={{ gridTemplateColumns: COLUMNS }} onClick={() => setOpenId(request.id)} onKeyDown={(event) => { if (event.key === "Enter" && event.target === event.currentTarget) setOpenId(request.id); }}>
                  <span role="cell" style={{ minWidth: 0 }}><span className={cm.t1}>{request.userName}</span><span className={cm.sub}>{request.userEmail}</span></span>
                  <span role="cell" className={cm.num}>{formatLiteDate(request.createdAt, DATE_TIME)}</span>
                  <span role="cell"><StatusBadge status={request.status} /></span>
                  <span role="cell" className={cn(cm.num, !request.reviewedAt && cm.muted)}>{request.reviewedAt ? formatLiteDate(request.reviewedAt, DATE_TIME) : "Sem análise"}</span>
                  <span role="cell">{actionsOf(request)}</span>
                </div>
              )) : (
                <div className={cm.empty}><p className={cm.emptyTitle}>{requests.length === 0 ? "Nenhum pedido até agora" : "Nenhum pedido encontrado"}</p><p className={cm.emptyText}>{requests.length === 0 ? "Quando alguém pedir para recuperar a senha, o pedido aparece aqui." : "Ajuste a busca ou o status."}</p></div>
              )}
            </div>
          </ScrollArea>
        </div>
        <div className={cm.mobileOnly}>
          {pageRows.map((request) => (
            <div key={request.id} className={cm.mRow} role="button" tabIndex={0} onClick={() => setOpenId(request.id)} onKeyDown={(event) => { if (event.key === "Enter") setOpenId(request.id); }}>
              <div className={cm.mBody}><span className={cm.t1}>{request.userName}</span><span className={cm.sub}>{formatLiteDate(request.createdAt, DATE_TIME)}</span></div>
              <div className={cm.mEnd}><StatusBadge status={request.status} /></div>
            </div>
          ))}
          {pageRows.length ? null : <div className={cm.empty}><p className={cm.emptyTitle}>Nenhum pedido encontrado</p></div>}
        </div>
        <ListFoot page={current} totalPages={totalPages} total={rows.length} pageSize={PAGE_SIZE} noun={rows.length === 1 ? "pedido" : "pedidos"} onPage={setPage} label="Páginas de pedidos" />
      </section>

      <PlSheet
        open={opened !== null}
        onOpenChange={(open) => { if (!open) setOpenId(null); }}
        title={opened?.userName ?? ""}
        description={opened?.userEmail}
        badges={opened ? <StatusBadge status={opened.status} /> : null}
        footer={opened?.status === "requested" ? (
          <>
            <button type="button" className={cn(cm.pill, cm.primary)} style={{ flex: 1 }} disabled={pendingId === opened.id} onClick={() => approve(opened)}>
              <BusyLabel busy={pendingId === opened.id} label="Aprovando…">Aprovar</BusyLabel>
            </button>
            <button type="button" className={cn(cm.pill, cm.quiet)} disabled={pendingId === opened.id} onClick={() => setRejecting(opened)}>Recusar</button>
          </>
        ) : undefined}
      >
        {opened ? (
          <>
            <dl className={cn(cm.dl, cm.num)}>
              <dt>Pedido em</dt><dd>{formatLiteDate(opened.createdAt, DATE_TIME)}</dd>
              <dt>Status</dt><dd>{STATUS[opened.status]?.label ?? opened.status}</dd>
              <dt>Análise</dt><dd>{opened.reviewedAt ? formatLiteDate(opened.reviewedAt, DATE_TIME) : "Sem análise"}</dd>
              {opened.status === "rejected" ? <><dt>Justificativa</dt><dd>{opened.directorNotes ?? "Nenhuma justificativa fornecida."}</dd></> : null}
            </dl>
            <ActionNote status={feedback.list?.state === "busy" ? undefined : feedback.list} />
            {opened.status === "requested" ? <p className={x.sheetNote}>Ao aprovar, o link de acesso único vai pelo WhatsApp da pessoa. Recusar pede uma justificativa opcional.</p> : null}
          </>
        ) : null}
      </PlSheet>

      <PlConfirm
        open={rejecting !== null}
        onOpenChange={(open) => { if (!open) { setRejecting(null); setReason(""); } }}
        title="Recusar solicitação"
        danger
        confirmLabel="Recusar solicitação"
        onConfirm={confirmReject}
        description={(
          <span className={x.field}>
            <span>Recusar o pedido de {rejecting?.userEmail}? A justificativa é opcional.</span>
            <label className={x.label} htmlFor="recuperacao-motivo">Justificativa (opcional)</label>
            <textarea id="recuperacao-motivo" className={x.textarea} rows={3} placeholder="Ex.: procurar o RH presencialmente" value={reason} onChange={(event) => setReason(event.target.value)} />
          </span>
        )}
      />
    </ComercialPage>
  );
}
