import { describe, expect, it, vi } from "vitest";

vi.mock("@/shared/db", () => ({ getDatabase: vi.fn(), schema: {} }));
vi.mock("@/features/whatsapp-autorreparo/relay", () => ({ consultarStatusRelay: vi.fn(), iniciarSessaoRelay: vi.fn() }));
vi.mock("@/features/whatsapp-autorreparo/vigia", () => ({ ACAO_AUDITORIA_START: "whatsapp.autorreparo.start" }));

import { COOLDOWN_MANUAL_MS, decidirReconexaoManual, frasesDaReconexao, resultadoAposStart, TETO_STARTS_DIA } from "./reconectar";
import { reconectarUmCorretor, reconectarVarios, type ConexaoParaReconectar, type ReconexaoDeps } from "./reconectar-server";

const agora = new Date("2026-11-30T13:00:00Z");
const base = { situacao: "caiu" as const, temSessao: true, statusRelay: "FAILED", startsHoje: 0, ultimoStartEm: null, agora };

describe("decidirReconexaoManual", () => {
  it("caiu com o relay parado: dá o start", () => {
    expect(decidirReconexaoManual(base)).toEqual({ tipo: "start" });
    for (const status of ["ERROR", "STOPPED", "DISCONNECTED", "failed"]) {
      expect(decidirReconexaoManual({ ...base, statusRelay: status })).toEqual({ tipo: "start" });
    }
  });

  it("QR e nunca conectou não tentam: precisam do celular", () => {
    expect(decidirReconexaoManual({ ...base, situacao: "qr" })).toEqual({ tipo: "parar", resultado: "precisa_qr" });
    expect(decidirReconexaoManual({ ...base, situacao: "nunca" })).toEqual({ tipo: "parar", resultado: "precisa_qr" });
  });

  it("relay já conectado só sincroniza o CRM", () => {
    expect(decidirReconexaoManual({ ...base, statusRelay: "CONNECTED" })).toEqual({ tipo: "sincronizar" });
    expect(decidirReconexaoManual({ ...base, statusRelay: "WORKING" })).toEqual({ tipo: "sincronizar" });
  });

  it("relay pedindo QR ou ainda subindo não dá start", () => {
    expect(decidirReconexaoManual({ ...base, statusRelay: "SCAN_QR_CODE" })).toEqual({ tipo: "parar", resultado: "pede_qr" });
    expect(decidirReconexaoManual({ ...base, statusRelay: "STARTING" })).toEqual({ tipo: "parar", resultado: "conectando" });
  });

  it("relay sem resposta e conexão sem sessão", () => {
    expect(decidirReconexaoManual({ ...base, statusRelay: null })).toEqual({ tipo: "parar", resultado: "sem_relay" });
    expect(decidirReconexaoManual({ ...base, temSessao: false })).toEqual({ tipo: "parar", resultado: "sem_sessao" });
  });

  it("2 minutos entre tentativas do mesmo corretor", () => {
    const ultimo = new Date(agora.getTime() - 60_000);
    expect(decidirReconexaoManual({ ...base, startsHoje: 1, ultimoStartEm: ultimo })).toEqual({
      tipo: "parar", resultado: "cooldown", liberaEm: new Date(ultimo.getTime() + COOLDOWN_MANUAL_MS),
    });
    expect(decidirReconexaoManual({ ...base, startsHoje: 1, ultimoStartEm: new Date(agora.getTime() - COOLDOWN_MANUAL_MS) })).toEqual({ tipo: "start" });
  });

  it("teto diário somando vigia e manual", () => {
    const longe = new Date(agora.getTime() - 60 * 60_000);
    expect(decidirReconexaoManual({ ...base, startsHoje: TETO_STARTS_DIA - 1, ultimoStartEm: longe })).toEqual({ tipo: "start" });
    expect(decidirReconexaoManual({ ...base, startsHoje: TETO_STARTS_DIA, ultimoStartEm: longe })).toEqual({ tipo: "parar", resultado: "limite" });
  });
});

describe("resultadoAposStart e frases", () => {
  it("lê o status depois do start", () => {
    expect(resultadoAposStart("CONNECTED")).toBe("reconectou");
    expect(resultadoAposStart("SCAN_QR_CODE")).toBe("pede_qr");
    expect(resultadoAposStart("FAILED")).toBe("falhou");
    expect(resultadoAposStart("STARTING")).toBe("conectando");
    expect(resultadoAposStart(null)).toBe("conectando");
  });

  it("frases curtas com o primeiro nome", () => {
    expect(frasesDaReconexao("Julio Fabio 12591", "reconectou")).toBe("Julio reconectou.");
    expect(frasesDaReconexao("Cleonice Grevett 3797", "pede_qr")).toContain("Cleonice");
  });
});

const conexao: ConexaoParaReconectar = { corretorId: "b1", nome: "Julio Fabio", conexaoId: "c1", sessionName: "waha_1", status: "error", connectedAt: new Date("2026-11-01T12:00:00Z") };

function deps(statuses: string[], extra: Partial<ReconexaoDeps> = {}) {
  const fila = [...statuses];
  const chamadas = { iniciar: 0, registrar: 0, pronta: 0, esperas: 0 };
  const d: ReconexaoDeps = {
    consultar: vi.fn(async () => ({ ok: true as const, status: fila.shift() ?? "STARTING" })),
    iniciar: vi.fn(async () => { chamadas.iniciar += 1; return { ok: true as const, status: "STARTING" }; }),
    tentativasHoje: vi.fn(async () => []),
    registrarTentativa: vi.fn(async () => { chamadas.registrar += 1; }),
    marcarPronta: vi.fn(async () => { chamadas.pronta += 1; }),
    esperar: vi.fn(async () => { chamadas.esperas += 1; }),
    agora: () => agora,
    ...extra,
  };
  return { d, chamadas };
}

describe("reconectarUmCorretor (relay simulado)", () => {
  it("start, consulta de novo e marca pronta quando volta", async () => {
    const { d, chamadas } = deps(["FAILED", "STARTING", "CONNECTED"]);
    const resultado = await reconectarUmCorretor(conexao, d);
    expect(resultado).toEqual({ corretorId: "b1", nome: "Julio Fabio", resultado: "reconectou" });
    expect(chamadas).toEqual({ iniciar: 1, registrar: 1, pronta: 1, esperas: 2 });
  });

  it("volta pedindo QR: devolve pede_qr e não marca pronta", async () => {
    const { d, chamadas } = deps(["FAILED", "SCAN_QR_CODE"]);
    expect((await reconectarUmCorretor(conexao, d)).resultado).toBe("pede_qr");
    expect(chamadas.pronta).toBe(0);
    expect(chamadas.registrar).toBe(1);
  });

  it("relay lento: depois das consultas fica em conectando", async () => {
    const { d, chamadas } = deps(["FAILED"]);
    expect((await reconectarUmCorretor(conexao, d)).resultado).toBe("conectando");
    expect(chamadas.esperas).toBe(3);
  });

  it("start recusado pelo relay conta a tentativa e devolve falhou", async () => {
    const { d, chamadas } = deps(["FAILED"], { iniciar: vi.fn(async () => ({ ok: false as const, erro: "HTTP 500" })) });
    expect((await reconectarUmCorretor(conexao, d)).resultado).toBe("falhou");
    expect(chamadas.registrar).toBe(1);
  });

  it("sessão apagada no WAHA (404 SESSION_NOT_FOUND): pede QR novo, não diz que o servidor recusou", async () => {
    // O status do relay responde DISCONNECTED para sessão inexistente (30/11): só o start revela.
    const { d } = deps(["DISCONNECTED"], { iniciar: vi.fn(async () => ({ ok: false as const, erro: "SESSION_NOT_FOUND", sessaoAusente: true })) });
    const resposta = await reconectarUmCorretor(conexao, d);
    expect(resposta.resultado).toBe("sessao_apagada");
    expect(frasesDaReconexao("Julio Fabio", resposta.resultado)).toContain("QR novo");
  });

  it("start recusado (409) porque a sessão está pedindo QR ou subindo", async () => {
    const pedindo = deps(["FAILED"], { iniciar: vi.fn(async () => ({ ok: false as const, erro: "SESSION_NOT_STARTABLE", statusAtual: "WAITING_QR" })) });
    expect((await reconectarUmCorretor(conexao, pedindo.d)).resultado).toBe("pede_qr");
    const subindo = deps(["FAILED"], { iniciar: vi.fn(async () => ({ ok: false as const, erro: "SESSION_NOT_STARTABLE", statusAtual: "STARTING" })) });
    expect((await reconectarUmCorretor(conexao, subindo.d)).resultado).toBe("conectando");
  });

  it("relay já conectado: só sincroniza, sem start", async () => {
    const { d, chamadas } = deps(["CONNECTED"]);
    expect((await reconectarUmCorretor(conexao, d)).resultado).toBe("ja_conectado");
    expect(chamadas).toMatchObject({ iniciar: 0, registrar: 0, pronta: 1 });
  });

  it("nunca conectou: nem consulta o relay", async () => {
    const { d } = deps([]);
    const resultado = await reconectarUmCorretor({ ...conexao, connectedAt: null }, d);
    expect(resultado.resultado).toBe("precisa_qr");
    expect(d.consultar).not.toHaveBeenCalled();
  });

  it("cooldown devolve quando libera", async () => {
    const { d } = deps(["FAILED"], { tentativasHoje: vi.fn(async () => [new Date(agora.getTime() - 30_000)]) });
    const resultado = await reconectarUmCorretor(conexao, d);
    expect(resultado.resultado).toBe("cooldown");
    expect(resultado.liberaEm).toBe(new Date(agora.getTime() - 30_000 + COOLDOWN_MANUAL_MS).toISOString());
  });

  it("vários: mantém a ordem e um erro não derruba os outros", async () => {
    const { d } = deps(["CONNECTED", "CONNECTED"]);
    const quebra = { ...conexao, corretorId: "b2", nome: "Ana" };
    const consultar = d.consultar;
    d.consultar = vi.fn(async (sessao: string) => {
      if (sessao === "waha_2") throw new Error("rede");
      return consultar(sessao);
    });
    const resultados = await reconectarVarios([conexao, { ...quebra, sessionName: "waha_2" }], d);
    expect(resultados.map((item) => [item.corretorId, item.resultado])).toEqual([["b1", "ja_conectado"], ["b2", "falhou"]]);
  });
});
