import { beforeEach, describe, expect, it, vi } from "vitest";

const getRequiredTenantContext = vi.fn();
const getDutyWhatsAppToday = vi.fn();
const enviarPedidosDeReconexao = vi.fn();

vi.mock("@/shared/auth/tenant-context", () => ({ getRequiredTenantContext: () => getRequiredTenantContext() }));
vi.mock("@/shared/db", () => ({ getDatabase: vi.fn(), schema: {} }));
vi.mock("./plantao-hoje-queries", () => ({ getDutyWhatsAppToday: (...args: unknown[]) => getDutyWhatsAppToday(...args) }));
vi.mock("./reconexao", () => ({ enviarPedidosDeReconexao: (...args: unknown[]) => enviarPedidosDeReconexao(...args) }));
const conexoesParaReconectar = vi.fn();
const reconectarVarios = vi.fn();
const revalidatePath = vi.fn();
vi.mock("./reconectar-server", () => ({
  conexoesParaReconectar: (...args: unknown[]) => conexoesParaReconectar(...args),
  reconectarVarios: (...args: unknown[]) => reconectarVarios(...args),
  dependenciasReais: () => ({}),
}));
vi.mock("next/cache", () => ({ revalidatePath: (...args: unknown[]) => revalidatePath(...args) }));

import { avisarPlantonistasSemWhatsappAction, tentarReconectarAction } from "./actions";

const sem = [
  { corretorId: "b1", nome: "Ana", plantoes: ["Manhã"], situacao: "caiu", desde: null },
  { corretorId: "b2", nome: "Bruno", plantoes: ["Manhã"], situacao: "nunca", desde: null },
];

describe("avisarPlantonistasSemWhatsappAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getRequiredTenantContext.mockResolvedValue({ tenantId: "t1", userId: "u1", role: "director", branchId: null });
  });

  it("refaz a lista no servidor e avisa todos os sem WhatsApp, só do plantão pedido", async () => {
    getDutyWhatsAppToday.mockResolvedValue({ data: "2026-11-30", total: 3, conectados: [], semWhatsApp: sem });
    enviarPedidosDeReconexao.mockResolvedValue({ ok: true, avisados: ["b1", "b2"], jaAvisados: [], canais: { b1: "enviado", b2: "sem_telefone" }, numeroEmpresa: { final: "4925", conectado: true } });
    const resultado = await avisarPlantonistasSemWhatsappAction({ scheduleId: "s1" });
    expect(getDutyWhatsAppToday).toHaveBeenCalledWith(expect.anything(), { scheduleId: "s1" });
    expect(enviarPedidosDeReconexao.mock.calls[0][0].pedidos.map((pedido: { corretorId: string }) => pedido.corretorId)).toEqual(["b1", "b2"]);
    expect(enviarPedidosDeReconexao.mock.calls[0][0]).toMatchObject({ requestedBy: "u1", pedidos: [{ nome: "Ana" }, { nome: "Bruno" }] });
    expect(resultado).toEqual({ success: true, avisados: 2, jaAvisados: 0, nomes: ["Ana", "Bruno"], resumo: "Avisados 2: 1 pelo WhatsApp e pelo app, 1 só pelo app (sem telefone)." });
  });

  it("dentro da janela de 15 minutos conta como já avisado", async () => {
    getDutyWhatsAppToday.mockResolvedValue({ data: "2026-11-30", total: 2, conectados: [], semWhatsApp: sem });
    enviarPedidosDeReconexao.mockResolvedValue({ ok: true, avisados: [], jaAvisados: ["b1", "b2"], canais: {}, numeroEmpresa: null });
    expect(await avisarPlantonistasSemWhatsappAction()).toEqual({ success: true, avisados: 0, jaAvisados: 2, nomes: [], resumo: "2 já tinham sido avisados há pouco." });
  });

  it("papel fora do escopo não avisa", async () => {
    getDutyWhatsAppToday.mockResolvedValue(null);
    const resultado = await avisarPlantonistasSemWhatsappAction();
    expect(resultado.success).toBe(false);
    expect(enviarPedidosDeReconexao).not.toHaveBeenCalled();
  });

  it("avisos da direção desligados explicam o motivo", async () => {
    getDutyWhatsAppToday.mockResolvedValue({ data: "2026-11-30", total: 2, conectados: [], semWhatsApp: sem });
    enviarPedidosDeReconexao.mockResolvedValue({ ok: false, motivo: "avisos_desligados" });
    const resultado = await avisarPlantonistasSemWhatsappAction();
    expect(resultado).toEqual({ success: false, error: expect.stringContaining("desligados") });
  });

  it("sem ninguém desconectado, não dispara", async () => {
    getDutyWhatsAppToday.mockResolvedValue({ data: "2026-11-30", total: 2, conectados: sem, semWhatsApp: [] });
    expect(await avisarPlantonistasSemWhatsappAction()).toEqual({ success: true, avisados: 0, jaAvisados: 0, nomes: [], resumo: "Ninguém para avisar." });
    expect(enviarPedidosDeReconexao).not.toHaveBeenCalled();
  });
});

describe("tentarReconectarAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getRequiredTenantContext.mockResolvedValue({ tenantId: "t1", userId: "u1", role: "director", branchId: null });
  });

  it("religa os pedidos dentro do escopo e revalida as telas quando alguém voltou", async () => {
    conexoesParaReconectar.mockResolvedValue([{ corretorId: "b1" }, { corretorId: "b2" }]);
    reconectarVarios.mockResolvedValue([
      { corretorId: "b1", nome: "Julio", resultado: "reconectou" },
      { corretorId: "b2", nome: "Cleonice", resultado: "pede_qr" },
    ]);
    const resultado = await tentarReconectarAction(["b1", "b2", "b1", ""]);
    expect(conexoesParaReconectar).toHaveBeenCalledWith({ tenantId: "t1", corretorIds: ["b1", "b2"], escopo: undefined });
    expect(resultado).toEqual({ success: true, resultados: [
      { corretorId: "b1", nome: "Julio", resultado: "reconectou" },
      { corretorId: "b2", nome: "Cleonice", resultado: "pede_qr" },
    ] });
    expect(revalidatePath).toHaveBeenCalledWith("/dashboard");
  });

  it("sem ninguém de volta, não revalida", async () => {
    conexoesParaReconectar.mockResolvedValue([{ corretorId: "b1" }]);
    reconectarVarios.mockResolvedValue([{ corretorId: "b1", nome: "Julio", resultado: "cooldown" }]);
    await tentarReconectarAction(["b1"]);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("supervisor não religa o WhatsApp da equipe", async () => {
    getRequiredTenantContext.mockResolvedValue({ tenantId: "t1", userId: "u1", role: "supervisor", branchId: null });
    const resultado = await tentarReconectarAction(["b1"]);
    expect(resultado).toEqual({ success: false, error: expect.stringContaining("direção") });
    expect(reconectarVarios).not.toHaveBeenCalled();
  });

  it("corretor fora da equipe de quem pede", async () => {
    conexoesParaReconectar.mockResolvedValue([]);
    expect(await tentarReconectarAction(["b9"])).toEqual({ success: false, error: "Corretor não encontrado na sua equipe." });
  });

  it("lista vazia não consulta nada", async () => {
    expect(await tentarReconectarAction([])).toEqual({ success: true, resultados: [] });
    expect(getRequiredTenantContext).not.toHaveBeenCalled();
  });
});
