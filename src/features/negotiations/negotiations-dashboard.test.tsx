/** @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createNegotiationsFixture } from "./fixtures";
import { getNegotiationTimelineAction } from "./actions";
import { NegotiationsDashboard } from "./negotiations-dashboard";
import { ClosingReportPage } from "./closing-report-page";
import type { ClosingReportData } from "./closing-report-queries";
import type { ClosingReportRow } from "./closing-report-model";

const navigation = vi.hoisted(() => ({ search: "" }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), useSearchParams: () => new URLSearchParams(navigation.search), usePathname: () => "/negociacoes" }));
vi.mock("next/link", async () => {
  const React = await import("react");
  return { default: ({ href, children, scroll: _scroll, ...props }: { href: string; scroll?: boolean; children: React.ReactNode }) => React.createElement("a", { href, ...props }, children) };
});
vi.mock("@/components/dashboard-header", () => ({ DashboardHeader: ({ title }: { title: string }) => <h1>{title}</h1> }));
vi.mock("./actions", () => ({ getNegotiationTimelineAction: vi.fn(async () => ({ success: true, events: [] })) }));

afterEach(() => {
  cleanup();
  navigation.search = "";
});

function rows(container: HTMLElement) {
  return container.querySelectorAll('table[aria-label="Lista de negociações"] tbody tr');
}

describe("Negociações · Em andamento", () => {
  it("mostra a moldura Lite, as três abas e uma tabela só, paginada", async () => {
    const data = createNegotiationsFixture("director");
    const { container } = render(<NegotiationsDashboard data={data} activeTab="negotiations" generatedAt={new Date(data.generatedAt)} />);

    expect(screen.getByRole("heading", { name: "Negociações" })).toBeTruthy();
    expect(container.querySelector('.arc-venancor[data-skin="diretor"]')).toBeTruthy();
    const tabs = screen.getByRole("navigation", { name: "Visões de negociações" });
    expect([...tabs.querySelectorAll("a")].map((link) => link.textContent)).toEqual(["Fechamento e convertidos", "Em andamento", "Estatísticas"]);
    expect(screen.queryByRole("button", { name: "Cartões" })).toBeNull();
    expect(rows(container)).toHaveLength(20);
    fireEvent.click(screen.getByRole("button", { name: "Próxima página" }));
    await waitFor(() => expect(rows(container)).toHaveLength(10));
  });

  it("os níveis viram filtros com a contagem, Fechando primeiro", () => {
    const data = createNegotiationsFixture("director");
    const { container } = render(<NegotiationsDashboard data={data} activeTab="negotiations" generatedAt={new Date(data.generatedAt)} />);
    const closing = screen.getByRole("button", { name: `Fechando ${data.counts.closing}` });
    expect(rows(container)[0]!.textContent).toContain("Fechando");
    fireEvent.click(closing);
    expect(closing.getAttribute("aria-pressed")).toBe("true");
    expect([...rows(container)].every((row) => row.textContent?.includes("Fechando"))).toBe(true);
    expect(screen.getByRole("button", { name: `Cliente esperando ${data.counts.customers_waiting}` })).toBeTruthy();
  });

  it("busca pelo nome", () => {
    const data = createNegotiationsFixture("director");
    const target = data.leads[3]!;
    const { container } = render(<NegotiationsDashboard data={data} activeTab="negotiations" generatedAt={new Date(data.generatedAt)} />);
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar nas negociações" }), { target: { value: target.name } });
    expect(rows(container)[0]!.textContent).toContain(target.name);
  });

  it("clique na linha abre o painel com a linha do tempo e a conversa certa", async () => {
    const data = createNegotiationsFixture("director");
    const { container } = render(<NegotiationsDashboard data={data} activeTab="negotiations" generatedAt={new Date(data.generatedAt)} />);
    fireEvent.click(rows(container)[0]!);
    expect(await screen.findByRole("heading", { name: "Linha do tempo" })).toBeTruthy();
    const first = data.leads.find((lead) => lead.level === "closing") ?? data.leads[0]!;
    expect(screen.getByRole("link", { name: "Abrir conversa" }).getAttribute("href")).toBe(`/conversas?leadId=${first.id}`);
  });

  it("no app Light do supervisor e do gestor, Abrir conversa vai para a conversa da equipe", async () => {
    const data = createNegotiationsFixture("director");
    const { container } = render(<NegotiationsDashboard data={data} activeTab="negotiations" generatedAt={new Date(data.generatedAt)} conversationMode="team" />);
    fireEvent.click(rows(container)[0]!);
    expect((await screen.findByRole("link", { name: "Abrir conversa" })).getAttribute("href")).toMatch(/^\/mensagens\//);
  });

  it("mostra erro recuperável quando a linha do tempo falha", async () => {
    const data = createNegotiationsFixture("director");
    vi.mocked(getNegotiationTimelineAction).mockResolvedValueOnce({ success: false, error: "Falha temporária.", events: [] });
    const { container } = render(<NegotiationsDashboard data={data} activeTab="negotiations" generatedAt={new Date(data.generatedAt)} />);
    fireEvent.click(rows(container)[0]!);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Tentar novamente" })).toBeTruthy();
  });

  it("mantém a unidade escolhida nas abas", () => {
    const data = createNegotiationsFixture("director");
    data.scope.branchId = "branch-norte";
    data.scope.branchName = "Unidade Norte";
    render(<NegotiationsDashboard data={data} activeTab="negotiations" generatedAt={new Date(data.generatedAt)} />);
    expect(screen.getByRole("link", { name: "Estatísticas" }).getAttribute("href")).toBe("/negociacoes?aba=estatisticas&unidade=branch-norte");
    expect(screen.getByRole("link", { name: "Fechamento e convertidos" }).getAttribute("href")).toBe("/negociacoes?unidade=branch-norte");
  });

  it("explica quando o contexto não tem escopo disponível", () => {
    const data = createNegotiationsFixture("supervisor");
    data.scope.scopeMessage = "Nenhum corretor está associado à sua equipe.";
    render(<NegotiationsDashboard data={data} activeTab="negotiations" generatedAt={new Date(data.generatedAt)} />);
    expect(screen.getByRole("status").textContent).toContain("Escopo indisponível");
  });

  it("sem a observação ligada, não mostra Sem retorno do corretor; ligada, o filtro abre o painel", () => {
    const data = createNegotiationsFixture("director");
    const { unmount } = render(<NegotiationsDashboard data={data} activeTab="negotiations" generatedAt={new Date(data.generatedAt)} />);
    expect(screen.queryByRole("button", { name: /Sem retorno do corretor/ })).toBeNull();
    unmount();

    const base = { status: "in_contact", brokerId: "b1", brokerName: "Luiz Marques", branchName: null, clockStartedAt: data.generatedAt, nextStage: null, nextStageAt: null, unansweredCount: 4, urgent: true, customerQuote: "Esqueceram de me dar os valores" } as const;
    data.customerWaitingGuard = { mode: "observe", rows: [{ ...base, leadId: "vera", leadName: "Vera", waitingBusinessMinutes: 130, stage: "reassign" as const }] };
    render(<NegotiationsDashboard data={data} activeTab="negotiations" generatedAt={new Date(data.generatedAt)} />);
    fireEvent.click(screen.getByRole("button", { name: "Sem retorno do corretor 1" }));
    expect(screen.getByRole("region", { name: "Sem retorno do corretor" }).textContent).toContain("Vera");
  });
});

describe("Negociações · Estatísticas", () => {
  it("recebe a faixa dos últimos dias; sem foto, ela não aparece", () => {
    const data = createNegotiationsFixture("director");
    render(<NegotiationsDashboard data={data} activeTab="statistics" generatedAt={new Date(data.generatedAt)} closingHistory={[]} />);
    expect(screen.queryByRole("region", { name: "Fechamento nos últimos dias" })).toBeNull();
    expect(screen.queryByRole("table", { name: "Lista de negociações" })).toBeNull();
  });
});

function closingRow(partial: Partial<ClosingReportRow>): ClosingReportRow {
  return { id: "l1", name: "Fernanda Alves", phone: "(21) 99812-4410", type: "PF", situation: "closing", stage: "documentation_pending", brokerId: "b1", brokerName: "Ana Lima", branchName: null, planName: "Amil S380", lives: 3, monthlyValue: 1290, since: new Date("2026-11-25T12:00:00-03:00"), proposalNumber: null, registrationPending: false, summary: "Falta a carteirinha.", proof: { quote: "Segue o RG", sender: "customer", at: new Date("2026-11-25T12:00:00-03:00"), kind: "documents" }, ...partial };
}

function closingReport(): ClosingReportData {
  return {
    generatedAt: "2026-12-02T17:30:00.000Z",
    scope: { role: "director", branchId: null, branchName: null, branches: [], supervisorId: null, scopeMessage: null },
    rows: [
      closingRow({}),
      closingRow({ id: "l2", name: "Carlos Menezes", situation: "converted", stage: "converted", brokerId: "b2", brokerName: "Carla Souza", monthlyValue: 1580, lives: 2, registrationPending: true, proof: null }),
    ],
    summary: { closingCount: 1, closingValue: 1290, convertedCount: 1, convertedValue: 1580, convertedLives: 2, leftClosing: 4, closedFromClosing: 3 },
    brokers: [{ id: "b1", name: "Ana Lima" }, { id: "b2", name: "Carla Souza" }],
  };
}

describe("Negociações · Fechamento e convertidos", () => {
  const period = { period: "mes" as const, fromDay: "2026-12-01", toDay: "2026-12-02", label: "dezembro de 2026" };

  it("mostra os números, a tabela, o trecho que comprova e o botão do PDF", () => {
    render(<ClosingReportPage data={closingReport()} period={period} conversationMode="inbox" />);
    expect(screen.getByText("Convertidos em dezembro")).toBeTruthy();
    expect(screen.getByText("75%")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Todos 2" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("Venda a registrar")).toBeTruthy();
    expect(screen.getByText("“Segue o RG”")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Baixar PDF/ })).toBeTruthy();
  });

  it("os filtros da tela valem para a lista e para o painel", () => {
    render(<ClosingReportPage data={closingReport()} period={period} conversationMode="inbox" />);
    fireEvent.click(screen.getByRole("button", { name: "Convertidos 1" }));
    expect(screen.queryByText("Fernanda Alves")).toBeNull();
    expect(screen.getByRole("heading", { name: "Carlos Menezes" })).toBeTruthy();
    expect(screen.getByText(/Entrou em Convertido em .*, antes do histórico de etapas do CRM/)).toBeTruthy();
  });
});
