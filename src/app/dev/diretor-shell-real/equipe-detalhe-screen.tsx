/** Prévia da página de uma equipe (estilo vivo, 30/11/2026) na moldura real: ?tela=equipe-detalhe. Dados fictícios. */
import { TeamDetailViva } from "@/app/(dashboard)/equipe/_components/team-detail-viva";
import type { TeamDetail } from "@/features/team/teams-overview";

const day = (offset: number) => new Date(Date.UTC(2026, 10, 30 - offset, 13)).toISOString();

const TEAM_FIXTURE: TeamDetail = {
  supervisor: { id: "sup-rafael", name: "Rafael Nunes", email: "rafael@exemplo.com", image: null, branchName: "Matriz 20º Andar", availability: "available" },
  team: { name: "Equipe Tiger", image: null, description: "" },
  brokers: [
    { id: "b1", name: "Alice Prado 7474", email: "alice.prado@exemplo.com", availability: "available", companyOpen: 29, listOpen: 0 },
    { id: "b2", name: "Bruno Melo 12094", email: "bruno.melo@exemplo.com", availability: "available", companyOpen: 34, listOpen: 0 },
    { id: "b3", name: "Lia Farias 12525", email: "lia@corretoraexemplo.com.br", availability: "paused", companyOpen: 8, listOpen: 0 },
    { id: "b4", name: "Mara Lopes 12465", email: "mara.lopes@exemplo.com", availability: "available", companyOpen: 30, listOpen: 0 },
  ],
  companyLeads: [
    { id: "l1", name: "Carla Souza", phone: "5521990000001", status: "contacted", brokerName: "Alice Prado 7474", date: day(0), replied: false },
    { id: "l2", name: "Diego Ramos", phone: "5521990000002", status: "new", brokerName: "Bruno Melo 12094", date: day(1), replied: false },
    { id: "l3", name: "Elisa Moraes", phone: "5521990000003", status: "quoted", brokerName: null, date: day(2), replied: false },
  ],
  listLeads: [],
  totals: { company: 104, list: 0, listPending: 0, listReplied: 0 },
};

export function EquipeDetalheShellScreen({ tab = "corretores" }: { tab?: "corretores" | "empresa" | "lista" }) {
  return <TeamDetailViva detail={TEAM_FIXTURE} tab={tab} canViewProfile />;
}
