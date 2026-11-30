/** Telas da Onda 10 na moldura real: ?tela=<chave> escolhe a tela e a rota que o menu marca. Só desenvolvimento. */
import type { ReactNode } from "react";

import { DrillShellScreen } from "./onda3-screens";
import { ArquivadosShellScreen, ClientesShellScreen, VisaoConversasShellScreen, VisaoLeadsShellScreen } from "./onda10-screens";
import { SemRespostaShellScreen } from "./sem-resposta-screen";
import { AgenteShellScreen, AgentesShellScreen } from "./agentes-screen";

export const ONDA10_SCREENS: Record<string, { path: string; render: () => ReactNode }> = {
  clientes: { path: "/clientes", render: () => <ClientesShellScreen /> },
  arquivados: { path: "/leads/arquivados", render: () => <ArquivadosShellScreen /> },
  "sem-resposta": { path: "/leads/sem-resposta", render: () => <SemRespostaShellScreen /> },
  agentes: { path: "/ia/agentes", render: () => <AgentesShellScreen /> },
  agente: { path: "/ia/agentes", render: () => <AgenteShellScreen /> },
  "drill-painel": { path: "/dashboard/drill/stale-negotiations", render: () => <DrillShellScreen /> },
  "visao-conversas": { path: "/conversas/dashboard", render: () => <VisaoConversasShellScreen /> },
  "visao-leads": { path: "/leads/dashboard", render: () => <VisaoLeadsShellScreen /> },
};
