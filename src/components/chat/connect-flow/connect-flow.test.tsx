// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ConnectFlow, type ConnectFlowConnection } from "./connect-flow";

const connection = (over: Partial<ConnectFlowConnection> = {}): ConnectFlowConnection => ({
  ready: false, phase: "idle", qrCode: null, qrSecondsLeft: 60, code: null, codeIssuedAt: null, generating: false, expired: false,
  cooldownSeconds: 0, stalled: false, connectivity: null, issue: null, phone: "21987654321", phoneValid: true, phoneChecked: true,
  onPhoneChange: vi.fn(), phoneSuffix: "4821", onGenerate: vi.fn(), ...over,
});

afterEach(cleanup);

function next(label: string) {
  fireEvent.click(screen.getByRole("button", { name: label }));
}

describe("ConnectFlow", () => {
  it("explica o caminho inteiro antes e só gera o código depois da pergunta da Sasá", () => {
    const conn = connection();
    render(<ConnectFlow device="mobile" connection={conn} onClose={vi.fn()} onFinish={vi.fn()} preview={{ platform: "android" }} />);
    expect(screen.getByText("Vamos conectar o seu WhatsApp.")).toBeTruthy();
    next("Começar");
    expect(screen.getByText("Digite o código que eu gerar")).toBeTruthy();
    next("Ver o passo a passo");
    expect(screen.getByText("Passo 1 de 4")).toBeTruthy();
    expect(screen.getByText("Abra o WhatsApp e toque nos 3 pontinhos ⋮ no topo.")).toBeTruthy();
    next("Próximo");
    next("Próximo");
    next("Próximo");
    expect(screen.getByText("Embaixo da câmera, toque em Conectar com número de telefone.")).toBeTruthy();
    expect(conn.onGenerate).not.toHaveBeenCalled();
    next("Entendi");
    expect(screen.getByText("Você entendeu o processo? Posso gerar o código ou quer ver de novo?")).toBeTruthy();
    expect(conn.onGenerate).not.toHaveBeenCalled();
    next("Gerar o código");
    expect(conn.onGenerate).toHaveBeenCalledTimes(1);
  });

  it("'Ver de novo' volta ao primeiro passo", () => {
    render(<ConnectFlow device="mobile" connection={connection()} onClose={vi.fn()} onFinish={vi.fn()} preview={{ stage: "pergunta" }} />);
    next("Ver de novo");
    expect(screen.getByText("Passo 1 de 4")).toBeTruthy();
  });

  it("no computador gera o QR Code e mostra o QR quando ele chega", () => {
    const conn = connection();
    const { rerender } = render(<ConnectFlow device="desktop" connection={conn} onClose={vi.fn()} onFinish={vi.fn()} preview={{ stage: "pergunta" }} />);
    next("Gerar o QR Code");
    expect(conn.onGenerate).toHaveBeenCalled();
    expect(screen.getByText("Gerando o seu QR Code…")).toBeTruthy();
    rerender(<ConnectFlow device="desktop" connection={{ ...conn, phase: "qr", qrCode: "data:image/png;base64,AAA" }} onClose={vi.fn()} onFinish={vi.fn()} preview={{ stage: "pergunta" }} />);
    expect(screen.getByAltText("QR Code para conectar o WhatsApp")).toBeTruthy();
  });

  it("sem número válido no cadastro, pede o número antes do código", () => {
    const conn = connection({ phone: "", phoneValid: false });
    render(<ConnectFlow device="mobile" connection={conn} onClose={vi.fn()} onFinish={vi.fn()} preview={{ stage: "pergunta" }} />);
    next("Gerar o código");
    expect(conn.onGenerate).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Número do WhatsApp com DDD")).toBeTruthy();
  });

  it("copia o código e troca o botão por Abrir o WhatsApp", async () => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: vi.fn().mockResolvedValue(undefined) }, configurable: true });
    render(<ConnectFlow device="mobile" connection={connection({ phase: "qr", code: "K7QM2HXA", codeIssuedAt: Date.now() })} onClose={vi.fn()} onFinish={vi.fn()} inProgress />);
    expect(screen.getByText("Este é o seu código. Copie e cole no WhatsApp.")).toBeTruthy();
    await act(async () => { next("Copiar código"); });
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith("K7QM2HXA");
    expect(screen.getByRole("button", { name: "Abrir o WhatsApp" })).toBeTruthy();
  });

  it("erro mostra a causa, o que continua valendo e Tentar de novo", () => {
    const conn = connection({ issue: "Confira o número: DDD + celular." });
    render(<ConnectFlow device="mobile" connection={conn} onClose={vi.fn()} onFinish={vi.fn()} preview={{ stage: "live" }} />);
    expect(screen.getByText("Confira o número: DDD + celular.")).toBeTruthy();
    expect(screen.getByText("O que continua valendo")).toBeTruthy();
    next("Tentar de novo");
    expect(conn.onGenerate).toHaveBeenCalled();
  });

  it("conectado mostra o final do número e Pronto", () => {
    const onFinish = vi.fn();
    render(<ConnectFlow device="mobile" connection={connection({ ready: true, phase: "ready" })} onClose={vi.fn()} onFinish={onFinish} />);
    expect(screen.getByText("Pronto, seu WhatsApp está conectado!")).toBeTruthy();
    expect(screen.getByText("Número com final 4821")).toBeTruthy();
    next("Pronto");
    expect(onFinish).toHaveBeenCalled();
  });
});
