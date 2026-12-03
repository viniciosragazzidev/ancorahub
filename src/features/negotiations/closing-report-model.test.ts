import { describe, expect, it } from "vitest";

import { chooseClosingProof, closingProofKind, closingProofLine, exitRateLabel, pickClosingProof, pickMarkingProof, resolveClosingPeriod, sortClosingReportRows, summarizeClosingReport, type ClosingReportRow, type ProofMessage } from "./closing-report-model";

const now = new Date("2026-12-02T14:30:00-03:00");

describe("período de fechamento e convertidos", () => {
  it("este mês vai do dia 1 até o fim de hoje em São Paulo", () => {
    const period = resolveClosingPeriod({}, now);
    expect(period.period).toBe("mes");
    expect(period.from.toISOString()).toBe("2026-12-01T03:00:00.000Z");
    expect(period.to.toISOString()).toBe("2026-12-03T03:00:00.000Z");
    expect(period.label).toBe("dezembro de 2026");
  });

  it("mês passado, 7 dias e hoje", () => {
    const last = resolveClosingPeriod({ period: "mes-passado" }, now);
    expect([last.fromDay, last.toDay]).toEqual(["2026-11-01", "2026-11-30"]);
    expect(last.to.toISOString()).toBe("2026-12-01T03:00:00.000Z");
    expect(resolveClosingPeriod({ period: "7dias" }, now).fromDay).toBe("2026-11-26");
    expect(resolveClosingPeriod({ period: "hoje" }, now).from.toISOString()).toBe("2026-12-02T03:00:00.000Z");
  });

  it("janeiro volta para dezembro do ano anterior", () => {
    const period = resolveClosingPeriod({ period: "mes-passado" }, new Date("2027-01-10T12:00:00-03:00"));
    expect([period.fromDay, period.toDay]).toEqual(["2026-12-01", "2026-12-31"]);
  });

  it("datas escolhidas, em qualquer ordem; inválidas voltam para este mês", () => {
    const chosen = resolveClosingPeriod({ period: "datas", de: "2026-11-20", ate: "2026-11-10" }, now);
    expect([chosen.fromDay, chosen.toDay]).toEqual(["2026-11-10", "2026-11-20"]);
    expect(chosen.to.toISOString()).toBe("2026-11-21T03:00:00.000Z");
    expect(resolveClosingPeriod({ period: "datas", de: "ontem" }, now).period).toBe("mes");
  });
});

describe("trecho que comprova", () => {
  it("reconhece documentos, assinatura e o que já prova venda", () => {
    expect(closingProofKind("Segue o RG e o comprovante de residência", "customer")).toBe("documents");
    expect(closingProofKind("[documento: RG frente.pdf]", "customer")).toBe("documents");
    expect(closingProofKind("Recebi os documentos, vou cadastrar", "broker")).toBe(null);
    expect(closingProofKind("Recebi os documentos, tudo certo", "broker")).toBe("documents");
    expect(closingProofKind("Já assinei a proposta", "customer")).toBe("signature");
    expect(closingProofKind("Paguei o boleto agora, segue o comprovante", "customer")).toBe("payment");
  });

  it("pedido, promessa e pergunta nunca comprovam", () => {
    expect(closingProofKind("Me manda o RG e a CNH", "broker")).toBe(null);
    expect(closingProofKind("Vou te mandar os documentos amanhã", "customer")).toBe(null);
    expect(closingProofKind("Você já assinou?", "broker")).toBe(null);
  });

  it("convertido prefere pagamento e ignora mensagens depois da conversão", () => {
    const messages: ProofMessage[] = [
      { sender: "customer", text: "Segue o RG", at: new Date("2026-11-20T10:00:00-03:00") },
      { sender: "customer", text: "Fiz o pix da adesão", at: new Date("2026-11-25T10:00:00-03:00") },
      { sender: "broker", text: "Transmiti a proposta para a operadora", at: new Date("2026-11-26T10:00:00-03:00") },
      { sender: "customer", text: "Paguei a segunda parcela", at: new Date("2026-12-20T10:00:00-03:00") },
    ];
    const proof = pickClosingProof(messages, "converted", new Date("2026-11-26T12:00:00-03:00"));
    expect(proof).toMatchObject({ kind: "payment", quote: "Fiz o pix da adesão", sender: "customer" });
  });

  it("fechamento aceita documentos; sem frase, nada", () => {
    const docs: ProofMessage[] = [{ sender: "customer", text: "Te mandei os documentos aí", at: now }];
    expect(pickClosingProof(docs, "closing")?.kind).toBe("documents");
    expect(pickClosingProof(docs, "converted")).toBeNull();
    expect(pickClosingProof([{ sender: "customer", text: "Oi, tudo bem?", at: now }], "closing")).toBeNull();
  });
});

function row(partial: Partial<ClosingReportRow>): ClosingReportRow {
  return { id: "x", name: "Ana", phone: null, type: "PF", situation: "closing", stage: "under_analysis", brokerId: null, brokerName: null, branchName: null, planName: null, lives: null, monthlyValue: null, since: null, proposalNumber: null, registrationPending: false, summary: null, proof: null, ...partial };
}

describe("resumo e ordem", () => {
  it("soma valores e vidas por situação", () => {
    const summary = summarizeClosingReport([
      row({ monthlyValue: 1000 }),
      row({ situation: "converted", stage: "converted", monthlyValue: 500, lives: 2 }),
      row({ situation: "converted", stage: "converted", monthlyValue: null, lives: 3 }),
    ], { left: 4, closed: 3 });
    expect(summary).toMatchObject({ closingCount: 1, closingValue: 1000, convertedCount: 2, convertedValue: 500, convertedLives: 5 });
    expect(exitRateLabel(summary)).toBe("75%");
    expect(exitRateLabel({ leftClosing: 0, closedFromClosing: 0 })).toBe("Sem saídas");
  });

  it("fechamento antes, mais antigo no topo; convertidos depois, mais recente no topo", () => {
    const sorted = sortClosingReportRows([
      row({ id: "c1", situation: "converted", since: new Date("2026-11-10") }),
      row({ id: "f2", since: new Date("2026-11-28") }),
      row({ id: "c2", situation: "converted", since: new Date("2026-11-29") }),
      row({ id: "f1", since: new Date("2026-11-20") }),
    ]);
    expect(sorted.map((item) => item.id)).toEqual(["f1", "f2", "c2", "c1"]);
  });
});

describe("prova de quem marcou", () => {
  const at = new Date("2026-11-19T13:22:00-03:00");

  it("usa o trecho que a IA citou ao marcar, o mais forte primeiro", () => {
    const proof = pickMarkingProof(["Cliente: obrigada pela ajuda", "Cliente: paguei a adesão agora"], at, "converted");
    expect(proof).toMatchObject({ quote: "paguei a adesão agora", sender: "customer", kind: "payment", source: "marking" });
    expect(pickMarkingProof(["Corretor: proposta transmitida para a operadora"], at, "converted")?.sender).toBe("broker");
  });

  it("trecho sem palavra de prova vem com o motivo da IA", () => {
    const proof = pickMarkingProof(["Sim filha"], at, "closing", "Corretor enviou a lista de documentos.");
    expect(proof?.kind).toBe("cited");
    expect(closingProofLine({ proof, marking: null, since: at, situation: "closing", stage: "documentation_pending" }).text)
      .toBe('Cliente, citado pela IA ao marcar em 19/11/26: "Sim filha". Motivo da IA: Corretor enviou a lista de documentos.');
  });

  it("prova da conversa ganha de trecho fraco da marcação, e empate fica com a marcação", () => {
    const cited = pickMarkingProof(["Sim"], at, "closing");
    const docs = pickClosingProof([{ sender: "customer", text: "Segue o RG e o CPF", at }], "closing");
    expect(chooseClosingProof(cited, docs, "closing")?.source).not.toBe("marking");
    const paid = pickMarkingProof(["Cliente: fiz o pix da adesão"], at, "converted");
    const paidChat = pickClosingProof([{ sender: "customer", text: "Paguei o boleto", at }], "converted");
    expect(chooseClosingProof(paid, paidChat, "converted")?.source).toBe("marking");
  });

  it("sem trecho, diz quem marcou e quando", () => {
    const base = { proof: null, since: at, situation: "converted" as const, stage: "converted" as const };
    expect(closingProofLine({ ...base, marking: { by: "person", name: "Ana Lima", at, hasConversation: true } }).text)
      .toBe("Marcado à mão por Ana Lima em 19/11/26. A conversa não tem frase de pagamento, proposta ou documentos.");
    expect(closingProofLine({ ...base, marking: { by: "person", name: "Ana Lima", at, hasConversation: false } }).text)
      .toBe("Marcado à mão por Ana Lima em 19/11/26. Sem conversa de WhatsApp no CRM.");
    expect(closingProofLine({ ...base, marking: { by: null, name: null, at: null, hasConversation: true } }).text)
      .toBe("Entrou em Convertido em 19/11/26, antes do histórico de etapas do CRM. A conversa não tem frase de pagamento, proposta ou documentos.");
  });
});

describe("linha do tempo das etapas", () => {
  it("mostra de onde para onde e quem mudou", async () => {
    const { stageChangeLabel } = await import("./closing-report-model");
    expect(stageChangeLabel("Status alterado automaticamente pela IA: Em Atendimento → Em Análise (90% de confiança).")).toBe("Em Atendimento → Em Análise · IA");
    expect(stageChangeLabel("Status alterado: Negociação → Perdido. Motivo: preço")).toBe("Negociação → Perdido");
    expect(stageChangeLabel("Reavaliação da venda: a conversa não comprova. Convertido → Documentação pendente.")).toBe("Convertido → Documentação pendente · reavaliação");
    expect(stageChangeLabel("Nota sem seta")).toBeNull();
  });

  it("no fechamento, documento vem antes de um 'paguei' solto", () => {
    const at = new Date("2026-11-03T10:00:00-03:00");
    const proof = pickClosingProof([
      { sender: "customer", text: "Já paguei 20/10", at },
      { sender: "customer", text: "Segue o RG e o CPF", at: new Date("2026-11-02T10:00:00-03:00") },
    ], "closing");
    expect(proof?.kind).toBe("documents");
  });
});
