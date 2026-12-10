import { describe, expect, it } from "vitest";

import { connectProgress, connectView, phoneScene, type ConnectFacts } from "./connect-flow-steps";

const base: ConnectFacts = {
  ready: false, phase: "idle", qrCode: null, code: null, codeSecondsLeft: null, expired: false,
  cooldownSeconds: 0, stalled: false, connectivity: null, issue: null, timedOut: false,
};

describe("connectView", () => {
  it("antes de pedir, mostra a etapa do navegador, mesmo com sessão ou QR vivo", () => {
    expect(connectView("pergunta", "desktop", { ...base, phase: "qr", qrCode: "data:x" }).view).toBe("pergunta");
    expect(connectView("passo", "mobile", base).view).toBe("passo");
  });

  it("conectado vence qualquer etapa", () => {
    expect(connectView("intro", "mobile", { ...base, ready: true }).view).toBe("conectado");
  });

  it("depois de pedir: gerando até o código (celular) ou o QR (computador) chegar", () => {
    expect(connectView("live", "mobile", { ...base, phase: "starting" }).view).toBe("gerando");
    expect(connectView("live", "mobile", { ...base, code: "K7QM2HXA", codeSecondsLeft: 120 }).view).toBe("codigo");
    expect(connectView("live", "desktop", { ...base, phase: "qr", qrCode: "data:x" }).view).toBe("codigo");
    // No computador, um código de pareamento não conta: a tela é do QR.
    expect(connectView("live", "desktop", { ...base, code: "K7QM2HXA" }).view).toBe("gerando");
  });

  it("código que venceu vira 'venceu' com 'Gerar outro'", () => {
    expect(connectView("live", "mobile", { ...base, code: "K7QM2HXA", codeSecondsLeft: 0 }).view).toBe("expirado");
    expect(connectView("live", "mobile", { ...base, expired: true }).view).toBe("expirado");
  });

  it("erros mostram a causa", () => {
    expect(connectView("live", "mobile", { ...base, connectivity: "unreachable" })).toEqual({ view: "erro", error: "unstable" });
    expect(connectView("live", "mobile", { ...base, cooldownSeconds: 20 })).toEqual({ view: "erro", error: "cooldown" });
    expect(connectView("live", "mobile", { ...base, issue: "Confira o número." })).toEqual({ view: "erro", error: "issue" });
    expect(connectView("live", "mobile", { ...base, timedOut: true })).toEqual({ view: "erro", error: "timeout" });
    expect(connectView("live", "desktop", { ...base, phase: "error" })).toEqual({ view: "erro", error: "failed" });
    expect(connectView("live", "desktop", { ...base, phase: "pairing", stalled: true })).toEqual({ view: "erro", error: "stalled" });
  });

  it("celular aceitou o código: continua na tela do código, terminando", () => {
    expect(connectView("live", "mobile", { ...base, phase: "pairing", code: "K7QM2HXA", codeSecondsLeft: 90 }).view).toBe("codigo");
  });
});

describe("connectProgress e phoneScene", () => {
  it("a barra anda por 8 marcos e enche ao conectar", () => {
    expect(connectProgress("intro", 1)).toBe(0);
    expect(connectProgress("passo", 4)).toBe(5 / 8);
    expect(connectProgress("pergunta", 4)).toBe(6 / 8);
    expect(connectProgress("conectado", 1)).toBe(1);
  });

  it("na pergunta, o celular mostra a última tela do caminho", () => {
    expect(phoneScene("pergunta", 1)).toBe(4);
    expect(phoneScene("passo", 2)).toBe(2);
  });
});
