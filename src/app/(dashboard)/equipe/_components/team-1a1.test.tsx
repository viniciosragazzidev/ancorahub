// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/components/ui/sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/feedback/use-feedback", () => ({ useFeedback: () => vi.fn(() => ({ motion: false, celebrate: false })) }));
vi.mock("../actions", () => ({
  bulkToggleTeamMemberStatusAction: vi.fn(),
  toggleTeamMemberStatusAction: vi.fn(),
  resendInviteAction: vi.fn(),
  revokeInviteAction: vi.fn(),
  deleteTeamMemberAction: vi.fn(),
  transferLeadsAction: vi.fn(),
  updateTeamMemberAction: vi.fn(),
  generateResetPasswordLinkAction: vi.fn(),
  createTeamUserAction: vi.fn(),
  importBrokersAction: vi.fn(),
}));
vi.mock("@/features/branches/actions", () => ({ setBrokersAvailabilityAction: vi.fn() }));
vi.mock("@/features/supervisor-workspace/transfer-actions", () => ({ decideBrokerTransferAction: vi.fn() }));

import type { TeamMemberLite } from "./member-sheets-lite";
import { Team1a1 } from "./team-1a1";

afterEach(cleanup);

const base = { phone: null, jobTitle: "broker", branchId: "b1", branchName: "Centro", canEditAuthority: true, canManage: true } as const;
const members: TeamMemberLite[] = [
  { ...base, id: "m1", userId: "u1", name: "Ana Souza", email: "ana@x.com", role: "broker", status: "active", phone: "21999990000" },
  { ...base, id: "m2", userId: null, name: "Bruno Lima", email: "bruno@x.com", role: "broker", status: "pending", branchId: "b2", branchName: "Barra" },
  { ...base, id: "m3", userId: "u3", name: "Carla Dias", email: "carla@x.com", role: "manager", jobTitle: "manager", status: "active", canManage: false },
];

function renderTeam() {
  return render(
    <Team1a1 members={members} branches={[{ id: "b1", name: "Centro" }, { id: "b2", name: "Barra" }]} customRoles={[]} unassignedLeads={1} transferRequests={[]} showTransfers={false} currentRole="director" currentBranchId={null} currentUserId="u1" canViewProfile canInvite />,
  );
}
const table = () => screen.getByRole("table", { name: "Pessoas da equipe" });

describe("Team1a1", () => {
  it("lista as pessoas, com Convidar como única ação principal", () => {
    renderTeam();
    expect(screen.getByRole("heading", { name: "Equipe" })).toBeInTheDocument();
    expect(screen.getByText("3 pessoas · 2 unidades")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Convidar/ })).toBeInTheDocument();
    expect(within(table()).getAllByRole("row")).toHaveLength(4);
  });

  it("busca e filtro por papel", () => {
    renderTeam();
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar colaborador" }), { target: { value: "99999" } });
    expect(within(table()).getAllByRole("row")).toHaveLength(2);
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar colaborador" }), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: /^Convites pendentes/ }));
    expect(within(table()).getAllByRole("row")).toHaveLength(2);
    expect(within(table()).getByText("Bruno Lima")).toBeInTheDocument();
  });

  it("clique na linha abre o drawer com cargo, unidade e atalho do perfil", () => {
    renderTeam();
    fireEvent.click(within(table()).getByText("Carla Dias"));
    const drawer = within(screen.getByRole("dialog"));
    expect(drawer.getByText("Gestor", { selector: "dd" })).toBeInTheDocument();
    expect(drawer.getByText("Centro", { selector: "dd" })).toBeInTheDocument();
    expect(drawer.getByRole("link", { name: /Abrir perfil/ })).toHaveAttribute("href", "/equipe/u3");
  });

  it("menu da linha segue as permissões do membro", () => {
    renderTeam();
    fireEvent.click(within(table()).getByRole("button", { name: "Ações de Bruno Lima" }));
    expect(screen.getByRole("menuitem", { name: "Reenviar convite" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Redefinir senha" })).not.toBeInTheDocument();
  });
});
