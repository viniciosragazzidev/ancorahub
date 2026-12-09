import "server-only";

import { randomUUID } from "node:crypto";

import { and, desc, eq, isNotNull, isNull } from "drizzle-orm";

import type { SaleCatalog } from "@/features/post-sale/conversation-sale-core";
import { getDatabase, schema } from "@/shared/db";

import { catalogAdditions, importedPicks, type KnownCarrier } from "./imported-catalog-core";

export type PrivateRuleCarrier = { id: string; name: string; plans: { id: string; name: string }[] };

/** Operadoras privadas com todos os planos não arquivados, rascunhos inclusive: as regras são só da direção. */
export async function loadPrivateRuleCatalog(tenantId: string): Promise<PrivateRuleCarrier[]> {
  const db = getDatabase();
  const [carriers, plans] = await Promise.all([
    db.select({ id: schema.tenantPrivateCarriers.id, name: schema.tenantPrivateCarriers.name }).from(schema.tenantPrivateCarriers)
      .where(and(eq(schema.tenantPrivateCarriers.tenantId, tenantId), isNull(schema.tenantPrivateCarriers.archivedAt))),
    db.select({ id: schema.tenantPrivatePlans.id, name: schema.tenantPrivatePlans.name, carrierId: schema.tenantPrivatePlans.carrierId }).from(schema.tenantPrivatePlans)
      .where(and(eq(schema.tenantPrivatePlans.tenantId, tenantId), isNull(schema.tenantPrivatePlans.archivedAt))),
  ]);
  return carriers.map((carrier) => ({ ...carrier, plans: plans.filter((plan) => plan.carrierId === carrier.id).map(({ id, name }) => ({ id, name })) }));
}

const SYNC_EVERY_MS = 10 * 60_000;
const lastSync = new Map<string, number>();

/**
 * Cadastra no catálogo privado a operadora, o plano e o tipo que as propostas importadas trouxeram e ainda não estão
 * cadastrados. O plano entra como rascunho (`catalogPending`, igual aos materiais da operadora): aparece nas regras
 * na hora e só chega aos corretores depois que a direção aprova, para um nome mal lido nunca ir para a venda.
 * Roda no máximo a cada 10 minutos por corretora. Devolve quantos itens criou.
 */
export async function syncImportedCatalog(tenantId: string, catalog: SaleCatalog): Promise<number> {
  const now = Date.now();
  if ((lastSync.get(tenantId) ?? 0) > now - SYNC_EVERY_MS) return 0;
  lastSync.set(tenantId, now);
  const db = getDatabase();
  const rows = await db.select({ extracted: schema.commissionRequests.extracted }).from(schema.commissionRequests)
    .where(and(eq(schema.commissionRequests.tenantId, tenantId), isNotNull(schema.commissionRequests.extracted)))
    .orderBy(desc(schema.commissionRequests.createdAt))
    .limit(3000);
  const picks = importedPicks(rows.map((row) => row.extracted));
  if (picks.length === 0) return 0;

  const privateCatalog = await loadPrivateRuleCatalog(tenantId);
  const known: KnownCarrier[] = [
    ...privateCatalog.map((carrier) => ({ name: carrier.name, privateId: carrier.id, plans: carrier.plans })),
    ...catalog.carriers.map((carrier) => ({ name: carrier.name, privateId: null, plans: carrier.plans })),
  ];
  // A mesma operadora no catálogo privado e no da venda: o id privado vale para as duas.
  for (const entry of known) {
    if (entry.privateId) continue;
    const twin = privateCatalog.find((carrier) => carrier.name.trim().toLowerCase() === entry.name.trim().toLowerCase());
    if (twin) Object.assign(entry, { privateId: twin.id, plans: [...entry.plans, ...twin.plans] });
  }

  let created = 0;
  for (const addition of catalogAdditions(picks, known)) {
    let carrierId = addition.privateId;
    if (!carrierId) {
      const id = randomUUID();
      const [inserted] = await db.insert(schema.tenantPrivateCarriers)
        .values({ id, tenantId, name: addition.carrierName, metadata: { aliases: [addition.carrierName], createdFromRequests: true } })
        .onConflictDoNothing()
        .returning({ id: schema.tenantPrivateCarriers.id });
      if (inserted) { carrierId = inserted.id; created += 1; }
      else {
        const [existing] = await db.select({ id: schema.tenantPrivateCarriers.id }).from(schema.tenantPrivateCarriers)
          .where(and(eq(schema.tenantPrivateCarriers.tenantId, tenantId), eq(schema.tenantPrivateCarriers.name, addition.carrierName))).limit(1);
        carrierId = existing?.id ?? null;
      }
    }
    if (!carrierId) continue;
    for (const plan of addition.plans) {
      await db.insert(schema.tenantPrivatePlans).values({
        id: randomUUID(), tenantId, carrierId, name: plan.name, type: plan.type, active: false,
        metadata: { aliases: [plan.name], catalogPending: true, createdFromRequests: true },
      });
      created += 1;
    }
  }
  return created;
}
