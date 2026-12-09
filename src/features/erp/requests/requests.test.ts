import { describe, expect, it, vi } from "vitest";

vi.mock("@/features/ai-gateway/gateway", () => ({ runGateway: vi.fn() }));
vi.mock("@/features/ai/vision", () => ({ aiExtractPdfText: vi.fn() }));
vi.mock("@/features/waha-group-capture/pdf-text", () => ({ extractPdfText: vi.fn() }));
vi.mock("@/features/notifications/send-push-helper", () => ({ publishNotification: vi.fn() }));
vi.mock("@/shared/db", () => ({ getDatabase: vi.fn(), schema: {} }));

import { authorizerRolesOf, canCreateRequests, canDecide, canViewRequest, isCommercialManager, isFinance } from "./access";
import { clientDisplayName, emptyRequestData, missingForSubmit, requestAmountCents, statusAfterResubmit, statusAfterSubmit, transition } from "./contracts";
import { ageFrom, mergeReading, readContacts } from "./extract";
import { formatCents, formatDayGroup, formatDueDate, formatMonth, formatWhen, shiftMonth, todayIso } from "./format";
import { matchLead, sameName } from "./lead-match";
import { pickProposalPages } from "./pages";
import { buildMessages } from "./notify";

describe("transições da solicitação", () => {
  it("supervisor aprova e vai ao financeiro; financeiro aprova só com a previsão", () => {
    expect(transition("supervisor_review", "supervisor", { type: "approve" })).toEqual({ ok: true, status: "finance_review" });
    expect(transition("finance_review", "finance", { type: "approve" })).toEqual({ ok: false, error: "Informe a previsão de pagamento." });
    expect(transition("finance_review", "finance", { type: "approve", paymentDueDate: "2026-12-10" })).toEqual({ ok: true, status: "approved" });
  });

  it("financeiro pede autorização; gerente autoriza ou recusa; quem não está na etapa não decide", () => {
    expect(transition("finance_review", "finance", { type: "request_authorization", authorizer: "admin_manager", reason: "Acima do limite" })).toEqual({ ok: true, status: "manager_review" });
    expect(transition("manager_review", "manager", { type: "approve", paymentDueDate: "2026-12-10" })).toEqual({ ok: true, status: "approved" });
    expect(transition("manager_review", "manager", { type: "refuse", category: "other", reason: "Fora da política" })).toEqual({ ok: true, status: "returned" });
    expect(transition("manager_review", "manager", { type: "return", category: "other", reason: "x" }).ok).toBe(false);
    expect(transition("supervisor_review", "finance", { type: "approve", paymentDueDate: "2026-12-10" })).toEqual({ ok: false, error: "Esta solicitação não está mais com você." });
    expect(transition("approved", "finance", { type: "approve", paymentDueDate: "2026-12-10" }).ok).toBe(false);
  });

  it("sem supervisor vai direto ao financeiro; o reenvio volta para quem devolveu", () => {
    expect(statusAfterSubmit(true)).toBe("supervisor_review");
    expect(statusAfterSubmit(false)).toBe("finance_review");
    expect(statusAfterResubmit("finance", true)).toBe("finance_review");
    expect(statusAfterResubmit("manager", true)).toBe("finance_review");
    expect(statusAfterResubmit("supervisor", true)).toBe("supervisor_review");
  });
});

describe("dados da proposta", () => {
  it("nome na tabela, valor e o que falta para enviar", () => {
    const data = { ...emptyRequestData(), holderName: "Maria Santos", monthlyValue: 2384.7, paidValue: null };
    expect(clientDisplayName({ holderName: "Maria", companyName: "Clínica Lumière Ltda" })).toBe("Clínica Lumière Ltda");
    expect(requestAmountCents(data)).toBe(238470);
    expect(requestAmountCents({ monthlyValue: 100, paidValue: 99.9 })).toBe(9990);
    expect(missingForSubmit(data)).toEqual(["a operadora", "a vigência", "as pessoas do contrato"]);
    expect(missingForSubmit({ ...data, companyName: "SILGO IMPACT COMERCIO E SERVICOS LTDA" })).toEqual(["a operadora", "a vigência"]);
  });
});

describe("leitura dos PDFs", () => {
  it("acha telefone, e-mail, CPF válido e CNPJ válido por regra (fora da IA)", () => {
    const text = "Titular Maria, cel (21) 99876-1234, maria@exemplo.com.br. CPF 529.982.247-25 e 111.111.111-11. CNPJ 11.222.333/0001-81";
    const contacts = readContacts(text);
    expect(contacts.phones).toEqual(["21998761234"]);
    expect(contacts.emails).toEqual(["maria@exemplo.com.br"]);
    expect(contacts.cpfs).toEqual(["52998224725"]);
    expect(contacts.cnpj).toBe("11222333000181");
  });

  it("junta a leitura: idade pelo nascimento, titular primeiro, datas inválidas viram nulo", () => {
    const today = new Date(2026, 11, 3);
    expect(ageFrom("1982-12-04", today)).toBe(43);
    const data = mergeReading({
      holderName: null, companyName: null, planType: "familiar", documentKind: "proposta", proposalNumber: " 16167945 ", carrierName: "Amil", planName: "S450", monthlyValue: 2384.704,
      coverageStartDate: "2026-12-10", paidValue: 2384.7, paidAt: "01/12/2026", paymentMethod: "Pix",
      people: [{ name: "Maria Fernanda", birthDate: "1982-01-10", age: null, holder: true }, { name: "Laura", birthDate: null, age: 12, holder: false }, { name: " ", birthDate: null, age: 3, holder: false }],
    }, { phones: ["21998761234"], emails: [], cpfs: [], cnpj: null }, today);
    expect(data.holderName).toBe("Maria Fernanda");
    expect(data.people.map((person) => [person.name, person.age, person.holder])).toEqual([["Maria Fernanda", 44, true], ["Laura", 12, false]]);
    expect(data.monthlyValue).toBe(2384.7);
    expect([data.documentKind, data.proposalNumber]).toEqual(["proposta", "16167945"]);
    expect(data.paidAt).toBeNull();
    expect(data.phones).toEqual(["21998761234"]);
  });
});

describe("lead do contrato", () => {
  const leads = [
    { id: "a", nome: "Maria Fernanda de Albuquerque Santos", telefone: "5521998761234", email: null, cpfs: [] },
    { id: "b", nome: "Jorge Pimentel", telefone: "21981114402", email: "jorge@x.com", cpfs: ["52998224725"] },
  ];
  const base = { ...emptyRequestData(), holderName: "" };

  it("CPF vence, depois celular, e-mail e nome único", () => {
    expect(matchLead({ ...base, cpfs: ["52998224725"], phones: ["21998761234"] }, leads)).toEqual({ leadId: "b", reason: "cpf" });
    expect(matchLead({ ...base, phones: ["(21) 99876-1234"] }, leads)).toEqual({ leadId: "a", reason: "phone" });
    expect(matchLead({ ...base, emails: ["JORGE@x.com"] }, leads)).toEqual({ leadId: "b", reason: "email" });
    expect(matchLead({ ...base, holderName: "Maria Fernanda A. Santos" }, leads)).toEqual({ leadId: "a", reason: "name" });
    expect(matchLead({ ...base, holderName: "Maria Santos" }, [...leads, { id: "c", nome: "Maria Santos", telefone: "", email: null, cpfs: [] }])).toBeNull();
    expect(matchLead({ ...base, holderName: "Maria Fernanda Albuquerque Santos" }, leads)).toEqual({ leadId: "a", reason: "name" });
    expect(matchLead({ ...base, holderName: "Ana Souza" }, leads)).toBeNull();
  });

  it("nome igual ignora acento, caixa e preposições", () => {
    expect(sameName("JOSÉ DA SILVA", "Jose Silva")).toBe(true);
    expect(sameName("José Silva", "João Silva")).toBe(false);
  });
});

describe("avisos", () => {
  const people = { finance: ["fin"], financeManagers: ["gf"], commercialManagers: ["gc"], adminManagers: ["keila"] };
  const input = { tenantId: "t", requestId: "r1", kind: "advance" as const, clientName: "Maria", brokerId: "bro", supervisorId: "sup", branchId: null, leadId: null };

  it("envio vai ao supervisor; sem supervisor, ao financeiro", () => {
    expect(buildMessages({ ...input, event: "submitted", status: "supervisor_review" }, people)).toEqual([{ to: ["sup"], title: "Nova solicitação", message: "Pedido de adiantamento de Maria.", url: "/equipe/solicitacoes?id=r1" }]);
    expect(buildMessages({ ...input, supervisorId: null, event: "submitted", status: "finance_review" }, people)[0]!.to).toEqual(["fin"]);
    expect(buildMessages({ ...input, event: "authorization_requested", status: "manager_review", authorizerRole: "finance_manager" } as never, people)[0]!.to).toEqual(["gf"]);
  });

  it("aprovação avisa corretor e supervisor com a data; autorização vai à função escolhida", () => {
    const approved = buildMessages({ ...input, event: "approved", status: "approved", paymentDueDate: "2026-12-10" }, people);
    expect(approved.map((message) => message.to[0])).toEqual(["bro", "sup"]);
    expect(approved[0]!.message).toBe("Adiantamento de Maria aprovado. Pagamento previsto para 10/12.");
    expect(buildMessages({ ...input, event: "authorization_requested", status: "manager_review", authorizerRole: "admin_manager" }, people)[0]!.to).toEqual(["keila"]);
    expect(buildMessages({ ...input, event: "returned", status: "returned", category: "wrong_proof", reason: "O comprovante é de outubro." }, people)[0]).toMatchObject({ to: ["bro"], url: "/solicitacoes/r1" });
  });
});

describe("formatos", () => {
  it("dinheiro, datas e meses em pt-BR", () => {
    expect(formatCents(238470)).toBe("R$ 2.384,70");
    expect(formatDueDate("2026-12-10")).toBe("10/12/2026, quinta");
    expect(formatDayGroup("2026-12-03", "2026-12-03")).toBe("Hoje, quinta 03/12");
    expect(formatDayGroup("2026-12-04", "2026-12-03")).toBe("Sexta, 04/12");
    expect(formatMonth("2026-12")).toBe("Dezembro de 2026");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
  });

  it("quando: hoje, ontem ou dia e hora em São Paulo", () => {
    const now = new Date("2026-12-03T15:00:00Z");
    expect(todayIso(now)).toBe("2026-12-03");
    expect(formatWhen("2026-12-03T12:12:00Z", now)).toBe("Hoje 09h12");
    expect(formatWhen("2026-12-02T20:55:00Z", now)).toBe("Ontem 17h55");
    expect(formatWhen("2026-12-01T21:22:00Z", now)).toBe("01/12 18h22");
  });
});

describe("quem vê e quem decide", () => {
  const row = { brokerId: "bro", supervisorId: "sup", branchId: "u1", status: "supervisor_review", authorizerRole: null };
  it("corretor pede; financeiro é o cargo finance ou o diretor; gestor é gerente comercial", () => {
    expect(canCreateRequests({ userId: "bro", role: "broker" })).toBe(true);
    expect(canCreateRequests({ userId: "m", role: "manager" })).toBe(false);
    expect(isFinance({ userId: "f", role: "manager", jobTitle: "finance" })).toBe(true);
    expect(isCommercialManager({ userId: "f", role: "manager", jobTitle: "finance" })).toBe(false);
    expect(authorizerRolesOf({ userId: "k", role: "manager", jobTitle: "admin_manager" })).toEqual(["admin_manager"]);
    expect(authorizerRolesOf({ userId: "d", role: "director" })).toEqual(["finance_manager", "commercial_manager", "admin_manager"]);
    expect(authorizerRolesOf({ userId: "gf", role: "director", jobTitle: "finance_manager" })).toContain("finance_manager");
    const row = { brokerId: "b", supervisorId: null, branchId: null, status: "manager_review", authorizerRole: "finance_manager" };
    expect(canDecide({ userId: "gf", role: "director", jobTitle: "finance_manager" }, row)).toBe(true);
    expect(canDecide({ userId: "k", role: "manager", jobTitle: "admin_manager" }, row)).toBe(false);
    expect(canDecide({ userId: "f", role: "manager", jobTitle: "finance" }, row)).toBe(false);
  });

  it("supervisor decide só a dele; corretor vê a própria e não decide", () => {
    expect(canDecide({ userId: "sup", role: "supervisor" }, row)).toBe(true);
    expect(canDecide({ userId: "outro", role: "supervisor" }, row)).toBe(false);
    expect(canViewRequest({ userId: "bro", role: "broker" }, row)).toBe(true);
    expect(canDecide({ userId: "bro", role: "broker" }, row)).toBe(false);
    expect(canViewRequest({ userId: "x", role: "broker" }, row)).toBe(false);
  });
});

describe("páginas da proposta para a IA", () => {
  it("manda a primeira página e as que têm dado, na ordem, e deixa de fora contrato e LGPD", () => {
    const legal = "Cláusula 12. Condições gerais. Declaro que li o manual. LGPD, Lei 13.709, consentimento e dados pessoais. Carência de 180 dias.";
    const pages = [
      "Proposta de adesão Leve Saúde",
      legal,
      "Titular: Ana Souza CPF 000 Data de nascimento 01/02/1990 Dependente: João parentesco filho Valor total R$ 1.200,00 Vigência 10/12/2026",
      legal,
      "Plano Leve Ouro, acomodação apartamento, faixa etária 29 a 33, mensal R$ 600,00, forma de pagamento boleto",
    ];
    const picked = pickProposalPages(pages, 10_000);
    expect(picked.used).toEqual([1, 3, 5]);
    expect(picked.text.startsWith("[página 1]")).toBe(true);
    expect(picked.text).not.toContain("Cláusula 12");
  });

  it("leva a página do produto contratado, mesmo sem a palavra plano", () => {
    const legal = "Cláusula 12. Declaro que li as condições gerais e a carência. Lei 13.709 LGPD consentimento.";
    const pages = [
      "Proposta de adesão",
      legal,
      "Dados do Produto Contratado Nome Técnico: DENTAL K25 NAC 2 R PF Número e nome ANS: 485413206 - Dental K25 Nac R PF Segmentação: Odontológica Abrangência Geográfica: Nacional",
    ];
    expect(pickProposalPages(pages, 10_000).used).toEqual([1, 3]);
  });

  it("respeita o limite de caracteres", () => {
    const pages = Array.from({ length: 40 }, (_, index) => `Titular CPF vigência valor total R$ ${index},00 ${"x".repeat(900)}`);
    const picked = pickProposalPages(pages, 5_000);
    expect(picked.text.length).toBeLessThanOrEqual(5_000);
    expect(picked.used[0]).toBe(1);
  });
});
