import "@/components/arc/venancor-scope.css";

import { notFound } from "next/navigation";

import { CampaignWorkspace } from "@/features/prospecting/components/campaign-workspace";
import { ProspectingListWorkspace } from "@/features/prospecting/components/list-workspace";
import type { CampaignData, CampaignListItem, ListData, TargetView } from "@/features/prospecting/screen";

/**
 * Prévia só em desenvolvimento da Prospecção com dados sintéticos, para conferir contra o artifact "Marketing · Prospecção".
 * /dev/prospeccao-preview?tela=lista|vazia|creditos|prospeccao|buscando|pausada|falhou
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
};
const targets: TargetView[] = [
  { ...base, id: "t1", name: "Clínica Odontológica Sorriso Barra da Tijuca Ltda", sub: "Odontologia · Barra da Tijuca", score: 92, band: "abordar", stage: "to_approve", tab: "to_approve" },
  { ...base, id: "t2", name: "FisioVida Recreio", sub: "Fisioterapia · Recreio dos Bandeirantes", score: 84, band: "abordar", stage: "to_approve", tab: "to_approve", lives: "3 a 14", contactLabel: "Telefone", contactValue: "(21) 3333-1212", whatsapp: null },
  { ...base, id: "t3", name: "Odonto Prime", sub: "Odontologia · Barra da Tijuca", score: 61, band: "revisar", stage: "to_approve", tab: "to_approve", eligibility: "mei", eligibilityLabel: "MEI, regras da operadora", eligibilitySub: "4 anos · MEI", lives: "1 a 3" },
  { ...base, id: "t4", name: "Studio Pilates Recreio", sub: "Fisioterapia · Recreio dos Bandeirantes", score: 48, band: "revisar", stage: "to_approve", tab: "to_approve", eligibility: "young", eligibilityLabel: "CNPJ com menos de 6 meses", eligibilitySub: "2 meses · ME", openedAt: "2026-10-02", openedYear: "2026" },
  { ...base, id: "t5", name: "Clínica Mar Azul", sub: "Odontologia · Barra da Tijuca", score: 44, band: "revisar", stage: "to_approve", tab: "to_approve", eligibility: "unknown", eligibilityLabel: "Sem CNPJ confirmado", eligibilitySub: "Confira na gaveta", lives: "Sem dado", cnpj: null, decisionMaker: null },
  { ...base, id: "t6", name: "Reabilita Fisioterapia", sub: "Fisioterapia · Barra da Tijuca", score: 88, band: "abordar", stage: "approved", tab: "conversation", decidedBy: "Rafael", decidedAt: H(4) },
  { ...base, id: "t7", name: "Dental Office Barra", sub: "Odontologia · Barra da Tijuca", score: 90, band: "abordar", stage: "interested", tab: "interested", leadId: "00000000-0000-0000-0000-000000000000", decidedAt: H(30) },
  { ...base, id: "t8", name: "Clínica Bem Estar", sub: "Fisioterapia · Recreio dos Bandeirantes", score: 70, band: "abordar", stage: "closed", tab: "closed", closedReason: "opt_out" },
];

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
    };
    content = <CampaignWorkspace data={data} />;
  }
  return (
    <main className="arc-venancor" data-skin="diretor" style={{ minHeight: "100dvh", background: "var(--background)" }}>
      {content}
    </main>
  );
}
