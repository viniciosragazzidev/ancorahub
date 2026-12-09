export type LeadWorkspaceItem = {
  id: string;
  nome: string;
  telefone: string;
  status: string;
  qualificationStatus: string;
  qualificationState?: string | null;
  distributionStatus?: string;
  origem: string;
  email?: string | null;
  sourceChannel?: string | null;
  sourceCampaign: string | null;
  sourceMetadata?: unknown;
  /** Tags the team put on this lead's conversation. */
  tags?: { id: string; name: string; colorHue: number }[];
  tipo: string;
  /** Valor mensal em reais mostrado no funil. */
  monthlyValue?: string | number | null;
  /** Quantidade de vidas associada ao valor mensal atual. */
  livesCount?: number | null;
  /** Fonte formal impede a edição do snapshot por cima da proposta/venda vigente. */
  commercialValueSource?: "sale" | "proposal" | "lead" | null;
  createdAt: string;
  assignedAt: string | null;
  stageEnteredAt: string | null;
  serviceStartedAt: string | null;
  firstContactAt: string | null;
  /** Último contato (com o cliente esperando, a última resposta da equipe) ou 1º contato; vem da consulta de /leads. */
  lastContactAt?: string | null;
  /** Prazo da próxima tarefa aberta no futuro (retorno marcado); só na visão Esfriando. */
  nextOpenTaskDueAt?: string | null;
  /** Cliente esperando resposta; só na visão "Esperando resposta". */
  waiting?: { waitingMinutes: number; unansweredCount: number; customerQuote: string | null; clockStartedAt: string; urgent: boolean } | null;
  corretorId: string | null;
  corretorNome: string | null;
  isPlantaoAtivo?: boolean;
  returnedUnaccepted?: boolean;
  isManagementInvestigation?: boolean;
  /** Entrou na carteira pelo Call Âncora. */
  isCallAncora?: boolean;
  /** Lead da lista interna da equipe (importado pela supervisão). */
  isTeamList?: boolean;
  branchId: string | null;
  branchName: string | null;
  qualificationDetails?: Record<string, unknown> | null;
  queueId?: string | null;
  queueName?: string | null;
  queueColorHue?: number | null;
  distributionRemovalReason?: string | null;
  distributionRemovalNote?: string | null;
};
