import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import { schema } from "@/shared/db";
import { brokerVisibleMessageCondition } from "./broker-message-visibility";
import { loadedLeadMessageScope } from "./loaded-lead-message-scope";

const render = (condition: Parameters<PgDialect["sqlToQuery"]>[0]) => new PgDialect().sqlToQuery(condition);

describe("o que o corretor vê de um lead redistribuído", () => {
  it("corta pelo momento em que o lead chegou a ele e mantém a qualificação da IA de antes do primeiro corretor", () => {
    const { sql, params } = render(brokerVisibleMessageCondition("broker-new"));
    expect(params).toContain("broker-new");
    // Só trocas reais de dono contam (abrir o WhatsApp não muda o dono).
    expect(sql).toContain('"lead_distribution_events"."previous_owner_id" is distinct from "lead_distribution_events"."new_owner_id"');
    expect(sql).toMatch(/select max\("lead_distribution_events"\."created_at"\)/);
    expect(sql).toMatch(/select min\("lead_distribution_events"\."created_at"\)/);
    expect(sql).toContain('"leads"."assigned_at"');
  });

  it("esconde o WhatsApp pessoal de outro corretor e o pós-venda", () => {
    const { sql } = render(brokerVisibleMessageCondition("broker-new"));
    expect(sql).toContain('"whatsapp_connections"."user_id" =');
    expect(sql).toContain("like 'post_sale_outbound_%'");
    expect(sql).toContain("'postSaleSurvey'");
    expect(sql).toContain('"post_sale_surveys"."channel_ref" = coalesce("whatsapp_messages"."communication_channel_id", "whatsapp_messages"."waha_number_id")');
  });

  it("só entra no escopo do /conversas quando quem vê é corretor", () => {
    const leads = [{ id: "lead-1", phone: "21999990000" }];
    const forBroker = render(loadedLeadMessageScope({ message: schema.whatsappMessages, leads, brokerViewerId: "broker-new" })!);
    const forDirector = render(loadedLeadMessageScope({ message: schema.whatsappMessages, leads })!);
    expect(forBroker.sql).toContain("post_sale_outbound_%");
    expect(forDirector.sql).not.toContain("post_sale_outbound_%");
  });
});
