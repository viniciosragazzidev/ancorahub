import { describe, expect, it, vi } from "vitest";

vi.mock("@/shared/db", () => ({ getDatabase: vi.fn(), schema: {} }));
vi.mock("@/features/communication-channels/outbound-service", () => ({ enqueueMetaTextMessage: vi.fn(), processMetaOutboundBatch: vi.fn(), textBaseUrl: vi.fn() }));
vi.mock("@/features/notifications/queries", () => ({ isNotificationCapabilityEnabled: vi.fn() }));
vi.mock("@/features/notifications/send-push-helper", () => ({ publishNotification: vi.fn() }));
vi.mock("@/features/team-notices/service", () => ({ getCompanyNumberState: vi.fn() }));

import { canalDoAviso, chaveWhatsAppDoAviso, mensagemWhatsAppReconexao, resumoDoAviso, type NumeroEmpresaAviso } from "./aviso-whatsapp";
import { enviarPedidosDeReconexao, type DepsReconexao } from "./reconexao";

type Opcoes = {
  ligada?: boolean;
  existentes?: string[];
  telefones?: Record<string, string>;
  numero?: NumeroEmpresaAviso;
  statusFila?: string;
  envio?: { sent: number; failed: number };
  publicar?: boolean;
};

function deps(opcoes: Opcoes = {}) {
  const enfileirados: Array<{ corretorId: string; texto: string; idempotencyKey: string; telefone: string }> = [];
  const publicados: string[] = [];
  const enviadosAgora: string[] = [];
  const d: DepsReconexao = {
    capacidadeLigada: vi.fn(async () => opcoes.ligada ?? true),
    chavesExistentes: vi.fn(async () => new Set(opcoes.existentes ?? [])),
    publicar: vi.fn(async ({ corretorId }) => { publicados.push(corretorId); return opcoes.publicar ?? true; }),
    telefones: vi.fn(async () => new Map(Object.entries(opcoes.telefones ?? { c1: "5521999990001", c2: "5521999990002" }))),
    numeroEmpresa: vi.fn(async () => (opcoes.numero === undefined ? { final: "4925", conectado: true } : opcoes.numero)),
    enfileirar: vi.fn(async (input) => { enfileirados.push(input); return { id: `out-${input.corretorId}`, status: opcoes.statusFila ?? "queued", duplicate: false }; }),
    enviarAgora: vi.fn(async (_tenant, id) => { enviadosAgora.push(id); return opcoes.envio ?? { sent: 1, failed: 0 }; }),
    baseUrl: () => "https://crm.ancorasaude.cloud",
  };
  return { d, enfileirados, publicados, enviadosAgora };
}

const pedidos = [
  { corretorId: "c1", nome: "Julio Fabio", idempotencyKey: "plantao:c1:1" },
  { corretorId: "c2", nome: "Cleonice Grevett", idempotencyKey: "plantao:c2:1" },
];

describe("enviarPedidosDeReconexao com o WhatsApp da empresa (envio simulado)", () => {
  it("manda pelo app e pelo WhatsApp da empresa, com o texto aprovado e o link", async () => {
    const { d, enfileirados, publicados, enviadosAgora } = deps();
    const resultado = await enviarPedidosDeReconexao({ tenantId: "t1", mensagem: "Conecte", pedidos, requestedBy: "dir" }, d);
    expect(resultado).toMatchObject({ ok: true, avisados: ["c1", "c2"], jaAvisados: [], canais: { c1: "enviado", c2: "enviado" }, numeroEmpresa: { final: "4925", conectado: true } });
    expect(publicados).toEqual(["c1", "c2"]);
    expect(enviadosAgora).toEqual(["out-c1", "out-c2"]);
    expect(enfileirados[0].texto).toBe("Oi, Julio! Seu WhatsApp caiu do CRM. Abra o CRM em Configurações › WhatsApp e escaneie o QR para voltar a receber leads.\n\nhttps://crm.ancorasaude.cloud/settings?tab=whatsapp");
    expect(enfileirados[0].idempotencyKey).toBe("plantao:c1:1:whatsapp");
  });

  it("corretor sem telefone: só o app, e o WhatsApp não é enfileirado", async () => {
    const { d, enfileirados } = deps({ telefones: { c1: "5521999990001" } });
    const resultado = await enviarPedidosDeReconexao({ tenantId: "t1", mensagem: "Conecte", pedidos }, d);
    expect(resultado).toMatchObject({ ok: true, canais: { c1: "enviado", c2: "sem_telefone" } });
    expect(enfileirados.map((item) => item.corretorId)).toEqual(["c1"]);
  });

  it("número da empresa desconectado: o app sai e a mensagem espera na fila, sem tentar enviar agora", async () => {
    const { d, enviadosAgora } = deps({ numero: { final: "4925", conectado: false } });
    const resultado = await enviarPedidosDeReconexao({ tenantId: "t1", mensagem: "Conecte", pedidos }, d);
    expect(resultado).toMatchObject({ ok: true, canais: { c1: "na_fila", c2: "na_fila" } });
    expect(enviadosAgora).toEqual([]);
  });

  it("sem WhatsApp da empresa cadastrado: só o app", async () => {
    const { d, enfileirados } = deps({ numero: null });
    const resultado = await enviarPedidosDeReconexao({ tenantId: "t1", mensagem: "Conecte", pedidos }, d);
    expect(resultado).toMatchObject({ ok: true, canais: { c1: "sem_numero_empresa", c2: "sem_numero_empresa" } });
    expect(enfileirados).toEqual([]);
  });

  it("falha do envio fica registrada no canal, e o aviso no app continua valendo", async () => {
    const { d } = deps({ envio: { sent: 0, failed: 1 } });
    const resultado = await enviarPedidosDeReconexao({ tenantId: "t1", mensagem: "Conecte", pedidos }, d);
    expect(resultado).toMatchObject({ ok: true, avisados: ["c1", "c2"], canais: { c1: "falhou", c2: "falhou" } });
  });

  it("idempotência na janela: quem já foi avisado não recebe de novo em nenhum canal", async () => {
    const { d, enfileirados, publicados } = deps({ existentes: ["plantao:c1:1"] });
    const resultado = await enviarPedidosDeReconexao({ tenantId: "t1", mensagem: "Conecte", pedidos }, d);
    expect(resultado).toMatchObject({ ok: true, avisados: ["c2"], jaAvisados: ["c1"] });
    expect(publicados).toEqual(["c2"]);
    expect(enfileirados.map((item) => item.corretorId)).toEqual(["c2"]);
  });

  it("avisos da direção desligados: nada sai, nem pelo WhatsApp", async () => {
    const { d, enfileirados, publicados } = deps({ ligada: false });
    expect(await enviarPedidosDeReconexao({ tenantId: "t1", mensagem: "Conecte", pedidos }, d)).toEqual({ ok: false, motivo: "avisos_desligados" });
    expect(publicados).toEqual([]);
    expect(enfileirados).toEqual([]);
  });
});

describe("textos do aviso", () => {
  it("resumo por canal e confirmação com o final do número", () => {
    expect(resumoDoAviso(["enviado", "enviado", "enviado", "sem_telefone"])).toBe("Avisados 4: 3 pelo WhatsApp e pelo app, 1 só pelo app (sem telefone).");
    expect(resumoDoAviso(["enviado", "enviado"], 1)).toBe("Avisados 2: todos pelo WhatsApp e pelo app. 1 já tinha sido avisado há pouco.");
    expect(resumoDoAviso(["enviado"])).toBe("Avisado pelo WhatsApp e pelo app.");
    expect(canalDoAviso({ final: "4925", conectado: true })).toBe("pelo app e pelo WhatsApp da empresa (final 4925).");
    expect(canalDoAviso({ final: "4925", conectado: false })).toContain("desconectado");
    expect(canalDoAviso(null)).toContain("Não há WhatsApp da empresa");
    expect(mensagemWhatsAppReconexao("Cleonice Grevett", null)).toBe("Oi, Cleonice! Seu WhatsApp caiu do CRM. Abra o CRM em Configurações › WhatsApp e escaneie o QR para voltar a receber leads.");
    expect(chaveWhatsAppDoAviso("k")).toBe("k:whatsapp");
  });
});
