import { beforeEach, describe, expect, it, vi } from "vitest";

const getRequiredTenantContext = vi.fn();
const getDutyWhatsAppToday = vi.fn();
const enviarPedidosDeReconexao = vi.fn();

vi.mock("@/shared/auth/tenant-context", () => ({ getRequiredTenantContext: () => getRequiredTenantContext() }));
vi.mock("@/shared/db", () => ({ getDatabase: vi.fn(), schema: {} }));
vi.mock("./plantao-hoje-queries", () => ({ getDutyWhatsAppToday: (...args: unknown[]) => getDutyWhatsAppToday(...args) }));
vi.mock("./reconexao", () => ({ enviarPedidosDeReconexao: (...args: unknown[]) => enviarPedidosDeReconexao(...args) }));

import { avisarPlantonistasSemWhatsappAction } from "./actions";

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
    enviarPedidosDeReconexao.mockResolvedValue({ ok: true, avisados: ["b1", "b2"], jaAvisados: [] });
    const resultado = await avisarPlantonistasSemWhatsappAction({ scheduleId: "s1" });
    expect(getDutyWhatsAppToday).toHaveBeenCalledWith(expect.anything(), { scheduleId: "s1" });
    expect(enviarPedidosDeReconexao.mock.calls[0][0].pedidos.map((pedido: { corretorId: string }) => pedido.corretorId)).toEqual(["b1", "b2"]);
    expect(resultado).toEqual({ success: true, avisados: 2, jaAvisados: 0, nomes: ["Ana", "Bruno"] });
  });

  it("dentro da janela de 15 minutos conta como já avisado", async () => {
    getDutyWhatsAppToday.mockResolvedValue({ data: "2026-11-30", total: 2, conectados: [], semWhatsApp: sem });
    enviarPedidosDeReconexao.mockResolvedValue({ ok: true, avisados: [], jaAvisados: ["b1", "b2"] });
    expect(await avisarPlantonistasSemWhatsappAction()).toEqual({ success: true, avisados: 0, jaAvisados: 2, nomes: [] });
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
    expect(await avisarPlantonistasSemWhatsappAction()).toEqual({ success: true, avisados: 0, jaAvisados: 0, nomes: [] });
    expect(enviarPedidosDeReconexao).not.toHaveBeenCalled();
  });
});
