// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST_SALE_TEMPLATE_PACK, type PostSalePackStatus } from "@/features/post-sale-audit/template-pack";

const actions = vi.hoisted(() => ({ getPostSaleTemplatePackAction: vi.fn(), submitPostSaleTemplatePackAction: vi.fn() }));
vi.mock("@/features/post-sale-audit/actions", () => actions);

import { PostSaleTemplates } from "./post-sale-templates";

afterEach(() => { cleanup(); vi.clearAllMocks(); });

function number(wabaId: string, phone: string, statuses: Partial<Record<string, PostSalePackStatus>>) {
  return { wabaId, numbers: [phone], templates: POST_SALE_TEMPLATE_PACK.map((template) => ({ name: template.name, status: statuses[template.name] ?? "missing", rejectedReason: null })) };
}

describe("PostSaleTemplates", () => {
  it("mostra a situação por número e conta o que falta enviar", async () => {
    const approvedAll = Object.fromEntries(POST_SALE_TEMPLATE_PACK.map((template) => [template.name, "approved" as const]));
    actions.getPostSaleTemplatePackAction.mockResolvedValue({ ok: true, data: { canSubmit: true, numbers: [number("w1", "+55 21 4000-0000", approvedAll), number("w2", "+55 11 3000-0000", { anc_pv_contato_v1: "pending" })] } });
    render(<PostSaleTemplates />);
    expect(await screen.findByText("+55 21 4000-0000")).toBeTruthy();
    expect(screen.getByText("9 de 9 aprovados")).toBeTruthy();
    expect(screen.getByText("0 de 9 aprovados · 1 em análise")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Enviar 8 modelos" })).toBeTruthy();
    fireEvent.click(screen.getByText("+55 11 3000-0000"));
    expect(screen.getByText("Em análise na Meta")).toBeTruthy();
    expect(screen.getAllByText("Não enviado")).toHaveLength(8);
  });

  it("sem número oficial explica, e gestor não envia", async () => {
    actions.getPostSaleTemplatePackAction.mockResolvedValue({ ok: true, data: { canSubmit: false, numbers: [] } });
    render(<PostSaleTemplates />);
    expect(await screen.findByText(/Nenhum número oficial do WhatsApp ativo/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Enviar/ })).toBeNull();
    expect(screen.getByText("Só a direção pode enviar modelos para a Meta.")).toBeTruthy();
  });

  it("erro de leitura oferece tentar de novo", async () => {
    actions.getPostSaleTemplatePackAction.mockResolvedValueOnce({ ok: false, error: "Falhou." }).mockResolvedValueOnce({ ok: true, data: { canSubmit: true, numbers: [] } });
    render(<PostSaleTemplates />);
    fireEvent.click(await screen.findByRole("button", { name: "Tentar de novo" }));
    await waitFor(() => expect(actions.getPostSaleTemplatePackAction).toHaveBeenCalledTimes(2));
  });
});
