"use client";

/**
 * Equipe 1:1 (28/11/2026, artifact "Equipe", direção limpa): título e resumo, "Convidar" como único primário e o resto
 * no ⋯, faixa de quatro números, pedidos de transferência só quando existem e a tabela de pessoas com busca, filtros
 * em pílulas (cargo e convites), unidade, ordem, seleção em lote, paginação de 20 e rolagem lateral. O clique na linha
 * abre a gaveta da pessoa (molde da gaveta do lead), com dados, atalhos e as ações no ⋯.
 *
 * Mesmos dados, regras e Server Actions de team-lite.tsx. Feedback (FEEDBACK.md, nível 1): o lote, ativar ou desativar,
 * revogar convite e decidir transferência confirmam na própria seção; a falha mostra a causa e "Tentar de novo".
 */
import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Clock, Inbox, Mail, UserCheck } from "@/components/icons";

import { whatsappHref } from "@/app/(dashboard)/clientes/clientes-lite";
import { PlMenu, PlSheet, DotsIcon, initials } from "@/app/(dashboard)/leads/distribuicao/plantao/_components/plantoes-1a1-kit";
import { LiteBulkBar, LiteSelect } from "@/components/lite/controls";
import { liteDateFormatter } from "@/components/lite/format/date";
import { LiteSidePanel } from "@/components/lite/data/side-panel";
import { RowChevron, SegmentedIndicator, StatusDot, type StatusTone } from "@/components/lite/vivo";
import { ScrollArea } from "@/components/ui/scroll-area";
import { toast } from "@/components/ui/sonner";
import { ComercialPage, FilterTabs, ListFoot, SearchField, StatStrip, cm } from "@/features/comercial-lite/comercial-kit";
import { setBrokersAvailabilityAction } from "@/features/branches/actions";
import { formatLeadPhone } from "@/features/leads/format-lead-phone";
import { compareLastAccess, formatLastAccess, formatLastAccessDetail, isLastAccessStale } from "@/features/team/last-access";
import { decideBrokerTransferAction, type PendingTransferRequest } from "@/features/supervisor-workspace/transfer-actions";
import { useMultiSelect } from "@/hooks/use-multi-select";
import { cn } from "@/lib/utils";
import type { TenantRole } from "@/shared/db/schema";

import { bulkToggleTeamMemberStatusAction, resendInviteAction, revokeInviteAction, toggleTeamMemberStatusAction } from "../actions";
import { ActionNote, BusyLabel, useActionStatus } from "./action-status-lite";
import { DeleteMemberLite, EditMemberLite, JOB_TITLE_LABELS, ROLE_LABELS, ResetPasswordLite, STATUS_LABELS, TransferLeadsLite, type BranchOption, type CustomRoleOption, type TeamMemberLite } from "./member-sheets-lite";
import { TeamInviteLite } from "./team-invite-lite";
import t from "./team-1a1.module.css";

const PAGE_SIZE = 20;
const transferDate = liteDateFormatter({ dateStyle: "medium", timeStyle: "short" });

type Filter = "all" | "broker" | "supervisor" | "manager" | "pending";
type MemberOrder = "name" | "access-old" | "access-new";
const ORDER_OPTIONS: Array<{ value: MemberOrder; label: string }> = [
  { value: "name", label: "Ordem por nome" },
  { value: "access-old", label: "Sem entrar há mais tempo" },
  { value: "access-new", label: "Entrou mais recente" },
];
type Sheet = { kind: "edit" | "delete" | "transfer" | "password"; member: TeamMemberLite } | null;

const TEAM_VIEWS = [
  { value: "membros", label: "Membros", href: "/equipe" },
  { value: "unidades", label: "Unidades", href: "/equipe?visao=unidades" },
  { value: "equipes", label: "Equipes", href: "/equipe?visao=equipes" },
] as const;

/** Visões da página (membros, unidades e equipes): segmentado com o fundo que desliza (Equipe vivo, 29/11/2026). */
export function TeamViews1a1({ active }: { active: "membros" | "unidades" | "equipes" }) {
  return <SegmentedIndicator label="Equipe e unidades" options={TEAM_VIEWS} active={active} className={t.views} />;
}

/** Situação do acesso com ponto: ativo em verde, convite pendente em âmbar, desativado neutro (sempre com texto). */
export function MemberStatusDot({ status }: { status: TeamMemberLite["status"] }) {
  const tone: StatusTone = status === "active" ? "success" : status === "pending" ? "warning" : "neutral";
  return <StatusDot tone={tone}>{STATUS_LABELS[status]}</StatusDot>;
}

/** Ações do topo: "Convidar" (único primário, em painel lateral) e o ⋯ com cargos e permissões. */
export function TeamActions1a1({ isDirector, isManager = false, branches, customRoles }: { isDirector: boolean; isManager?: boolean; branches: BranchOption[]; customRoles: CustomRoleOption[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={cn(cm.pill, cm.primary)} onClick={() => setOpen(true)}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
        Convidar
      </button>
      {isDirector ? (
        <PlMenu triggerClassName={t.more} triggerLabel="Mais ações" trigger={<DotsIcon />} items={[{ label: "Cargos e permissões", onSelect: () => router.push("/equipe/cargos") }]} />
      ) : null}
      <LiteSidePanel open={open} onOpenChange={setOpen} title="Novo funcionário" description={isDirector ? "Você pode criar diretores, gestores e corretores." : isManager ? "Você pode criar supervisores e corretores." : "Você pode criar apenas corretores."}>
        <TeamInviteLite branches={branches} canInviteManager={isDirector} canInviteDirector={isDirector} canInviteSupervisor={isDirector || isManager} customRoles={customRoles} onDone={() => setOpen(false)} />
      </LiteSidePanel>
    </>
  );
}

/** Tom do badge de cargo: cada cargo um tom da paleta de categorias; Corretor (a maioria) fica neutro. */
const ROLE_TONE: Record<string, string | undefined> = {
  director: t.roleViolet,
  manager: t.roleBlue,
  supervisor: t.roleTeal,
  plantao: t.roleAmber,
  admin_manager: t.roleAmber,
  operations: t.roleAmber,
  finance_manager: t.roleOrange,
  finance: t.roleOrange,
  marketing: t.rolePink,
  support: t.rolePink,
};

export function RoleBadge({ jobTitle, role }: { jobTitle: string | null | undefined; role: TenantRole }) {
  const key = jobTitle && jobTitle in JOB_TITLE_LABELS ? jobTitle : role;
  return <span className={cn(t.role, ROLE_TONE[key])} data-role={key}>{JOB_TITLE_LABELS[key] ?? ROLE_LABELS[role]}</span>;
}

function Transfers({ initial }: { initial: PendingTransferRequest[] }) {
  const [requests, setRequests] = useState(initial);
  const [activeId, setActiveId] = useState<string | null>(null);
  const { status, run } = useActionStatus();
  const pending = status.transfers?.state === "busy";
  const decide = (id: string, approve: boolean) => {
    setActiveId(id);
    void run("transfers", async () => {
      const result = await decideBrokerTransferAction(id, approve);
      if (result.ok) setRequests((current) => current.filter((request) => request.id !== id));
      return result;
    }, { done: approve ? "Transferência aprovada" : "Pedido recusado", fallback: "Não deu para registrar a decisão agora.", keeps: "O pedido continua aguardando." }).finally(() => setActiveId(null));
  };
  // Sem pedido e sem decisão recente, o cartão nem aparece.
  if (requests.length === 0 && !status.transfers) return null;
  return (
    <section className={cm.card} aria-labelledby="equipe-transferencias">
      <div className={t.cardHead}>
        <h2 id="equipe-transferencias" className={t.h2}>Pedidos de transferência</h2>
        {requests.length ? <span className={cn(cm.badge, cm.bWarn)}>{requests.length} {requests.length === 1 ? "pendente" : "pendentes"}</span> : null}
      </div>
      {requests.length === 0 ? <p className={t.note}>Nenhum pedido aguardando decisão.</p> : (
        <ul className={t.requests}>
          {requests.map((request) => (
            <li key={request.id} className={t.request}>
              <span className={t.requestText}>
                <span className={cm.t1}>{request.brokerName} · {request.branchName}</span>
                <span className={cm.sub}>{request.fromSupervisorName} para {request.toSupervisorName} · {transferDate.format(new Date(request.createdAt))}</span>
                <span className={t.reason}>{request.reason}</span>
              </span>
              <span className={t.requestActions}>
                <button type="button" className={cn(cm.pill, cm.primary)} disabled={pending} aria-busy={(pending && activeId === request.id) || undefined} onClick={() => decide(request.id, true)}><BusyLabel busy={pending && activeId === request.id} label="Aprovando…">Aprovar</BusyLabel></button>
                <button type="button" className={cn(cm.pill, cm.quiet)} disabled={pending} onClick={() => decide(request.id, false)}>Recusar</button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className={t.noteRow}><ActionNote status={status.transfers} /></div>
    </section>
  );
}

export type Team1a1Props = {
  members: TeamMemberLite[];
  branches: BranchOption[];
  customRoles: CustomRoleOption[];
  unassignedLeads: number;
  transferRequests: PendingTransferRequest[];
  showTransfers: boolean;
  currentRole: TenantRole;
  currentBranchId: string | null;
  currentUserId: string;
  canViewProfile: boolean;
  canInvite: boolean;
  /** Hora do servidor (ISO): o "há 3 h" sai igual no servidor e no navegador, sem quebrar a hidratação. */
  renderedAt?: string;
};

export function Team1a1({ members, branches, customRoles, unassignedLeads, transferRequests, showTransfers, currentRole, currentBranchId, currentUserId, canViewProfile, canInvite, renderedAt }: Team1a1Props) {
  const router = useRouter();
  const [now] = useState(() => (renderedAt ? new Date(renderedAt) : new Date()));
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [branchFilter, setBranchFilter] = useState("all");
  const [order, setOrder] = useState<MemberOrder>("name");
  const [pageNumber, setPageNumber] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [overrides, setOverrides] = useState<Record<string, TeamMemberLite["status"]>>({});
  const [busy, startTransition] = useTransition();
  const { status: feedback, run, invalid, show } = useActionStatus();
  const doneInList = (label: string) => show("members", { state: "done", label });
  const canBulk = currentRole === "director" || currentRole === "manager";

  const displayed = useMemo(() => members.map((member) => ({ ...member, status: overrides[member.id] ?? member.status })), [members, overrides]);
  const counts = useMemo(() => ({
    all: displayed.length,
    broker: displayed.filter((member) => member.role === "broker").length,
    supervisor: displayed.filter((member) => member.role === "supervisor").length,
    manager: displayed.filter((member) => member.role === "manager").length,
    pending: displayed.filter((member) => member.status === "pending").length,
  }), [displayed]);
  const activeCount = displayed.filter((member) => member.status === "active").length;
  const staleCount = displayed.filter((member) => member.status === "active" && isLastAccessStale(member.lastAccessAt, now)).length;

  const rows = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("pt-BR");
    const digits = needle.replace(/\D/g, "");
    return displayed
      .filter((member) => filter === "all" || (filter === "pending" ? member.status === "pending" : member.role === filter))
      .filter((member) => branchFilter === "all" || member.branchId === branchFilter)
      .filter((member) => !needle
        || (member.name ?? "").toLocaleLowerCase("pt-BR").includes(needle)
        || member.email.toLocaleLowerCase("pt-BR").includes(needle)
        || (member.brokerCode ?? "").toLocaleLowerCase("pt-BR").includes(needle)
        || (digits.length > 0 && (member.phone ?? "").includes(digits)))
      .sort((a, b) => order === "name" ? 0 : order === "access-old" ? compareLastAccess(a.lastAccessAt, b.lastAccessAt) : compareLastAccess(b.lastAccessAt, a.lastAccessAt));
  }, [displayed, filter, branchFilter, query, order]);
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const current = Math.min(pageNumber, totalPages);
  const pageRows = rows.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const memberIds = useMemo(() => members.map((member) => member.id), [members]);
  const multiSelect = useMultiSelect(memberIds);
  const selectedBrokerIds = displayed.filter((member) => multiSelect.isSelected(member.id) && member.role === "broker" && member.status === "active" && member.userId).map((member) => member.userId!);
  const opened = openId ? displayed.find((member) => member.id === openId) ?? null : null;
  const reset = <T,>(setter: (value: T) => void) => (value: T) => { setter(value); setPageNumber(1); };

  type MemberResult = { success?: boolean; error?: string; message?: string };
  const failedResult = (result: MemberResult) => (result.success ? result : { ok: false as const, error: result.error });

  const bulkStatus = (target: "active" | "disabled") => {
    const data = new FormData();
    for (const id of multiSelect.selectedIds) data.append("memberIds", id);
    data.set("targetStatus", target);
    startTransition(async () => {
      await run("members", async () => {
        const result: MemberResult = await bulkToggleTeamMemberStatusAction({}, data);
        if (result.success) {
          multiSelect.clear();
          router.refresh();
        }
        return failedResult(result);
      }, { done: target === "active" ? "Acessos ativados" : "Acessos desativados", fallback: "Não deu para mudar os acessos agora.", keeps: "Os membros continuam como estavam e seguem selecionados." });
    });
  };
  const bulkAvailability = (target: "paused" | "available") => {
    if (!selectedBrokerIds.length) {
      invalid("members", "Selecione corretores ativos para pausar ou retomar o recebimento de leads.");
      return;
    }
    const data = new FormData();
    data.set("brokerIds", selectedBrokerIds.join(","));
    data.set("target", target);
    startTransition(async () => {
      await run("members", async () => {
        const result: MemberResult = await setBrokersAvailabilityAction({}, data);
        if (result.success) {
          multiSelect.clear();
          router.refresh();
        }
        return failedResult(result);
      }, {
        done: target === "paused" ? "Recebimento de leads pausado" : "Recebimento de leads retomado",
        fallback: "Não deu para atualizar o recebimento de leads agora.",
        keeps: "Os corretores continuam como estavam e seguem selecionados.",
      });
    });
  };

  const toggleStatus = (member: TeamMemberLite) => {
    const next = member.status === "active" ? "disabled" : "active";
    const name = member.name ?? member.email;
    setOverrides((existing) => ({ ...existing, [member.id]: next }));
    const data = new FormData();
    data.set("memberId", member.id);
    startTransition(async () => {
      const done = await run("members", async () => {
        const result = await toggleTeamMemberStatusAction({}, data);
        if (!result.success) return { ok: false as const, error: result.error };
        setOverrides((existing) => ({ ...existing, [member.id]: next }));
        router.refresh();
        return result;
      }, { done: next === "disabled" ? `${name}: acesso desativado` : `${name}: acesso reativado`, fallback: "Não deu para mudar o acesso agora.", keeps: `${name} continua ${member.status === "active" ? "com acesso" : "sem acesso"}.` });
      if (done) return;
      setOverrides((existing) => {
        const copy = { ...existing };
        delete copy[member.id];
        return copy;
      });
    });
  };

  const resendInvite = (member: TeamMemberLite) => {
    const data = new FormData();
    data.set("memberId", member.id);
    startTransition(async () => {
      await run("members", async () => {
        const result = await resendInviteAction({}, data);
        if (!result.success) return { ok: false as const, error: result.error };
        // Envio externo (WhatsApp em fila): o toast fica, com "Copiar link" quando há token.
        const message = result.whatsappStatus === "sent" ? "A mensagem foi enviada pelo WhatsApp corporativo."
          : result.whatsappStatus === "failed" ? "O convite foi recriado, mas não foi possível enfileirar o envio. Copie o link para compartilhar."
            : result.whatsappStatus === "queued" ? "O convite foi colocado na fila de envio do WhatsApp."
              : "O convite foi recriado. Envie o link manualmente se necessário.";
        toast.success("Convite processado.", {
          description: message,
          action: result.token ? {
            label: "Copiar link",
            onClick: () => {
              const url = new URL("/primeiro-acesso", window.location.origin);
              url.searchParams.set("token", result.token!);
              void navigator.clipboard.writeText(url.toString()).then(() => toast.success("Link de ativação copiado."), () => toast.error("Não foi possível copiar o link."));
            },
          } : undefined,
        });
        router.refresh();
        return result;
      }, { done: `Convite reenviado para ${member.name ?? member.email}`, fallback: "Não deu para reenviar o convite agora.", keeps: "O convite anterior continua valendo." });
    });
  };

  const revokeInvite = (member: TeamMemberLite) => {
    const data = new FormData();
    data.set("invitationId", member.id);
    startTransition(async () => {
      await run("members", async () => {
        const result = await revokeInviteAction({ success: false }, data);
        if (!result.success) return { ok: false as const, error: result.error ?? "Não deu para revogar o convite." };
        router.refresh();
        return result;
      }, { done: `Convite de ${member.name ?? member.email} revogado`, fallback: "Não deu para revogar o convite agora.", keeps: "O convite continua valendo." });
    });
  };

  /** As ações de uma pessoa (mesmas de hoje): as que abrem painel fecham a gaveta antes. */
  const actionsOf = (member: TeamMemberLite) => {
    const open = (kind: NonNullable<Sheet>["kind"]) => () => { setOpenId(null); setSheet({ kind, member }); };
    const items: Array<{ label: string; onSelect: () => void; danger?: boolean; disabled?: boolean } | false> = [
      member.canEditAuthority && { label: "Editar", onSelect: open("edit") },
      member.canManage && member.userId !== null && { label: member.status === "active" ? "Desativar acesso" : "Ativar acesso", onSelect: () => toggleStatus(member), disabled: busy },
      member.status === "pending" && member.canManage && { label: "Reenviar convite", onSelect: () => resendInvite(member), disabled: busy },
      member.status === "pending" && member.canManage && { label: "Revogar convite", danger: true, onSelect: () => revokeInvite(member), disabled: busy },
      member.userId !== null && canBulk && { label: "Redefinir senha", onSelect: open("password") },
      member.role === "broker" && Boolean(member.userId) && { label: "Transferir leads", onSelect: open("transfer") },
      { label: "Excluir", danger: true, disabled: !member.canManage, onSelect: open("delete") },
    ];
    return items;
  };

  const COLUMNS = `${canBulk ? "28px " : ""}minmax(240px, 1.6fr) minmax(130px, .8fr) minmax(150px, 1fr) 120px 130px 72px`;
  const summary = `${members.length.toLocaleString("pt-BR")} ${members.length === 1 ? "pessoa" : "pessoas"} · ${branches.length.toLocaleString("pt-BR")} ${branches.length === 1 ? "unidade" : "unidades"}`;

  return (
    <ComercialPage
      title="Equipe"
      summary={summary}
      actions={canInvite ? <TeamActions1a1 isDirector={currentRole === "director"} isManager={currentRole === "manager"} branches={branches} customRoles={customRoles} /> : undefined}
    >
      <TeamViews1a1 active="membros" />

      <StatStrip vivo label="Resumo da equipe" items={[
        { label: "Acessos ativos", value: activeCount.toLocaleString("pt-BR"), detail: `de ${members.length.toLocaleString("pt-BR")} ${members.length === 1 ? "pessoa" : "pessoas"}`, icon: <UserCheck aria-hidden="true" /> },
        { label: "Convites pendentes", value: counts.pending.toLocaleString("pt-BR"), detail: "aguardando o primeiro acesso", icon: <Mail aria-hidden="true" /> },
        { label: "Sem entrar há 7 dias", value: staleCount.toLocaleString("pt-BR"), detail: "entre quem tem acesso", icon: <Clock aria-hidden="true" /> },
        { label: "Leads sem atendimento", value: unassignedLeads.toLocaleString("pt-BR"), detail: "aguardando corretor", icon: <Inbox aria-hidden="true" /> },
      ]} />

      {showTransfers ? <Transfers initial={transferRequests} /> : null}

      <section className={cm.card} aria-label="Pessoas da equipe">
        <div className={cm.bar}>
          <SearchField value={query} onChange={reset(setQuery)} placeholder="Buscar por nome, código, e-mail ou WhatsApp" label="Buscar colaborador" />
          {currentRole === "director" && branches.length > 1 ? (
            <div className={t.select}><LiteSelect label="Filtrar por unidade" hideLabel value={branchFilter} onChange={reset(setBranchFilter)} options={[{ value: "all", label: "Todas as unidades" }, ...branches.map((branch) => ({ value: branch.id, label: branch.name }))]} /></div>
          ) : null}
          <div className={t.select}><LiteSelect label="Ordenar lista" hideLabel value={order} onChange={(value) => setOrder(value as MemberOrder)} options={ORDER_OPTIONS} /></div>
        </div>

        <FilterTabs<Filter> label="Filtrar pessoas" value={filter} onChange={reset(setFilter)} items={[
          { value: "all", label: "Todos", count: counts.all },
          { value: "broker", label: "Corretores", count: counts.broker },
          { value: "supervisor", label: "Supervisores", count: counts.supervisor },
          { value: "manager", label: "Gestores", count: counts.manager },
          { value: "pending", label: "Convites pendentes", count: counts.pending },
        ]} />

        <div className={t.feedback} role="status">{feedback.members?.state === "busy" ? <p className={t.note}>Salvando…</p> : <ActionNote status={feedback.members} />}</div>

        <div className={cm.desktopOnly}>
          <ScrollArea orientation="horizontal">
            <div className={t.tableMin} role="table" aria-label="Pessoas da equipe">
              <div className={cn(cm.row, cm.th)} role="row" style={{ gridTemplateColumns: COLUMNS }}>
                {canBulk ? (
                  <span role="columnheader">
                    <input type="checkbox" className={cm.check} aria-label="Selecionar todos" checked={multiSelect.isAllSelected} onChange={(event) => (event.target.checked ? multiSelect.setSelected(memberIds) : multiSelect.clear())} />
                  </span>
                ) : null}
                <span role="columnheader">Pessoa</span><span role="columnheader">Cargo</span><span role="columnheader">Unidade</span>
                <span role="columnheader">Status</span><span role="columnheader">Último acesso</span><span role="columnheader"><span className={t.sr}>Ações</span></span>
              </div>
              {pageRows.length ? pageRows.map((member) => (
                <div key={member.id} className={cn(cm.row, member.status === "disabled" && t.rowOff)} role="row" tabIndex={0} style={{ gridTemplateColumns: COLUMNS }}
                  onClick={() => setOpenId(member.id)} onKeyDown={(event) => { if (event.key === "Enter" && event.target === event.currentTarget) setOpenId(member.id); }}>
                  {canBulk ? (
                    <span role="cell" onClick={(event) => event.stopPropagation()}>
                      <input type="checkbox" className={cm.check} aria-label={`Selecionar ${member.name ?? "membro"}`} checked={multiSelect.isSelected(member.id)} onChange={() => multiSelect.toggle(member.id)} />
                    </span>
                  ) : null}
                  <span role="cell" className={t.who}>
                    <span className={t.av} aria-hidden="true">{initials(member.name ?? member.email)}</span>
                    <span className={t.whoText}>
                      <span className={cm.t1} title={member.name ?? undefined}>{member.name ?? "Sem nome"}</span>
                      <span className={cm.sub}>{member.userId === currentUserId ? "Você · " : ""}{member.preProposal ? `Pré-proposta${member.brokerCode ? ` · código ${member.brokerCode}` : ""}` : member.email || "E-mail definido no cadastro"}</span>
                    </span>
                  </span>
                  <span role="cell" className={cm.cell}><RoleBadge jobTitle={member.jobTitle} role={member.role} />{member.preProposal ? <span className={cm.badge} style={{ marginLeft: 8 }} title="Criado pelo e-mail de proposta. Cadastre a pessoa com este código e os pedidos vão junto.">Pré-proposta</span> : null}{member.customRoleName ? <span className={cm.sub}>{member.customRoleName}</span> : null}</span>
                  <span role="cell" className={cn(cm.cell, !member.branchId && cm.muted)} title={member.branchName ?? undefined}>{member.branchId ? member.branchName ?? "Unidade vinculada" : "Geral da empresa"}</span>
                  <span role="cell"><MemberStatusDot status={member.status} /></span>
                  <span role="cell" className={cn(cm.cell, isLastAccessStale(member.lastAccessAt, now) && cm.muted)} title={formatLastAccessDetail(member.lastAccessAt)}>{formatLastAccess(member.lastAccessAt, now)}</span>
                  <span role="cell" className={t.end}>
                    <span onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
                      <PlMenu triggerClassName={cm.icon} triggerLabel={`Ações de ${member.name ?? member.email}`} trigger={<DotsIcon />} items={actionsOf(member)} />
                    </span>
                    <RowChevron />
                  </span>
                </div>
              )) : (
                <div className={cm.empty}><p className={cm.emptyTitle}>Nenhuma pessoa encontrada</p><p className={cm.emptyText}>Ajuste a busca ou os filtros para ver outros resultados.</p></div>
              )}
            </div>
          </ScrollArea>
        </div>

        <div className={cm.mobileOnly}>
          {pageRows.map((member) => (
            <div key={member.id} className={cm.mRow} role="button" tabIndex={0} onClick={() => setOpenId(member.id)} onKeyDown={(event) => { if (event.key === "Enter") setOpenId(member.id); }}>
              <span className={t.av} aria-hidden="true">{initials(member.name ?? member.email)}</span>
              <span className={cm.mBody}><span className={cm.t1}>{member.name ?? "Sem nome"}</span><span className={cm.sub}>{JOB_TITLE_LABELS[member.jobTitle] ?? ROLE_LABELS[member.role]} · {member.branchId ? member.branchName ?? "Unidade vinculada" : "Geral da empresa"}</span></span>
              <span className={cm.mEnd}><MemberStatusDot status={member.status} /><RowChevron /></span>
            </div>
          ))}
        </div>

        <ListFoot page={current} totalPages={totalPages} total={rows.length} pageSize={PAGE_SIZE} noun={rows.length === 1 ? "pessoa" : "pessoas"} onPage={setPageNumber} label="Páginas de pessoas" />
      </section>

      {canBulk ? (
        <LiteBulkBar
          count={multiSelect.count}
          onClear={multiSelect.clear}
          actions={[
            { id: "activate", label: "Ativar", onRun: () => bulkStatus("active"), disabled: busy },
            { id: "deactivate", label: "Desativar", tone: "danger", onRun: () => bulkStatus("disabled"), disabled: busy },
            { id: "pause", label: "Pausar recebimento", shortLabel: "Pausar", onRun: () => bulkAvailability("paused"), disabled: busy },
            { id: "resume", label: "Retomar recebimento", shortLabel: "Retomar", onRun: () => bulkAvailability("available"), disabled: busy },
          ]}
        />
      ) : null}

      <PlSheet
        open={Boolean(opened)}
        onOpenChange={(open) => { if (!open) setOpenId(null); }}
        title={opened?.name ?? "Pessoa"}
        description={opened?.email || undefined}
        badges={opened ? (
          <>
            <RoleBadge jobTitle={opened.jobTitle} role={opened.role} />
            <MemberStatusDot status={opened.status} />
          </>
        ) : null}
        footer={opened ? (
          <>
            {opened.canEditAuthority ? <button type="button" className={cn(cm.pill, cm.primary)} style={{ flex: 1 }} onClick={() => { setOpenId(null); setSheet({ kind: "edit", member: opened }); }}>Editar</button> : <span style={{ flex: 1 }} />}
            <PlMenu side="top" triggerClassName={t.more} triggerLabel="Mais ações" trigger={<DotsIcon />} items={actionsOf(opened).filter((item) => !item || item.label !== "Editar")} />
          </>
        ) : null}
      >
        {opened ? (
          <>
            <dl className={cn(cm.dl, cm.num)}>
              <dt>Cargo</dt><dd>{JOB_TITLE_LABELS[opened.jobTitle] ?? ROLE_LABELS[opened.role]}{opened.customRoleName ? ` · ${opened.customRoleName}` : ""}</dd>
              {opened.role === "broker" ? <><dt>Código</dt><dd>{opened.brokerCode ?? "Sem código"}</dd></> : null}
              <dt>Unidade</dt><dd>{opened.branchId ? opened.branchName ?? "Unidade vinculada" : "Geral da empresa"}</dd>
              {opened.extraBranchIds?.length ? <><dt>Outras unidades</dt><dd>{opened.extraBranchIds.map((id) => branches.find((branch) => branch.id === id)?.name ?? "Unidade inativa").join(", ")}</dd></> : null}
              {opened.role === "broker" ? (() => {
                // Supervisor do corretor (28/11/2026): o vínculo supervisor_id; o nome sai da própria lista.
                const supervisor = opened.supervisorId ? members.find((member) => member.userId === opened.supervisorId) ?? null : null;
                const label = supervisor?.name ?? supervisor?.email ?? (opened.supervisorId ? "Fora da sua lista" : "Sem supervisor");
                return <><dt>Supervisor</dt><dd>{supervisor && canViewProfile && currentRole === "director" ? <Link href={`/equipe/${encodeURIComponent(supervisor.userId!)}`}>{label}</Link> : label}</dd></>;
              })() : null}
              <dt>E-mail</dt><dd>{opened.email || "Definido no cadastro"}</dd>
              <dt>WhatsApp</dt><dd>{opened.phone ? formatLeadPhone(opened.phone) : "Não informado"}</dd>
              <dt>Último acesso</dt><dd>{formatLastAccessDetail(opened.lastAccessAt)}</dd>
            </dl>
            <div className={t.shortcuts}>
              {canViewProfile && opened.userId ? <Link href={`/equipe/${opened.userId}`} className={cn(cm.pill, cm.quiet)}>Abrir perfil</Link> : null}
              {opened.phone && whatsappHref(opened.phone) ? <a href={whatsappHref(opened.phone)!} target="_blank" rel="noreferrer" className={cn(cm.pill, cm.quiet)}>Abrir WhatsApp</a> : null}
            </div>
          </>
        ) : null}
      </PlSheet>

      {sheet?.kind === "edit" ? <EditMemberLite key={sheet.member.id} member={sheet.member} open onOpenChange={(open) => { if (!open) setSheet(null); }} branches={branches} currentRole={currentRole} currentBranchId={currentBranchId} customRoles={customRoles} allMembers={members} onDone={doneInList} /> : null}
      {sheet?.kind === "delete" ? <DeleteMemberLite member={sheet.member} open onOpenChange={(open) => { if (!open) setSheet(null); }} onDone={doneInList} /> : null}
      {sheet?.kind === "transfer" ? <TransferLeadsLite member={sheet.member} open onOpenChange={(open) => { if (!open) setSheet(null); }} allMembers={members} onDone={doneInList} /> : null}
      {sheet?.kind === "password" ? <ResetPasswordLite member={sheet.member} open onOpenChange={(open) => { if (!open) setSheet(null); }} /> : null}
    </ComercialPage>
  );
}
