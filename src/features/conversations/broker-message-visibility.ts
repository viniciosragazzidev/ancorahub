import { sql, type SQL } from "drizzle-orm";

import { schema } from "@/shared/db";

/**
 * Lead redistribuído (02/12/2026): o que o corretor vê do histórico de mensagens do lead.
 *
 * - Mostra a qualificação da IA, isto é, o que veio antes de o lead chegar ao primeiro corretor.
 * - Mostra o que veio depois de o lead chegar a este corretor (a última vez que ele passou a ser o dono).
 * - Esconde o período com o corretor anterior, o que chega no WhatsApp pessoal de outro corretor e o pós-venda
 *   (pesquisa enviada e respostas do cliente no canal da pesquisa).
 *
 * Diretor, gestor e supervisor não usam esta regra: continuam vendo tudo.
 */
export function brokerVisibleMessageCondition(brokerId: string): SQL {
  const m = schema.whatsappMessages;
  const events = schema.leadDistributionEvents;
  const leads = schema.leads;
  const connections = schema.whatsappConnections;
  const outbound = schema.whatsappOutboundMessages;
  const surveys = schema.postSaleSurveys;
  const at = sql`coalesce(${m.sentAt}, ${m.createdAt})`;

  // Troca real de dono (ignora eventos como "whatsapp_opened", em que o dono não muda).
  const ownerChange = sql`${events.tenantId} = ${m.tenantId} and ${events.leadId} = ${m.leadId} and ${events.newOwnerId} is not null and ${events.previousOwnerId} is distinct from ${events.newOwnerId}`;
  const mineSince = sql`coalesce(
    (select max(${events.createdAt}) from ${events} where ${ownerChange} and ${events.newOwnerId} = ${brokerId}),
    (select ${leads.assignedAt} from ${leads} where ${leads.id} = ${m.leadId} and ${leads.corretorId} = ${brokerId})
  )`;
  const firstOwnerAt = sql`(select min(${events.createdAt}) from ${events} where ${ownerChange})`;

  const ownConnection = sql`exists (select 1 from ${connections} where ${connections.id} = ${m.whatsappConnectionId} and ${connections.userId} = ${brokerId})`;
  const otherBrokerConnection = sql`(${m.whatsappConnectionId} is not null and not ${ownConnection})`;

  const timeWindow = sql`(
    ${m.leadId} is null
    or ${mineSince} is null
    or ${at} >= ${mineSince}
    or ${at} < coalesce(${firstOwnerAt}, ${mineSince})
    or ${ownConnection}
  )`;

  const postSaleOutbound = sql`(
    ${m.id} like 'post_sale_outbound_%'
    or exists (select 1 from ${outbound} where ${outbound.purpose} = 'postSaleSurvey' and ${outbound.providerMessageId} = ${m.messageId})
  )`;
  const postSaleReply = sql`(
    ${m.direction} in ('incoming', 'inbound')
    and exists (
      select 1 from ${surveys}
      where ${surveys.tenantId} = ${m.tenantId}
        and ${surveys.leadId} = ${m.leadId}
        and ${surveys.sentAt} is not null
        and ${surveys.channelRef} = coalesce(${m.communicationChannelId}, ${m.wahaNumberId})
        and ${at} >= ${surveys.sentAt}
        and ${at} <= coalesce(${surveys.completedAt}, ${surveys.lastReplyAt}, ${surveys.sentAt}) + interval '10 minutes'
    )
  )`;

  return sql`(${timeWindow} and not ${otherBrokerConnection} and not ${postSaleOutbound} and not ${postSaleReply})`;
}
