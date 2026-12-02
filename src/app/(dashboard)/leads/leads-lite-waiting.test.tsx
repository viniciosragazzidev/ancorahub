// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_RESPONSE_GUARD_SETTINGS } from "@/features/customer-waiting/response-guard-settings";
import type { LeadWorkspaceItem } from "@/features/leads/components/lead-workspace-types";

import { LeadsLiteWaiting } from "./leads-lite-waiting";

afterEach(cleanup);

const lead = (id: string, nome: string, minutes: number, extra: Partial<LeadWorkspaceItem> = {}): LeadWorkspaceItem => ({
  id, nome, status: "quote_sent", telefone: "21 90000-0000", qualificationStatus: "hot", origem: "manual", sourceCampaign: null, tipo: "PF",
  createdAt: "2026-11-20T12:00:00.000Z", assignedAt: null, stageEnteredAt: null, serviceStartedAt: null, firstContactAt: null,
  corretorId: "c1", corretorNome: "Ana Souza", branchId: "b1", branchName: "Centro",
  waiting: { waitingMinutes: minutes, unansweredCount: 8, customerQuote: "Alguém vai me responder?", clockStartedAt: "2026-11-25T12:00:00.000Z", urgent: true },
  ...extra,
});

describe("visão Esperando resposta", () => {
  it("mostra tempo, mensagens, fala do cliente, degrau e o Redistribui em", () => {
    render(<LeadsLiteWaiting leads={[lead("a", "Jane Lidia", 160)]} settings={DEFAULT_RESPONSE_GUARD_SETTINGS} onOpen={vi.fn()} />);
    const table = screen.getByRole("table", { name: "Clientes esperando resposta" });
    expect(within(table).getByText("2 h 40 min")).toBeTruthy();
    expect(within(table).getByText("8 mensagens")).toBeTruthy();
    expect(within(table).getByText("Alguém vai me responder?")).toBeTruthy();
    expect(within(table).getByText("Mais de 2 h")).toBeTruthy();
    expect(within(table).getByText("Confere com o cliente em 1 h 20 min")).toBeTruthy();
  });

  it("tocar na linha abre a gaveta do lead", () => {
    const onOpen = vi.fn();
    render(<LeadsLiteWaiting leads={[lead("a", "Jane Lidia", 20)]} settings={DEFAULT_RESPONSE_GUARD_SETTINGS} onOpen={onOpen} />);
    fireEvent.click(within(screen.getByRole("table")).getByText("Ana Souza"));
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: "a" }));
  });

  it("corretor não tem o ⋯; gestor tem as ações do Esfriando", () => {
    const onAction = vi.fn();
    const { unmount } = render(<LeadsLiteWaiting leads={[lead("a", "Jane Lidia", 20)]} settings={DEFAULT_RESPONSE_GUARD_SETTINGS} onOpen={vi.fn()} actor={{ role: "broker", userId: "c1" }} onAction={onAction} />);
    expect(screen.queryAllByRole("button", { name: "Ações de Jane Lidia" })).toHaveLength(0);
    unmount();
    render(<LeadsLiteWaiting leads={[lead("a", "Jane Lidia", 20)]} settings={DEFAULT_RESPONSE_GUARD_SETTINGS} onOpen={vi.fn()} actor={{ role: "manager", userId: "g1" }} onAction={onAction} />);
    fireEvent.click(within(screen.getByRole("table")).getByRole("button", { name: "Ações de Jane Lidia" }));
    const menu = screen.getByRole("menu");
    expect(within(menu).getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Assumir", "Cobrar corretor", "Redistribuir"]);
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Cobrar corretor" }));
    expect(onAction).toHaveBeenCalledWith(expect.objectContaining({ id: "a" }), "nudge", 20 * 60_000);
  });

  it("vazio diz que ninguém está esperando", () => {
    render(<LeadsLiteWaiting leads={[]} settings={DEFAULT_RESPONSE_GUARD_SETTINGS} onOpen={vi.fn()} />);
    expect(screen.getByText("Nenhum cliente esperando resposta agora.")).toBeTruthy();
  });
});
