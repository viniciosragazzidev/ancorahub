"use client";

/**
 * Perfil de quem não é corretor, 1:1 com o artifact "Equipe" (28/11/2026, pranchetas MembroSupervisor, MembroGestor e
 * MembroOutro). Mesma moldura do perfil do corretor (título, selos, faixa de números, abas sublinhadas, cartões
 * chapados) com o conteúdo da função:
 * - Supervisor: o time dele (tabela com a gaveta do corretor), os feedbacks que registrou e o acesso.
 * - Gestor de unidade: a unidade (pessoas, supervisores, corretores, leads e vendas), a equipe, os plantões e o acesso.
 * - Outras funções (marketing, financeiro, cargo personalizado, direção): cargo, o que pode ver e fazer, atividade.
 * Os dados vêm de src/features/team/member-role-profile.ts; nada inventado: o que não existe fica de fora.
 */
import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { DotsIcon, PlMenu, PlSheet, initials } from "@/app/(dashboard)/leads/distribuicao/plantao/_components/plantoes-1a1-kit";
import { liteDateFormatter } from "@/components/lite/format/date";
import { ScrollArea } from "@/components/ui/scroll-area";
import { FilterTabs, ListFoot, SearchField, StatStrip, cm } from "@/features/comercial-lite/comercial-kit";
import { formatLastAccess, formatLastAccessDetail } from "@/features/team/last-access";
import type { ManagerRoleProfile, MemberAccess, RolePerson, SupervisorRoleProfile } from "@/features/team/member-role-profile";
import { cn } from "@/lib/utils";

import { JOB_TITLE_LABELS, ROLE_LABELS } from "../../_components/member-sheets-lite";
import { UnitDutyTable, dutyDayLabel } from "../../_components/unit-duties-1a1";
import t from "../../_components/team-1a1.module.css";
import x from "../../_components/equipe-sec-1a1.module.css";

export type RoleProfileMember = {
  userId: string;
  name: string;
  email: string;
  role: "director" | "manager" | "supervisor" | "broker";
  jobTitle: string;
  branchName: string | null;
  joinedAt: string;
  status: "active" | "pending" | "disabled";
  interactions: number;
  tasks: { open: number; overdue: number; completed: number; total: number };
};

const PAGE_SIZE = 20;
const longDate = liteDateFormatter({ dateStyle: "medium" });
const noteDate = liteDateFormatter({ dateStyle: "short", timeStyle: "short" });
const STATUS_LABEL = { active: "Ativo", pending: "Pendente", disabled: "Desativado" } as const;
const AVAILABILITY: Record<string, string> = { available: "Disponível", paused: "Pausado", on_duty: "Em plantão", offline: "Fora do plantão" };
const NOTE_KIND: Record<string, string> = { orientacao: "Orientação", elogio: "Elogio", alerta: "Alerta", melhoria: "Melhoria", acompanhamento: "Acompanhamento" };

const fmt = (value: number) => value.toLocaleString("pt-BR");
const plural = (count: number, one: string, many: string) => `${fmt(count)} ${count === 1 ? one : many}`;
const roleLabel = (member: Pick<RoleProfileMember, "role" | "jobTitle">) => JOB_TITLE_LABELS[member.jobTitle] ?? ROLE_LABELS[member.role] ?? member.role;

function StatusBadge({ status }: { status: RolePerson["status"] }) {
  return <span className={cn(cm.badge, status === "active" && cm.bGood, status === "pending" && cm.bWarn)}>{STATUS_LABEL[status]}</span>;
}

/** Moldura do perfil: avatar, nome, selos, "Equipe" e o ⋯. */
function ProfileFrame({ member, badges, children }: { member: RoleProfileMember; badges: string[]; children: React.ReactNode }) {
  const router = useRouter();
  const [copied, setCopied] = useState<string | null>(null);
  const copyEmail = async () => {
    try { await navigator.clipboard.writeText(member.email); setCopied("E-mail copiado"); } catch { setCopied("Não deu para copiar o e-mail"); }
    window.setTimeout(() => setCopied(null), 1600);
  };
  return (
    <main className={cn("arc-venancor", cm.gx, cm.main)} data-skin="diretor">
      <div className={cm.head}>
        <div className={x.ph}>
          <span className={x.pav} aria-hidden="true">{initials(member.name)}</span>
          <div style={{ minWidth: 0 }}>
            <h1>{member.name}</h1>
            <span className={x.badges}>
              {badges.map((badge) => <span key={badge} className={cm.badge}>{badge}</span>)}
              <StatusBadge status={member.status} />
            </span>
          </div>
        </div>
        <div className={cm.headActions}>
          {copied ? <span className={cm.muted} role="status">{copied}</span> : null}
          <Link href="/equipe" className={cn(cm.pill, cm.quiet)}><ArrowLeft aria-hidden="true" size={16} />Equipe</Link>
          <PlMenu triggerClassName={t.more} triggerLabel="Mais ações" trigger={<DotsIcon />} items={[
            { label: "Ver na lista da equipe", onSelect: () => router.push("/equipe") },
            { label: "Copiar e-mail", onSelect: () => void copyEmail() },
          ]} />
        </div>
      </div>
      {children}
    </main>
  );
}

function DataCard({ member, access, now, extra }: { member: RoleProfileMember; access: MemberAccess; now: Date; extra?: React.ReactNode }) {
  return (
    <section className={cm.card} aria-labelledby="perfil-dados">
      <div className={x.ch}><h2 id="perfil-dados" className={x.h2}>Dados</h2></div>
      <dl className={cn(x.dl, cm.num)}>
        <dt>Unidade</dt><dd>{member.branchName ?? "Geral da empresa"}</dd>
        {extra}
        <dt>E-mail</dt><dd>{member.email}</dd>
        <dt>No time desde</dt><dd>{longDate.format(new Date(member.joinedAt))}</dd>
        <dt>Último acesso</dt><dd title={formatLastAccessDetail(access.lastAccessAt)}>{formatLastAccess(access.lastAccessAt, now)}</dd>
      </dl>
    </section>
  );
}

/** Aba Acesso: o que a pessoa pode ver e fazer, as telas e o cargo. */
function AccessSection({ member, access }: { member: RoleProfileMember; access: MemberAccess }) {
  return (
    <div className={x.cols}>
      <div className={x.stack}>
        <section className={cm.card} aria-labelledby="perfil-pode">
          <div className={x.ch}>
            <h2 id="perfil-pode" className={x.h2}>O que pode ver e fazer</h2>
            {access.customRole ? <span className={x.chSub}>{plural(access.permissionCount, "permissão", "permissões")}</span> : null}
          </div>
          {access.customRole ? (
            access.permissionGroups.length ? access.permissionGroups.map((group) => (
              <div key={group.category} className={x.grp}>
                <span className={x.gt}>{group.category}<span className={x.chSub}>{group.labels.length}</span></span>
                <span className={x.chips}>{group.labels.map((label) => <span key={label} className={cm.badge}>{label}</span>)}</span>
              </div>
            )) : <p className={x.empty}>O cargo {access.customRole.name} não libera nenhuma permissão.</p>
          ) : <p className={x.empty}>Sem cargo personalizado: vale o acesso padrão do papel {ROLE_LABELS[member.role]}.</p>}
        </section>
        {access.customRole ? (
          <section className={cm.card} aria-labelledby="perfil-telas">
            <div className={x.ch}><h2 id="perfil-telas" className={x.h2}>Telas liberadas</h2><span className={x.chSub}>{plural(access.screens.length, "tela", "telas")}</span></div>
            {access.screens.length ? <div className={x.grp}><span className={x.chips}>{access.screens.map((screen) => <span key={screen} className={cm.badge}>{screen}</span>)}</span></div> : <p className={x.empty}>Nenhuma tela marcada: a pessoa não abre nada do CRM.</p>}
            <p className={x.note}>O cargo só corta: a pessoa nunca ganha mais do que o papel dela permite.</p>
          </section>
        ) : null}
      </div>
      <section className={cm.card} aria-labelledby="perfil-cargo">
        <div className={x.ch}><h2 id="perfil-cargo" className={x.h2}>Cargo</h2></div>
        <dl className={cn(x.dl, cm.num)}>
          <dt>Cargo</dt><dd>{access.customRole?.name ?? "Sem cargo personalizado"}</dd>
          <dt>Função</dt><dd>{roleLabel(member)}</dd>
          <dt>Papel</dt><dd>{ROLE_LABELS[member.role]}</dd>
          {access.customRole?.scope ? <><dt>Abrangência</dt><dd>{access.customRole.scope}</dd></> : null}
          <dt>Último acesso</dt><dd>{formatLastAccessDetail(access.lastAccessAt)}</dd>
        </dl>
      </section>
    </div>
  );
}

/** Tabela de pessoas (time do supervisor ou equipe da unidade) com a gaveta da pessoa. */
function PeopleTable({ people, label, showRole, canOpenNonBroker, windowDays }: { people: RolePerson[]; label: string; showRole: boolean; canOpenNonBroker: boolean; windowDays: number }) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);
  const columns = showRole
    ? "minmax(0,2.2fr) 110px minmax(0,1.3fr) 110px 120px 110px 100px"
    : "minmax(0,2.4fr) minmax(0,1.2fr) 110px 120px 110px 100px";
  const needle = query.trim().toLocaleLowerCase("pt-BR");
  const rows = people.filter((person) => !needle || `${person.name} ${person.email}`.toLocaleLowerCase("pt-BR").includes(needle));
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const current = Math.min(page, totalPages);
  const pageRows = rows.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const opened = openId ? people.find((person) => person.userId === openId) ?? null : null;
  const canOpen = (person: RolePerson) => person.role === "broker" || canOpenNonBroker;

  return (
    <section className={cm.card} aria-label={label}>
      <div className={cm.bar}>
        <SearchField value={query} onChange={(value) => { setQuery(value); setPage(1); }} placeholder="Buscar por nome ou e-mail" label={`Buscar em ${label.toLocaleLowerCase("pt-BR")}`} />
      </div>
      {rows.length === 0 ? (
        <div className={cm.empty}><p className={cm.emptyTitle}>{people.length ? "Ninguém encontrado" : "Ninguém por aqui ainda"}</p><p className={cm.emptyText}>{people.length ? "Ajuste a busca." : "Quando houver pessoas vinculadas, elas aparecem aqui."}</p></div>
      ) : (
        <>
          <div className={cm.desktopOnly}>
            <ScrollArea orientation="horizontal">
              <div className={t.tableMin} role="table" aria-label={label}>
                <div className={cn(cm.row, cm.th)} role="row" style={{ gridTemplateColumns: columns }}>
                  <span role="columnheader">{showRole ? "Pessoa" : "Corretor"}</span>
                  {showRole ? <><span role="columnheader">Função</span><span role="columnheader">Supervisor</span></> : <span role="columnheader">Unidade</span>}
                  <span role="columnheader">Leads ativos</span><span role="columnheader">Sem 1º contato</span><span role="columnheader">Vendas {windowDays} dias</span><span role="columnheader">Status</span>
                </div>
                {pageRows.map((person) => (
                  <div key={person.userId} className={cn(cm.row, person.status === "disabled" && t.rowOff)} role="row" tabIndex={0} style={{ gridTemplateColumns: columns }} onClick={() => setOpenId(person.userId)} onKeyDown={(event) => { if (event.key === "Enter") setOpenId(person.userId); }}>
                    <span role="cell" className={t.who}>
                      <span className={t.av} aria-hidden="true">{initials(person.name)}</span>
                      <span className={t.whoText}><span className={cm.t1}>{person.name}</span><span className={cm.sub}>{person.email}</span></span>
                    </span>
                    {showRole ? (
                      <>
                        <span role="cell" className={cm.cell}>{ROLE_LABELS[person.role as keyof typeof ROLE_LABELS] ?? person.role}</span>
                        <span role="cell" className={cn(cm.cell, !person.supervisorName && cm.muted)}>{person.role === "broker" ? person.supervisorName ?? "Sem supervisor" : "Não se aplica"}</span>
                      </>
                    ) : <span role="cell" className={cm.cell}>{person.branchName ?? "Geral da empresa"}</span>}
                    <span role="cell" className={cm.num}>{fmt(person.activeLeads)}</span>
                    <span role="cell" className={cm.num}>{fmt(person.withoutFirstContact)}</span>
                    <span role="cell" className={cm.num}>{fmt(person.sales)}</span>
                    <span role="cell"><StatusBadge status={person.status} /></span>
                  </div>
                ))}
              </div>
            </ScrollArea>
          </div>
          <div className={cm.mobileOnly}>
            {pageRows.map((person) => (
              <div key={person.userId} className={cm.mRow} role="button" tabIndex={0} onClick={() => setOpenId(person.userId)} onKeyDown={(event) => { if (event.key === "Enter") setOpenId(person.userId); }}>
                <span className={t.av} aria-hidden="true">{initials(person.name)}</span>
                <div className={cm.mBody}><span className={cm.t1}>{person.name}</span><span className={cm.sub}>{plural(person.activeLeads, "lead ativo", "leads ativos")}</span></div>
                <div className={cm.mEnd}><StatusBadge status={person.status} /></div>
              </div>
            ))}
          </div>
          <ListFoot page={current} totalPages={totalPages} total={rows.length} pageSize={PAGE_SIZE} noun={rows.length === 1 ? "pessoa" : "pessoas"} onPage={setPage} label={`Páginas de ${label.toLocaleLowerCase("pt-BR")}`} />
        </>
      )}

      <PlSheet
        open={opened !== null}
        onOpenChange={(open) => { if (!open) setOpenId(null); }}
        title={opened?.name ?? ""}
        description={opened?.email}
        badges={opened ? <><span className={cm.badge}>{ROLE_LABELS[opened.role as keyof typeof ROLE_LABELS] ?? opened.role}</span><StatusBadge status={opened.status} /></> : null}
        footer={opened && canOpen(opened) ? <Link href={`/equipe/${encodeURIComponent(opened.userId)}`} className={cn(cm.pill, cm.primary)} style={{ flex: 1 }}>Abrir perfil</Link> : undefined}
      >
        {opened ? (
          <dl className={cn(cm.dl, cm.num)}>
            <dt>Unidade</dt><dd>{opened.branchName ?? "Geral da empresa"}</dd>
            {opened.role === "broker" ? <><dt>Supervisor</dt><dd>{opened.supervisorName ?? "Sem supervisor"}</dd></> : null}
            <dt>Leads ativos</dt><dd>{fmt(opened.activeLeads)}</dd>
            <dt>Sem 1º contato</dt><dd>{fmt(opened.withoutFirstContact)}</dd>
            <dt>Vendas {windowDays} dias</dt><dd>{fmt(opened.sales)}</dd>
            <dt>Disponibilidade</dt><dd>{AVAILABILITY[opened.availability] ?? opened.availability}</dd>
          </dl>
        ) : null}
      </PlSheet>
    </section>
  );
}

type Note = SupervisorRoleProfile["notes"][number];

function NotesList({ notes, limit }: { notes: Note[]; limit?: number }) {
  const shown = limit ? notes.slice(0, limit) : notes;
  if (!shown.length) return <p className={x.empty}>Nenhum feedback registrado ainda.</p>;
  return (
    <>
      {shown.map((note) => (
        <div key={note.id} className={x.noteItem}>
          <span className={x.meta}><span className={cm.badge}>{NOTE_KIND[note.kind] ?? note.kind}</span><span>{note.brokerName} · {noteDate.format(new Date(note.createdAt))}</span></span>
          <p className={x.noteBody}>{note.body}</p>
          {note.followUpAt ? <span className={cm.sub}>Retomar em {noteDate.format(new Date(note.followUpAt))}</span> : null}
        </div>
      ))}
    </>
  );
}

export function SupervisorProfile1a1({ member, data, access, now, canOpenNonBroker }: { member: RoleProfileMember; data: SupervisorRoleProfile; access: MemberAccess; now: string; canOpenNonBroker: boolean }) {
  const at = useMemo(() => new Date(now), [now]);
  const [tab, setTab] = useState<"resumo" | "time" | "acompanhamento" | "acesso">("resumo");
  const top = [...data.team].sort((a, b) => b.activeLeads - a.activeLeads).slice(0, 5);
  return (
    <ProfileFrame member={member} badges={[roleLabel(member), member.branchName ?? "Geral da empresa"]}>
      <StatStrip label="Resumo do time" items={[
        { label: "Corretores do time", value: fmt(data.team.length), detail: plural(data.activeCount, "ativo", "ativos") },
        { label: "Leads ativos", value: fmt(data.totals.activeLeads), detail: "em atendimento no time" },
        { label: "Sem 1º contato", value: fmt(data.totals.withoutFirstContact), detail: "leads abertos no time" },
        { label: `Vendas em ${data.salesWindowDays} dias`, value: fmt(data.totals.sales), detail: "vendas ativas do time" },
      ]} />
      <FilterTabs label="Seções do perfil" value={tab} onChange={setTab} items={[
        { value: "resumo", label: "Resumo" },
        { value: "time", label: "Time", count: data.team.length },
        { value: "acompanhamento", label: "Acompanhamento", count: data.notes.length },
        { value: "acesso", label: "Acesso" },
      ]} />
      {tab === "resumo" ? (
        <div className={x.cols}>
          <div className={x.stack}>
            <section className={cm.card} aria-labelledby="sup-time">
              <div className={x.ch}><h2 id="sup-time" className={x.h2}>Time</h2><span className={x.chSub}>{plural(data.team.length, "corretor", "corretores")}</span></div>
              {top.length ? top.map((person) => (
                <div key={person.userId} className={x.li}>
                  <span className={t.av} aria-hidden="true">{initials(person.name)}</span>
                  <span className={x.liBody}><span className={cm.t1}>{person.name}</span><span className={cm.sub}>{plural(person.withoutFirstContact, "lead sem 1º contato", "leads sem 1º contato")}</span></span>
                  <span className={cm.num}>{plural(person.activeLeads, "lead ativo", "leads ativos")}</span>
                </div>
              )) : <p className={x.empty}>Nenhum corretor no time ainda.</p>}
              {data.team.length ? <button type="button" className={cn(x.lnk, x.back)} onClick={() => setTab("time")}>Ver o time</button> : null}
            </section>
            <section className={cm.card} aria-labelledby="sup-acomp">
              <div className={x.ch}><h2 id="sup-acomp" className={x.h2}>Acompanhamento recente</h2><span className={x.chSub}>{plural(data.notes.length, "feedback", "feedbacks")}</span></div>
              <NotesList notes={data.notes} limit={3} />
            </section>
          </div>
          <DataCard member={member} access={access} now={at} />
        </div>
      ) : null}
      {tab === "time" ? <PeopleTable people={data.team} label="Corretores do time" showRole={false} canOpenNonBroker={canOpenNonBroker} windowDays={data.salesWindowDays} /> : null}
      {tab === "acompanhamento" ? (
        <section className={cm.card} aria-labelledby="sup-feedbacks">
          <div className={x.ch}><h2 id="sup-feedbacks" className={x.h2}>Feedbacks registrados</h2><span className={x.chSub}>{plural(data.notes.length, "feedback", "feedbacks")}</span></div>
          <NotesList notes={data.notes} />
        </section>
      ) : null}
      {tab === "acesso" ? <AccessSection member={member} access={access} /> : null}
    </ProfileFrame>
  );
}

export function ManagerProfile1a1({ member, data, access, now, canOpenNonBroker }: { member: RoleProfileMember; data: ManagerRoleProfile; access: MemberAccess; now: string; canOpenNonBroker: boolean }) {
  const at = useMemo(() => new Date(now), [now]);
  const [tab, setTab] = useState<"resumo" | "equipe" | "plantoes" | "acesso">("resumo");
  const supervisors = data.team.filter((person) => person.role === "supervisor");
  const brokers = data.team.filter((person) => person.role === "broker");
  const todayDuties = data.duties && data.today ? data.duties.filter((duty) => duty.date === data.today) : [];
  return (
    <ProfileFrame member={member} badges={[roleLabel(member), member.branchName ?? "Geral da empresa"]}>
      <StatStrip label="Resumo da unidade" items={[
        { label: "Pessoas", value: fmt(data.counts.people), detail: "na unidade" },
        { label: "Supervisores", value: fmt(data.counts.supervisors), detail: "com time na unidade" },
        { label: "Corretores", value: fmt(data.counts.brokers), detail: `${fmt(data.counts.availableBrokers)} disponíveis agora` },
        { label: "Leads ativos", value: fmt(data.counts.activeLeads), detail: `${fmt(data.counts.waitingLeads)} aguardando corretor` },
        { label: `Vendas em ${data.salesWindowDays} dias`, value: fmt(data.counts.sales), detail: "vendas ativas da unidade" },
      ]} />
      <FilterTabs label="Seções do perfil" value={tab} onChange={setTab} items={[
        { value: "resumo", label: "Resumo" },
        { value: "equipe", label: "Equipe da unidade", count: data.team.length },
        ...(data.duties ? [{ value: "plantoes" as const, label: "Plantões da unidade", count: data.duties.length }] : []),
        { value: "acesso", label: "Acesso" },
      ]} />
      {tab === "resumo" ? (
        <div className={x.cols}>
          <div className={x.stack}>
            <section className={cm.card} aria-labelledby="ges-sup">
              <div className={x.ch}><h2 id="ges-sup" className={x.h2}>Supervisores da unidade</h2><span className={x.chSub}>{plural(supervisors.length, "supervisor", "supervisores")}</span></div>
              {supervisors.length ? supervisors.map((person) => {
                const team = brokers.filter((broker) => broker.supervisorId === person.userId);
                const leads = team.reduce((total, broker) => total + broker.activeLeads, 0);
                return (
                  <div key={person.userId} className={x.li}>
                    <span className={t.av} aria-hidden="true">{initials(person.name)}</span>
                    <span className={x.liBody}><span className={cm.t1}>{person.name}</span><span className={cm.sub}>{plural(team.length, "corretor no time", "corretores no time")}</span></span>
                    <span className={cm.num}>{plural(leads, "lead ativo", "leads ativos")}</span>
                  </div>
                );
              }) : <p className={x.empty}>Nenhum supervisor na unidade.</p>}
              <button type="button" className={cn(x.lnk, x.back)} onClick={() => setTab("equipe")}>Ver a equipe da unidade</button>
            </section>
            {data.duties ? (
              <section className={cm.card} aria-labelledby="ges-pl">
                <div className={x.ch}><h2 id="ges-pl" className={x.h2}>Plantões de hoje</h2><span className={x.chSub}>{plural(todayDuties.length, "plantão", "plantões")}</span></div>
                {todayDuties.length ? todayDuties.map((duty) => (
                  <div key={duty.key} className={x.li}>
                    <span className={x.liBody}><span className={cm.t1}>{duty.scheduleName}</span><span className={cm.sub}>{duty.startsAt} às {duty.endsAt}</span></span>
                    <span className={cm.badge}>{plural(duty.brokers.length, "corretor", "corretores")}</span>
                  </div>
                )) : <p className={x.empty}>{data.duties.length ? `Próximo: ${data.duties[0]!.scheduleName}, ${dutyDayLabel(data.duties[0]!.date, data.today ?? "").toLocaleLowerCase("pt-BR")}.` : "Nenhum plantão com corretor da unidade nos próximos dias."}</p>}
              </section>
            ) : null}
          </div>
          <DataCard member={member} access={access} now={at} />
        </div>
      ) : null}
      {tab === "equipe" ? <PeopleTable people={data.team} label="Equipe da unidade" showRole canOpenNonBroker={canOpenNonBroker} windowDays={data.salesWindowDays} /> : null}
      {tab === "plantoes" && data.duties ? (
        data.duties.length ? <UnitDutyTable occurrences={data.duties} today={data.today ?? ""} /> : <div className={cm.card}><div className={cm.empty}><p className={cm.emptyTitle}>Nenhum plantão nos próximos dias</p><p className={cm.emptyText}>Nenhum corretor da unidade está escalado.</p></div></div>
      ) : null}
      {tab === "acesso" ? <AccessSection member={member} access={access} /> : null}
    </ProfileFrame>
  );
}

export function OtherProfile1a1({ member, access, now }: { member: RoleProfileMember; access: MemberAccess; now: string }) {
  const at = useMemo(() => new Date(now), [now]);
  const [tab, setTab] = useState<"resumo" | "acesso">("resumo");
  const badges = [access.customRole?.name ?? roleLabel(member), access.customRole?.scope ?? member.branchName ?? "Geral da empresa"];
  return (
    <ProfileFrame member={member} badges={badges}>
      <StatStrip label="Resumo do acesso" items={[
        { label: "Último acesso", value: formatLastAccess(access.lastAccessAt, at), detail: formatLastAccessDetail(access.lastAccessAt) },
        ...(access.customRole ? [
          { label: "Telas liberadas", value: fmt(access.screens.length), detail: `pelo cargo ${access.customRole.name}` },
          { label: "Permissões", value: fmt(access.permissionCount), detail: `de ${fmt(access.catalogCount)} no catálogo` },
        ] : []),
        { label: "Interações", value: fmt(member.interactions), detail: "registradas no CRM" },
      ]} />
      <FilterTabs label="Seções do perfil" value={tab} onChange={setTab} items={[{ value: "resumo", label: "Resumo" }, { value: "acesso", label: "Acesso" }]} />
      {tab === "resumo" ? (
        <div className={x.cols}>
          <section className={cm.card} aria-labelledby="out-ativ">
            <div className={x.ch}><h2 id="out-ativ" className={x.h2}>Atividade recente</h2></div>
            {member.interactions || member.tasks.total ? (
              <dl className={cn(x.dl, cm.num)}>
                <dt>Interações</dt><dd>{plural(member.interactions, "registrada no CRM", "registradas no CRM")}</dd>
                <dt>Tarefas abertas</dt><dd>{fmt(member.tasks.open)}{member.tasks.overdue ? ` · ${plural(member.tasks.overdue, "vencida", "vencidas")}` : ""}</dd>
                <dt>Concluídas</dt><dd>{fmt(member.tasks.completed)} de {fmt(member.tasks.total)} atribuídas</dd>
              </dl>
            ) : <p className={x.empty}>Nenhuma atividade registrada no CRM.</p>}
          </section>
          <DataCard member={member} access={access} now={at} />
        </div>
      ) : null}
      {tab === "acesso" ? <AccessSection member={member} access={access} /> : null}
    </ProfileFrame>
  );
}
