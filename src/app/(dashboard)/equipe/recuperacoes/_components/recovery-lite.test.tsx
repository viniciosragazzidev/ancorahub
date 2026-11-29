// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({
  approveResetAction: vi.fn(async () => ({ success: true, message: "Solicitação aprovada!" })),
  rejectResetAction: vi.fn(async () => ({ success: true, message: "Solicitação rejeitada com justificativa." })),
}));
vi.mock("../actions", () => actions);
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/components/ui/sonner", () => ({ toast }));
const fire = vi.hoisted(() => vi.fn(() => ({ motion: false, celebrate: false })));
vi.mock("@/lib/feedback/use-feedback", () => ({ useFeedback: () => fire }));

import { RecoveryLite, type RecoveryLiteRequest } from "./recovery-lite";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const base = { userId: "u", directorNotes: null, reviewedAt: null };
const requests: RecoveryLiteRequest[] = [
  // 22:30 em Brasília do dia 24 (já dia 25 em UTC).
  { ...base, id: "r1", userName: "Ana Souza", userEmail: "ana@x.com", status: "requested", createdAt: "2026-10-25T01:30:00.000Z" },
  { ...base, id: "r2", userName: "Bruno Lima", userEmail: "bruno@x.com", status: "rejected", createdAt: "2026-10-20T12:00:00.000Z", reviewedAt: "2026-10-20T13:00:00.000Z", directorNotes: "Procurar o RH" },
  { ...base, id: "r3", userName: "Carla Dias", userEmail: "carla@x.com", status: "approved", createdAt: "2026-10-19T12:00:00.000Z", reviewedAt: "2026-10-19T12:30:00.000Z" },
];

const table = () => screen.getByRole("table", { name: "Solicitações de recuperação de senha" });
const bodyRows = () => within(table()).getAllByRole("row").slice(1);

describe("RecoveryLite", () => {
  it("lista com data de Brasília, busca por e-mail e filtro por status", () => {
    render(<RecoveryLite requests={requests} />);
    expect(within(table()).getByText("24/10/2026, 22:30")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar solicitações" }), { target: { value: "bruno@" } });
    expect(bodyRows()).toHaveLength(1);
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar solicitações" }), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: /^Pendentes/ }));
    expect(bodyRows()).toHaveLength(1);
  });

  it("aprova na linha pela mesma Server Action, sem confirmação", async () => {
    render(<RecoveryLite requests={requests} />);
    await act(async () => { fireEvent.click(within(table()).getByRole("button", { name: /Aprovar/ })); });
    const data = (actions.approveResetAction.mock.calls[0] as unknown as [unknown, FormData])[1];
    expect(data.get("requestId")).toBe("r1");
    expect(screen.getByText("Solicitação aprovada!")).toBeInTheDocument();
    expect(fire).toHaveBeenCalledWith("confirm");
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("aprovar que falha mostra a causa na lista e Tentar de novo", async () => {
    actions.approveResetAction.mockResolvedValueOnce({ error: "Este pedido já foi analisado." } as never);
    render(<RecoveryLite requests={requests} />);
    await act(async () => { fireEvent.click(within(table()).getByRole("button", { name: /Aprovar/ })); });
    expect(screen.getByRole("alert")).toHaveTextContent("Este pedido já foi analisado. O pedido continua pendente.");
    expect(fire).toHaveBeenCalledWith("error");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" })); });
    expect(actions.approveResetAction).toHaveBeenCalledTimes(2);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("recusa com justificativa na confirmação e a gaveta mostra a justificativa salva", async () => {
    render(<RecoveryLite requests={requests} />);
    fireEvent.click(within(table()).getByRole("button", { name: "Recusar a solicitação de Ana Souza" }));
    const dialog = await screen.findByRole("dialog", { name: "Recusar solicitação" });
    fireEvent.change(within(dialog).getByLabelText("Justificativa (opcional)"), { target: { value: "Ir ao RH" } });
    await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: "Recusar solicitação" })); });
    const data = (actions.rejectResetAction.mock.calls[0] as unknown as [unknown, FormData])[1];
    expect(data.get("requestId")).toBe("r1");
    expect(data.get("reason")).toBe("Ir ao RH");
    fireEvent.click(within(table()).getByText("Bruno Lima"));
    const sheet = await screen.findByRole("dialog", { name: "Bruno Lima" });
    expect(within(sheet).getByText("Procurar o RH")).toBeInTheDocument();
  });
});
