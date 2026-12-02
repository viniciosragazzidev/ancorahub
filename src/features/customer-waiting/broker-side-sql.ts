import { sql } from "drizzle-orm";

/**
 * Mensagem no WhatsApp do corretor (02/12/2026): a conexão pessoal dele (WAHA) ou um canal oficial que é dele.
 * A vigia "Ninguém fica sem resposta" só olha o número da empresa (o de qualificação): o cliente respondendo o
 * corretor no WhatsApp dele não abre espera, não avisa ninguém e não tira o lead do corretor.
 * `alias` é o apelido da tabela whatsapp_messages na consulta (sempre uma constante do código).
 */
export function onBrokerWhatsappSql(alias: string) {
  const message = sql.raw(alias);
  return sql`(${message}.whatsapp_connection_id is not null or exists (
    select 1 from communication_channels broker_cc
    where broker_cc.id = ${message}.communication_channel_id
      and (broker_cc.owner_user_id is not null or broker_cc.channel_type = 'broker')
  ))`;
}
