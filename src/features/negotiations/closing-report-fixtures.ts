import type { ClosingReportData } from "./closing-report-queries";
import { sortClosingReportRows, summarizeClosingReport, type ClosingReportRow } from "./closing-report-model";

/** Exemplo da aba Fechamento e convertidos para a prévia de desenvolvimento (nomes e valores inventados). */
export function createClosingReportFixture(now = new Date("2026-12-02T14:32:00-03:00")): ClosingReportData {
  const at = (day: string) => new Date(`2026-${day}T10:00:00-03:00`);
  const base = (row: Partial<ClosingReportRow> & Pick<ClosingReportRow, "id" | "name">): ClosingReportRow => ({ phone: null, type: "PF", situation: "closing", stage: "documentation_pending", brokerId: null, brokerName: null, branchName: null, planName: null, lives: null, monthlyValue: null, since: null, proposalNumber: null, registrationPending: false, summary: null, proof: null, ...row });
  const rows = [
    base({ id: "f1", name: "Fernanda Alves", phone: "(21) 99812-4410", brokerId: "b1", brokerName: "Ana Lima", planName: "Amil · S380", lives: 3, monthlyValue: 1290, since: at("11-25"), summary: "Cliente mandou RG e comprovante; falta a carteirinha do plano antigo para aproveitar carência.", proof: { quote: "Segue o RG, o comprovante de residência e a carteirinha da Amil antiga", sender: "customer", at: at("11-25"), kind: "documents" } }),
    base({ id: "f2", name: "Grupo Vale Verde", phone: "(21) 3344-1200", type: "PJ", stage: "under_analysis", brokerId: "b2", brokerName: "Bruno Reis", planName: "SulAmérica · Direto", lives: 8, monthlyValue: 4920, since: at("11-28"), proposalNumber: "PR-77120", summary: "Proposta na operadora. A empresa pediu início em 1º de janeiro.", proof: { quote: "Proposta transmitida para a SulAmérica hoje, agora é com a operadora", sender: "broker", at: at("11-28"), kind: "transmission" } }),
    base({ id: "c1", name: "Carlos Menezes", phone: "(21) 98877-0021", situation: "converted", stage: "converted", brokerId: "b3", brokerName: "Carla Souza", planName: "Bradesco · Nacional Flex", lives: 2, monthlyValue: 1580, since: at("12-01"), proposalNumber: "BR-55410", summary: "Pagamento do boleto confirmado pelo cliente na conversa.", proof: { quote: "Paguei o boleto agora, segue o comprovante", sender: "customer", at: at("12-01"), kind: "payment" } }),
    base({ id: "c2", name: "Luana Ribeiro", phone: "(21) 97001-3388", situation: "converted", stage: "converted", brokerId: "b1", brokerName: "Ana Lima", planName: "Amil · S450", lives: 4, monthlyValue: 2210, since: at("11-29"), proposalNumber: "AM-90213", proof: { quote: "Recebi o comprovante, adesão paga. Bem-vinda à Amil!", sender: "broker", at: at("11-29"), kind: "payment" } }),
    base({ id: "f3", name: "Thiago Ramos", phone: "(21) 99654-7732", brokerId: "b4", brokerName: "Diego Martins", planName: "Unimed · Pleno", lives: 1, monthlyValue: 690, since: at("11-30"), summary: "Aguardando a foto do comprovante de residência.", proof: { quote: "Te mandei os documentos aí, só falta o comprovante de endereço", sender: "customer", at: at("11-30"), kind: "documents" } }),
    base({ id: "c3", name: "Studio Mar Aberto", phone: "(21) 2233-9080", type: "PJ", situation: "converted", stage: "converted", brokerId: "b2", brokerName: "Bruno Reis", planName: "SulAmérica · Exato", lives: 5, monthlyValue: 3150, since: at("11-27"), registrationPending: true, summary: "Venda detectada pela IA: número da proposta enviado pelo corretor.", proof: { quote: "Transmiti a proposta SA-31877 para a operadora", sender: "broker", at: at("11-27"), kind: "transmission" } }),
    base({ id: "f4", name: "Beatriz Nunes", phone: "(21) 98110-5643", stage: "under_analysis", brokerId: "b3", brokerName: "Carla Souza", planName: "Bradesco · Efetivo", lives: 2, monthlyValue: 1340, since: at("11-21"), proposalNumber: "BR-55102", proof: null }),
    base({ id: "c4", name: "Henrique Costa", phone: "(21) 99230-8814", situation: "converted", stage: "converted", brokerId: "b4", brokerName: "Diego Martins", planName: "Amil · S380", lives: 1, monthlyValue: 640, since: at("11-18"), proposalNumber: "AM-89977", proof: { quote: "Fiz o pix da adesão, pagamento feito", sender: "customer", at: at("11-18"), kind: "payment" } }),
  ];
  return {
    generatedAt: now.toISOString(),
    scope: { role: "director", branchId: null, branchName: null, branches: [{ id: "matriz", name: "Matriz" }, { id: "barra", name: "Barra" }], supervisorId: null, scopeMessage: null },
    rows: sortClosingReportRows(rows),
    summary: summarizeClosingReport(rows, { left: 6, closed: 4 }),
    brokers: [{ id: "b1", name: "Ana Lima" }, { id: "b2", name: "Bruno Reis" }, { id: "b3", name: "Carla Souza" }, { id: "b4", name: "Diego Martins" }],
  };
}
