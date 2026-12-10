// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/features/supervisor-workspace/broker-profile/supervisor-broker-profile", () => ({ SupervisorNoteHistory: () => <p>Histórico</p> }));

import { MEMBER_PROFILE_FIXTURE } from "./member-profile-fixtures";
import { MemberProfileLite, inPeriod } from "./member-profile-lite";

afterEach(cleanup);

const NOW = "2026-10-25T01:30:00.000Z";

function renderProfile(overrides: Partial<Parameters<typeof MemberProfileLite>[0]> = {}) {
  return render(<MemberProfileLite profile={MEMBER_PROFILE_FIXTURE} leadsLimit={200} notes={[]} showFeedbacks={false} ranking={null} scopeNote={false} now={NOW} {...overrides} />);
}

describe("MemberProfileLite", () => {
  it("identidade, números e o link de volta à Equipe", () => {
    renderProfile();
    expect(screen.getByRole("heading", { name: "Maximiliano Cavalcanti Rocha" })).toBeInTheDocument();
    expect(screen.getByText("Disponível")).toBeInTheDocument();
    expect(screen.getByText("COR-0142")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Equipe$/ })).toHaveAttribute("href", "/equipe");
    expect(screen.getByText("96% com 1º contato")).toBeInTheDocument();
  });

  it("leads por período e temperatura, com link real para o lead", () => {
    renderProfile();
    fireEvent.click(screen.getByRole("button", { name: /^Leads/ }));
    const table = () => document.querySelectorAll('[data-lite="table"]')[0] as HTMLElement;
    const sevenDays = table().querySelectorAll("tbody tr").length;
    fireEvent.click(screen.getByRole("button", { name: /^Todos/ }));
    expect(table().querySelectorAll("tbody tr").length).toBeGreaterThanOrEqual(sevenDays);
    fireEvent.click(screen.getByRole("button", { name: /^Quentes/ }));
    for (const row of table().querySelectorAll("tbody tr")) expect(within(row as HTMLElement).getByText("Quente")).toBeInTheDocument();
    expect(within(table()).getAllByRole("link")[0]).toHaveAttribute("href", expect.stringMatching(/^\/leads\//));
  });

  it("período de hoje usa o dia de Brasília (22:30 BRT ainda é dia 24)", () => {
    const now = new Date(NOW);
    expect(inPeriod({ assignedAt: new Date("2026-10-24T13:00:00.000Z"), createdAt: new Date("2026-10-24T13:00:00.000Z") }, "today", now)).toBe(true);
    expect(inPeriod({ assignedAt: new Date("2026-10-24T02:00:00.000Z"), createdAt: new Date("2026-10-24T02:00:00.000Z") }, "today", now)).toBe(false);
  });

  it("feedbacks só quando o servidor libera; aviso de escopo do gestor", () => {
    renderProfile({ showFeedbacks: false, scopeNote: true });
    expect(screen.queryByRole("heading", { name: "Feedbacks" })).not.toBeInTheDocument();
    expect(screen.getByText("Você está vendo apenas dados e leads da sua unidade.")).toBeInTheDocument();
  });
});

describe("MemberProfileLite: WhatsApp do corretor (10/11)", () => {
  it("mostra conectado com a data, ou não conectado", () => {
    renderProfile({ whatsapp: { connected: true, connectedAt: "2026-11-06T12:00:00.000Z" } });
    expect(screen.getByText("WhatsApp")).toBeInTheDocument();
    expect(screen.getByText("Conectado")).toHaveAttribute("data-tone", "success");
    expect(screen.getByText(/^desde .*2026/)).toBeInTheDocument();
    cleanup();
    renderProfile({ whatsapp: { connected: false, connectedAt: null } });
    expect(screen.getByText("Não conectado")).toHaveAttribute("data-tone", "warning");
  });

  it("sem o dado (não é corretor), não mostra a linha", () => {
    renderProfile();
    expect(screen.queryByText("Não conectado")).not.toBeInTheDocument();
    expect(screen.queryByText("Conectado")).not.toBeInTheDocument();
  });
});

describe("MemberProfileLite: histórico de supervisores (10/12/2026)", () => {
  it("lista as equipes por onde o corretor passou, a atual primeiro", () => {
    renderProfile({
      supervisor: { name: "Alessandra", href: null },
      supervisorHistory: [
        { supervisorId: "s2", name: "Alessandra", startedAt: "2026-12-12T15:00:00.000Z", endedAt: null, backfilled: false },
        { supervisorId: "s1", name: "Renan", startedAt: "2026-12-10T15:00:00.000Z", endedAt: "2026-12-12T15:00:00.000Z", backfilled: true },
      ],
    });
    const card = screen.getByRole("region", { name: "Supervisores" });
    const items = within(card).getAllByRole("listitem");
    expect(items[0].textContent).toContain("Alessandra");
    expect(items[0].textContent).toContain("Atual");
    expect(items[0].textContent).toContain("Desde 12/12/2026");
    expect(items[1].textContent).toContain("Renan");
    expect(items[1].textContent).toContain("Até 12/12/2026");
  });

  it("sem o registro no banco, mostra o supervisor atual e avisa", () => {
    renderProfile({ supervisor: { name: "Alessandra", href: null }, supervisorHistory: null });
    const card = screen.getByRole("region", { name: "Supervisores" });
    expect(card.textContent).toContain("Alessandra");
    expect(card.textContent).toContain("depois da próxima atualização");
  });
});
