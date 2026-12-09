import { schema } from "@/shared/db";
import type { ColumnMap, SortMap } from "@/shared/data-table/drizzle-filters";

export type LeadRow = {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  status: string;
  source: string;
  /** Set when the lead came in through WhatsApp (the coexistence number / click-to-WhatsApp ads). */
  whatsappEntry?: { label: string | null } | null;
  /** Tags the team put on this lead's conversation. */
  tags?: { id: string; name: string; colorHue: number }[];
  planType: string;
  lives: number;
  city: string | null;
  state: string | null;
  assignedBrokerName: string | null;
  /** Id (usuário) do corretor responsável: o nome vira link para o perfil. */
  assignedBrokerId?: string | null;
  isPlantaoAtivo: boolean;
  returnedUnaccepted?: boolean;
  isManagementInvestigation?: boolean;
  /** Lead da lista interna da equipe (importado pela supervisão). */
  isTeamList?: boolean;
  /** Entrou na carteira pelo Call Âncora (assignmentSource = call_ancora). */
  isCallAncora?: boolean;
  branchName: string | null;
  qualificationStatus: string | null;
  queueName: string | null;
  queueColorHue: number | null;
  createdAt: Date;
  updatedAt: Date;
  /** Valor mensal da proposta (hover card do nome). */
  monthlyValue?: string | number | null;
  /** Vidas da proposta atual (hover card do nome). */
  livesCount?: number | null;
  /** Último movimento conhecido: troca de etapa, primeiro contato ou atribuição (hover card do nome). */
  lastActivityAt?: Date | null;
};

export const leadsColumnMap: ColumnMap<LeadRow> = {
  name: { column: schema.leads.nome },
  phone: { column: schema.leads.telefone },
  email: { column: schema.leads.email },
  status: { column: schema.leads.status },
  source: { column: schema.leads.origem },
  planType: { column: schema.leads.tipo },
  qualificationStatus: { column: schema.leads.qualificationStatus },
};

export const leadsSortMap: SortMap<LeadRow> = {
  name: { column: schema.leads.nome },
  status: { column: schema.leads.status },
  planType: { column: schema.leads.tipo },
  createdAt: { column: schema.leads.createdAt },
  updatedAt: { column: schema.leads.updatedAt },
};
