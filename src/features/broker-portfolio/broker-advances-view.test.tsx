// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

afterEach(cleanup);

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock("./actions", () => ({ getPortfolioTimelineAction: vi.fn(), markPortfolioCheckedAction: vi.fn(), getBrokerPostSaleConversationAction: vi.fn() }));

import { BrokerAdvancesView } from "./broker-advances-view";
import type { BrokerAdvanceItem } from "@/features/erp/requests/broker-advances";

const broker = { id: "b1", name: "Vitoria Augusto", code: "COR-012345", branchName: "Centro", supervisorName: null };
const hrefs = { carteiraHref: "/equipe/b1", profileHref: "/equipe/b1?aba=perfil" };

function item(partial: Partial<BrokerAdvanceItem>): BrokerAdvanceItem {
  return {
    id: "r1", status: "finance_review", clientName: "Ana Costa", carrierPlan: "Amil · S380", amountCents: 120_000, submittedAt: "2026-12-05T12:00:00.000Z",
    paymentDueDate: null, paidAt: null, proposalHref: "/api/solicitacoes/r1/arquivo?tipo=proposta", requestHref: "/financeiro/solicitacoes?id=r1&tipo=adiantamento", ...partial,
  };
}

describe("BrokerAdvancesView", () => {
  it("lista os pedidos com a proposta ligada e a aba ativa", () => {
    render(<BrokerAdvancesView broker={broker} items={[item({}), item({ id: "r2", clientName: "Bruno Reis", status: "paid", proposalHref: null, requestHref: null })]} {...hrefs} />);
    expect(screen.getAllByRole("link", { name: "Adiantamentos" })[0]!.getAttribute("aria-current")).toBe("page");
    expect(screen.getAllByRole("link", { name: "Ver proposta" })[0]!.getAttribute("href")).toBe("/api/solicitacoes/r1/arquivo?tipo=proposta");
    expect(screen.getAllByText("Sem proposta").length).toBeGreaterThan(0);
    expect(screen.getAllByRole("link", { name: "Ana Costa" })[0]!.getAttribute("href")).toContain("/financeiro/solicitacoes?id=r1");
  });

  it("filtra por situação", () => {
    render(<BrokerAdvancesView broker={broker} items={[item({}), item({ id: "r2", clientName: "Bruno Reis", status: "returned" })]} {...hrefs} />);
    fireEvent.click(screen.getByRole("button", { name: "Devolvidos 1" }));
    expect(screen.queryAllByText("Ana Costa")).toHaveLength(0);
    expect(screen.getAllByText("Bruno Reis").length).toBeGreaterThan(0);
  });

  it("avisa quando a lista não carrega e quando não há pedidos", () => {
    const { rerender } = render(<BrokerAdvancesView broker={broker} items={null} {...hrefs} />);
    expect(screen.getByText("Não consegui carregar os adiantamentos")).toBeTruthy();
    rerender(<BrokerAdvancesView broker={broker} items={[]} {...hrefs} />);
    expect(screen.getByText("Nenhum pedido de adiantamento")).toBeTruthy();
  });
});
