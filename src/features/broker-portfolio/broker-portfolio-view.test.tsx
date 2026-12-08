// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

vi.mock("./actions", () => ({
  getPortfolioTimelineAction: vi.fn(async () => ({ success: true, events: [] })),
  markPortfolioCheckedAction: vi.fn(async () => ({ success: true, checkedAt: "2026-12-07T19:10:00.000Z", byName: "você" })),
}));
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));

import { BrokerPortfolioView } from "./broker-portfolio-view";
import type { BrokerPortfolioData, PortfolioLead } from "./queries";

const ai = { conversationStage: "NEGOTIATION", customerIntent: "UNKNOWN", pendingFrom: null, summary: "Pediu desconto para 4 vidas.", nextBestAction: null, risk: null, directorBrief: null, directorAttention: null, directorAction: null, objections: [], buyingSignals: [], lastAnalyzedAt: null };

function lead(partial: Partial<PortfolioLead>): PortfolioLead {
  return {
    id: "00000000-0000-4000-8000-000000000001", name: "João Pedro Lima", status: "negotiation", group: "negotiation", level: "in_conversation", daysAtStage: 6,
    stageEnteredAt: "2026-12-01T12:00:00.000Z", assignedAt: "2026-11-22T12:00:00.000Z", lastCustomerMessageAt: "2026-12-06T20:40:00.000Z", lastBrokerMessageAt: "2026-12-06T21:02:00.000Z",
    lastExchangeAt: "2026-12-06T21:02:00.000Z", messageCount: 41, exchangeStale: false, ai, review: null, checked: null, ...partial,
  };
}

function data(leads: PortfolioLead[]): BrokerPortfolioData {
  return { generatedAt: "2026-12-07T15:00:00.000Z", period: "30", leads, whatsapp: { state: "silent", lastAt: "2026-12-06T17:00:00.000Z" }, reviewsReady: true, counts: { all: 0, closing: 0, negotiation: 0, converted: 0, nocontact: 0, few: 0, review: 0, cooling: 1, closingStale: 0 } };
}

const broker = { id: "b1", name: "Rafael Souza", code: "COR-012345", branchName: "Centro", supervisorName: "Juliana Prado" };

describe("BrokerPortfolioView", () => {
  it("mostra grupos, leitura da IA, análise e o WhatsApp parado", () => {
    const flagged = lead({ id: "00000000-0000-4000-8000-000000000002", name: "Marina Lopes", status: "documentation_pending", group: "closing", review: { reason: "sale_outside_crm", why: "A IA leu sinal de venda e não há venda registrada.", evidence: "Comprovante enviado. Nenhuma venda registrada no CRM.", signalAt: "2026-12-05T13:12:00.000Z" } });
    render(<BrokerPortfolioView broker={broker} data={data([flagged, lead({}), lead({ id: "00000000-0000-4000-8000-000000000003", name: "Bianca Freitas", group: "few", messageCount: 4 })])} profileHref="/equipe/b1?aba=perfil" conversationsHref="/relacionamento" conversationMode="inbox" canCheck />);
    expect(screen.getByRole("heading", { name: "Rafael Souza" })).toBeTruthy();
    expect(screen.getByText(/WhatsApp sem registrar desde ontem 14h/)).toBeTruthy();
    expect(screen.getAllByText("Possível venda fora do CRM").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Pediu desconto para 4 vidas.").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Poucas mensagens para a IA ler (4). A leitura sai a partir de 6.").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: /Marcar como conferido/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Convertidos 0" }));
    expect(screen.getByText("Nenhum lead neste filtro")).toBeTruthy();
  });

  it("carteira vazia e análise vazia", () => {
    render(<BrokerPortfolioView broker={broker} data={data([])} profileHref="/p" conversationsHref="/r" conversationMode="team" canCheck />);
    expect(screen.getByText("Nenhum lead na carteira")).toBeTruthy();
    expect(screen.getByText(/Nada para conferir/)).toBeTruthy();
  });
});
