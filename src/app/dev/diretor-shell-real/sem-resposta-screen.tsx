/**
 * Prévia de Leads > Sem resposta na moldura real (?tela=sem-resposta). Dados de exemplo, sem banco e sem ações que
 * gravam; a tela é a mesma de /leads/sem-resposta. Só desenvolvimento.
 */
import { AttentionView } from "@/app/(dashboard)/leads/sem-resposta/attention-view";
import type { AttentionData } from "@/features/customer-waiting/attention";
import { bucketWaiting, mergeCases, type AttentionCase } from "@/features/customer-waiting/attention-rules";
import { DEFAULT_RESPONSE_GUARD_SETTINGS } from "@/features/customer-waiting/response-guard-settings";

const NOW = new Date("2026-11-30T15:30:00-03:00");
const at = (hhmm: string, day = "2026-11-30") => new Date(`${day}T${hhmm}:00-03:00`).toISOString();
const settings = DEFAULT_RESPONSE_GUARD_SETTINGS;

type Seed = Omit<AttentionCase, "reasons" | "at" | "notice" | "brokerReadAt"> & { reason: AttentionCase["reasons"][number]; at: string; notice?: AttentionCase["notice"]; brokerReadAt?: string | null };

const base = { status: "in_contact", unansweredCount: null, waitingMinutes: null, redistributedAfterMinutes: null, quote: null } as const;
const seeds: Seed[] = [
  { ...base, leadId: "l1", leadName: "Marina Alves", phone: "(21) 99812-4410", brokerId: "b1", brokerName: "Rafael Moura", brokerSub: "Equipe de Carla Souza", accountableBrokerId: "b1", reason: "waiting", at: at("10:20"), waitingMinutes: 310, unansweredCount: 3, quote: "Oi, ninguém vai me responder? Preciso fechar até sexta", notice: { stage: "director", at: at("13:05") }, brokerReadAt: null },
  { ...base, leadId: "l2", leadName: "Paulo Henrique", phone: "(21) 98450-1123", brokerId: "b2", brokerName: "Camila Prado", brokerSub: "Equipe de Carla Souza", accountableBrokerId: "b2", reason: "waiting", at: at("12:50"), waitingMinutes: 160, unansweredCount: 2, quote: "Consegue me mandar a tabela para 3 vidas?", notice: { stage: "second_charge", at: at("12:10") }, brokerReadAt: at("12:31"), whatsappNoticeAt: at("11:45"), clientAskedAt: at("12:10") },
  { ...base, leadId: "l3", leadName: "Fernanda Lopes", phone: "(21) 97733-0981", brokerId: "b1", brokerName: "Rafael Moura", brokerSub: "Equipe de Carla Souza", accountableBrokerId: "b1", reason: "waiting", at: at("14:25"), waitingMinutes: 65, unansweredCount: 1, quote: "Voltei, conseguiu ver aquela cotação?", notice: { stage: "acknowledge", at: at("14:02") }, brokerReadAt: null },
  { ...base, leadId: "l3", leadName: "Fernanda Lopes", phone: "(21) 97733-0981", brokerId: "b1", brokerName: "Rafael Moura", brokerSub: "Equipe de Carla Souza", accountableBrokerId: "b1", reason: "returned", at: at("14:25") },
  { ...base, leadId: "l4", leadName: "Ricardo Gomes", phone: "(24) 99201-5567", brokerId: "b3", brokerName: "Diego Santos", brokerSub: "Equipe de Paulo Lima", accountableBrokerId: "b3", reason: "not_attended", at: at("16:40", "2026-11-29"), quote: "Não, ninguém me ligou" },
  { ...base, leadId: "l5", leadName: "Aline Costa", phone: "(21) 96620-3348", brokerId: "b5", brokerName: "Bruno Lima", brokerSub: "Antes: Juliana Reis", accountableBrokerId: "b4", reason: "redistributed", at: at("09:20"), redistributedAfterMinutes: 242, quote: "Bom dia, ainda tem aquele plano?", notice: { stage: "reassign", at: at("09:20") }, brokerReadAt: null },
  { ...base, leadId: "l6", leadName: "Thiago Ramos", phone: "(21) 99045-7712", brokerId: "b2", brokerName: "Camila Prado", brokerSub: "Equipe de Carla Souza", accountableBrokerId: "b2", reason: "returned", at: at("15:05"), quote: "Pode me ligar depois das 17h?", whatsappNoticeAt: at("15:06"), askable: true },
  { ...base, leadId: "l11", leadName: "Roberto Pinho", phone: "5521991370881", brokerId: null, brokerName: null, brokerSub: "Antes: Rogério dos Santos", accountableBrokerId: "b3", reason: "returned", at: at("08:00"), quote: "Olá, tenho interesse e gostaria de uma cotação" },
  { ...base, leadId: "l11", leadName: "Roberto Pinho", phone: "5521991370881", brokerId: null, brokerName: null, brokerSub: "Antes: Rogério dos Santos", accountableBrokerId: "b3", reason: "redistributed", at: at("12:10"), redistributedAfterMinutes: 250, quote: "Olá, tenho interesse e gostaria de uma cotação", notice: { stage: "reassign", at: at("12:10") }, brokerReadAt: null },
  { ...base, leadId: "l7", leadName: "Gustavo Melo", phone: "(21) 98111-2290", brokerId: "b1", brokerName: "Rafael Moura", brokerSub: "Equipe de Carla Souza", accountableBrokerId: "b1", reason: "waiting", at: at("15:00"), waitingMinutes: 30, unansweredCount: 1, quote: "Qual o valor para casal?", notice: { stage: "acknowledge", at: at("15:15") }, brokerReadAt: at("15:20") },
  { ...base, leadId: "l8", leadName: "Juliana Prates", phone: "(21) 97001-4432", brokerId: "b4", brokerName: "Juliana Reis", brokerSub: "Equipe de Paulo Lima", accountableBrokerId: "b4", reason: "waiting", at: at("14:40"), waitingMinutes: 50, unansweredCount: 2, quote: "Tem carência para parto?", notice: { stage: "second_charge", at: at("15:25") }, brokerReadAt: null },
  { ...base, leadId: "l9", leadName: "Roberto Dias", phone: "(21) 99340-1188", brokerId: "b5", brokerName: "Bruno Lima", brokerSub: "Equipe de Paulo Lima", accountableBrokerId: "b5", reason: "waiting", at: at("15:10"), waitingMinutes: 20, unansweredCount: 1, quote: "Olá", notice: { stage: "acknowledge", at: at("15:25") }, brokerReadAt: null },
  { ...base, leadId: "l10", leadName: "Carla Nunes", phone: "(21) 98770-6612", brokerId: "b3", brokerName: "Diego Santos", brokerSub: "Equipe de Paulo Lima", accountableBrokerId: "b3", reason: "waiting", at: at("15:22"), waitingMinutes: 8, unansweredCount: 1, quote: "Quero saber do plano empresarial" },
];

const cases = mergeCases(seeds.map(({ notice, brokerReadAt, ...seed }) => ({ ...seed, notice: notice ?? null, brokerReadAt })));
const waiting = cases.filter((item) => item.reasons.includes("waiting")).map((item) => item.waitingMinutes ?? 0);

export const SEM_RESPOSTA_FIXTURE: AttentionData = {
  settings,
  now: NOW.toISOString(),
  waitingTotal: waiting.length,
  buckets: bucketWaiting(waiting, settings),
  returned: { total: 2, stillWaiting: 1 },
  notAttended: 1,
  redistributed: 1,
  medianReplyMinutes: 38,
  replySample: 41,
  brokers: [
    { brokerId: "b1", name: "Rafael Moura", team: "Equipe de Carla Souza", waitingNow: 3, overThreshold: 5, redistributed: 0, notAttended: 0, returned: 1, unreadNotices: 6, worstMinutes: 310 },
    { brokerId: "b2", name: "Camila Prado", team: "Equipe de Carla Souza", waitingNow: 1, overThreshold: 2, redistributed: 0, notAttended: 0, returned: 1, unreadNotices: 3, worstMinutes: 160 },
    { brokerId: "b4", name: "Juliana Reis", team: "Equipe de Paulo Lima", waitingNow: 1, overThreshold: 1, redistributed: 1, notAttended: 0, returned: 0, unreadNotices: 2, worstMinutes: 242 },
    { brokerId: "b5", name: "Bruno Lima", team: "Equipe de Paulo Lima", waitingNow: 1, overThreshold: 0, redistributed: 0, notAttended: 0, returned: 0, unreadNotices: 1, worstMinutes: 20 },
    { brokerId: "b3", name: "Diego Santos", team: "Equipe de Paulo Lima", waitingNow: 1, overThreshold: 0, redistributed: 0, notAttended: 1, returned: 0, unreadNotices: 0, worstMinutes: 8 },
  ],
  brokerUnits: { b1: "Unidade Centro", b2: "Unidade Centro", b3: "Unidade Barra", b4: "Unidade Barra", b5: "Unidade Barra" },
  cases,
  casesTruncated: false,
};

export function SemRespostaShellScreen() {
  return (
    <AttentionView
      data={SEM_RESPOSTA_FIXTURE}
      period={{ key: "7d", from: "2026-11-24", to: "2026-11-30", error: null }}
      queues={[{ id: "q1", name: "Fila principal" }, { id: "q2", name: "Empresarial" }]}
      queueId={null}
      viewer={{ role: "director", userId: "u-diretor" }}
      preview
    />
  );
}
