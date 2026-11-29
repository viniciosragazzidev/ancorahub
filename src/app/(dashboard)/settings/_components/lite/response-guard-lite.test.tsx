// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_RESPONSE_GUARD_SETTINGS } from "@/features/customer-waiting/response-guard-settings";

const save = vi.hoisted(() => vi.fn(async (input: Record<string, unknown>) => ({ ok: true as const, settings: { ...input } })));
vi.mock("@/features/customer-waiting/settings-actions", () => ({ saveResponseGuardSettingsAction: save }));

import { ResponseGuardLite } from "./response-guard-lite";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("cartão Ninguém fica sem resposta", () => {
  it("outros papéis só veem: campos travados e sem botão de salvar", () => {
    render(<ResponseGuardLite initial={DEFAULT_RESPONSE_GUARD_SETTINGS} canEdit={false} />);
    expect(screen.queryByRole("button", { name: /Salvar vigia/ })).toBeNull();
    expect((screen.getByLabelText("Aviso ao corretor (min)", { exact: false }) as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText("Só o diretor altera estes tempos.")).toBeTruthy();
  });

  it("tempos fora de ordem mostram a causa e não deixam salvar", () => {
    render(<ResponseGuardLite initial={DEFAULT_RESPONSE_GUARD_SETTINGS} canEdit />);
    fireEvent.change(screen.getByLabelText("Aviso à equipe (min)", { exact: false }), { target: { value: "10" } });
    expect(screen.getByRole("alert").textContent).toContain("Os tempos precisam crescer");
    expect((screen.getByRole("button", { name: /Salvar vigia/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("diretor salva os 4 tempos e os interruptores", async () => {
    render(<ResponseGuardLite initial={DEFAULT_RESPONSE_GUARD_SETTINGS} canEdit />);
    fireEvent.change(screen.getByLabelText("Aviso ao corretor (min)", { exact: false }), { target: { value: "20" } });
    fireEvent.click(screen.getByRole("switch", { name: "Redistribuir sozinho" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Salvar vigia/ }));
    });
    expect(save).toHaveBeenCalledWith({ ...DEFAULT_RESPONSE_GUARD_SETTINGS, brokerMinutes: 20, autoRedistribute: false });
  });
});
