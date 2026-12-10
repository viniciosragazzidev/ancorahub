// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

afterEach(cleanup);

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
const getConversation = vi.fn(async (_id: string) => ({ success: true, messages: [] as unknown[] }) as unknown);
vi.mock("./actions", () => ({ getPortfolioTimelineAction: vi.fn(), markPortfolioCheckedAction: vi.fn(), getBrokerPostSaleConversationAction: (id: string) => getConversation(id) }));

import { BrokerPostSaleView } from "./broker-post-sale-view";
import type { BrokerPostSaleMessage } from "./post-sale-model";

const broker = { id: "b1", name: "Rafael Souza", code: "COR-012345", branchName: "Centro", supervisorName: null };
const hrefs = { carteiraHref: "/equipe/b1", profileHref: "/equipe/b1?aba=perfil", postSaleHref: "/equipe/b1?aba=pos-venda" };

function message(partial: Partial<BrokerPostSaleMessage>): BrokerPostSaleMessage {
  return {
    id: "s1", leadId: "l1", leadName: "Ana Costa", sentAt: "2026-12-01T12:00:00.000Z", repliedAt: null, channel: "meta", kindLabel: "R1 Checagem de atendimento",
    text: "Oi Ana, o corretor já falou com você?", contacted: null, closedAnswer: null, rating: null, noContact: false, openAlert: false, leadStatus: "negotiation", convertedAt: null, ...partial,
  };
}

describe("BrokerPostSaleView", () => {
  it("mostra taxa de contato, conversão e a lista de mensagens", () => {
    const messages = [
      message({ id: "a", repliedAt: "2026-12-01T13:00:00.000Z", contacted: true, rating: 5 }),
      message({ id: "b", leadId: "l2", leadName: "Bruno Reis", channel: "waha", leadStatus: "converted", convertedAt: "2026-12-04T10:00:00.000Z", text: null }),
    ];
    render(<BrokerPostSaleView broker={broker} data={{ generatedAt: "2026-12-10T12:00:00.000Z", period: "30", messages, truncated: false }} {...hrefs} />);
    expect(screen.getByRole("link", { name: "Pós-venda" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByText("1 de 2 respondidas")).toBeTruthy();
    expect(screen.getAllByText("50%").length).toBeGreaterThan(0);
    expect(screen.getByText("50% de 2 clientes")).toBeTruthy();
    expect(screen.getAllByText("WAHA").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Viraram venda 1" }));
    expect(screen.queryAllByText("Ana Costa").length).toBeGreaterThan(0); // ainda no drawer
    expect(screen.getByRole("table").textContent).not.toContain("Ana Costa");
    expect(screen.getByRole("table").textContent).toContain("Bruno Reis");
  });

  it("supervisor não vê links para o pós-venda da empresa", () => {
    render(<BrokerPostSaleView broker={broker} data={{ generatedAt: "2026-12-10T12:00:00.000Z", period: "30", messages: [message({ openAlert: true })], truncated: false }} {...hrefs} companyPostSaleHref={null} />);
    expect(screen.queryByRole("link", { name: "Pós-venda da empresa" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Abrir pós-venda" })).toBeNull();
    expect(screen.getByText(/A diretoria ou o gestor tratam/)).toBeTruthy();
  });

  it("estado vazio e erro com tentar de novo", () => {
    const { rerender } = render(<BrokerPostSaleView broker={broker} data={{ generatedAt: "2026-12-10T12:00:00.000Z", period: "90", messages: [], truncated: false }} {...hrefs} />);
    expect(screen.getByText("Nenhuma mensagem de pós-contato nos últimos 90 dias")).toBeTruthy();
    rerender(<BrokerPostSaleView broker={broker} data={null} {...hrefs} />);
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(refresh).toHaveBeenCalled();
  });

  it("mensagem respondida mostra a resposta do cliente e a conversa", async () => {
    getConversation.mockResolvedValueOnce({ success: false, error: "Falhou." }).mockResolvedValueOnce({ success: true, messages: [
      { id: "m1", direction: "out", body: "Oi Ana, o corretor já falou com você?", sentAt: "2026-12-01T12:00:00.000Z", who: "survey" },
      { id: "m2", direction: "in", body: "Falou sim, obrigada", sentAt: "2026-12-01T13:00:00.000Z", who: "client" },
    ] });
    render(<BrokerPostSaleView broker={broker} data={{ generatedAt: "2026-12-10T12:00:00.000Z", period: "30", messages: [message({ repliedAt: "2026-12-01T13:00:00.000Z" })], truncated: false }} {...hrefs} />);
    await waitFor(() => expect(screen.getByText(/Falhou\./)).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    await waitFor(() => expect(screen.getByText("Resposta do cliente")).toBeTruthy());
    expect(getConversation).toHaveBeenCalledWith("s1");
    expect(screen.getByRole("log").textContent).toContain("Falou sim, obrigada");
    expect(screen.getByRole("log").textContent).toContain("Pós-venda");
  });
});
