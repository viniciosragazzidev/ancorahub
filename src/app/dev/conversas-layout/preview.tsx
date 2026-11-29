"use client";

import { SidebarProvider } from "@/components/ui/sidebar";
import { ConversationsFrame } from "../../(dashboard)/conversas/conversations-frame";
import type { ConversationItem } from "../../(dashboard)/conversas/conversations-workspace";
import { opcoesCorretor, mensagemSemConversasDoCorretor } from "@/features/conversations/corretor-filtro-regras";

/** Dados falsos com o mesmo formato da central real. Nenhum dado de cliente verdadeiro. */
const AGORA = new Date("2026-11-12T15:00:00Z").toISOString();

function conversa(id: string, nome: string, corretorId: string, corretorNome: string, texto: string): ConversationItem {
  return {
    id, nome, telefone: "+55 21 99999-0000", email: null, status: "contacted", origem: "meta",
    branchId: "u1", queueName: null, corretorId, corretorNome, branchName: "Unidade Exemplo",
    consentimentoLgpd: true, createdAt: AGORA, stageEnteredAt: AGORA, planName: null, carrierName: null,
    latestMessage: { body: texto, direction: "incoming", sentAt: AGORA },
    messages: [{ id: `${id}-m1`, body: texto, direction: "incoming", sentAt: AGORA } as never],
    messageCount: 1, hasIncoming: true, documents: [], aiConversation: null, tags: [],
  } as unknown as ConversationItem;
}

const LEADS = [
  conversa("l1", "Ana Exemplo", "c1", "Ana Corretora", "Oi, quero saber o valor do plano."),
  conversa("l2", "Bruno Exemplo", "c2", "Bruno Corretor", "Pode me mandar a proposta?"),
  conversa("l3", "Diego Exemplo", "c4", "Diego Corretor", "Obrigado, aguardo o retorno."),
];

const CORRETORES = [
  { id: "c1", nome: "Ana Corretora", conversas: 14 },
  { id: "c2", nome: "Bruno Corretor", conversas: 9 },
  { id: "c3", nome: "Carla Corretora", conversas: 0 },
  { id: "c4", nome: "Diego Corretor", conversas: 23 },
];

export function ConversasLayoutPreview({ estado }: { estado: string }) {
  const aplicado = estado === "aplicado" ? "c2" : "";
  const listaVisivel = aplicado ? LEADS.filter((lead) => lead.corretorId === aplicado) : LEADS;
  const mensagemVazia = mensagemSemConversasDoCorretor(listaVisivel.length, Boolean(aplicado));
  return (
    <SidebarProvider>
    <ConversationsFrame
      role="director"
      branches={[{ id: "u1", name: "Unidade Exemplo" }]}
      conversations={listaVisivel}
      leadTags={[]}
      canManageTags={false}
      officialBrokerEnabled={false}
      officialBrokerDeliveryChannel="meta"
      officialBrokerConversations={[]}
      canSeeBrokerTab
      currentTab="leads"
      leadsCount={listaVisivel.length}
      officialBrokerTab={false}
      filtroCorretor={{ opcoes: opcoesCorretor(CORRETORES), selecionado: aplicado, mensagemVazia }}
    />
    </SidebarProvider>
  );
}
