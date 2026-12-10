// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PostSaleCoverageBand } from "./coverage-band";

const coverage = {
  distributed: 38, reached: 29, answered: 17, noReply: 5, awaitingReply: 7, waiting: 3, skipped: 2, closedBefore: 1, missing: 3, truncated: false,
  skippedReasons: [{ reason: "template não aprovado", count: 2 }],
  pending: [{ leadId: "l1", name: "Joana", brokerName: "Alan", assignedAt: "2026-12-08T13:10:00.000Z", state: "missing" as const, reason: null }],
};

describe("faixa Cobertura", () => {
  afterEach(cleanup);
  it("mostra quantos receberam, os números e os pendentes com link", () => {
    render(<PostSaleCoverageBand coverage={coverage} periodText="nos últimos 30 dias" showBroker />);
    expect(screen.getByText(/leads distribuídos nos últimos 30 dias receberam/)).toBeTruthy();
    expect(screen.getByText("76%", { exact: false })).toBeTruthy();
    expect(screen.getByText(/Não saiu: template não aprovado \(2\)/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /sem pós-contato/ }));
    expect(screen.getByRole("link", { name: /Joana/ }).getAttribute("href")).toBe("/leads/l1");
    expect(screen.getByRole("link", { name: /Joana/ }).textContent).toContain("Alan");
  });
  it("período sem leads", () => {
    render(<PostSaleCoverageBand coverage={{ ...coverage, distributed: 0, pending: [] }} periodText="nos últimos 7 dias" showBroker={false} />);
    expect(screen.getByText("Nenhum lead distribuído nos últimos 7 dias.")).toBeTruthy();
  });
});
