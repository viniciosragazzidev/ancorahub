import "@/components/arc/venancor-scope.css";

import { notFound } from "next/navigation";

import { CampaignWorkspace } from "@/features/prospecting/components/campaign-workspace";
import { ProspectingListWorkspace } from "@/features/prospecting/components/list-workspace";
import type { ConversationMessage } from "@/features/prospecting/outreach-actions";
import type { CampaignData, CampaignListItem, ListData, TargetOutreach, TargetView } from "@/features/prospecting/screen";

/**
 * Prévia só em desenvolvimento da Prospecção com dados sintéticos, para conferir contra o artifact "Marketing · Prospecção".
 * /dev/prospeccao-preview?tela=lista|vazia|creditos|prospeccao|buscando|pausada|falhou|sem-abordagem|desconectado
 */
const H = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
const credits = { used: 412, limit: 1000, renewsOn: "1º de janeiro" };

const campaigns: CampaignListItem[] = [
  { id: "c1", name: "Clínicas na Barra e no Recreio", subtitle: "Odontologia, fisioterapia · 5 a 49 funcionários", status: "ready", progressPct: 100, companies: 214, toApprove: 38, interested: 6, credits: 180, updatedAt: H(2) },
  { id: "c2", name: "Escritórios de contabilidade no Centro", subtitle: "Contabilidade · até 9 funcionários", status: "searching", progressPct: 62, companies: 97, toApprove: 21, interested: 0, credits: 96, updatedAt: H(0.05) },
  { id: "c3", name: "Academias e estúdios na Tijuca, Grajaú e Vila Isabel", subtitle: "Academia, pilates · todas", status: "paused", progressPct: 40, companies: 58, toApprove: 4, interested: 1, credits: 74, updatedAt: H(30) },
  { id: "c4", name: "Restaurantes em Botafogo", subtitle: "Restaurante · 5 a 49 funcionários", status: "failed", progressPct: 18, companies: 12, toApprove: 0, interested: 0, credits: 22, updatedAt: H(50) },
  { id: "c5", name: "Salões no Leblon", subtitle: "Salão de beleza · todas", status: "closed", progressPct: 100, companies: 140, toApprove: 0, interested: 9, credits: 160, updatedAt: H(400) },
];

const base: Omit<TargetView, "id" | "name" | "sub" | "score" | "band" | "stage" | "tab"> = {
  lives: "16 a 78", livesDetail: "16 a 78 (10 a 49 titulares, sócios incluídos)", eligibility: "eligible", eligibilityLabel: "Pode contratar", eligibilitySub: "12 anos · EPP",
  contactLabel: "WhatsApp do site", contactValue: "(21) 98765-4321", closedReason: null, cnpj: "11.222.333/0001-81", openedYear: "2014", openedAt: "2014-03-01", sizeText: "Pequeno porte (EPP)",
  decisionMaker: "Ana Paula de Albuquerque Souza, sócia-administradora", hiring: true, planBenefit: false, whatsapp: "(21) 98765-4321", phone: "(21) 3333-4444", email: "contato@sorrisobarra.com.br", website: "https://www.sorrisobarra.com.br/",
  why: "Pode contratar plano PME, de 10 a 49 pessoas, sócia que decide identificada, WhatsApp no site e está contratando.",
  message: "Oi, tudo bem? Aqui é a Sasá, da Âncora Saúde. Vi que a Clínica Sorriso Barra cresceu. Vocês já oferecem plano de saúde à equipe? Posso mandar uma simulação PME sem compromisso.",
  decidedBy: null, decidedAt: null, remindAt: null, leadId: null, readAt: H(3),
  outreach: { status: null, error: null, situation: null, lastText: "", lastAt: null, lastInboundAt: null, alert: null, takenOverBy: null, takenOverById: null, takenOverAt: null, meeting: null, meetingOwner: null, meetingOwnerId: null, meetingConfirmedBy: null, meetingConfirmedAt: null },
};
const o = (x: Partial<TargetOutreach>): TargetOutreach => ({ ...base.outreach, ...x });
const meetAt = "2026-12-17T17:00:00.000Z";
const targets: TargetView[] = [
  { ...base, id: "t1", name: "Clínica Odontológica Sorriso Barra da Tijuca Ltda", sub: "Odontologia · Barra da Tijuca", score: 92, band: "abordar", stage: "to_approve", tab: "to_approve" },
  { ...base, id: "t2", name: "FisioVida Recreio", sub: "Fisioterapia · Recreio dos Bandeirantes", score: 84, band: "abordar", stage: "to_approve", tab: "to_approve", lives: "3 a 14", contactLabel: "Telefone", contactValue: "(21) 3333-1212", whatsapp: null },
  { ...base, id: "t3", name: "Odonto Prime", sub: "Odontologia · Barra da Tijuca", score: 61, band: "revisar", stage: "to_approve", tab: "to_approve", eligibility: "mei", eligibilityLabel: "MEI, regras da operadora", eligibilitySub: "4 anos · MEI", lives: "1 a 3" },
  { ...base, id: "t4", name: "Studio Pilates Recreio", sub: "Fisioterapia · Recreio dos Bandeirantes", score: 48, band: "revisar", stage: "to_approve", tab: "to_approve", eligibility: "young", eligibilityLabel: "CNPJ com menos de 6 meses", eligibilitySub: "2 meses · ME", openedAt: "2026-10-02", openedYear: "2026" },
  { ...base, id: "t5", name: "Clínica Mar Azul", sub: "Odontologia · Barra da Tijuca", score: 44, band: "revisar", stage: "to_approve", tab: "to_approve", eligibility: "unknown", eligibilityLabel: "Sem CNPJ confirmado", eligibilitySub: "Confira na gaveta", lives: "Sem dado", cnpj: null, decisionMaker: null },
  { ...base, id: "t6", name: "Grupo Epicus Outlier Clínica Integrada Ltda.", sub: "Odontologia · Barra da Tijuca", score: 90, band: "abordar", stage: "in_conversation", tab: "conversation", outreach: o({ status: "replied", situation: { label: "Respondeu", tone: "ok", ring: false }, lastText: "Sasá: Combinado. Tenho quinta às 14h ou sexta às 10h. Qual fica melhor para a Renata?", lastAt: H(0.1), lastInboundAt: H(0.12) }) },
  { ...base, id: "t9", name: "Reabilita Fisioterapia", sub: "Fisioterapia · Recreio dos Bandeirantes", score: 86, band: "abordar", stage: "in_conversation", tab: "conversation", outreach: o({ status: "replied", alert: "wants_person", situation: { label: "Quer uma pessoa", tone: "warn", ring: false }, lastText: "\"Quem é o responsável por isso aí?\"", lastAt: H(0.4), lastInboundAt: H(0.4) }) },
  { ...base, id: "t10", name: "Consultório Dra. Mariana Albuquerque de Souza", sub: "Clínica médica · Barra da Tijuca", score: 78, band: "abordar", stage: "in_conversation", tab: "conversation", outreach: o({ status: "sent", situation: { label: "Enviada", tone: "sec", ring: true }, lastText: "Sem resposta ainda", lastAt: H(3) }) },
  { ...base, id: "t11", name: "Clínica Sorriso Barra", sub: "Odontologia · Barra da Tijuca", score: 74, band: "abordar", stage: "in_conversation", tab: "conversation", outreach: o({ status: "reminded", situation: { label: "Lembrete enviado", tone: "sec", ring: true }, lastText: "Sem resposta em 3 dias", lastAt: H(26) }) },
  { ...base, id: "t12", name: "Instituto Movimento", sub: "Fisioterapia · Barra da Tijuca", score: 72, band: "abordar", stage: "approved", tab: "conversation", decidedBy: "Rafael", decidedAt: H(4), outreach: o({ situation: { label: "Na fila", tone: "muted", ring: true }, lastText: "Sai hoje até 18h" }) },
  { ...base, id: "t13", name: "Odonto Prime Recreio", sub: "Odontologia · Recreio dos Bandeirantes", score: 70, band: "abordar", stage: "approved", tab: "conversation", outreach: o({ status: "failed", error: "O número não tem WhatsApp", situation: { label: "Não enviou", tone: "bad", ring: false }, lastText: "O número não tem WhatsApp" }) },
  { ...base, id: "t7", name: "Dental Office Barra", sub: "Odontologia · Barra da Tijuca", score: 90, band: "abordar", stage: "interested", tab: "interested", lives: "22 a 45", outreach: o({ status: "replied", meeting: { at: meetAt, short: "Qui 17 dez, 14h", long: "quinta, 17 dez, 14h", mode: "video", contactName: "Renata Lopes", contactRole: "RH", summary: "Ainda não oferecem plano. São 14 pessoas e querem ver valores. A Renata decide junto com o sócio.", livesHint: "14 funcionários, disse a empresa", bookedAt: H(0.3) } }) },
  { ...base, id: "t14", name: "Reabilita Fisio Centro", sub: "Fisioterapia · Recreio dos Bandeirantes", score: 80, band: "abordar", stage: "interested", tab: "interested", lives: "16 a 32", leadId: "00000000-0000-0000-0000-000000000000", outreach: o({ meeting: { at: "2026-12-21T13:00:00.000Z", short: "Seg 21 dez, 10h", long: "segunda, 21 dez, 10h", mode: "call", contactName: "Paulo", contactRole: "sócio", summary: "", livesHint: null, bookedAt: H(20) }, meetingOwner: "Rafael Moreira", meetingOwnerId: "u1", meetingConfirmedBy: "Vinícius", meetingConfirmedAt: H(19) }) },
  { ...base, id: "t8", name: "Clínica Bem Estar", sub: "Fisioterapia · Recreio dos Bandeirantes", score: 70, band: "abordar", stage: "closed", tab: "closed", closedReason: "opt_out", outreach: o({ status: "replied" }) },
];

const M = (id: string, from: ConversationMessage["from"], body: string, h: number): ConversationMessage => ({ id, from, author: from === "sasa" ? "Sasá" : from === "pessoa" ? "Larissa Prado" : "", body, at: H(h) });
const previewMessages: Record<string, ConversationMessage[]> = {
  t6: [
    M("m1", "sasa", "Oi, tudo bem? É da Clínica Epicus? Aqui é a Sasá, da Âncora Saúde. Ajudo empresas aqui do Rio a oferecer plano de saúde para a equipe com preço de plano empresarial. Vocês já têm plano para o time?", 24),
    M("m2", "empresa", "Oi! Ainda não temos. Somos 14 aqui, dá pra ver valores?", 0.3),
    M("m3", "sasa", "Dá sim! Com 14 pessoas vocês já entram em plano PME com preço melhor que o individual. Uma conversa de 15 minutos resolve. Prefere ligação ou vídeo?", 0.28),
    M("m4", "empresa", "Vídeo. Fala com a Renata, ela que cuida do RH.", 0.15),
    M("m5", "sasa", "Combinado. Tenho quinta às 14h ou sexta às 10h. Qual fica melhor para a Renata?", 0.12),
    { ...M("m6", "pessoa", "Oi, tudo bem? Aqui é a Camila, da Corretora Âncora Saúde. Mandei uma mensagem para vocês da Clínica Epicus sobre plano de saúde para a equipe. Se fizer sentido, me responde por aqui que eu te explico tudo em 15 minutos. Um abraço!", 0.1), audio: true },
  ],
  t8: [M("o1", "empresa", "Não tenho interesse, pode tirar meu número.", 5), M("o2", "sasa", "Tudo bem, não mando mais mensagens. Obrigada!", 5)],
};

export default async function ProspeccaoPreview({ searchParams }: { searchParams: Promise<{ tela?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  const tela = (await searchParams).tela ?? "lista";
  let content: React.ReactNode;
  if (tela === "lista" || tela === "vazia" || tela === "creditos") {
    const data: Extract<ListData, { available: true }> = {
      available: true,
      campaigns: tela === "vazia" ? [] : campaigns,
      credits: tela === "creditos" ? { ...credits, used: 860 } : credits,
      toApproveTotal: 63,
    };
    content = <ProspectingListWorkspace data={data} />;
  } else {
    const status = tela === "buscando" ? "searching" : tela === "pausada" ? "paused" : tela === "falhou" ? "failed" : "ready";
    const data: Extract<CampaignData, { found: true }> = {
      available: true,
      found: true,
      campaign: { id: "c1", name: "Clínicas na Barra e no Recreio", subtitle: "Odontologia, fisioterapia · Barra da Tijuca, Recreio · 5 a 49 funcionários", status, progressPct: 62, sitesDone: 133, sitesTotal: 214, error: status === "failed" ? "A busca parou por erro no serviço de mapas." : null, stopReason: null, pausedAt: H(30), createdAt: H(52), createdBy: "Vinícius", creditsSpent: 180, creditLimit: 200 },
      credits,
      numbers: { found: 214, withCnpj: 151, toApprove: 5, toApproveHigh: 2, conversation: 1, repliedToday: 1, interested: 1, interestedLives: 24 },
      targets,
      outreach: {
        settings: { enabled: tela !== "sem-abordagem", wahaNumberId: "n1", window: "weekdays_9_18", dailyLimit: 20, slots: { "1": "10-12,14-17", "2": "14-17", "3": "10-12", "4": "10-12,14-17", "5": null }, enabledAt: H(30), enabledBy: "u1" },
        configured: tela !== "sem-abordagem",
        numbers: [{ id: "n1", label: "Âncora Comercial", phone: "(21) 97003-4925", connected: tela !== "desconectado", paused: false }],
        number: { label: "Âncora Comercial", phone: "(21) 97003-4925", connected: tela !== "desconectado", paused: false },
        sentToday: 8,
        windowLabel: "Dia útil, 9h às 18h",
        nextSend: "Sai hoje até 18h",
      },
      team: [
        { id: "u1", name: "Rafael Moreira", role: "Corretor", busy: [] },
        { id: "u2", name: "Larissa Prado", role: "Gestor", busy: [] },
        { id: "u3", name: "Bruno Tavares", role: "Corretor", busy: [meetAt] },
      ],
    };
    content = <CampaignWorkspace data={data} myId="u2" previewMessages={previewMessages} />;
  }
  return (
    <main className="arc-venancor" data-skin="diretor" style={{ minHeight: "100dvh", background: "var(--background)" }}>
      {content}
    </main>
  );
}
