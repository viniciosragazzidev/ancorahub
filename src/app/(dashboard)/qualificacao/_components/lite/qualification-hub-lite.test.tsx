// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const search = vi.hoisted(() => ({ value: "" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/qualificacao", useSearchParams: () => new URLSearchParams(search.value) }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock("@/components/ui/sonner", () => ({ toast }));
const fire = vi.hoisted(() => vi.fn(() => ({ motion: false, celebrate: false })));
vi.mock("@/lib/feedback/use-feedback", () => ({ useFeedback: () => fire }));
const actions = vi.hoisted(() => ({
  updateQualificationSettingsAction: vi.fn(async () => ({})),
  toggleQualificationEnabledAction: vi.fn(async () => ({})),
  saveFollowUpRuleAction: vi.fn(async () => []),
  deleteFollowUpRuleAction: vi.fn(async () => []),
  updateToolPermissionAction: vi.fn(async () => []),
  acknowledgeAlertAction: vi.fn(async () => []),
  fetchQualificationConfigVersionsAction: vi.fn(async () => ({
    ok: true as const,
    data: {
      ready: true as const,
      versions: [
        { version: 3, createdAt: "2026-11-26T13:00:00.000Z", createdByName: "Rui", summary: "Mudou diretrizes", restoredFromVersion: null, current: true },
        { version: 2, createdAt: "2026-11-25T13:00:00.000Z", createdByName: "Rui", summary: "Mudou nome de exibição", restoredFromVersion: null, current: false },
      ],
    },
  })),
  restoreQualificationConfigVersionAction: vi.fn(async () => ({ ok: true as const, data: { settings: { ...QUALIFICATION_SETTINGS, assistantName: "Carla" } } })),
}));
const QUALIFICATION_SETTINGS = vi.hoisted(() => ({
  enabled: true, pauseMode: "handoff_active", assistantName: "Ana", initialMessage: "Olá!", handoffMessage: "Vou chamar.", outOfHoursMessage: "Fora.", absenceMessage: "Sem corretor.",
  tone: "friendly", useEmojis: false, timeoutMinutes: 20, businessContext: "Rio de Janeiro", customInstructions: "", version: 3, updatedAt: null,
}));
vi.mock("@/features/ai-qualification/actions", () => actions);
vi.mock("@/components/dashboard-header", () => ({ DashboardHeader: ({ title }: { title: string }) => <h1>{title}</h1> }));
vi.mock("@/features/ai-qualification/components/bulk-qualification-dialog", () => ({ BulkQualificationDialog: ({ trigger }: { trigger: React.ReactNode }) => trigger }));
vi.mock("@/features/communication-channels/components/whatsapp-test-message-card", () => ({ WhatsAppTestMessageCard: () => <div data-stub="test-message" /> }));
vi.mock("../agent-triggers-panel", () => ({ AgentTriggersPanel: () => <div data-stub="agent-triggers" /> }));
vi.mock("@/components/arc/switch/switch", () => ({
  Switch: ({ checked, onCheckedChange, ...props }: { checked: boolean; onCheckedChange: (value: boolean) => void } & Record<string, unknown>) => (
    <button type="button" role="switch" aria-checked={checked} aria-labelledby={props["aria-labelledby"] as string} onClick={() => onCheckedChange(!checked)} />
  ),
}));

import { QUALIFICATION_HUB_FIXTURE } from "../qualification-hub-fixtures";
import { QualificationHubLite } from "./qualification-hub-lite";

afterEach(() => {
  cleanup();
  search.value = "";
  vi.clearAllMocks();
});

describe("hub de qualificação Lite", () => {
  it("salva os campos da aba de prompt pela mesma ação", async () => {
    render(<QualificationHubLite {...QUALIFICATION_HUB_FIXTURE} />);
    fireEvent.change(screen.getByRole("textbox", { name: "Nome de exibição" }), { target: { value: "Bia" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));
    });
    const payload = (actions.updateQualificationSettingsAction.mock.calls[0] as unknown as [Record<string, unknown>])[0];
    expect(payload.assistantName).toBe("Bia");
    expect(payload.timeoutMinutes).toBe(20);
    expect(payload.businessContext).toContain("Rio de Janeiro");
  });

  it("aba antiga redireciona e a seção segue a URL (o menu lateral do Crescimento troca a query)", () => {
    search.value = "tab=mcp_governance";
    const { rerender } = render(<QualificationHubLite {...QUALIFICATION_HUB_FIXTURE} />);
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Permissões" })).toBeInTheDocument();
    expect(screen.getAllByText("Sempre bloqueada").length).toBeGreaterThan(0);
    search.value = "tab=whatsapp_diag";
    rerender(<QualificationHubLite {...QUALIFICATION_HUB_FIXTURE} />);
    expect(screen.getByText("+55 21 99999-0000")).toBeInTheDocument();
  });

  it("follow-up: remover pede confirmação e usa a mesma ação", async () => {
    search.value = "tab=followup_rules";
    render(<QualificationHubLite {...QUALIFICATION_HUB_FIXTURE} />);
    fireEvent.click(screen.getAllByRole("button", { name: "Ações de Lead abandonou a qualificação" })[0]!);
    fireEvent.click(await screen.findByRole("menuitem", { name: "Remover" }));
    expect(actions.deleteFollowUpRuleAction).not.toHaveBeenCalled();
    await act(async () => {
      // Remover pede segurar o botão (Crescimento vivo, 29/11/2026): Enter pressionado por 1 s.
      fireEvent.keyDown(within(await screen.findByRole("dialog")).getByRole("button", { name: "Remover regra" }), { key: "Enter" });
      await new Promise((resolve) => setTimeout(resolve, 1100));
    });
    expect(actions.deleteFollowUpRuleAction).toHaveBeenCalledWith("rule-1");
  });

  it("simulador: os alertas saíram da aba, fica só o link para /ia/alertas", () => {
    search.value = "tab=alerts";
    render(<QualificationHubLite {...QUALIFICATION_HUB_FIXTURE} />);
    expect(screen.queryByRole("button", { name: "Resolver alerta" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Ver alertas/ })).toHaveAttribute("href", "/ia/alertas");
    expect(actions.acknowledgeAlertAction).not.toHaveBeenCalled();
  });

  it("salvar: confirma no próprio botão só depois do servidor, sem toast", async () => {
    render(<QualificationHubLite {...QUALIFICATION_HUB_FIXTURE} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));
    });
    expect(await screen.findByText("Alterações salvas", { selector: "span:not(.sr-only)" })).toBeInTheDocument();
    expect(fire).toHaveBeenCalledWith("confirm", expect.anything());
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("salvar: a falha mostra a causa em português e o que continua valendo", async () => {
    actions.updateQualificationSettingsAction.mockRejectedValueOnce(new Error("internal server error"));
    render(<QualificationHubLite {...QUALIFICATION_HUB_FIXTURE} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("As alterações não foram salvas. O que você escreveu continua aqui.");
    expect(fire).toHaveBeenCalledWith("error");
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("permissão: confirma na seção e, se falhar, oferece Tentar de novo", async () => {
    search.value = "tab=agent_triggers";
    actions.updateToolPermissionAction.mockRejectedValueOnce(new Error("TypeError: cannot read undefined"));
    render(<QualificationHubLite {...QUALIFICATION_HUB_FIXTURE} />);
    await act(async () => {
      fireEvent.click(screen.getAllByRole("switch", { name: /Consultar planos: permitida/ })[0]!);
    });
    expect(screen.getByRole("alert")).toHaveTextContent("Não deu para mudar a permissão agora. Consultar planos continua permitida.");
    expect(fire).toHaveBeenCalledWith("error");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    });
    expect(actions.updateToolPermissionAction).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("status")).toHaveTextContent("Consultar planos: bloqueada");
    expect(fire).toHaveBeenCalledWith("confirm");
  });

  it("follow-up: nome vazio mostra o erro no formulário, sem chamar o servidor", async () => {
    search.value = "tab=followup_rules";
    render(<QualificationHubLite {...QUALIFICATION_HUB_FIXTURE} />);
    fireEvent.click(screen.getByRole("button", { name: "Nova regra" }));
    await act(async () => {
      fireEvent.click(await screen.findByRole("button", { name: "Adicionar regra" }));
    });
    expect(screen.getByRole("alert")).toHaveTextContent("Informe o nome da regra de follow-up.");
    expect(actions.saveFollowUpRuleAction).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("histórico: só o diretor vê o ⋯ da aba Prompt e comportamento", () => {
    const { unmount } = render(<QualificationHubLite {...QUALIFICATION_HUB_FIXTURE} />);
    expect(screen.queryByRole("button", { name: "Mais ações do prompt" })).not.toBeInTheDocument();
    unmount();
    render(<QualificationHubLite {...QUALIFICATION_HUB_FIXTURE} canSeeConfigHistory />);
    expect(screen.getByRole("button", { name: "Mais ações do prompt" })).toBeInTheDocument();
  });

  it("histórico: restaurar pede confirmação, cria versão nova e confirma depois do servidor", async () => {
    render(<QualificationHubLite {...QUALIFICATION_HUB_FIXTURE} canSeeConfigHistory />);
    fireEvent.click(screen.getByRole("button", { name: "Mais ações do prompt" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: "Histórico" }));
    });
    expect(await screen.findByText("Mudou nome de exibição", { exact: false })).toBeInTheDocument();
    expect(screen.getByText("Em uso")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Restaurar como nova versão" }));
    expect(actions.restoreQualificationConfigVersionAction).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Restaurar como nova versão" }));
    });
    expect(actions.restoreQualificationConfigVersionAction).toHaveBeenCalledWith({ version: 2 });
    expect(await screen.findByText("Versão 2 restaurada como versão nova.")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Nome de exibição" })).toHaveValue("Carla");
  });

  it("histórico: a falha mostra a causa e o que continua valendo", async () => {
    actions.restoreQualificationConfigVersionAction.mockResolvedValueOnce({ ok: false, error: "Essa versão não existe mais." } as never);
    render(<QualificationHubLite {...QUALIFICATION_HUB_FIXTURE} canSeeConfigHistory />);
    fireEvent.click(screen.getByRole("button", { name: "Mais ações do prompt" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: "Histórico" }));
    });
    fireEvent.click(await screen.findByRole("button", { name: "Restaurar como nova versão" }));
    await act(async () => {
      fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Restaurar como nova versão" }));
    });
    expect(await screen.findByText(/Essa versão não existe mais/)).toBeInTheDocument();
    expect(screen.getByText(/A versão em uso continua valendo/)).toBeInTheDocument();
  });

  it("follow-up: regra que não dispara ganha o selo e o link para Recuperação", () => {
    search.value = "tab=followup_rules";
    render(<QualificationHubLite {...QUALIFICATION_HUB_FIXTURE} />);
    expect(screen.getAllByText("Não dispara ainda").length).toBeGreaterThan(0);
    expect(screen.getAllByRole("link", { name: "Recuperação" })[0]).toHaveAttribute("href", "/qualificacao/recuperacao");
  });
});
