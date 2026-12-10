// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const view = {
  canEdit: true,
  settings: { reminder: true, brokerTask: true },
  contactRuleEnabled: false,
  closingRuleEnabled: true,
  missingContact: 2,
  examples: [{ leadId: "l1", name: "Maria Souza", brokerName: "Rafael", assignedAt: "2026-12-08T13:00:00.000Z" }],
  overdueTasks: 1,
};
const get = vi.fn();
const save = vi.fn();
vi.mock("@/features/post-sale-audit/actions", () => ({
  getPostSaleFollowThroughAction: () => get(),
  savePostSaleFollowThroughAction: (input: unknown) => save(input),
  previewPostSaleAutoRuleAction: vi.fn(),
  savePostSaleAutoDailyLimitAction: vi.fn(),
  savePostSaleAutoRuleAction: vi.fn(),
}));

import { PostSaleFollowThrough } from "./post-sale-follow-through";

describe("Ninguém sem retorno", () => {
  beforeEach(() => { get.mockReset(); save.mockReset(); });
  afterEach(cleanup);

  it("mostra as chaves, os leads sem confirmação e as tarefas vencidas", async () => {
    get.mockResolvedValue({ ok: true, data: view });
    render(<PostSaleFollowThrough />);
    expect(await screen.findByRole("switch", { name: "Lembrete em 48 h" })).toBeTruthy();
    expect(screen.getByText(/leads aceitos há mais de 36 h estão/)).toBeTruthy();
    expect(screen.getByText(/A confirmação de contato \(R1\) está desligada/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Maria Souza/ }).getAttribute("href")).toBe("/leads/l1");
    expect(screen.getByText(/tarefa de confirmação vencida/)).toBeTruthy();
  });

  it("desligar salva e, se falhar, volta como estava", async () => {
    get.mockResolvedValue({ ok: true, data: view });
    save.mockResolvedValue({ ok: false, error: "Sem conexão." });
    render(<PostSaleFollowThrough />);
    const toggle = await screen.findByRole("switch", { name: "Tarefa para o corretor" });
    fireEvent.click(toggle);
    await waitFor(() => expect(save).toHaveBeenCalledWith({ reminder: true, brokerTask: false }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("switch", { name: "Tarefa para o corretor" }).getAttribute("aria-checked")).toBe("true");
  });

  it("erro ao ler mostra a causa e Tentar de novo", async () => {
    get.mockResolvedValue({ ok: false, error: "Falhou." });
    render(<PostSaleFollowThrough />);
    expect(await screen.findByText("Falhou.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Tentar de novo" })).toBeTruthy();
  });
});
