import "server-only";

import { createHash, randomBytes, randomUUID } from "node:crypto";
import { and, eq, gt, sql } from "drizzle-orm";
import { z } from "zod";

import { FEATURE_FLAGS, getFeatureFlag } from "@/features/system-settings/queries";
import { requireCargoCapability } from "@/shared/auth/authorization";
import { getDatabase, schema, type DatabaseExecutor } from "@/shared/db";
import { assertBrokerRegistrationAvailable, brokerRegistrationInput } from "./broker-registration";
import { createBrokerInvitation, generateNextInternalCode } from "./onboarding-helpers";

const namespace = "supervisor-team-signup";
const validityMs = 72 * 60 * 60 * 1000;
const scopeSchema = z.object({
  tenantId: z.string().min(1), branchId: z.string().min(1), supervisorId: z.string().min(1),
  bond: z.enum(["interno", "externo"]),
});
type Scope = z.infer<typeof scopeSchema>;
const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
// O link vale para vários corretores até vencer (pedido de 10/12/2026): cada cadastro só lê o link, não o apaga.
const unavailable = "Este link expirou ou a equipe está indisponível. Peça um novo link ao supervisor.";

export async function signupEnabled() {
  return (await getFeatureFlag(FEATURE_FLAGS.SUPERVISOR_TEAM_SIGNUP)) === "true"
    && (await getFeatureFlag(FEATURE_FLAGS.SUPERVISOR_MANAGEMENT_SHELL)) === "true";
}

function recordId(token: string) {
  return namespace + ":" + createHash("sha256").update(token).digest("hex");
}

async function activeTeam(db: DatabaseExecutor, scope: Scope, lock: boolean) {
  const m = schema.tenantMemberships;
  const query = db.select({
    tenantName: schema.tenants.name, branchName: schema.branches.name,
    role: m.role, jobTitle: m.jobTitle, customRoleId: m.customRoleId,
  }).from(m)
    .innerJoin(schema.user, eq(schema.user.id, m.userId))
    .innerJoin(schema.tenants, eq(schema.tenants.id, m.tenantId))
    .innerJoin(schema.branches, and(eq(schema.branches.tenantId, m.tenantId), eq(schema.branches.id, m.branchId)))
    .where(and(eq(m.tenantId, scope.tenantId), eq(m.userId, scope.supervisorId), eq(m.branchId, scope.branchId),
      eq(m.role, "supervisor"), eq(m.status, "active"), eq(schema.user.active, true), eq(schema.user.status, "active"),
      eq(schema.tenants.status, "active"), eq(schema.branches.status, "active"))).limit(1);
  const [team] = await (lock ? query.for("update") : query);
  if (!team) throw new Error(unavailable);
  await requireCargoCapability({ ...team, tenantId: scope.tenantId }, "convidar_corretor");
  return { tenantName: team.tenantName, branchName: team.branchName };
}

export async function issueSignupLink(scope: Scope) {
  scopeSchema.parse(scope);
  if (!(await signupEnabled())) throw new Error("O cadastro por link está desativado.");
  const token = randomBytes(32).toString("base64url");
  await getDatabase().transaction(async (tx) => {
    await activeTeam(tx, scope, true);
    await tx.insert(schema.verification).values({
      id: recordId(token), identifier: namespace, value: JSON.stringify(scope), expiresAt: new Date(Date.now() + validityMs),
    });
    await tx.insert(schema.auditLogs).values({ id: randomUUID(), userId: scope.supervisorId,
      entidade: "supervisor_team", entidadeId: scope.branchId, acao: "gerou_link_cadastro_corretor" });
  });
  return token;
}

async function readScope(db: DatabaseExecutor, token: string, lock: boolean) {
  if (!tokenSchema.safeParse(token).success || !(await signupEnabled())) throw new Error(unavailable);
  const table = schema.verification;
  const where = and(eq(table.id, recordId(token)), eq(table.identifier, namespace), gt(table.expiresAt, new Date()));
  // No cadastro a linha fica travada: dois corretores ao mesmo tempo entram um depois do outro.
  const query = db.select({ value: table.value }).from(table).where(where).limit(1);
  const [row] = lock ? await query.for("update") : await query;
  if (!row) throw new Error(unavailable);
  return scopeSchema.parse(JSON.parse(row.value));
}

export async function signupTeamPreview(token: string) {
  const db = getDatabase();
  return activeTeam(db, await readScope(db, token, false), false);
}

export async function claimSignupLink(tx: DatabaseExecutor, token: string, rawRegistration: unknown) {
  const registration = brokerRegistrationInput.parse(rawRegistration);
  const scope = await readScope(tx, token, true);
  await activeTeam(tx, scope, true);
  const profileId = randomUUID();
  const internalCode = await generateNextInternalCode(tx, scope.tenantId);
  await assertBrokerRegistrationAvailable(tx, { tenantId: scope.tenantId, profileId, registration });
  await tx.insert(schema.brokerProfiles).values({
    id: profileId, tenantId: scope.tenantId, branchId: scope.branchId, internalCode,
    professionalName: registration.name, phone: registration.phone, invitedEmail: registration.email,
    cpf: registration.cpf, managerId: scope.supervisorId, invitedAt: new Date(), lifecycleStatus: "INVITED",
  });
  const { isBrokerBondReady } = await import("@/features/erp/rules/advance-rules-server");
  if (await isBrokerBondReady(tx)) {
    await tx.execute(sql`UPDATE broker_profiles SET vinculo = ${scope.bond} WHERE id = ${profileId} AND tenant_id = ${scope.tenantId}`);
  }
  const invitation = await createBrokerInvitation(tx, scope.tenantId, scope.branchId, profileId, registration.email,
    "broker", "broker", null, { supervisorId: scope.supervisorId });
  await tx.insert(schema.auditLogs).values({ id: randomUUID(), userId: scope.supervisorId,
    entidade: "broker_invitation", entidadeId: invitation.id, acao: "cadastro_por_link_da_equipe" });
  return invitation.id;
}
