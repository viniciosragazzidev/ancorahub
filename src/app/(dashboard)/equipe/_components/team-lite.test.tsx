// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn(), replace: vi.fn() }) }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/components/ui/sonner", () => ({ toast }));
const fire = vi.hoisted(() => vi.fn(() => ({ motion: false, celebrate: false })));
vi.mock("@/lib/feedback/use-feedback", () => ({ useFeedback: () => fire }));
const team = vi.hoisted(() => ({
  bulkToggleTeamMemberStatusAction: vi.fn(async () => ({ success: true, message: "ok" })),
  toggleTeamMemberStatusAction: vi.fn(async () => ({ success: true, status: "disabled" })),
  resendInviteAction: vi.fn(async () => ({ success: true })),
  revokeInviteAction: vi.fn(async () => ({ success: true })),
  deleteTeamMemberAction: vi.fn(async () => ({ success: true })),
  transferLeadsAction: vi.fn(async () => ({ success: true })),
  updateTeamMemberAction: vi.fn(async () => ({ success: true })),
  generateResetPasswordLinkAction: vi.fn(async () => ({ success: true, resetUrl: "/redefinir?token=1", resetWhatsApp: "sent" })),
  createTeamUserAction: vi.fn(),
  importBrokersAction: vi.fn(),
}));
vi.mock("../actions", () => team);
const branchActions = vi.hoisted(() => ({ setBrokersAvailabilityAction: vi.fn(async () => ({ success: true })) }));
vi.mock("@/features/branches/actions", () => branchActions);
vi.mock("@/features/supervisor-workspace/transfer-actions", () => ({ decideBrokerTransferAction: vi.fn(async () => ({ ok: true })) }));

import { TeamLite } from "./team-lite";
import type { TeamMemberLite } from "./member-sheets-lite";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const base = { phone: null, jobTitle: "broker", branchId: "b1", branchName: "Centro", canEditAuthority: true, canManage: true } as const;
const members: TeamMemberLite[] = [
  { ...base, id: "m1", userId: "u1", name: "Ana Souza", email: "ana@x.com", role: "broker", status: "active", phone: "21999990000" },
  { ...base, id: "m2", userId: null, name: "Bruno Lima", email: "bruno@x.com", role: "broker", status: "pending", branchId: "b2", branchName: "Barra" },
  { ...base, id: "m3", userId: "u3", name: "Carla Dias", email: "carla@x.com", role: "manager", jobTitle: "manager", status: "active", canManage: false },
];
const stats = { total: 3, active: 2, unassignedLeads: 1, salesTotal: 1000, membersTrend: [], leadsTrend: [], salesTrend: [] };

function renderTeam(role: "director" | "manager" | "supervisor" = "director") {
  return render(<TeamLite members={members} branches={[{ id: "b1", name: "Centro" }, { id: "b2", name: "Barra" }]} customRoles={[]} stats={stats} transferRequests={[]} showTransfers currentRole={role} currentBranchId={null} currentUserId="u1" canViewProfile />);
}
const table = () => document.querySelector('[data-lite="table"]') as HTMLElement;

describe("TeamLite", () => {
  it("busca por WhatsApp, filtra por unidade e mostra o próprio usuário", () => {
    renderTeam();
    expect(within(table()).getByText(/Você · ana@x.com/)).toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar colaborador" }), { target: { value: "99999" } });
    expect(table().querySelectorAll("tbody tr")).toHaveLength(1);
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar colaborador" }), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: /Filtrar por unidade/ }));
    fireEvent.click(screen.getByRole("option", { name: "Barra" }));
    expect(table().querySelectorAll("tbody tr")).toHaveLength(1);
  });

  it("lote: pausa pela mesma Server Action e só os corretores ativos", async () => {
    renderTeam();
    fireEvent.click(within(table()).getByRole("checkbox", { name: "Selecionar Ana Souza" }));
    fireEvent.click(within(table()).getByRole("checkbox", { name: "Selecionar Bruno Lima" }));
    const bar = within(screen.getByRole("region", { name: "Ações em lote" }));
    await act(async () => { fireEvent.click(bar.getByRole("button", { name: "Pausar recebimento" })); });
    const availability = (branchActions.setBrokersAvailabilityAction.mock.calls[0] as unknown as [unknown, FormData])[1];
    expect(availability.get("brokerIds")).toBe("u1");
    expect(availability.get("target")).toBe("paused");
  });

  it("menu da linha segue as permissões do membro", () => {
    renderTeam();
    fireEvent.click(within(table()).getByRole("button", { name: "Ações de Bruno Lima" }));
    expect(screen.getByRole("menuitem", { name: "Reenviar convite" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Redefinir senha" })).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.click(within(table()).getByRole("button", { name: "Ações de Carla Dias" }));
    expect(screen.getByRole("menuitem", { name: "Excluir" })).toBeDisabled();
    expect(screen.queryByRole("menuitem", { name: /Desativar acesso/ })).not.toBeInTheDocument();
  });

  it("supervisor: sem seleção em lote nem filtro de unidade (papel real, não o diretor)", () => {
    renderTeam("supervisor");
    expect(within(table()).queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Filtrar por unidade/ })).not.toBeInTheDocument();
  });

  it("excluir pede a confirmação Lite, segurando o botão (Equipe vivo), e chama a mesma ação", async () => {
    renderTeam();
    fireEvent.click(within(table()).getByRole("button", { name: "Ações de Ana Souza" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Excluir" }));
    const dialog = screen.getByRole("alertdialog", { name: "Excluir membro" });
    const confirm = within(dialog).getByRole("button", { name: "Excluir membro" });
    // Um clique só não exclui: é preciso segurar 1 s (aqui, Enter pressionado).
    fireEvent.click(confirm);
    expect(team.deleteTeamMemberAction).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.keyDown(confirm, { key: "Enter" });
      await new Promise((resolve) => setTimeout(resolve, 1100));
    });
    const data = (team.deleteTeamMemberAction.mock.calls[0] as unknown as [unknown, FormData])[1];
    expect(data.get("memberId")).toBe("m1");
    expect(screen.getByRole("status")).toHaveTextContent("Ana Souza removido da equipe");
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("lote confirma na seção da lista, sem toast", async () => {
    renderTeam();
    fireEvent.click(within(table()).getByRole("checkbox", { name: "Selecionar Ana Souza" }));
    const bar = within(screen.getByRole("region", { name: "Ações em lote" }));
    await act(async () => { fireEvent.click(bar.getByRole("button", { name: "Desativar" })); });
    expect(screen.getByRole("status")).toHaveTextContent("Acessos desativados");
    expect(fire).toHaveBeenCalledWith("confirm");
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("desativar acesso que falha volta o status e mostra a causa com Tentar de novo", async () => {
    team.toggleTeamMemberStatusAction.mockResolvedValueOnce({ success: false, error: "Você não pode desativar a si mesmo." } as never);
    renderTeam();
    fireEvent.click(within(table()).getByRole("button", { name: "Ações de Ana Souza" }));
    await act(async () => { fireEvent.click(screen.getByRole("menuitem", { name: "Desativar acesso" })); });
    expect(screen.getByRole("alert")).toHaveTextContent("Você não pode desativar a si mesmo. Ana Souza continua com acesso.");
    expect(within(table()).getAllByText("Ativo").length).toBe(2);
    expect(fire).toHaveBeenCalledWith("error");
    expect(screen.getByRole("button", { name: "Tentar de novo" })).toBeInTheDocument();
    expect(toast.error).not.toHaveBeenCalled();
  });
});

describe("clique na linha abre a gaveta do membro", () => {
  const rowOf = (name: string) => within(table()).getByText(name).closest("tr") as HTMLElement;

  it("quem pode editar abre a edição", () => {
    renderTeam();
    fireEvent.click(rowOf("Ana Souza"));
    const panel = screen.getByRole("dialog", { name: "Editar membro" });
    expect(within(panel).getByRole("textbox", { name: "Nome" })).toHaveValue("Ana Souza");
  });

  it("quem não pode editar vê só leitura, sem campos editáveis", () => {
    const readOnly: TeamMemberLite[] = [{ ...base, id: "m9", userId: "u9", name: "Dora Prado", email: "dora@x.com", role: "manager", jobTitle: "manager", status: "active", phone: "21988887777", canEditAuthority: false, canManage: false, lastAccessAt: "2026-11-25T14:00:00.000Z" }];
    render(<TeamLite members={readOnly} branches={[{ id: "b1", name: "Centro" }]} customRoles={[]} stats={stats} transferRequests={[]} showTransfers={false} currentRole="manager" currentBranchId="b1" currentUserId="u1" canViewProfile={false} renderedAt="2026-11-25T17:00:00.000Z" />);
    fireEvent.click(rowOf("Dora Prado"));
    const panel = screen.getByRole("dialog", { name: "Dora Prado" });
    expect(within(panel).getByText("Só leitura. Você não pode editar este acesso.")).toBeInTheDocument();
    for (const label of ["Nome", "Papel", "Unidade", "WhatsApp", "Status", "Último acesso"]) expect(within(panel).getByText(label)).toBeInTheDocument();
    expect(within(panel).getByText("Gestor")).toBeInTheDocument();
    expect(within(panel).getByText("Centro")).toBeInTheDocument();
    expect(within(panel).getByText("Ativo")).toBeInTheDocument();
    expect(within(panel).getByText("25/11/2026 às 11:00")).toBeInTheDocument();
    expect(within(panel).queryByRole("textbox")).not.toBeInTheDocument();
    expect(within(panel).queryByRole("combobox")).not.toBeInTheDocument();
    expect(within(panel).queryByRole("checkbox")).not.toBeInTheDocument();
    expect(within(panel).queryByRole("button", { name: /Salvar/ })).not.toBeInTheDocument();
    expect(team.updateTeamMemberAction).not.toHaveBeenCalled();
  });

  it("o menu ⋯ da linha não abre a gaveta", () => {
    renderTeam();
    fireEvent.click(within(table()).getByRole("button", { name: "Ações de Ana Souza" }));
    expect(screen.queryByRole("dialog", { name: "Editar membro" })).not.toBeInTheDocument();
  });
});

describe("rowSheetKind", () => {
  it("segue a permissão de editar", async () => {
    const { rowSheetKind } = await import("./team-lite");
    expect(rowSheetKind({ canEditAuthority: true })).toBe("edit");
    expect(rowSheetKind({ canEditAuthority: false })).toBe("view");
  });
});

describe("equipe Lite para o gestor no modo normal", () => {
  it("sem Cargos e permissões e convite só de corretores, como a tela de hoje", async () => {
    const { TeamHeaderActionsLite } = await import("./team-lite");
    render(<TeamHeaderActionsLite isDirector={false} branches={[{ id: "b1", name: "Centro" }]} customRoles={[]} />);
    expect(screen.queryByRole("link", { name: "Cargos e permissões" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Novo funcionário" }));
    expect(screen.getByText("Você pode criar apenas corretores.")).toBeInTheDocument();
  });

  it("a lista segue o papel real do gestor", () => {
    renderTeam("manager");
    expect(screen.getAllByText("Ana Souza").length).toBeGreaterThan(0);
    expect(document.body).not.toHaveTextContent(/painel do diretor/i);
  });
});
