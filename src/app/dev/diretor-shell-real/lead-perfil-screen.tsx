/**
 * Prévia do perfil do lead 1:1 (28/11/2026), montada no servidor como a página real: /dev/diretor-shell-real?tela=lead-perfil.
 * Dados de exemplo; as peças com regra própria (tarefas, documentos, supervisão) aparecem como cartões simples.
 */
import { LeadPerfil1a1 } from "@/app/(dashboard)/leads/[id]/lead-perfil-1a1";
import type { TimelineEvent } from "@/app/(dashboard)/leads/[id]/lead-perfil-1a1-client";

const now = new Date("2026-11-28T15:30:00-03:00");
const at = (iso: string) => new Date(iso);
const box = (title: string, text: string) => (
  <section style={{ padding: "18px 20px", border: "1px solid rgb(16 16 40 / 0.08)", borderRadius: "1.5rem", background: "var(--surface)", display: "grid", gap: 8 }}>
    <h3 style={{ margin: 0, fontSize: 16, fontWeight: 500 }}>{title}</h3>
    <p style={{ margin: 0, fontSize: 14, color: "var(--text-secondary)" }}>{text}</p>
  </section>
);
const actionButton = (label: string, danger = false) => <button type="button" style={{ minHeight: 44, padding: "0 18px", borderRadius: 9999, border: "1px solid var(--border)", background: "var(--surface)", font: "inherit", fontSize: 14, fontWeight: 500, color: danger ? "var(--danger)" : "var(--foreground)", textAlign: "left" }}>{label}</button>;

const events: TimelineEvent[] = [
  { id: "1", type: "msg", label: "Mariana Souza Lima", text: "Oi! A carência para parto é de quanto tempo nessa Amil?", at: "2026-11-28T09:12:00-03:00", by: null, dir: "in" },
  { id: "2", type: "task", label: "Tarefa criada", text: "Enviar cotação Amil S380 · prazo 28/11 às 16:00", at: "2026-11-27T18:40:00-03:00", by: "Vitória Augusto" },
  { id: "3", type: "msg", label: "Vitória Augusto", text: "Perfeito, Mariana! Vou montar a cotação para vocês três e te mando amanhã.", at: "2026-11-27T18:31:00-03:00", by: null, dir: "out" },
  { id: "4", type: "note", label: "Nota", text: "Cliente prefere rede na Tijuca. Marido tem plano da empresa até dezembro.", at: "2026-11-27T17:02:00-03:00", by: "Vitória Augusto" },
  { id: "5", type: "stage", label: "Etapa", text: "Distribuído → Em atendimento", at: "2026-11-26T14:12:00-03:00", by: "Vitória Augusto" },
  { id: "6", type: "assign", label: "Atribuição", text: "Atribuído a Vitória Augusto pelo plantão Presencial · Tarde", at: "2026-11-26T14:08:00-03:00", by: null },
  { id: "7", type: "system", label: "Aviso do sistema", text: "Qualificado pela IA: 3 vidas, familiar com obstetrícia, urgência alta", at: "2026-11-26T14:07:00-03:00", by: null },
];

export function LeadPerfilShellScreen() {
  return (
    <main style={{ display: "contents" }}>
      <LeadPerfil1a1
        now={now}
        temperature="hot"
        queueName="Fila PF · Renan"
        dutyScheduleName="Presencial · Tarde"
        firstContactAt={at("2026-11-26T14:12:00-03:00")}
        assignedAt={at("2026-11-26T14:08:00-03:00")}
        lastMessage={{ at: at("2026-11-28T09:12:00-03:00"), fromClient: true }}
        nextTask={{ title: "Enviar cotação Amil S380", dueAt: at("2026-11-28T16:00:00-03:00") }}
        quotesCount={1}
        events={events}
        canWriteNote
        isManagement
        whatsappHref="https://wa.me/5521998764410"
        backHref="/leads"
        lead={{
          id: "11111111-1111-4111-8111-111111111111", nome: "Mariana Souza Lima", telefone: "(21) 99876-4410", email: "mariana.lima@gmail.com",
          status: "in_contact", tipo: "PF", origem: "webhook", sourceCampaign: "PF Família · Novembro", sourceAd: "Vídeo mãe e filho", sourceForm: null,
          sourceChannel: "meta_lead_ads", sourceMetadata: null, capturedAt: at("2026-11-26T14:06:00-03:00"), createdAt: at("2026-11-26T14:06:00-03:00"),
          metaCampaignId: "1203", metaAdId: "8841", metaFormId: "77", branchNome: "Matriz 20º Andar", corretorNome: "Vitória Augusto", corretorId: "u-1",
          motivoPerda: null, lossCategory: null,
        }}
        meta={{ campaignName: "PF Família · Novembro", adName: "Vídeo mãe e filho", formName: "Cotação família", entry: "form", adsLabel: null, tipoCnpj: null, tipoPlano: "Familiar", tipoPlanoStatus: null, operadora: null, productLabel: "Plano familiar" }}
        qualification={{ numberOfLives: "3", individualAges: "34, 36 e 6", beneficiaries: [{ age: 34, relation: "titular", text: null }, { age: 36, relation: "conjuge", text: null }, { age: 6, relation: "filho", text: null }], neighborhood: "Tijuca", currentPlan: "Nenhum", resumoNecessidade: "Quer um plano familiar com obstetrícia e boa rede na Tijuca. Precisa começar em dezembro." }}
        formData={{}}
        publicFormAnswers={null}
        canSeePersonalData
        shouldMask={false}
        viewerRole="director"
        maskedPhone="(21) 9****-4410"
        maskedEmail="m***@gmail.com"
        stageRank={4}
        defaultTab="service"
        documentsCount={2}
        openTasksCount={2}
        canAccessConversas
        sla={{ urgent: false, label: "Prazo em acompanhamento" }}
        slots={{
          actions: <>{actionButton("Mudar etapa")}{actionButton("Qualificar manualmente")}{actionButton("Registrar venda")}{actionButton("Excluir lead", true)}</>,
          nextBestAction: box("Próximo passo", "Responder a dúvida sobre a carência e mandar a cotação da Amil para 3 vidas."),
          supervision: box("Novo corretor", "Escolha um corretor ativo da unidade do lead e confirme a redistribuição."),
          insight: null,
          commercial: box("Cotações", "Amil S380 · R$ 1.284,90/mês · enviada ontem"),
          startQualification: null,
          person: box("Titular", "Mariana Souza Lima · 34 anos"),
          beneficiaries: box("Beneficiários", "Cônjuge (36) e filho (6)"),
          chat: box("Conversa", "As mensagens do WhatsApp aparecem aqui."),
          documents: box("Documentos", "RG e comprovante de residência enviados; faltam 3."),
          timeline: null,
          tasks: box("Tarefas", "Enviar cotação Amil S380 · hoje às 16:00"),
        }}
      />
    </main>
  );
}
