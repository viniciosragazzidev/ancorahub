/**
 * Cor de categoria e ícone de cada etapa do funil (Leads vivo, 29/11/2026, artifact
 * https://claude.ai/artifact/FYBxx3DuupJRvxx5vy2gLK): o tile no cabeçalho da coluna do kanban. Uma cor por etapa;
 * etapas vizinhas com cores diferentes. Perdido fica neutro (não é status de alerta).
 */
import type { ReactNode } from "react";
import { CheckCircle2, FileText, FolderOpen, Handshake, Hourglass, Inbox, MessageCircle, Phone, Search, Send, XCircle } from "@/components/icons";

import type { VivoTone } from "@/components/lite/vivo";

const STAGES: Record<string, { tone: VivoTone; icon: ReactNode }> = {
  new: { tone: "blue", icon: <Inbox aria-hidden="true" /> },
  distributed: { tone: "teal", icon: <Send aria-hidden="true" /> },
  in_contact: { tone: "violet", icon: <MessageCircle aria-hidden="true" /> },
  contacted: { tone: "blue", icon: <Phone aria-hidden="true" /> },
  quote_sent: { tone: "amber", icon: <FileText aria-hidden="true" /> },
  awaiting_reply: { tone: "violet", icon: <Hourglass aria-hidden="true" /> },
  negotiation: { tone: "orange", icon: <Handshake aria-hidden="true" /> },
  documentation_pending: { tone: "pink", icon: <FolderOpen aria-hidden="true" /> },
  under_analysis: { tone: "teal", icon: <Search aria-hidden="true" /> },
  converted: { tone: "teal", icon: <CheckCircle2 aria-hidden="true" /> },
  lost: { tone: "neutral", icon: <XCircle aria-hidden="true" /> },
};

export function liteStageTone(status: string): { tone: VivoTone; icon: ReactNode } {
  return STAGES[status] ?? { tone: "neutral", icon: <Inbox aria-hidden="true" /> };
}
