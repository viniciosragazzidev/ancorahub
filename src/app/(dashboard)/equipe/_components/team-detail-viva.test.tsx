// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn(), replace: vi.fn() }), usePathname: () => "/equipe/equipes/sup-1" }));

import type { TeamDetail } from "@/features/team/teams-overview";
import { TeamDetailViva } from "./team-detail-viva";

const detail: TeamDetail = {
  supervisor: { id: "sup-1", name: "Rafael Nunes", email: "rafael@exemplo.com", image: null, branchName: "Matriz", availability: "available" },
  team: { name: "Equipe Tiger", image: null, description: "" },
  brokers: [
    { id: "b1", name: "Alice Prado", email: "alice@exemplo.com", availability: "available", companyOpen: 29, listOpen: 0 },
    { id: "b2", name: "Lia Farias", email: "lia@exemplo.com", availability: "paused", companyOpen: 8, listOpen: 2 },
  ],
  companyLeads: [{ id: "l1", name: "Carla Souza", phone: "5521990000001", status: "new", brokerName: "Alice Prado", date: "2026-11-30T13:00:00.000Z", replied: false }],
  listLeads: [{ id: "l2", name: "Diego Ramos", phone: "5521990000002", status: "new", brokerName: null, date: "2026-11-29T13:00:00.000Z", replied: false }],
  totals: { company: 104, list: 1, listPending: 1, listReplied: 0 },
};

afterEach(() => { cleanup(); push.mockClear(); });

describe("página da equipe no estilo vivo (30/11/2026)", () => {
  it("mostra a capa com Supervisão (sem gênero fixo), os números de antes e o segmentado", () => {
    render(<TeamDetailViva detail={detail} tab="corretores" canViewProfile />);
    expect(screen.getByRole("heading", { name: "Equipe Tiger" })).toBeTruthy();
    expect(screen.getAllByText("Supervisão").length).toBeGreaterThan(0);
    expect(screen.queryByText("Supervisora")).toBeNull();
    const strip = screen.getByRole("region", { name: "Resumo da equipe" });
    for (const label of ["Corretores", "Leads da empresa", "Lista para distribuir", "Lista que respondeu"]) expect(within(strip).getByText(label)).toBeTruthy();
    expect(within(strip).getByText("104")).toBeTruthy();
    expect(screen.getByText("1 de 2")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Equipes/ }).getAttribute("href")).toBe("/equipe?visao=equipes");
  });

  it("a linha do corretor abre a gaveta com os leads em aberto e o perfil", () => {
    render(<TeamDetailViva detail={detail} tab="corretores" canViewProfile />);
    const table = screen.getByRole("table", { name: "Corretores da equipe" });
    fireEvent.click(within(table).getByText("Lia Farias"));
    const sheet = screen.getByRole("dialog");
    expect(within(sheet).getByText("Leads em aberto")).toBeTruthy();
    expect(within(sheet).getByText("Pausado")).toBeTruthy();
    expect(within(sheet).getByRole("link", { name: "Abrir perfil" }).getAttribute("href")).toBe("/equipe/b2");
  });

  it("lista importada: lead sem resposta não abre a ficha", () => {
    render(<TeamDetailViva detail={detail} tab="lista" canViewProfile />);
    const table = screen.getByRole("table", { name: "Leads da lista importada" });
    fireEvent.click(within(table).getByText("Diego Ramos"));
    expect(push).not.toHaveBeenCalled();
  });
});
