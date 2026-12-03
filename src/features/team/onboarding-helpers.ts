import { randomBytes, createHash, randomUUID } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { schema } from "@/shared/db";
import { encryptChannelSecret } from "@/features/communication-channels/secret-crypto";

/**
 * Generates the next internal code for a broker inside a specific tenant.
 * Uses a FOR UPDATE lock on the tenant's row to serialize concurrent additions.
 */
export async function generateNextInternalCode(tx: any, tenantId: string): Promise<string> {
  // Lock the tenant row to serialize additions for this tenant
  await tx
    .select({ id: schema.tenants.id })
    .from(schema.tenants)
    .where(eq(schema.tenants.id, tenantId))
    .limit(1)
    .for("update");

  const [lastBroker] = await tx
    .select({ internalCode: schema.brokerProfiles.internalCode })
    .from(schema.brokerProfiles)
    .where(eq(schema.brokerProfiles.tenantId, tenantId))
    .orderBy(desc(schema.brokerProfiles.createdAt))
    .limit(1);

  let nextNum = 1;
  if (lastBroker?.internalCode) {
    const match = lastBroker.internalCode.match(/\d+/);
    if (match) {
      nextNum = parseInt(match[0], 10) + 1;
    }
  }
  // 03/12: o último criado nem sempre tem o maior código (códigos digitados à mão, perfis antigos). Parte do maior
  // COR-n da empresa e pula os que já existem, para o cadastro nunca bater no índice único.
  const [maxRow] = await tx
    .select({ max: sql<string | null>`max((substring(${schema.brokerProfiles.internalCode} from '^COR-([0-9]+)$'))::bigint)` })
    .from(schema.brokerProfiles)
    .where(eq(schema.brokerProfiles.tenantId, tenantId));
  const maxCode = maxRow?.max ? Number(maxRow.max) : 0;
  if (Number.isFinite(maxCode) && maxCode + 1 > nextNum) nextNum = maxCode + 1;
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const code = `COR-${String(nextNum).padStart(6, "0")}`;
    const [taken] = await tx
      .select({ id: schema.brokerProfiles.id })
      .from(schema.brokerProfiles)
      .where(and(eq(schema.brokerProfiles.tenantId, tenantId), eq(schema.brokerProfiles.internalCode, code)))
      .limit(1);
    if (!taken) return code;
    nextNum += 1;
  }
  return `COR-${String(nextNum).padStart(6, "0")}`;
}

/**
 * Generates a cryptographically secure token, hashes it, invalidates previous invitations,
 * and saves the new invitation details to the database.
 */
import type { CreatableTeamRole } from "@/shared/auth/team-permissions";

export async function createBrokerInvitation(
  tx: any,
  tenantId: string,
  branchId: string,
  brokerProfileId: string,
  email: string | null,
  role: CreatableTeamRole = "broker",
  jobTitle: string = role,
  customRoleId: string | null = null,
  teamAssignment: { supervisorId?: string | null; supervisedBrokerIds?: string[] } = {},
) {
  // Set all previous invitations for this broker to REPLACED
  await tx
    .update(schema.brokerInvitations)
    .set({ status: "REPLACED", revokedAt: new Date() })
    .where(
      and(
        eq(schema.brokerInvitations.tenantId, tenantId),
        eq(schema.brokerInvitations.brokerProfileId, brokerProfileId),
        eq(schema.brokerInvitations.status, "PENDING")
      )
    );

  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const encryptionKey = process.env.INVITATION_TOKEN_ENCRYPTION_KEY?.trim() || process.env.META_WHATSAPP_TOKEN_ENCRYPTION_KEY?.trim();
  const tokenCiphertext = encryptionKey ? encryptChannelSecret(token, encryptionKey) : null;
  const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000); // 72 hours

  const id = randomUUID();
  await tx.insert(schema.brokerInvitations).values({
    id,
    tenantId,
    branchId,
    brokerProfileId,
    email,
    role,
    jobTitle,
    customRoleId,
    supervisorId: teamAssignment.supervisorId ?? null,
    supervisedBrokerIds: teamAssignment.supervisedBrokerIds ?? [],
    tokenHash,
    tokenCiphertext,
    status: "PENDING",
    expiresAt,
    createdAt: new Date(),
  });

  return { id, token, expiresAt };
}
