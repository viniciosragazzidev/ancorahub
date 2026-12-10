import "server-only";

import { and, eq, inArray } from "drizzle-orm";
import { getDatabase, schema } from "@/shared/db";
import { postSalePackStatus, POST_SALE_TEMPLATE_PACK, type PostSaleTouch } from "./template-pack";

/** Modelos do pacote aprovados (e iguais ao texto do pacote) em cada número Meta da empresa. */
export async function loadApprovedPackTouches(tenantId: string) {
  const db = getDatabase();
  const [channels, templates] = await Promise.all([
    db.select({ id: schema.communicationChannels.id, wabaId: schema.communicationChannels.wabaId }).from(schema.communicationChannels).where(eq(schema.communicationChannels.tenantId, tenantId)),
    db.select({
      wabaId: schema.metaWhatsAppTemplates.wabaId,
      name: schema.metaWhatsAppTemplates.name,
      status: schema.metaWhatsAppTemplates.status,
      language: schema.metaWhatsAppTemplates.language,
      category: schema.metaWhatsAppTemplates.category,
      bodyText: schema.metaWhatsAppTemplates.bodyText,
      variables: schema.metaWhatsAppTemplates.variablesJson,
      buttons: schema.metaWhatsAppTemplates.buttonsJson,
    }).from(schema.metaWhatsAppTemplates).where(and(eq(schema.metaWhatsAppTemplates.tenantId, tenantId), inArray(schema.metaWhatsAppTemplates.name, POST_SALE_TEMPLATE_PACK.map((template) => template.name)))),
  ]);
  const byWaba = new Map<string, Set<PostSaleTouch>>();
  for (const template of POST_SALE_TEMPLATE_PACK) {
    for (const row of templates.filter((item) => item.name === template.name)) {
      if (postSalePackStatus(template, row) !== "approved") continue;
      const set = byWaba.get(row.wabaId) ?? new Set<PostSaleTouch>();
      set.add(template.touch);
      byWaba.set(row.wabaId, set);
    }
  }
  return new Map(channels.map((channel) => [channel.id, channel.wabaId ? byWaba.get(channel.wabaId) ?? new Set<PostSaleTouch>() : new Set<PostSaleTouch>()]));
}
