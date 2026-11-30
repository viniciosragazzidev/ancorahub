// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor as waitForRtl } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const preview = vi.fn();
const sendAll = vi.fn();
const refresh = vi.fn();
const done = vi.fn();
const failed = vi.fn();

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/features/lead-distribution/duty-actions", () => ({
  previewDutyPresenceInvitesAction: (...args: unknown[]) => preview(...args),
  sendDutyPresenceInvitesToAllAction: (...args: unknown[]) => sendAll(...args),
}));
vi.mock("./plantao-feedback", () => ({
  plantaoTap: vi.fn(),
  plantaoDone: (...args: unknown[]) => done(...args),
  plantaoFailed: (...args: unknown[]) => failed(...args),
}));

import { PlantaoInviteAll1a1 } from "./plantao-invite-all-1a1";

const SCHEDULE_ID = "7d3f1c3e-1b1c-4a43-8f5e-2a5f0e8a9c10";
// Com a suíte inteira rodando em paralelo a tela demora mais para assentar: prazo folgado.
const WAIT = { timeout: 8000 };
vi.setConfig({ testTimeout: 20_000 });
const waitFor = (callback: () => void) => waitForRtl(callback, WAIT);

beforeEach(() => {
  preview.mockReset();
  sendAll.mockReset();
  refresh.mockReset();
  done.mockReset();
  failed.mockReset();
});
afterEach(cleanup);

/** Espera o botão de confirmar ficar habilitado (a prévia terminou) e clica. */
async function confirm(name: string) {
  const button = (await screen.findByRole("button", { name }, WAIT)) as HTMLButtonElement;
  await waitFor(() => expect(button.disabled).toBe(false));
  fireEvent.click(button);
}

async function openDialog() {
  fireEvent.click(screen.getByRole("button", { name: /Enviar convite para todos/ }));
  await waitFor(() => expect(preview).toHaveBeenCalledWith(SCHEDULE_ID));
}

describe("Enviar convite para todos (plantão)", () => {
  it("mostra a conta antes de disparar e só envia depois de confirmar", async () => {
    preview.mockResolvedValue({ ok: true, total: 6, toSend: 3, confirmed: 2, absent: 1, noPhone: 0 });
    sendAll.mockResolvedValue({ ok: true, total: 6, sent: 3, confirmed: 2, absent: 1, noPhone: 0, failed: 0, firstFailure: null });
    render(<PlantaoInviteAll1a1 scheduleId={SCHEDULE_ID} />);
    await openDialog();

    expect(await screen.findByText(/3 plantonistas, online e presencial/, undefined, WAIT)).toBeTruthy();
    expect(screen.getByText(/2 já confirmaram, 1 está com falta/)).toBeTruthy();
    expect(sendAll).not.toHaveBeenCalled();

    await confirm("Enviar para 3");
    await waitFor(() => expect(sendAll).toHaveBeenCalledWith(SCHEDULE_ID));
    await waitFor(() => expect(done).toHaveBeenCalledWith("Convite enviado para 3 plantonistas."));
    expect(refresh).toHaveBeenCalled();
    expect(failed).not.toHaveBeenCalled();
  });

  it("não deixa enviar quando todos já confirmaram, mas o Cancelar continua livre", async () => {
    preview.mockResolvedValue({ ok: true, total: 2, toSend: 0, confirmed: 2, absent: 0, noPhone: 0 });
    render(<PlantaoInviteAll1a1 scheduleId={SCHEDULE_ID} />);
    await openDialog();

    expect(await screen.findByText(/Ninguém precisa receber agora/, undefined, WAIT)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Enviar convite" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Cancelar" }) as HTMLButtonElement).disabled).toBe(false);
    expect(sendAll).not.toHaveBeenCalled();
  });

  it("sem plantão em andamento mostra a causa e não envia", async () => {
    preview.mockResolvedValue({ ok: false, reason: "Nenhum plantão está em andamento nem começa na próxima hora neste horário." });
    render(<PlantaoInviteAll1a1 scheduleId={SCHEDULE_ID} />);
    await openDialog();

    expect(await screen.findByText(/Nenhum plantão está em andamento/, undefined, WAIT)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Enviar convite" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("falha parcial avisa quantos receberam e oferece tentar de novo; falha total diz que nada saiu", async () => {
    preview.mockResolvedValue({ ok: true, total: 4, toSend: 4, confirmed: 0, absent: 0, noPhone: 0 });
    sendAll.mockResolvedValueOnce({ ok: true, total: 4, sent: 3, confirmed: 0, absent: 0, noPhone: 0, failed: 1, firstFailure: "O envio falhou no provedor. Tente novamente em instantes." });
    render(<PlantaoInviteAll1a1 scheduleId={SCHEDULE_ID} />);
    await openDialog();
    await confirm("Enviar para 4");

    await waitFor(() => expect(failed).toHaveBeenCalledTimes(1));
    const [cause, fallback, options] = failed.mock.calls[0] as [string, string, { keeps?: string; retry?: () => void }];
    expect(cause).toMatch(/falhou no provedor/);
    expect(fallback).toBe("1 convite falhou.");
    expect(options.keeps).toBe("3 plantonistas receberam o convite.");
    expect(typeof options.retry).toBe("function");
    expect(done).not.toHaveBeenCalled();
  });

  it("erro do servidor mostra a causa e diz que nada foi enviado", async () => {
    preview.mockResolvedValue({ ok: true, total: 1, toSend: 1, confirmed: 0, absent: 0, noPhone: 0 });
    sendAll.mockResolvedValueOnce({ ok: false, reason: "A confirmação de presença está desligada globalmente." });
    render(<PlantaoInviteAll1a1 scheduleId={SCHEDULE_ID} />);
    await openDialog();
    await confirm("Enviar para 1");

    await waitFor(() => expect(failed).toHaveBeenCalled());
    expect(failed.mock.calls[0]?.[0]).toBe("A confirmação de presença está desligada globalmente.");
    expect((failed.mock.calls[0]?.[2] as { keeps?: string }).keeps).toBe("Nada foi enviado.");
    expect(done).not.toHaveBeenCalled();
  });
});
