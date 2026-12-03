import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import * as schema from "@/shared/db/schema";
import { claimPendingInvitation } from "./invitation-accept-claim";

// The activation notice is downstream of the transaction. Never contact an external channel in this fixture.
vi.mock("@/features/team/broker-account-activation-delivery", () => ({ enqueueBrokerAccountActivationNotice: async () => "not_available" }));

const testUrl = process.env.ERP_TEST_DATABASE_URL;
let db: ReturnType<typeof import("@/shared/db").getDatabase> | null = null;
afterAll(async () => { await db?.$client.end({ timeout: 5 }); });

describe.skipIf(!testUrl)("invitation acceptance against isolated PostgreSQL", () => {
  beforeAll(async () => {
    const url = new URL(testUrl!);
    if (!( ["postgres:", "postgresql:"].includes(url.protocol)
      && ["localhost", "127.0.0.1"].includes(url.hostname)
      && url.port === "5442"
      && url.pathname === "/erp_test"
      && url.username === "erp_test")) {
      throw new Error("Race tests only accept the isolated erp_test database on port 5442.");
    }
    const root = process.env.ERP_TEST_ROOT;
    if (!root) throw new Error("Race tests require ERP_TEST_ROOT provenance marker.");
    const marker = JSON.parse(await fs.readFile(path.join(root, "provenance.json"), "utf8")) as { purpose?: string };
    if (marker.purpose !== "ancorahub-erp-synthetic-tests") throw new Error("Race tests refused an unmarked database.");
    process.env.DATABASE_URL = testUrl;
    process.env.SUPABASE_DB_URL = testUrl;
    delete process.env.DATABASE_SSL;
    const shared = await import("@/shared/db");
    db = shared.getDatabase();
    const result = await db.execute(sql`SHOW data_directory`);
    if (path.resolve(String(result[0].data_directory)).toLowerCase() !== path.resolve(root, "data-erp-test").toLowerCase()) {
      throw new Error("Race tests refused an unexpected PostgreSQL data directory.");
    }
  });

  it("accepts a pending invitation once under two simultaneous calls", async () => {
    if (!db) throw new Error("Isolated test database was not initialized.");
    const tenantId = randomUUID();
    const branchId = randomUUID();
    const userId = randomUUID();
    const profileId = randomUUID();
    const invitationId = randomUUID();
    const now = new Date();
    let ready = 0;
    let release!: () => void;
    const barrier = new Promise<void>((resolve) => { release = resolve; });
    const attempt = (email: string) => (async () => {
      ready += 1;
      if (ready === 2) release();
      await barrier;
      return db!.transaction((tx) => claimPendingInvitation(tx, { id: invitationId, tenantId, email, now }));
    })();

    try {
      await db.insert(schema.tenants).values({ id: tenantId, name: "Empresa sintética", slug: `race-${tenantId}` });
      await db.insert(schema.branches).values({ id: branchId, tenantId, name: "Unidade sintética" });
      await db.insert(schema.user).values({ id: userId, name: "Gestor sintético", email: `manager-${userId}@example.invalid` });
      await db.insert(schema.brokerProfiles).values({ id: profileId, tenantId, branchId, internalCode: `race-${profileId}`, professionalName: "Pessoa sintética", phone: "5511999999999" });
      await db.insert(schema.brokerInvitations).values({ id: invitationId, tenantId, branchId, brokerProfileId: profileId, tokenHash: randomUUID(), expiresAt: new Date(now.getTime() + 60_000), status: "PENDING" });

      const results = await Promise.all([attempt(`a-${invitationId}@example.invalid`), attempt(`b-${invitationId}@example.invalid`)]);
      expect(results.filter(Boolean)).toHaveLength(1);
      const [saved] = await db.select({ status: schema.brokerInvitations.status }).from(schema.brokerInvitations)
        .where(and(eq(schema.brokerInvitations.id, invitationId), eq(schema.brokerInvitations.tenantId, tenantId)));
      expect(saved.status).toBe("ACCEPTED");
    } finally {
      await db.delete(schema.brokerInvitations).where(eq(schema.brokerInvitations.tenantId, tenantId));
      await db.delete(schema.brokerProfiles).where(eq(schema.brokerProfiles.tenantId, tenantId));
      await db.delete(schema.user).where(eq(schema.user.id, userId));
      await db.delete(schema.branches).where(eq(schema.branches.tenantId, tenantId));
      await db.delete(schema.tenants).where(eq(schema.tenants.id, tenantId));
    }
  }, 30_000);

  it("creates exactly one broker in the issuing supervisor's team and unit", async () => {
    if (!db) throw new Error("Isolated test database was not initialized.");
    const { issueSignupLink, signupTeamPreview } = await import("@/features/team/supervisor-signup");
    const { completeOnboardingAction } = await import("./onboarding-actions");
    const tenantId = randomUUID(), branchId = randomUUID(), supervisorId = randomUUID();
    const email = `signup-${tenantId}@example.invalid`;
    const scope = { tenantId, branchId, supervisorId, bond: "interno" } as const;
    try {
      await db.insert(schema.tenants).values({ id: tenantId, name: "Empresa teste", slug: tenantId });
      await db.insert(schema.branches).values({ id: branchId, tenantId, name: "Unidade teste" });
      await db.insert(schema.user).values({ id: supervisorId, name: "Supervisor teste", email: `s-${tenantId}@example.invalid` });
      await db.insert(schema.tenantMemberships).values({ id: randomUUID(), tenantId, branchId, userId: supervisorId, role: "supervisor", jobTitle: "supervisor" });
      const token = await issueSignupLink(scope);
      expect(await signupTeamPreview(token)).toMatchObject({ branchName: "Unidade teste" });
      const form = new FormData();
      for (const [field, value] of Object.entries({
        teamToken: token, tenantId: "wrong", branchId: "wrong", supervisorId: "wrong", role: "director",
        name: "Corretor teste", email, phone: "(21) 90000-1111", birthDate: "1990-01-01", termsAccepted: "on", password: "Teste-de-cadastro-123",
      })) form.set(field, value);
      const results = await Promise.all([completeOnboardingAction({}, form), completeOnboardingAction({}, form)]);
      expect(results.filter(result => result.success), JSON.stringify(results)).toHaveLength(1);
      const members = await db.select({ role: schema.tenantMemberships.role, supervisorId: schema.tenantMemberships.supervisorId,
        branchId: schema.tenantMemberships.branchId }).from(schema.tenantMemberships)
        .where(and(eq(schema.tenantMemberships.tenantId, tenantId), eq(schema.tenantMemberships.role, "broker")));
      expect(members).toEqual([{ role: "broker", branchId, supervisorId }]);
      await expect(signupTeamPreview(token)).rejects.toThrow();
    } finally {
      const created = await db.select({ id: schema.user.id }).from(schema.user).where(eq(schema.user.email, email));
      const ids = [supervisorId, ...created.map(row => row.id)];
      await db.delete(schema.auditLogs).where(inArray(schema.auditLogs.userId, ids));
      await db.delete(schema.termsAcceptances).where(eq(schema.termsAcceptances.tenantId, tenantId));
      await db.delete(schema.userOnboarding).where(eq(schema.userOnboarding.tenantId, tenantId));
      await db.delete(schema.brokerInvitations).where(eq(schema.brokerInvitations.tenantId, tenantId));
      await db.delete(schema.brokerProfiles).where(eq(schema.brokerProfiles.tenantId, tenantId));
      await db.delete(schema.tenantMemberships).where(eq(schema.tenantMemberships.tenantId, tenantId));
      await db.delete(schema.account).where(inArray(schema.account.userId, ids));
      await db.delete(schema.user).where(inArray(schema.user.id, ids));
      await db.delete(schema.verification).where(and(eq(schema.verification.identifier, "supervisor-team-signup"),
        eq(schema.verification.value, JSON.stringify(scope))));
      await db.delete(schema.branches).where(eq(schema.branches.tenantId, tenantId));
      await db.delete(schema.tenants).where(eq(schema.tenants.id, tenantId));
    }
  }, 30_000);
});
