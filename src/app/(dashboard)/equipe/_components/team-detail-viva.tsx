"use client";

/**
 * Página de uma equipe no estilo vivo (artifact "Equipe do supervisor viva", 30/11/2026): capa da equipe com o logo,
 * a supervisão e a unidade; faixa viva com os números que a tela já tinha; um cartão com o segmentado (Corretores,
 * Leads da empresa, Lista importada), a busca e a tabela. A linha do corretor abre a gaveta (igual à do lead).
 * Mesmos dados de getTeamDetail: nada novo é calculado além de "disponíveis agora", que vem da própria lista.
 */
import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Inbox, ListChecks, MessageCircle, UsersRound } from "@/components/icons";

import { PlSheet } from "@/app/(dashboard)/leads/distribuicao/plantao/_components/plantoes-1a1-kit";
import { liteDateFormatter } from "@/components/lite/format/date";
import { CoverChip, ProfileCover, RowChevron, SegmentedIndicator, StatusDot, initialsOf, type CoverFact, type StatusTone } from "@/components/lite/vivo";
import { ScrollArea } from "@/components/ui/scroll-area";
import { FilterTabs, ListFoot, SearchField, StatStrip, cm } from "@/features/comercial-lite/comercial-kit";
import { formatLeadPhone } from "@/features/leads/format-lead-phone";
import { LEAD_STATUS_LABELS } from "@/features/leads/lead-status-constants";
import { teamAvatarHue } from "@/features/supervisor-workspace/my-team-page";
import type { TeamBroker, TeamDetail, TeamLeadRow } from "@/features/team/teams-overview";
import { MemberEditButton, type EditableMember } from "@/features/supervisor-scope/team-member-drawers";
import { cn } from "@/lib/utils";

import v from "./team-detail-viva.module.css";

type Tab = "corretores" | "empresa" | "lista";

const fmt = (n: number) => n.toLocaleString("pt-BR");
const normalize = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const PAGE_SIZE = 20;
const leadDate = liteDateFormatter({ day: "2-digit", month: "short", year: "numeric" });

const AVAILABILITY: Record<string, string> = { available: "Disponível", paused: "Pausado", offline: "Offline", busy: "Ocupado", on_duty: "Em plantão" };
const AVAILABILITY_TONE: Record<string, StatusTone> = { available: "success", on_duty: "info", busy: "info", paused: "warning", offline: "neutral" };

function Availability({ value }: { value: string }) {
  return <StatusDot tone={AVAILABILITY_TONE[value] ?? "neutral"}>{AVAILABILITY[value] ?? value}</StatusDot>;
}

/** Situação na lista (10/12/2026): convidado sem cadastro mostra Pendente; quem já entrou, disponibilidade e WhatsApp. */
function Situation({ broker }: { broker: TeamBroker }) {
  if (broker.invite) return <StatusDot tone="warning">{broker.invite === "expired" ? "Convite vencido" : "Pendente"}</StatusDot>;
  return <><Availability value={broker.availability} /><WhatsAppState value={broker.whatsapp} /></>;
}

/** Logo da equipe na capa: a foto salva ou a inicial na cor da equipe (mesma cor da lista de equipes). */
function TeamAvatar({ name, image }: { name: string; image: string | null }) {
  // eslint-disable-next-line @next/next/no-img-element -- foto pequena salva como data URL no perfil da equipe
  if (image) return <img src={image} alt="" />;
  return <span className={v.logoInitial} style={{ "--team-hue": teamAvatarHue(name) } as React.CSSProperties}>{initialsOf(name.replace(/^Equipe\s+/i, "")).slice(0, 1)}</span>;
}

function usePaged<T>(rows: readonly T[]) {
  const [page, setPage] = useState(1);
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const current = Math.min(page, totalPages);
  return { pageRows: rows.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE), current, totalPages, setPage };
}

/**
 * `own` (1/12/2026): a equipe vista pelo próprio supervisor (Minha equipe, versão completa). As abas ficam em
 * /equipe/minha e, no lugar do voltar para Equipes, entra a ação dele (Editar equipe).
 */
export function TeamDetailViva({ detail, tab, canViewProfile, own = null }: { detail: TeamDetail; tab: Tab; canViewProfile: boolean; own?: { actions: ReactNode; members?: EditableMember[] } | null }) {
  const base = own ? "/equipe/minha" : `/equipe/equipes/${encodeURIComponent(detail.supervisor.id)}`;
  // Convidados ainda sem cadastro aparecem na lista, mas não contam como corretores da equipe (10/12/2026).
  const active = detail.brokers.filter((broker) => !broker.invite);
  const pending = detail.brokers.length - active.length;
  const available = active.filter((broker) => broker.availability === "available").length;
  const offline = active.filter((broker) => broker.whatsapp && !broker.whatsapp.connected).length;
  // Temperatura dos leads da empresa em aberto (01/12/2026): o que a equipe tem nas mãos agora.
  const open = detail.brokers.reduce((sum, broker) => sum + broker.companyOpen, 0);
  const temperature = detail.brokers.reduce((sum, broker) => ({ hot: sum.hot + (broker.temperature?.hot ?? 0), warm: sum.warm + (broker.temperature?.warm ?? 0), cold: sum.cold + (broker.temperature?.cold ?? 0) }), { hot: 0, warm: 0, cold: 0 });
  const [brokerFilter, setBrokerFilter] = useState("");

  const facts: CoverFact[] = [
    { label: "Supervisão", value: detail.supervisor.name, detail: <Availability value={detail.supervisor.availability} /> },
    { label: "Unidade", value: detail.supervisor.branchName ?? "Sem unidade", detail: "onde a supervisão atende", hideOnPhone: true },
    { label: "Disponíveis agora", value: `${fmt(available)} de ${fmt(active.length)}`, detail: offline ? `recebendo leads · ${fmt(offline)} sem WhatsApp no CRM` : "recebendo leads" },
  ];

  return (
    <main className={cn("arc-venancor", cm.gx, cm.main)} data-skin="diretor">
      <ProfileCover
        name={detail.team.name}
        avatar={<TeamAvatar name={detail.team.name} image={detail.team.image} />}
        line={(
          <>
            <CoverChip>Equipe de supervisão</CoverChip>
            {detail.supervisor.branchName ? <CoverChip>{detail.supervisor.branchName}</CoverChip> : null}
            <span>{detail.team.description || `Supervisão de ${detail.supervisor.name}`}</span>
          </>
        )}
        actions={own ? own.actions : (
          // No celular a barra do topo já tem o voltar; este some lá.
          <Link href="/equipe?visao=equipes" className={cn(cm.pill, cm.quiet, v.backDesk)}><ArrowLeft aria-hidden="true" size={16} />Equipes</Link>
        )}
        facts={facts}
      />

      <StatStrip vivo label="Resumo da equipe" items={[
        { label: "Corretores", value: fmt(active.length), detail: pending ? `na equipe · ${fmt(pending)} ${pending === 1 ? "pendente" : "pendentes"}` : "na equipe", tone: "blue", icon: <UsersRound aria-hidden="true" /> },
        { label: "Leads da empresa", value: fmt(detail.totals.company), detail: open ? `${fmt(open)} em aberto: ${temperatureText(temperature) || "sem temperatura ainda"}` : "enviados para a equipe", tone: "violet", icon: <Inbox aria-hidden="true" /> },
        { label: "Lista para distribuir", value: fmt(detail.totals.listPending), detail: "da lista importada", tone: "amber", icon: <ListChecks aria-hidden="true" /> },
        { label: "Lista que respondeu", value: fmt(detail.totals.listReplied), detail: "responderam à lista", tone: "teal", icon: <MessageCircle aria-hidden="true" /> },
      ]} />

      <section className={cm.card} aria-label="Dados da equipe">
        <div className={v.head}>
          <SegmentedIndicator
            label="Dados da equipe"
            className={v.views}
            active={tab}
            options={[
              { value: "corretores", href: `${base}?aba=corretores`, label: <>Corretores <span className={v.count}>{fmt(detail.brokers.length)}</span></> },
              { value: "empresa", href: `${base}?aba=empresa`, label: <><span className={v.long}>Leads da empresa</span><span className={v.short}>Empresa</span> <span className={v.count}>{fmt(detail.totals.company)}</span></> },
              { value: "lista", href: `${base}?aba=lista`, label: <><span className={v.long}>Lista importada</span><span className={v.short}>Lista</span> <span className={v.count}>{fmt(detail.totals.list)}</span></> },
            ]}
          />
        </div>
        {tab === "corretores" ? <BrokersTable brokers={detail.brokers} teamName={detail.team.name} canViewProfile={canViewProfile} editable={own?.members ?? null} onSeeLeads={(name) => setBrokerFilter(name)} leadsHref={`${base}?aba=empresa`} /> : null}
        {tab === "empresa" ? <LeadsTable key="empresa" rows={detail.companyLeads} kind="empresa" total={detail.totals.company} initialQuery={brokerFilter} /> : null}
        {tab === "lista" ? <LeadsTable key="lista" rows={detail.listLeads} kind="lista" total={detail.totals.list} initialQuery="" /> : null}
      </section>
    </main>
  );
}

function BrokersTable({ brokers, teamName, canViewProfile, onSeeLeads, leadsHref, editable = null }: { brokers: TeamBroker[]; teamName: string; canViewProfile: boolean; onSeeLeads: (name: string) => void; leadsHref: string; editable?: EditableMember[] | null }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const rows = useMemo(() => {
    const q = normalize(query.trim());
    return q ? brokers.filter((broker) => normalize(broker.name).includes(q) || normalize(broker.email).includes(q)) : brokers;
  }, [brokers, query]);
  const { pageRows, current, totalPages, setPage } = usePaged(rows);
  const opened = brokers.find((broker) => broker.id === openId) ?? null;
  const COLUMNS = "minmax(240px, 1.5fr) minmax(200px, 1.3fr) 140px 190px 150px 32px";

  return (
    <>
      <div className={cm.bar}>
        <SearchField value={query} onChange={(value) => { setQuery(value); setPage(1); }} placeholder="Buscar por nome ou e-mail" label="Buscar corretor" />
      </div>
      <div className={cm.desktopOnly}>
        <ScrollArea orientation="horizontal">
          <div className={v.tableMin} role="table" aria-label="Corretores da equipe">
            <div className={cn(cm.row, cm.th)} role="row" style={{ gridTemplateColumns: COLUMNS }}>
              <span role="columnheader">Corretor</span><span role="columnheader">E-mail</span><span role="columnheader">Situação</span>
              <span role="columnheader" className={cm.right}>Leads da empresa em aberto</span><span role="columnheader" className={cm.right}>Da lista em aberto</span>
              <span role="columnheader"><span className={v.sr}>Abrir</span></span>
            </div>
            {pageRows.length ? pageRows.map((broker) => (
              <div key={broker.id} className={cm.row} role="row" tabIndex={0} style={{ gridTemplateColumns: COLUMNS }}
                onClick={() => setOpenId(broker.id)} onKeyDown={(event) => { if (event.key === "Enter" && event.target === event.currentTarget) setOpenId(broker.id); }}>
                <span role="cell" className={v.who}>
                  <span className={v.av} aria-hidden="true">{initialsOf(broker.name)}</span>
                  <span className={cm.t1} title={broker.name}>{broker.name}</span>
                </span>
                <span role="cell" className={cn(cm.cell, cm.muted)} title={broker.email}>{broker.email}</span>
                <span role="cell" className={v.situation}><Situation broker={broker} /></span>
                {broker.invite ? <><span role="cell" className={cn(cm.right, cm.muted, cm.num)}>0</span><span role="cell" className={cn(cm.right, cm.muted, cm.num)}>0</span></> : <>
                <span role="cell" className={cn(cm.right, v.openCell)}>
                  <Link href={`/leads?corretor=${encodeURIComponent(broker.id)}`} className={cn(cm.num, v.numLink)} onClick={(event) => event.stopPropagation()} title={`Ver os leads da empresa de ${broker.name}`}>{fmt(broker.companyOpen)}</Link>
                  {temperatureText(broker.temperature) ? <span className={v.temp}>{temperatureText(broker.temperature)}</span> : null}
                </span>
                <span role="cell" className={cm.right}>
                  <Link href={`/leads?corretor=${encodeURIComponent(broker.id)}&fonte=listagem`} className={cn(cm.num, v.numLink)} onClick={(event) => event.stopPropagation()} title={`Ver os leads da lista de ${broker.name}`}>{fmt(broker.listOpen)}</Link>
                </span></>}
                <span role="cell" className={v.end}><RowChevron /></span>
              </div>
            )) : (
              <div className={cm.empty}><p className={cm.emptyTitle}>{query ? "Nenhum corretor com essa busca" : "Sem corretores ativos"}</p><p className={cm.emptyText}>{query ? "Ajuste a busca para ver outros corretores." : "Esta equipe ainda não tem corretores ativos."}</p></div>
            )}
          </div>
        </ScrollArea>
      </div>
      <div className={cm.mobileOnly}>
        {pageRows.map((broker) => (
          <div key={broker.id} className={cn(cm.mRow, v.mRow)} role="button" tabIndex={0} onClick={() => setOpenId(broker.id)} onKeyDown={(event) => { if (event.key === "Enter") setOpenId(broker.id); }}>
            <span className={v.av} aria-hidden="true">{initialsOf(broker.name)}</span>
            <span className={cm.mBody}><span className={cm.t1}>{broker.name}</span><span className={cn(cm.sub, cm.num)}>{broker.invite ? "Aguardando o cadastro" : `${fmt(broker.companyOpen)} da empresa · ${fmt(broker.listOpen)} da lista`}</span></span>
            <span className={v.situation}><Situation broker={broker} /></span>
            <RowChevron />
          </div>
        ))}
        {!pageRows.length ? <div className={cm.empty}><p className={cm.emptyText}>{query ? "Nenhum corretor com essa busca." : "Esta equipe ainda não tem corretores ativos."}</p></div> : null}
      </div>
      <ListFoot page={current} totalPages={totalPages} total={rows.length} pageSize={PAGE_SIZE} noun={rows.length === 1 ? "corretor" : "corretores"} onPage={setPage} label="Páginas de corretores" />

      <PlSheet
        open={Boolean(opened)}
        onOpenChange={(open) => { if (!open) setOpenId(null); }}
        title={opened?.name ?? "Corretor"}
        description={opened?.email || undefined}
        lead={opened ? <span className={v.sheetAv} aria-hidden="true">{initialsOf(opened.name)}</span> : undefined}
        badges={opened ? <>{opened.invite ? <Situation broker={opened} /> : <Availability value={opened.availability} />}<span className={cm.badge}>{teamName}</span></> : null}
        footer={opened && !opened.invite && (canViewProfile || editable) ? (
          <>
            {/* Supervisor na versão completa (1/12/2026): edita os dados do corretor da equipe aqui mesmo. */}
            {editable?.find((member) => member.id === opened.id) ? <MemberEditButton member={editable.find((member) => member.id === opened.id)!} className={cn(cm.pill, cm.quiet)} /> : null}
            {canViewProfile ? <Link href={`/equipe/${encodeURIComponent(opened.id)}`} className={cn(cm.pill, cm.primary)} style={{ flex: 1 }}>Abrir perfil</Link> : null}
          </>
        ) : undefined}
      >
        {opened?.invite ? (
          <section className={v.sheetCard} aria-label="Cadastro">
            <h3 className={v.sheetTitle}>Cadastro</h3>
            <dl className={cm.dl}>
              <dt>Situação</dt><dd>{opened.invite === "expired" ? "O convite venceu antes do cadastro. Envie um novo link de cadastro." : "Convite enviado. Entra na equipe quando concluir o cadastro."}</dd>
              <dt>E-mail</dt><dd>{opened.email || "Sem e-mail no convite"}</dd>
            </dl>
          </section>
        ) : opened ? (
          <>
            <section className={v.sheetCard} aria-label="Leads em aberto">
              <h3 className={v.sheetTitle}>Leads em aberto</h3>
              <div className={v.sheetStats}>
                <div><span>Da empresa</span><strong className={cm.num}>{fmt(opened.companyOpen)}</strong></div>
                <div><span>Da lista importada</span><strong className={cm.num}>{fmt(opened.listOpen)}</strong></div>
              </div>
            </section>
            <section className={v.sheetCard} aria-label="Contato">
              <h3 className={v.sheetTitle}>Contato</h3>
              <dl className={cm.dl}><dt>E-mail</dt><dd>{opened.email || "Definido no cadastro"}</dd></dl>
            </section>
            <button type="button" className={v.sheetLink} onClick={() => { const name = opened.name; setOpenId(null); onSeeLeads(name); router.push(leadsHref); }}>
              <span>Ver os leads da empresa deste corretor</span>
              <RowChevron />
            </button>
          </>
        ) : null}
      </PlSheet>
    </>
  );
}

type LeadFilter = "all" | "pending" | "replied";

function LeadsTable({ rows: all, kind, total, initialQuery }: { rows: TeamLeadRow[]; kind: "empresa" | "lista"; total: number; initialQuery: string }) {
  const router = useRouter();
  const [query, setQuery] = useState(initialQuery);
  const [only, setOnly] = useState<LeadFilter>("all");
  const rows = useMemo(() => {
    const q = normalize(query.trim());
    const digits = query.replace(/\D/g, "");
    return all.filter((lead) => {
      if (only === "pending" && lead.brokerName) return false;
      if (only === "replied" && !lead.replied) return false;
      if (!q) return true;
      return normalize(lead.name).includes(q) || normalize(lead.brokerName ?? "").includes(q) || Boolean(digits && lead.phone.includes(digits));
    });
  }, [all, query, only]);
  const { pageRows, current, totalPages, setPage } = usePaged(rows);
  // Lead da lista sem resposta não abre para a gestão (só aparece aqui); os demais abrem a ficha.
  const canOpen = (lead: TeamLeadRow) => kind === "empresa" || lead.replied;
  const open = (lead: TeamLeadRow) => { if (canOpen(lead)) router.push(`/leads/${encodeURIComponent(lead.id)}`); };
  const stage = (lead: TeamLeadRow) => (kind === "lista" && !lead.brokerName ? "Para distribuir" : LEAD_STATUS_LABELS[lead.status] ?? lead.status);
  const label = kind === "lista" ? "Leads da lista importada" : "Leads enviados pela empresa";
  const COLUMNS = kind === "lista"
    ? "minmax(200px, 1.4fr) 150px minmax(150px, 1fr) minmax(130px, .9fr) 130px 120px 32px"
    : "minmax(200px, 1.4fr) 150px minmax(150px, 1fr) minmax(130px, .9fr) 120px 32px";
  const emptyText = query || only !== "all" ? "Nenhum lead com esse filtro." : kind === "lista" ? "A supervisão ainda não importou nenhuma lista." : "Nenhum lead da empresa com esta equipe.";

  return (
    <>
      <div className={cm.bar}>
        <SearchField value={query} onChange={(value) => { setQuery(value); setPage(1); }} placeholder="Buscar por nome, telefone ou corretor" label="Buscar lead" />
      </div>
      {kind === "lista" ? (
        <FilterTabs<LeadFilter> label="Situação da lista" value={only} onChange={(value) => { setOnly(value); setPage(1); }} items={[
          { value: "all", label: "Todos", count: all.length },
          { value: "pending", label: "Para distribuir", count: all.filter((lead) => !lead.brokerName).length },
          { value: "replied", label: "Responderam", count: all.filter((lead) => lead.replied).length },
        ]} />
      ) : null}
      {total > all.length ? <p className={v.note}>{`Mostrando os ${fmt(all.length)} mais recentes de ${fmt(total)}.`}</p> : null}
      <div className={cm.desktopOnly}>
        <ScrollArea orientation="horizontal">
          <div className={v.tableMin} role="table" aria-label={label}>
            <div className={cn(cm.row, cm.th)} role="row" style={{ gridTemplateColumns: COLUMNS }}>
              <span role="columnheader">Lead</span><span role="columnheader">Telefone</span><span role="columnheader">Corretor</span><span role="columnheader">Etapa</span>
              {kind === "lista" ? <span role="columnheader">Respondeu</span> : null}
              <span role="columnheader">{kind === "lista" ? "Importado em" : "Recebido em"}</span>
              <span role="columnheader"><span className={v.sr}>Abrir</span></span>
            </div>
            {pageRows.length ? pageRows.map((lead) => (
              <div key={lead.id} className={cn(cm.row, !canOpen(lead) && v.rowStatic)} role="row" tabIndex={canOpen(lead) ? 0 : -1} style={{ gridTemplateColumns: COLUMNS }}
                onClick={() => open(lead)} onKeyDown={(event) => { if (event.key === "Enter" && event.target === event.currentTarget) open(lead); }}>
                <span role="cell" className={cm.t1} title={lead.name}>{lead.name}</span>
                <span role="cell" className={cn(cm.cell, cm.num, cm.muted)}>{formatLeadPhone(lead.phone)}</span>
                <span role="cell" className={cn(cm.cell, !lead.brokerName && cm.muted)}>{lead.brokerName ?? (kind === "lista" ? "Para distribuir" : "Sem corretor")}</span>
                <span role="cell" className={cm.cell}>{stage(lead)}</span>
                {kind === "lista" ? <span role="cell">{lead.replied ? <StatusDot tone="success">Respondeu</StatusDot> : <span className={cm.muted}>Ainda não</span>}</span> : null}
                <span role="cell" className={cn(cm.cell, cm.num, cm.muted)}>{leadDate.format(new Date(lead.date))}</span>
                <span role="cell" className={v.end}>{canOpen(lead) ? <RowChevron /> : null}</span>
              </div>
            )) : (
              <div className={cm.empty}><p className={cm.emptyText}>{emptyText}</p></div>
            )}
          </div>
        </ScrollArea>
      </div>
      <div className={cm.mobileOnly}>
        {pageRows.map((lead) => (
          <div key={lead.id} className={cn(cm.mRow, v.mRow, !canOpen(lead) && v.rowStatic)} role={canOpen(lead) ? "button" : undefined} tabIndex={canOpen(lead) ? 0 : undefined}
            onClick={() => open(lead)} onKeyDown={(event) => { if (event.key === "Enter") open(lead); }}>
            <span className={cm.mBody}>
              <span className={cm.t1}>{lead.name}</span>
              <span className={cm.sub}>{lead.brokerName ?? (kind === "lista" ? "Para distribuir" : "Sem corretor")} · {stage(lead)}</span>
            </span>
            {kind === "lista" && lead.replied ? <StatusDot tone="success">Respondeu</StatusDot> : <span className={cn(cm.sub, cm.num)}>{leadDate.format(new Date(lead.date))}</span>}
            {canOpen(lead) ? <RowChevron /> : null}
          </div>
        ))}
        {!pageRows.length ? <div className={cm.empty}><p className={cm.emptyText}>{emptyText}</p></div> : null}
      </div>
      <ListFoot page={current} totalPages={totalPages} total={rows.length} pageSize={PAGE_SIZE} noun={rows.length === 1 ? "lead" : "leads"} onPage={setPage} label={`Páginas: ${label}`} />
    </>
  );
}

/** WhatsApp no CRM (01/12/2026): só aparece quando está desconectado, com desde quando. */
function WhatsAppState({ value }: { value?: { connected: boolean; since: string | null } }) {
  if (!value || value.connected) return null;
  const since = value.since ? new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(value.since)).replace(",", " às") : null;
  return <span className={v.whatsappOff} title={since ? `WhatsApp desconectado desde ${since}. Conversas pelo celular não chegam ao CRM.` : "WhatsApp nunca conectado ao CRM."}><StatusDot tone="warning">{since ? `Sem WhatsApp desde ${since.split(" às")[0]}` : "Sem WhatsApp"}</StatusDot></span>;
}

/** "3 quentes · 5 mornos · 2 frios": só as partes que existem. */
function temperatureText(value?: { hot: number; warm: number; cold: number }) {
  if (!value) return "";
  const parts = [[value.hot, "quente", "quentes"], [value.warm, "morno", "mornos"], [value.cold, "frio", "frios"]] as const;
  return parts.filter(([count]) => count > 0).map(([count, one, many]) => `${fmt(count)} ${count === 1 ? one : many}`).join(" · ");
}
