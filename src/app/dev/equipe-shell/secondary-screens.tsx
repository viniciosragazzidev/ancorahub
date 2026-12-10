"use client";

/**
 * Telas secundárias da Equipe e perfis por função para a prévia /dev/equipe-shell (28/11/2026), com dados de
 * exemplo. Cliente, como onda4-screens: os dados de exemplo vêm de lá. Só desenvolvimento (a prévia dá 404 fora).
 */
import { BrokerProfileViewerProvider } from "@/components/broker-profile-link";
import { Invite1a1 } from "@/app/(dashboard)/equipe/_components/invite-1a1";
import { UnitDuties1a1 } from "@/app/(dashboard)/equipe/_components/unit-duties-1a1";
import { Units1a1, type Unit1a1 } from "@/app/(dashboard)/equipe/_components/units-1a1";
import { ManagerProfile1a1, OtherProfile1a1, SupervisorProfile1a1, type RoleProfileMember } from "@/app/(dashboard)/equipe/[id]/_components/member-role-profile-1a1";
import { PostSaleWorkspace } from "@/app/(dashboard)/equipe/pos-venda/post-sale-workspace";
import { RecoveryLite } from "@/app/(dashboard)/equipe/recuperacoes/_components/recovery-lite";
import { AUTO_RULE_KEYS, defaultAutoRuleSettings } from "@/features/post-sale-audit/auto-rules";
import type { UnitDutyOccurrence } from "@/features/manager-scope/unit-duty-domain";
import type { ManagerRoleProfile, MemberAccess, RolePerson, SupervisorRoleProfile } from "@/features/team/member-role-profile";

import { BRANCH_FIXTURES, CargosShellScreen, RECOVERY_FIXTURES } from "../diretor-shell-real/onda4-screens";

const NOW = "2026-11-28T13:00:00.000Z";
const TODAY = "2026-11-28";

export function ConvidarScreen() {
  return (
    <Invite1a1
      branches={BRANCH_FIXTURES}
      canInviteManager
      canInviteDirector
      customRoles={[{ id: "c1", name: "Marketing digital", scope: "tenant" }]}
      renderedAt={NOW}
      invites={[
        { id: "inv-1", name: "Roseleia Oliveira Bittencourt", phone: "21999123456", email: null, branchName: "Niterói 1", deliveryStatus: "sent", createdAt: "2026-11-25T14:00:00.000Z", expiresAt: "2026-12-02T14:00:00.000Z" },
        { id: "inv-2", name: "Sofia Albuquerque", phone: "21988771020", email: null, branchName: "Barra da Tijuca", deliveryStatus: "failed", createdAt: "2026-11-27T14:00:00.000Z", expiresAt: "2026-12-04T14:00:00.000Z" },
      ]}
    />
  );
}

const broker = (id: string, name: string, startsAt = "08:00", endsAt = "12:00", paused = false) => ({ id, name, startsAt, endsAt, paused });
const DUTIES: UnitDutyOccurrence[] = [
  { key: "d1", scheduleId: "s1", scheduleName: "Plantão PME manhã", date: TODAY, startsAt: "08:00", endsAt: "12:00", brokers: [broker("u4", "Maximiliano Cavalcanti Rocha"), broker("u5", "Ana Souza"), broker("u7", "Bruno Lima", "09:00", "12:00", true)] },
  { key: "d2", scheduleId: "s2", scheduleName: "Plantão tarde online", date: TODAY, startsAt: "13:00", endsAt: "18:00", brokers: [broker("u5", "Ana Souza", "13:00", "18:00"), broker("u8", "Carla Dias", "13:00", "18:00", true)] },
  { key: "d3", scheduleId: "s1", scheduleName: "Plantão PME manhã", date: "2026-11-30", startsAt: "08:00", endsAt: "12:00", brokers: [broker("u4", "Maximiliano Cavalcanti Rocha"), broker("u5", "Ana Souza"), broker("u7", "Bruno Lima")] },
  { key: "d4", scheduleId: "s3", scheduleName: "Plantão noite", date: "2026-11-30", startsAt: "18:00", endsAt: "22:00", brokers: [broker("u9", "Justiniano Albuquerque de Souza", "18:00", "22:00")] },
  { key: "d5", scheduleId: "s2", scheduleName: "Plantão tarde online", date: "2026-12-01", startsAt: "13:00", endsAt: "18:00", brokers: [broker("u5", "Ana Souza", "13:00", "18:00"), broker("u8", "Carla Dias", "13:00", "18:00")] },
  { key: "d6", scheduleId: "s1", scheduleName: "Plantão PME manhã", date: "2026-12-02", startsAt: "08:00", endsAt: "12:00", brokers: [broker("u4", "Maximiliano Cavalcanti Rocha"), broker("u7", "Bruno Lima")] },
];

export function PlantoesScreen() {
  return <UnitDuties1a1 occurrences={DUTIES} today={TODAY} state="ok" />;
}

const BROKERS = ["Maximiliano Cavalcanti Rocha", "Ana Souza", "Roseleia Oliveira Bittencourt", "Bruno Lima", "Carla Dias", "Justiniano Albuquerque de Souza"];
const LEADS = ["Maria Fernanda Costa", "João Pedro Martins", "Clara Nogueira", "Pedro Henrique Alves", "Rita de Cássia Moura", "Lucas Ferreira", "Beatriz Ramos", "Thiago Moreira"];

function postSaleData() {
  const surveys = Array.from({ length: 34 }, (_, index) => {
    const brokerIndex = index % BROKERS.length;
    const answered = index % 3 !== 2;
    const completed = index % 4 === 0;
    const at = new Date(Date.UTC(2026, 10, 27, 15) - index * 18 * 3_600_000).toISOString();
    return {
      id: `s${index}`, leadId: `lead-${index}`, leadName: LEADS[index % LEADS.length]!, brokerId: `b${brokerIndex}`, brokerName: BROKERS[brokerIndex]!,
      campaignId: "c1", campaignName: "R1", ruleKey: ["R1", "R2", "R3"][index % 3]!, status: completed ? "completed" : answered ? "answering" : "sent",
      outcome: null, rating: answered ? 3 + (index % 3) : null, answers: answered ? { contacted: index % 5 !== 0 } : {}, skipReason: null,
      createdAt: at, sentAt: at, deliveredAt: at, readAt: answered ? at : null, lastReplyAt: answered ? at : null, completedAt: completed ? at : null, alertOpen: index % 11 === 0,
    };
  });
  return {
    brokers: BROKERS.map((name, index) => ({ id: `b${index}`, name })),
    queues: [{ id: "q1", name: "Fila PME" }],
    branches: [],
    campaigns: [
      { id: "c1", name: "Pós-venda 2026-11-20", ruleKey: null, status: "done", totals: {}, createdAt: "2026-11-20T12:00:00.000Z", counts: { sent: 18, failed: 2, skipped: 3, queued: 0, retryable: 2 } },
      { id: "c2", name: "R1 · Checagem de atendimento", ruleKey: "R1", status: "running", totals: {}, createdAt: "2026-11-18T12:00:00.000Z", counts: { sent: 22, failed: 0, skipped: 1, queued: 4, retryable: 0 } },
    ],
    surveys,
    alerts: [],
    periodDays: 30,
    r0: { enabled: false, queueIds: [], canEdit: true },
    handoff: { enabled: false, canEdit: true },
    ruleFilter: "all",
    autoRules: { ready: true, canEdit: true, rules: AUTO_RULE_KEYS.map((key) => ({ ...defaultAutoRuleSettings(key), enabled: key === "R1" || key === "R2" })), tenantDailyLimit: 150 },
    coverage: { distributed: 38, reached: 29, answered: 17, noReply: 5, awaitingReply: 7, waiting: 3, skipped: 2, skippedReasons: [{ reason: "template de pós-venda ainda não aprovado", count: 2 }], closedBefore: 1, missing: 3, truncated: false, pending: [{ leadId: "lead-demo-1", name: "Joana Ribeiro", brokerName: "Alan Nascimento", assignedAt: "2026-12-08T13:10:00.000Z", state: "missing", reason: null }, { leadId: "lead-demo-2", name: "Carlos Mendes", brokerName: "Alan Nascimento", assignedAt: "2026-12-08T15:40:00.000Z", state: "skipped", reason: "template de pós-venda ainda não aprovado" }] },
  } as unknown as Parameters<typeof PostSaleWorkspace>[0]["initialData"];
}

export function PosVendaScreen({ tab }: { tab?: string }) {
  return (
    <BrokerProfileViewerProvider viewerRole="director">
      <PostSaleWorkspace initialData={postSaleData()} initialTab={tab === "campanhas" ? "campanhas" : "corretores"} />
    </BrokerProfileViewerProvider>
  );
}

export function CargosScreen() {
  return <CargosShellScreen />;
}

export function RecuperacoesScreen() {
  return <RecoveryLite requests={RECOVERY_FIXTURES} />;
}

const UNITS: Unit1a1[] = BRANCH_FIXTURES.map((branch, index) => ({
  ...branch,
  externalId: index === 3 ? null : `FIL-0${index + 1}`,
  status: index === 3 ? "inactive" : "active",
  memberCount: [42, 31, 18, 0][index]!,
  acceptingLeads: index < 2,
  autoDistribute: index !== 3,
  isDistributionHub: index === 0,
  availableBrokers: [18, 4, 0, 0][index]!,
  activeLeads: [140, 102, 75, 0][index]!,
  newLeads: [12, 9, 37, 0][index]!,
  managerNames: [["Raimundo Nonato Silva"], ["Marina Exemplo"], [], []][index]!,
  duties: index === 1 ? DUTIES.slice(0, 4).map((duty) => ({ key: duty.key, date: duty.date, scheduleName: duty.scheduleName, startsAt: duty.startsAt, endsAt: duty.endsAt, brokers: duty.brokers.length })) : index === 3 ? [] : null,
}));

export function UnidadesScreen() {
  return <Units1a1 units={UNITS} canManage summary="4 unidades · 91 membros" today={TODAY} />;
}

const person = (userId: string, name: string, role: string, activeLeads: number, extra: Partial<RolePerson> = {}): RolePerson => ({
  userId, name, email: `${name.toLowerCase().normalize("NFD").replace(/[^a-z ]/g, "").split(" ").slice(0, 2).join(".")}@ancorasaude.com.br`,
  role, status: "active", availability: "available", branchName: "Barra da Tijuca", supervisorId: "sup-1", supervisorName: "Juliana Prado",
  activeLeads, withoutFirstContact: Math.round(activeLeads / 16), sales: Math.round(activeLeads / 9), ...extra,
});

const ACCESS: MemberAccess = { customRole: null, permissionGroups: [], permissionCount: 0, catalogCount: 64, screens: [], lastAccessAt: "2026-11-26T19:00:00.000Z" };

function roleMember(name: string, role: RoleProfileMember["role"], jobTitle: string, branchName: string | null): RoleProfileMember {
  return { userId: "m1", name, email: `${name.toLowerCase().normalize("NFD").replace(/[^a-z ]/g, "").split(" ").slice(0, 2).join(".")}@ancorasaude.com.br`, role, jobTitle, branchName, joinedAt: "2025-02-04T12:00:00.000Z", status: "active", interactions: 36, tasks: { open: 3, overdue: 1, completed: 12, total: 15 } };
}

export function MembroSupervisorScreen() {
  const team = [
    person("u4", "Maximiliano Cavalcanti Rocha", "broker", 48),
    person("u7", "Bruno Lima", "broker", 31),
    person("u12", "Sofia Albuquerque", "broker", 0, { status: "pending" }),
    person("u11", "Rafael Teixeira", "broker", 27, { branchName: "Centro" }),
    person("u5", "Ana Souza", "broker", 25),
    person("u8", "Carla Dias", "broker", 17, { status: "disabled" }),
  ];
  const data: SupervisorRoleProfile = {
    team,
    totals: team.reduce((sum, item) => ({ activeLeads: sum.activeLeads + item.activeLeads, withoutFirstContact: sum.withoutFirstContact + item.withoutFirstContact, sales: sum.sales + item.sales }), { activeLeads: 0, withoutFirstContact: 0, sales: 0 }),
    activeCount: team.filter((item) => item.status === "active").length,
    notes: [
      { id: "n1", kind: "elogio", body: "Respondeu todas as ofertas do plantão em menos de 2 minutos.", createdAt: "2026-11-26T15:00:00.000Z", followUpAt: null, brokerId: "u4", brokerName: "Maximiliano Cavalcanti Rocha" },
      { id: "n2", kind: "orientacao", body: "Registrar o motivo da perda antes de encerrar o lead.", createdAt: "2026-11-24T15:00:00.000Z", followUpAt: "2026-12-01T15:00:00.000Z", brokerId: "u7", brokerName: "Bruno Lima" },
    ],
    salesWindowDays: 30,
  };
  return <SupervisorProfile1a1 member={roleMember("Juliana Prado", "supervisor", "supervisor", "Barra da Tijuca")} data={data} access={ACCESS} now={NOW} canOpenNonBroker />;
}

export function MembroGestorScreen() {
  const team = [
    person("sup-1", "Juliana Prado", "supervisor", 0, { supervisorId: null, supervisorName: null }),
    person("sup-2", "Caio Siqueira", "supervisor", 0, { supervisorId: null, supervisorName: null }),
    person("u4", "Maximiliano Cavalcanti Rocha", "broker", 48),
    person("u7", "Bruno Lima", "broker", 31, { supervisorId: "sup-2", supervisorName: "Caio Siqueira" }),
    person("u5", "Ana Souza", "broker", 25),
    person("u13", "Pedro Lacerda", "broker", 12, { supervisorId: null, supervisorName: null }),
  ];
  const data: ManagerRoleProfile = {
    team,
    counts: { people: 42, supervisors: 2, brokers: 4, availableBrokers: 3, activeLeads: 140, waitingLeads: 12, sales: 27 },
    duties: DUTIES,
    today: TODAY,
    salesWindowDays: 30,
  };
  return <ManagerProfile1a1 member={roleMember("Raimundo Nonato Silva", "manager", "manager", "Centro")} data={data} access={ACCESS} now={NOW} canOpenNonBroker />;
}

export function MembroOutroScreen() {
  const access: MemberAccess = {
    customRole: { name: "Marketing digital", scope: "Geral da empresa", status: "active" },
    permissionGroups: [{ category: "Leads", labels: ["Ver leads"] }, { category: "Marketing & Materiais", labels: ["Gerir campanhas"] }],
    permissionCount: 2,
    catalogCount: 64,
    screens: ["Campanhas"],
    lastAccessAt: "2026-11-25T19:00:00.000Z",
  };
  return <OtherProfile1a1 member={roleMember("Patrícia Moura", "manager", "marketing", null)} access={access} now={NOW} />;
}
