"use server";

import { requireCargoCapability } from "@/shared/auth/authorization";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { z } from "zod";

import { assertCargoAssignable } from "@/features/custom-roles/service";

import { resendTeamInvitation } from "@/features/team/resend-invitation";
import { createTeamUser } from "@/features/team/create-user";
import { generatePasswordResetLinkForMember } from "@/features/team/password-recovery";
import { requiresMemberBranch } from "@/features/custom-roles/member-scope";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import {
  requireCanManageMember,
  canManageMember,
  requireCanUpdateMemberAuthority,
} from "@/shared/auth/team-permissions";
import { getDatabase, schema } from "@/shared/db";
import { roleForCargo } from "@/shared/auth/cargos";
import { generateNextInternalCode, createBrokerInvitation } from "@/features/team/onboarding-helpers";
import { processMetaOutboundBatch } from "@/features/communication-channels/outbound-service";
import { scheduleAfterResponse } from "@/shared/async/after-response";
import { enqueueBrokerInvitation } from "@/features/team/broker-invitation-delivery";
import { parseCsv } from "@/shared/utils/csv";
import { ensureDefaultQueue } from "@/features/lead-distribution/service";
import { moveBrokerBookToUnit } from "@/features/team/broker-unit-move";
import { findPostSaleExemptionQueueName, postSaleTransferAuditAction } from "@/features/lead-distribution/post-sale-transfer";
import { publishLeadInvalidation } from "@/features/leads/publish-lead-invalidation";
import { publishTeamInvalidation } from "@/features/notifications/realtime-sync";
import { getSystemSetting } from "@/features/system-settings/queries";
import { canRevokeTeamInvitation } from "@/features/team/invitation-scope";
import { canManageLiteBroker } from "@/features/team/lite-team-scope";
import { assertBrokerRegistrationAvailable, brokerRegistrationInput } from "@/features/team/broker-registration";
import { absorbPreRegistration } from "@/features/team/pre-registration";
import { getLiteAudience, isSupervisorWorkspace } from "@/features/broker-workspace/lite-audience";

import { invalidateTenantContextCache } from "@/shared/auth/tenant-context";
import { clearSupervisedBrokers, detachFromSupervision, supervisedBrokersField, syncSupervisedBrokers } from "@/features/team/supervised-brokers";
import { isContextUnit } from "@/shared/auth/unit-scope";
export type TeamActionState = { success?: boolean; error?: string; message?: string; token?: string; invitationId?: string; whatsappStatus?: "queued" | "not_available" | "failed" | "sent"; status?: "active" | "disabled" };

const memberRole = z.enum(["director", "manager", "supervisor", "broker"]);
const memberJobTitle = z.enum(schema.teamJobTitleValues);
const liteBrokerIdInput = z.string().trim().min(1).max(80);
const liteContactInput = z.object({
  userId: liteBrokerIdInput,
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  phone: z.string().trim().min(8).max(30),
  // Omitidos não mudam o cadastro: só CPF e código enviados são gravados.
  cpf: z.string().trim().max(20).optional(),
  brokerCode: z.string().trim().max(40).optional(),
});

async function getLiteManagedBroker(userId: string, context: Awaited<ReturnType<typeof getRequiredTenantContext>>) {
  const [target] = await getDatabase().select({
    membershipId: schema.tenantMemberships.id,
    userId: schema.tenantMemberships.userId,
    role: schema.tenantMemberships.role,
    branchId: schema.tenantMemberships.branchId,
    supervisorId: schema.tenantMemberships.supervisorId,
    status: schema.tenantMemberships.status,
  }).from(schema.tenantMemberships)
    .where(and(eq(schema.tenantMemberships.tenantId, context.tenantId), eq(schema.tenantMemberships.userId, userId)))
    .limit(1);
  return target && canManageLiteBroker(context, target) ? target : null;
}

const updateMemberInput = z.object({
  memberId: z.string().uuid(),
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().max(254).refine(
    (value) => value === "" || z.string().email().safeParse(value).success,
    "Informe um e-mail válido.",
  ).transform((value) => value.toLowerCase()),
  role: memberRole,
  jobTitle: memberJobTitle,
  /** Director only (20/10). Empty or missing keeps the current number. */
  phone: z.string().trim().max(30).optional(),
  branchId: z.preprocess(
    (value) => value === "__tenant__" ? "" : value,
    z.string().uuid().optional().or(z.literal("")),
  ),
  customRoleId: z.preprocess(
    (value) => typeof value === "string" && (value.trim() === "" || value === "__none__") ? null : value,
    z.string().uuid().nullable().optional(),
  ),
}).transform((input) => ({ ...input, role: roleForCargo(input.jobTitle) ?? input.role }));

/**
 * The member's new WhatsApp, normalized like the invite (digits, 10 to 15), or null when unchanged.
 * Only the director may change it, and it stays unique in the company (it identifies the broker
 * in the WhatsApp offers and the password recovery).
 */
async function resolveMemberPhoneChange(
  db: ReturnType<typeof getDatabase>,
  context: Awaited<ReturnType<typeof getRequiredTenantContext>>,
  rawPhone: string | undefined,
  memberId: string,
) {
  const digits = (rawPhone ?? "").replace(/\D/g, "");
  if (!digits) return null;
  const [profile] = await db.select({ id: schema.brokerProfiles.id, phone: schema.brokerProfiles.phone })
    .from(schema.brokerProfiles)
    .leftJoin(schema.tenantMemberships, and(
      eq(schema.tenantMemberships.userId, schema.brokerProfiles.userId),
      eq(schema.tenantMemberships.tenantId, schema.brokerProfiles.tenantId),
    ))
    .where(and(
      eq(schema.brokerProfiles.tenantId, context.tenantId),
      or(eq(schema.tenantMemberships.id, memberId), eq(schema.brokerProfiles.id, memberId)),
    ))
    .limit(1);
  if (!profile) {
    if (context.role === "director") throw new Error("Este acesso não tem perfil de corretor, então não tem WhatsApp para alterar.");
    return null;
  }
  if (profile.phone === digits) return null;
  if (context.role !== "director") throw new Error("Só o diretor pode alterar o WhatsApp do membro.");
  if (digits.length < 10 || digits.length > 15) throw new Error("Informe um WhatsApp válido, com DDD.");
  const [owner] = await db.select({ id: schema.brokerProfiles.id }).from(schema.brokerProfiles)
    .where(and(eq(schema.brokerProfiles.tenantId, context.tenantId), eq(schema.brokerProfiles.phone, digits), ne(schema.brokerProfiles.id, profile.id)))
    .limit(1);
  if (owner) throw new Error("Já existe um acesso com este WhatsApp nesta corretora.");
  return digits;
}

const memberIdInput = z.object({
  memberId: z.string().uuid(),
});

export async function createTeamUserAction(
  _prev: TeamActionState,
  formData: FormData,
): Promise<TeamActionState> {
  try {
    const createContext = await getRequiredTenantContext();
    await requireCargoCapability(createContext, "convidar_corretor");
    const res = await createTeamUser(Object.fromEntries(formData));
    invalidateTenantContextCache(); // role/unit/status changes apply at once
    void publishTeamInvalidation({ tenantId: createContext.tenantId, actorId: createContext.userId, affectedUserIds: [] }).catch(() => undefined);
    return { success: true, token: res.token, invitationId: res.invitationId, whatsappStatus: res.whatsappStatus };
  } catch (e) {
    return { success: false, error: describeCreateTeamUserError(e) };
  }
}

/** 03/12: erro do banco nunca chega cru na tela (vinha "Failed query: insert into broker_profiles..."). */
function describeCreateTeamUserError(e: unknown) {
  if (!(e instanceof Error)) return "Não deu para criar o acesso. Nada foi alterado. Tente de novo.";
  if (!e.message.startsWith("Failed query")) return e.message;
  const cause = (e as { cause?: { code?: string; constraint?: string; constraint_name?: string; message?: string } }).cause;
  const constraint = cause?.constraint ?? cause?.constraint_name ?? cause?.message ?? "";
  console.error("[equipe] createTeamUser falhou no banco", cause?.code, constraint);
  if (cause?.code === "23505") {
    if (constraint.includes("internal_code")) return "Este código de corretor já está em uso. Nada foi alterado. Tente de novo.";
    if (constraint.includes("email")) return "Já existe um acesso com este e-mail nesta corretora. Nada foi alterado.";
    if (constraint.includes("cpf")) return "Já existe um corretor com este CPF. Nada foi alterado.";
    return "Já existe um cadastro com estes dados. Nada foi alterado.";
  }
  return "Não deu para criar o acesso. Nada foi alterado. Tente de novo.";
}

export async function updateTeamMemberAction(
  _prev: TeamActionState,
  formData: FormData,
): Promise<TeamActionState> {
  try {
    const input = updateMemberInput.parse(Object.fromEntries(formData));
    const supervisedBrokerIds = supervisedBrokersField.parse(formData.get("supervisedBrokerIds") ?? undefined);
    const context = await getRequiredTenantContext();
    await requireCargoCapability(context, "convidar_corretor");
    const db = getDatabase();
    const phone = await resolveMemberPhoneChange(db, context, input.phone, input.memberId);

    const [member] = await db
      .select({
        membershipId: schema.tenantMemberships.id,
        userId: schema.user.id,
        role: schema.tenantMemberships.role,
        jobTitle: schema.tenantMemberships.jobTitle,
        customRoleId: schema.tenantMemberships.customRoleId,
        customRoleScope: schema.customRoles.scope,
        branchId: schema.tenantMemberships.branchId,
        status: schema.user.status,
        profileId: schema.brokerProfiles.id,
      })
      .from(schema.tenantMemberships)
      .innerJoin(schema.user, eq(schema.tenantMemberships.userId, schema.user.id))
      .leftJoin(schema.brokerProfiles, and(
        eq(schema.brokerProfiles.userId, schema.user.id),
        eq(schema.brokerProfiles.tenantId, context.tenantId),
      ))
      .leftJoin(schema.customRoles, eq(schema.tenantMemberships.customRoleId, schema.customRoles.id))
      .where(
        and(
          eq(schema.tenantMemberships.id, input.memberId),
          eq(schema.tenantMemberships.tenantId, context.tenantId),
        ),
      )
      .limit(1);

    if (!member) {
      const [pendingProfile] = await db
        .select({
          profileId: schema.brokerProfiles.id,
          userId: schema.brokerProfiles.userId,
          role: schema.brokerInvitations.role,
          jobTitle: schema.brokerInvitations.jobTitle,
          customRoleId: schema.brokerInvitations.customRoleId,
          customRoleScope: schema.customRoles.scope,
          branchId: schema.brokerProfiles.branchId,
        })
        .from(schema.brokerProfiles)
        .leftJoin(schema.brokerInvitations, and(
          eq(schema.brokerInvitations.brokerProfileId, schema.brokerProfiles.id),
          eq(schema.brokerInvitations.tenantId, context.tenantId),
          eq(schema.brokerInvitations.status, "PENDING"),
        ))
        .leftJoin(schema.customRoles, eq(schema.brokerInvitations.customRoleId, schema.customRoles.id))
        .where(and(
          eq(schema.brokerProfiles.id, input.memberId),
          eq(schema.brokerProfiles.tenantId, context.tenantId),
        ))
        .limit(1);

      if (!pendingProfile || !pendingProfile.role || !pendingProfile.jobTitle) {
        throw new Error("Membro nao encontrado.");
      }

      const normalizedBranchId = input.branchId || null;
      if (!normalizedBranchId) {
        throw new Error("Convites pendentes precisam de uma unidade vinculada.");
      }

      let customRoleScope: "none" | "own" | "branch" | "tenant" | null = null;
      // 04/11: cargo no convite segue as mesmas regras da tela de cargos (assertCargoAssignable).
      if ((input.customRoleId ?? null) !== (pendingProfile.customRoleId ?? null) && (context.role !== "director" || context.customRoleId)) {
        throw new Error("Somente o Diretor pode definir cargos.");
      }
      if (input.customRoleId) {
        customRoleScope = (await assertCargoAssignable({ actor: context, membershipId: null, role: input.role, jobTitle: input.jobTitle, customRoleId: input.customRoleId })).scope;
      }

      requireCanUpdateMemberAuthority({
        actorContext: context,
        targetMember: {
          role: pendingProfile.role,
          branchId: pendingProfile.branchId,
          userId: pendingProfile.userId ?? pendingProfile.profileId,
        },
        proposed: { role: input.role, branchId: normalizedBranchId, customRoleScope },
      });

      const branch = await db
        .select({ id: schema.branches.id })
        .from(schema.branches)
        .where(and(
          eq(schema.branches.id, normalizedBranchId),
          eq(schema.branches.tenantId, context.tenantId),
          eq(schema.branches.status, "active"),
        ))
        .limit(1);
      if (!branch[0]) throw new Error("A filial selecionada nao pertence ao tenant ativo ou esta inativa.");

      if (input.email) {
        const [emailOwner] = await db
          .select({ id: schema.user.id })
          .from(schema.user)
          .where(and(
            eq(schema.user.email, input.email),
            pendingProfile.userId ? ne(schema.user.id, pendingProfile.userId) : undefined,
          ))
          .limit(1);
        if (emailOwner) throw new Error("Ja existe uma identidade com este e-mail.");

        const [profileEmailOwner] = await db
          .select({ id: schema.brokerProfiles.id })
          .from(schema.brokerProfiles)
          .where(and(
            eq(schema.brokerProfiles.tenantId, context.tenantId),
            eq(schema.brokerProfiles.invitedEmail, input.email),
            ne(schema.brokerProfiles.id, pendingProfile.profileId),
          ))
          .limit(1);
        if (profileEmailOwner) throw new Error("Ja existe um convite com este e-mail nesta corretora.");
      }

      const authorityChanged =
        pendingProfile.role !== input.role ||
        pendingProfile.jobTitle !== input.jobTitle ||
        pendingProfile.branchId !== normalizedBranchId ||
        pendingProfile.customRoleId !== (input.customRoleId ?? null);

      await db.transaction(async (tx) => {
        await tx.update(schema.brokerProfiles).set({
          professionalName: input.name,
          invitedEmail: input.email || null,
          branchId: normalizedBranchId,
          ...(phone ? { phone } : {}),
          updatedAt: new Date(),
        }).where(and(
          eq(schema.brokerProfiles.id, pendingProfile.profileId),
          eq(schema.brokerProfiles.tenantId, context.tenantId),
        ));

        if (pendingProfile.userId) {
          await tx.update(schema.user).set({
            name: input.name,
            ...(input.email ? { email: input.email } : {}),
            updatedAt: new Date(),
          }).where(eq(schema.user.id, pendingProfile.userId));
        }

        await tx.update(schema.brokerInvitations).set({
          email: input.email || null,
          role: input.role,
          jobTitle: input.jobTitle,
          branchId: normalizedBranchId,
          customRoleId: input.customRoleId ?? null,
        }).where(and(
          eq(schema.brokerInvitations.brokerProfileId, pendingProfile.profileId),
          eq(schema.brokerInvitations.tenantId, context.tenantId),
          eq(schema.brokerInvitations.status, "PENDING"),
        ));

        await tx.insert(schema.auditLogs).values({
          id: randomUUID(),
          userId: context.userId,
          entidade: "broker_profile",
          entidadeId: pendingProfile.profileId,
          acao: "atualizou_membro",
        });

        if (authorityChanged && pendingProfile.userId) {
          await tx.delete(schema.session).where(eq(schema.session.userId, pendingProfile.userId));
          await tx.insert(schema.auditLogs).values({
            id: randomUUID(),
            userId: context.userId,
            entidade: "broker_profile",
            entidadeId: pendingProfile.profileId,
            acao: "revogou_sessoes_por_alteracao_de_autoridade",
          });
        }
      });

      invalidateTenantContextCache(); // role/unit/status changes apply at once
      void publishTeamInvalidation({ tenantId: context.tenantId, actorId: context.userId, affectedUserIds: [] }).catch(() => undefined);
      return { success: true };
    }

    const normalizedBranchId = input.branchId || null;
    if (!input.email) {
      throw new Error("Membros com acesso ativo precisam de um e-mail.");
    }
    let customRoleScope: "none" | "own" | "branch" | "tenant" | null = null;
    // 04/11: pôr, trocar ou tirar o cargo é só do diretor sem cargo; manter o cargo ao mudar papel ou
    // unidade também revalida (o papel novo precisa cobrir o cargo).
    if ((input.customRoleId ?? null) !== (member.customRoleId ?? null) && (context.role !== "director" || context.customRoleId)) {
      throw new Error("Somente o Diretor pode definir cargos.");
    }
    if (input.customRoleId) {
      const cargoMudou = input.customRoleId !== member.customRoleId || input.role !== member.role || input.jobTitle !== member.jobTitle;
      if (cargoMudou && context.role === "director" && !context.customRoleId) {
        customRoleScope = (await assertCargoAssignable({ actor: context, membershipId: member.membershipId, role: input.role, jobTitle: input.jobTitle, customRoleId: input.customRoleId })).scope;
      } else {
        const [customRole] = await db.select({ scope: schema.customRoles.scope }).from(schema.customRoles)
          .where(and(eq(schema.customRoles.id, input.customRoleId), eq(schema.customRoles.tenantId, context.tenantId), eq(schema.customRoles.status, "active"))).limit(1);
        if (!customRole) throw new Error("Escolha um cargo personalizado ativo da própria empresa.");
        customRoleScope = customRole.scope;
      }
    }
    requireCanUpdateMemberAuthority({
      actorContext: context,
      targetMember: {
        role: member.role,
        branchId: member.branchId,
        userId: member.userId,
      },
      proposed: {
        role: input.role,
        branchId: normalizedBranchId,
        customRoleScope,
      },
    });

    const requiresBranch = requiresMemberBranch({
      jobTitle: input.jobTitle,
      customRoleScope,
    });
    if (requiresBranch && !normalizedBranchId) {
      throw new Error("Gestor e Corretor, ou cargos limitados a uma unidade, precisam de uma unidade vinculada.");
    }

    const branchRows = normalizedBranchId
      ? await db
        .select({ id: schema.branches.id })
        .from(schema.branches)
        .where(
          and(
            eq(schema.branches.id, normalizedBranchId),
            eq(schema.branches.tenantId, context.tenantId),
            eq(schema.branches.status, "active"),
          ),
        )
        .limit(1)
      : [];
    const [branch] = branchRows;

    if (normalizedBranchId && !branch) {
      throw new Error("A filial selecionada nao pertence ao tenant ativo ou esta inativa.");
    }

    const [emailOwner] = await db
      .select({ id: schema.user.id })
      .from(schema.user)
      .where(and(eq(schema.user.email, input.email), ne(schema.user.id, member.userId)))
      .limit(1);

    if (emailOwner) {
      throw new Error("Ja existe uma identidade com este e-mail.");
    }

    if (member.profileId) {
      const [profileEmailOwner] = await db
        .select({ id: schema.brokerProfiles.id })
        .from(schema.brokerProfiles)
        .where(and(
          eq(schema.brokerProfiles.tenantId, context.tenantId),
          eq(schema.brokerProfiles.invitedEmail, input.email),
          ne(schema.brokerProfiles.id, member.profileId),
        ))
        .limit(1);
      if (profileEmailOwner) {
        throw new Error("Ja existe um convite com este e-mail nesta corretora.");
      }
    }

    // 03/12: o lead é do corretor. Corretor que muda de unidade leva a carteira (leads e clientes) junto.
    const bookTarget = input.role === "broker" && normalizedBranchId && normalizedBranchId !== member.branchId
      ? { branchId: normalizedBranchId }
      : null;

    await db.transaction(async (tx) => {
      await tx.update(schema.user).set({
        name: input.name,
        email: input.email,
        updatedAt: new Date(),
      }).where(eq(schema.user.id, member.userId));

      if (member.profileId) {
        await tx.update(schema.brokerProfiles).set({
          professionalName: input.name,
          invitedEmail: input.email || null,
          // The unit lives on the membership and on the broker profile: keep both
          // (the profile kept the old unit, so Conversas still filtered by it).
          // The profile's unit is required: "whole company" leaves it as it was.
          ...(normalizedBranchId ? { branchId: normalizedBranchId } : {}),
          ...(phone ? { phone } : {}),
          updatedAt: new Date(),
        }).where(and(
          eq(schema.brokerProfiles.id, member.profileId),
          eq(schema.brokerProfiles.tenantId, context.tenantId),
        ));
      }

      await tx.update(schema.tenantMemberships).set({
        role: input.role,
        jobTitle: input.jobTitle,
        branchId: normalizedBranchId,
        customRoleId: input.customRoleId ?? null,
        // A broker who changes unit or stops being a broker leaves the supervisor's team.
        ...(input.role !== "broker" || normalizedBranchId !== member.branchId ? { supervisorId: null } : {}),
        updatedAt: new Date(),
      }).where(eq(schema.tenantMemberships.id, member.membershipId));
      await tx.insert(schema.auditLogs).values({ id: randomUUID(), userId: context.userId, entidade: "tenant_membership", entidadeId: member.membershipId, acao: "atualizou_membro" });
      if (bookTarget) await moveBrokerBookToUnit(tx, { tenantId: context.tenantId, brokerId: member.userId, toBranchId: bookTarget.branchId, actorId: context.userId });

      // The supervisor's team (brokers pointing to them through supervisor_id).
      if (input.role === "supervisor" && supervisedBrokerIds) {
        await syncSupervisedBrokers(tx, { tenantId: context.tenantId, actorId: context.userId, supervisorUserId: member.userId, supervisorBranchId: normalizedBranchId, brokerUserIds: supervisedBrokerIds });
      } else if (input.role !== "supervisor" && member.role === "supervisor") {
        await clearSupervisedBrokers(tx, { tenantId: context.tenantId, actorId: context.userId, supervisorUserId: member.userId });
      }

      const authorityChanged =
        member.role !== input.role ||
        member.jobTitle !== input.jobTitle ||
        member.branchId !== normalizedBranchId ||
        member.customRoleId !== (input.customRoleId ?? null);

      if (authorityChanged) {
        await tx.delete(schema.session).where(eq(schema.session.userId, member.userId));
        await tx.update(schema.extensionSessions).set({ revokedAt: new Date() }).where(and(eq(schema.extensionSessions.userId, member.userId), eq(schema.extensionSessions.tenantId, context.tenantId), isNull(schema.extensionSessions.revokedAt)));
        await tx.insert(schema.auditLogs).values({
          id: randomUUID(),
          userId: context.userId,
          entidade: "tenant_membership",
          entidadeId: member.membershipId,
          acao: "revogou_sessoes_por_alteracao_de_autoridade",
        });
      }
    });

    invalidateTenantContextCache(); // role/unit/status changes apply at once
    void publishTeamInvalidation({ tenantId: context.tenantId, actorId: context.userId, affectedUserIds: [member.userId] }).catch(() => undefined);
    return { success: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erro desconhecido ao atualizar o membro.";
    return { success: false, error: message };
  }
}

export async function bulkToggleTeamMemberStatusAction(
  _prev: TeamActionState,
  formData: FormData,
): Promise<TeamActionState> {
  const memberIds = formData.getAll("memberIds") as string[];
  const targetStatus = formData.get("targetStatus") as string;

  if (!memberIds.length) return { error: "Nenhum membro selecionado." };
  if (!targetStatus || !["active", "disabled"].includes(targetStatus)) {
    return { error: "Status inválido." };
  }

  try {
    const context = await getRequiredTenantContext();
    await requireCargoCapability(context, "convidar_corretor");
    const db = getDatabase();

    const nextActive = targetStatus === "active";

    // 1. ATOMIC_DENY Pre-Validation: Verifica se todos os membros pertencem ao tenant e se o ator tem autoridade sobre cada um
    const memberRecords = [];
    for (const memberId of memberIds) {
      const [member] = await db
        .select({
          membershipId: schema.tenantMemberships.id,
          userId: schema.user.id,
          role: schema.tenantMemberships.role,
          branchId: schema.tenantMemberships.branchId,
          status: schema.user.status,
        })
        .from(schema.tenantMemberships)
        .innerJoin(schema.user, eq(schema.tenantMemberships.userId, schema.user.id))
        .where(
          and(
            eq(schema.tenantMemberships.id, memberId),
            eq(schema.tenantMemberships.tenantId, context.tenantId),
          ),
        )
        .limit(1);

      if (!member) {
        return { error: `Membro ${memberId} não encontrado ou não pertence a este tenant.` };
      }

      if (!canManageMember(context, { role: member.role, branchId: member.branchId, userId: member.userId })) {
        return { error: `Você não tem permissão para alterar o status do membro ${memberId}.` };
      }

      memberRecords.push(member);
    }

    let updatedCount = 0;
    for (const member of memberRecords) {
      await db.transaction(async (tx) => {
        await tx.update(schema.user).set({
          active: nextActive,
          status: nextActive ? "active" : "disabled",
          updatedAt: new Date(),
        }).where(eq(schema.user.id, member.userId));

        await tx.update(schema.tenantMemberships).set({
          status: nextActive ? "active" : "inactive",
          updatedAt: new Date(),
        }).where(eq(schema.tenantMemberships.id, member.membershipId));

        await tx.insert(schema.auditLogs).values({
          id: randomUUID(),
          userId: context.userId,
          entidade: "tenant_membership",
          entidadeId: member.membershipId,
          acao: nextActive ? "reativou_membro" : "desativou_membro",
        });

        if (!nextActive) {
          await detachFromSupervision(tx, { tenantId: context.tenantId, actorId: context.userId, userId: member.userId });
          await tx.delete(schema.session).where(eq(schema.session.userId, member.userId));
        await tx.update(schema.extensionSessions).set({ revokedAt: new Date() }).where(and(eq(schema.extensionSessions.userId, member.userId), eq(schema.extensionSessions.tenantId, context.tenantId), isNull(schema.extensionSessions.revokedAt)));
        }
      });
      updatedCount++;
    }

    void publishTeamInvalidation({ tenantId: context.tenantId, actorId: context.userId, affectedUserIds: [] }).catch(() => undefined);
    return {
      success: true,
      message: `${updatedCount} membro${updatedCount === 1 ? "" : "s"} ${nextActive ? "ativado" : "desativado"}${updatedCount === 1 ? "" : "s"} com sucesso.`,
    };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "Erro ao atualizar membros em lote.",
    };
  }
}

export async function toggleTeamMemberStatusAction(
  _prev: TeamActionState,
  formData: FormData,
): Promise<TeamActionState> {
  try {
    const { memberId } = memberIdInput.parse(Object.fromEntries(formData));
    const context = await getRequiredTenantContext();
    await requireCargoCapability(context, "convidar_corretor");
    const db = getDatabase();

    const [member] = await db
      .select({
        membershipId: schema.tenantMemberships.id,
        userId: schema.user.id,
        role: schema.tenantMemberships.role,
        branchId: schema.tenantMemberships.branchId,
        supervisorId: schema.tenantMemberships.supervisorId,
        status: schema.user.status,
      })
      .from(schema.tenantMemberships)
      .innerJoin(schema.user, eq(schema.tenantMemberships.userId, schema.user.id))
      .where(
        and(
          eq(schema.tenantMemberships.id, memberId),
          eq(schema.tenantMemberships.tenantId, context.tenantId),
        ),
      )
      .limit(1);

    if (!member) {
      throw new Error("Membro nao encontrado.");
    }

    requireCanManageMember(context, {
      role: member.role,
      branchId: member.branchId,
      userId: member.userId,
    });
    if (context.role === "supervisor" && member.supervisorId !== context.userId) throw new Error("Este corretor não pertence à sua equipe.");

    const nextActive = member.status !== "active";

    await db.transaction(async (tx) => {
      await tx.update(schema.user).set({
        active: nextActive,
        status: nextActive ? "active" : "disabled",
        updatedAt: new Date(),
      }).where(eq(schema.user.id, member.userId));

      await tx.update(schema.tenantMemberships).set({
        status: nextActive ? "active" : "inactive",
        updatedAt: new Date(),
      }).where(eq(schema.tenantMemberships.id, member.membershipId));
      await tx.insert(schema.auditLogs).values({ id: randomUUID(), userId: context.userId, entidade: "tenant_membership", entidadeId: member.membershipId, acao: nextActive ? "reativou_membro" : "desativou_membro" });

      // Revogar sessões ao desativar membro
      if (!nextActive) {
        await tx.delete(schema.session).where(eq(schema.session.userId, member.userId));
        await tx.update(schema.extensionSessions).set({ revokedAt: new Date() }).where(and(eq(schema.extensionSessions.userId, member.userId), eq(schema.extensionSessions.tenantId, context.tenantId), isNull(schema.extensionSessions.revokedAt)));
        await detachFromSupervision(tx, { tenantId: context.tenantId, actorId: context.userId, userId: member.userId });
      }
    });

    invalidateTenantContextCache(); // role/unit/status changes apply at once
    void publishTeamInvalidation({ tenantId: context.tenantId, actorId: context.userId, affectedUserIds: [member.userId] }).catch(() => undefined);
    return { success: true, status: nextActive ? "active" : "disabled" };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erro desconhecido ao atualizar o status.";
    return { success: false, error: message };
  }
}

export async function toggleLiteBrokerStatusAction(_prev: TeamActionState, formData: FormData): Promise<TeamActionState> {
  try {
    const userId = liteBrokerIdInput.parse(formData.get("userId"));
    const context = await getRequiredTenantContext();
    await requireCargoCapability(context, "convidar_corretor");
    const audience = await getLiteAudience(context);
    if ((context.role !== "manager" || audience !== "manager") && (context.role !== "supervisor" || !(await isSupervisorWorkspace(context)))) throw new Error("Esta ação não está disponível.");
    const target = await getLiteManagedBroker(userId, context);
    if (!target) throw new Error("Corretor fora do seu escopo de gestão.");
    const scopedForm = new FormData();
    scopedForm.set("memberId", target.membershipId);
    return toggleTeamMemberStatusAction({}, scopedForm);
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Não foi possível atualizar o status." };
  }
}

export async function updateLiteBrokerContactAction(input: unknown): Promise<TeamActionState> {
  try {
    const data = liteContactInput.parse(input);
    const context = await getRequiredTenantContext();
    await requireCargoCapability(context, "convidar_corretor");
    const audience = await getLiteAudience(context);
    if ((context.role !== "manager" || audience !== "manager") && (context.role !== "supervisor" || !(await isSupervisorWorkspace(context)))) throw new Error("Esta ação não está disponível.");
    const target = await getLiteManagedBroker(data.userId, context);
    if (!target || target.status !== "active") throw new Error("Corretor fora do seu escopo de gestão.");
    const db = getDatabase();
    const [otherTenantMembership] = await db.select({ id: schema.tenantMemberships.id }).from(schema.tenantMemberships)
      .where(and(eq(schema.tenantMemberships.userId, target.userId), ne(schema.tenantMemberships.tenantId, context.tenantId))).limit(1);
    if (otherTenantMembership) throw new Error("O e-mail deste acesso é compartilhado com outro tenant e não pode ser alterado por esta tela.");
    // Mesmas regras da criação: CPF só com 11 dígitos (vazio limpa) e código não pode ficar em branco.
    const cpf = data.cpf === undefined ? undefined : brokerRegistrationInput.shape.cpf.parse(data.cpf);
    const brokerCode = brokerRegistrationInput.shape.brokerCode.parse(data.brokerCode);
    await db.transaction(async (tx) => {
      await tx.update(schema.user).set({ name: data.name, email: data.email, updatedAt: new Date() }).where(eq(schema.user.id, target.userId));
      const [profile] = await tx.select({ id: schema.brokerProfiles.id }).from(schema.brokerProfiles)
        .where(and(eq(schema.brokerProfiles.tenantId, context.tenantId), eq(schema.brokerProfiles.userId, target.userId))).limit(1);
      // Código de uma pré-proposta (11/12/2026): o corretor fica com o código e com os pedidos que chegaram por e-mail.
      if (profile && brokerCode) await absorbPreRegistration(tx, { tenantId: context.tenantId, code: brokerCode, actorId: context.userId, target: { profileId: profile.id, userId: target.userId } });
      if (profile && (cpf || brokerCode)) {
        await assertBrokerRegistrationAvailable(tx, { tenantId: context.tenantId, profileId: profile.id, registration: { cpf, brokerCode } });
      }
      await tx.update(schema.brokerProfiles).set({
        professionalName: data.name,
        invitedEmail: data.email,
        phone: data.phone,
        ...(cpf !== undefined ? { cpf } : {}),
        ...(brokerCode ? { internalCode: brokerCode } : {}),
        updatedAt: new Date(),
      }).where(and(eq(schema.brokerProfiles.tenantId, context.tenantId), eq(schema.brokerProfiles.userId, target.userId)));
      await tx.insert(schema.auditLogs).values({ id: randomUUID(), userId: context.userId, entidade: "broker_profile", entidadeId: target.userId, acao: "team.broker_contact_updated" });
    });
    void publishTeamInvalidation({ tenantId: context.tenantId, actorId: context.userId, affectedUserIds: [target.userId] }).catch(() => undefined);
    return { success: true, message: "Dados do corretor atualizados." };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Não foi possível atualizar os dados." };
  }
}

export async function generateLiteBrokerPasswordResetAction(_prev: TeamActionState & { resetUrl?: string }, formData: FormData): Promise<TeamActionState & { resetUrl?: string }> {
  try {
    const userId = liteBrokerIdInput.parse(formData.get("userId"));
    const context = await getRequiredTenantContext();
    await requireCargoCapability(context, "convidar_corretor");
    if (context.role !== "manager" || (await getLiteAudience(context)) !== "manager") throw new Error("Apenas o gestor Lite pode gerar este link.");
    const target = await getLiteManagedBroker(userId, context);
    if (!target) throw new Error("Corretor fora da sua unidade.");
    const result = await generatePasswordResetLinkForMember(target.userId);
    return { success: true, resetUrl: result.resetUrl };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Não foi possível gerar o link." };
  }
}

export async function deleteTeamMemberAction(
  _prev: TeamActionState,
  formData: FormData,
): Promise<TeamActionState> {
  try {
    const { memberId } = memberIdInput.parse(Object.fromEntries(formData));
    const context = await getRequiredTenantContext();
    await requireCargoCapability(context, "convidar_corretor");
    const db = getDatabase();

    const [member] = await db
      .select({
        membershipId: schema.tenantMemberships.id,
        userId: schema.user.id,
        role: schema.tenantMemberships.role,
        branchId: schema.tenantMemberships.branchId,
      })
      .from(schema.tenantMemberships)
      .innerJoin(schema.user, eq(schema.tenantMemberships.userId, schema.user.id))
      .where(
        and(
          eq(schema.tenantMemberships.id, memberId),
          eq(schema.tenantMemberships.tenantId, context.tenantId),
        ),
      )
      .limit(1);

    if (member) {
      requireCanManageMember(context, { role: member.role, branchId: member.branchId, userId: member.userId });

      // ── Buscar leads atribuídos ao corretor antes de excluí-lo ──────────
      const assignedLeads = await db
        .select({ id: schema.leads.id, branchId: schema.leads.branchId })
        .from(schema.leads)
        .where(
          and(
            eq(schema.leads.tenantId, context.tenantId),
            eq(schema.leads.corretorId, member.userId),
          ),
        );

      const [profile] = await db.select({ id: schema.brokerProfiles.id }).from(schema.brokerProfiles).where(and(eq(schema.brokerProfiles.tenantId, context.tenantId), eq(schema.brokerProfiles.userId, member.userId))).limit(1);

      await db.transaction(async (tx) => {
        // ── Desatribuir leads e registrar histórico ────────────────────────
        if (assignedLeads.length > 0) {
          const now = new Date();
          await tx
            .update(schema.leads)
            .set({
              corretorId: null,
              dutyScheduleId: null,
              distributionStatus: "returned_to_queue",
              assignedAt: null,
              distributionUpdatedAt: now,
            })
            .where(
              and(
                eq(schema.leads.tenantId, context.tenantId),
                eq(schema.leads.corretorId, member.userId),
              ),
            );

          for (const lead of assignedLeads) {
            await tx.insert(schema.leadInteractions).values({
              id: randomUUID(),
              leadId: lead.id,
              userId: context.userId,
              tipo: "system_alert",
              conteudo: "Um corretor foi excluído e este lead foi devolvido à fila da unidade para reatribuição manual.",
            });

            await tx.insert(schema.leadDistributionEvents).values({
              id: randomUUID(),
              tenantId: context.tenantId,
              leadId: lead.id,
              fromBranchId: lead.branchId,
              toBranchId: lead.branchId,
              previousOwnerId: member.userId,
              newOwnerId: null,
              action: "returned_to_queue",
              source: "redistribution",
              strategy: "manual",
              reason: "Corretor excluído",
              actorId: context.userId,
              createdAt: now,
            });

            await tx.insert(schema.auditLogs).values({
              id: randomUUID(),
              userId: context.userId,
              entidade: "lead",
              entidadeId: lead.id,
              acao: "lead.returned_to_queue",
            });
          }
        }

        // ── Registrar auditoria da exclusão do membro ──────────────────────
        await tx.insert(schema.auditLogs).values({
          id: randomUUID(),
          userId: context.userId,
          entidade: "tenant_membership",
          entidadeId: member.membershipId,
          acao: "excluiu_membro",
        });

        // ── Excluir o membro (mesma lógica anterior) ───────────────────────
        if (profile) await tx.delete(schema.brokerInvitations).where(and(eq(schema.brokerInvitations.tenantId, context.tenantId), eq(schema.brokerInvitations.brokerProfileId, profile.id)));
        if (profile) await tx.delete(schema.brokerProfiles).where(and(eq(schema.brokerProfiles.id, profile.id), eq(schema.brokerProfiles.tenantId, context.tenantId)));
        await detachFromSupervision(tx, { tenantId: context.tenantId, actorId: context.userId, userId: member.userId });
        await tx.delete(schema.tenantMemberships).where(and(eq(schema.tenantMemberships.id, member.membershipId), eq(schema.tenantMemberships.tenantId, context.tenantId)));
        await tx.delete(schema.session).where(eq(schema.session.userId, member.userId));
        await tx.update(schema.extensionSessions).set({ revokedAt: new Date() }).where(and(eq(schema.extensionSessions.userId, member.userId), eq(schema.extensionSessions.tenantId, context.tenantId), isNull(schema.extensionSessions.revokedAt)));
      });
    } else {
      const [profile] = await db.select({ id: schema.brokerProfiles.id, branchId: schema.brokerProfiles.branchId, userId: schema.brokerProfiles.userId, invitedEmail: schema.brokerProfiles.invitedEmail }).from(schema.brokerProfiles).where(and(eq(schema.brokerProfiles.id, memberId), eq(schema.brokerProfiles.tenantId, context.tenantId))).limit(1);
      if (!profile) throw new Error("Membro não encontrado.");
      requireCanManageMember(context, { role: "broker", branchId: profile.branchId, userId: profile.userId ?? profile.id });
      await db.transaction(async (tx) => {
        await tx.delete(schema.brokerInvitations).where(and(eq(schema.brokerInvitations.tenantId, context.tenantId), eq(schema.brokerInvitations.brokerProfileId, profile.id)));
        await tx.delete(schema.brokerProfiles).where(and(eq(schema.brokerProfiles.id, profile.id), eq(schema.brokerProfiles.tenantId, context.tenantId)));
      });
    }

    invalidateTenantContextCache(); // role/unit/status changes apply at once
    void publishTeamInvalidation({ tenantId: context.tenantId, actorId: context.userId, affectedUserIds: [] }).catch(() => undefined);
    return { success: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erro desconhecido ao excluir o membro.";
    return { success: false, error: message };
  }
}

const transferLeadsInput = z.object({
  fromUserId: z.string().uuid(),
  toUserId: z.string().uuid(),
});

export async function transferLeadsAction(
  _prev: TeamActionState,
  formData: FormData,
): Promise<TeamActionState> {
  try {
    const input = transferLeadsInput.parse(Object.fromEntries(formData));
    const context = await getRequiredTenantContext();
    await requireCargoCapability(context, "leads_reassign");
    if (context.role !== "director" && context.role !== "manager") throw new Error("Apenas Diretores e Gestores podem transferir carteiras.");
    if ((await getSystemSetting("feature_lead_management_actions_enabled")) === "false") throw new Error("As ações de gestão de leads estão desativadas pelo Super-admin.");
    const db = getDatabase();

    const members = await db
      .select({ userId: schema.tenantMemberships.userId, branchId: schema.tenantMemberships.branchId, role: schema.tenantMemberships.role, status: schema.tenantMemberships.status, userActive: schema.user.active, userStatus: schema.user.status })
      .from(schema.tenantMemberships)
      .innerJoin(schema.user, eq(schema.tenantMemberships.userId, schema.user.id))
      .where(
        and(
          eq(schema.tenantMemberships.tenantId, context.tenantId),
          inArray(schema.tenantMemberships.userId, [input.fromUserId, input.toUserId])
        )
      );

    if (members.length < 2) {
      throw new Error("Os usuários de origem e destino devem pertencer ao mesmo tenant.");
    }

    const source = members.find((member) => member.userId === input.fromUserId);
    const target = members.find((member) => member.userId === input.toUserId);
    if (!source || !target || source.role !== "broker" || target.role !== "broker" || target.status !== "active" || !target.userActive || target.userStatus !== "active" || !target.branchId) {
      throw new Error("Selecione um corretor de destino ativo no mesmo tenant.");
    }
    if (context.role === "manager" && (!isContextUnit(context, source.branchId) || !isContextUnit(context, target.branchId))) {
      throw new Error("Gestores só podem transferir leads entre corretores da unidade autorizada.");
    }

    const [targetBranch] = await db.select({ id: schema.branches.id, status: schema.branches.status, acceptingLeads: schema.branches.acceptingLeads, isDistributionHub: schema.branches.isDistributionHub })
      .from(schema.branches).where(and(eq(schema.branches.id, target.branchId), eq(schema.branches.tenantId, context.tenantId))).limit(1);
    if (!targetBranch) throw new Error("A unidade do corretor de destino não está ativa e apta a receber leads.");
    const targetQueueId = await ensureDefaultQueue(context.tenantId, target.branchId, context.userId);
    // DEC-133 (Pós Venda): com origem OU destino na Pós Venda, a isenção
    // dispensa a exigência de unidade ativa/aceitando leads na transferência
    // de carteira; a salvaguarda de membro ativo no tenant já foi feita acima.
    const postSaleExemptQueueName = await findPostSaleExemptionQueueName({ tenantId: context.tenantId, targetQueueId }).catch(() => null);
    if (!postSaleExemptQueueName && (targetBranch.status !== "active" || !targetBranch.acceptingLeads || targetBranch.isDistributionHub)) throw new Error("A unidade do corretor de destino não está ativa e apta a receber leads.");

    const leadsToTransfer = await db.select({
      id: schema.leads.id,
      branchId: schema.leads.branchId,
      queueId: schema.leads.queueId,
      status: schema.leads.status,
      distributionStatus: schema.leads.distributionStatus,
      firstContactAt: schema.leads.firstContactAt,
      serviceStartedAt: schema.leads.serviceStartedAt,
    }).from(schema.leads).where(and(
      eq(schema.leads.tenantId, context.tenantId),
      eq(schema.leads.corretorId, input.fromUserId),
      source.branchId ? eq(schema.leads.branchId, source.branchId) : sql`true`,
      isNull(schema.leads.archivedAt),
      isNull(schema.leads.deletedAt),
    ));
    const assignedAt = new Date();
    const [tenantPolicy] = await db.select({ feedbackRequiredEnabled: schema.tenants.feedbackRequiredEnabled, feedbackGraceMinutes: schema.tenants.feedbackGraceMinutes, slaFirstContactMinutes: schema.tenants.slaFirstContactMinutes }).from(schema.tenants).where(eq(schema.tenants.id, context.tenantId)).limit(1);
    await db.transaction(async (tx) => {
      for (const lead of leadsToTransfer) {
        const activeLead = !["lost", "converted"].includes(lead.status);
        const transferred = await tx.update(schema.leads).set({
          branchId: target.branchId,
          queueId: targetQueueId,
          dutyScheduleId: null,
          corretorId: input.toUserId,
          assignedAt: activeLead ? assignedAt : undefined,
          firstContactAt: activeLead ? null : lead.firstContactAt,
          serviceStartedAt: activeLead ? null : lead.serviceStartedAt,
          serviceStartedBy: activeLead ? null : undefined,
          status: activeLead ? "distributed" : lead.status,
          distributionStatus: activeLead ? "assigned" : lead.distributionStatus,
          assignmentSource: activeLead ? context.role === "director" ? "manual_director" : "manual_manager" : undefined,
          assignmentStrategy: activeLead ? "manual" : undefined,
          distributionUpdatedAt: activeLead ? assignedAt : undefined,
          stageEnteredAt: activeLead ? assignedAt : undefined,
        }).where(and(
          eq(schema.leads.tenantId, context.tenantId),
          eq(schema.leads.id, lead.id),
          eq(schema.leads.corretorId, input.fromUserId),
        )).returning({ id: schema.leads.id });
        if (!transferred.length) continue;
        if (activeLead) {
          await tx.update(schema.leadAssignmentAttempts).set({ status: "released", releasedAt: assignedAt, releaseReason: "Transferência manual de carteira entre unidades; atendimento reiniciado." }).where(and(
            eq(schema.leadAssignmentAttempts.tenantId, context.tenantId),
            eq(schema.leadAssignmentAttempts.leadId, lead.id),
            eq(schema.leadAssignmentAttempts.status, "open"),
          ));
          if (tenantPolicy?.feedbackRequiredEnabled !== false) await tx.insert(schema.leadAssignmentAttempts).values({
            id: randomUUID(), tenantId: context.tenantId, leadId: lead.id, brokerId: input.toUserId, sequence: 1,
            assignedAt, feedbackDueAt: new Date(assignedAt.getTime() + ((Number.parseInt(tenantPolicy?.slaFirstContactMinutes ?? "15", 10) || 15) + (Number.parseInt(tenantPolicy?.feedbackGraceMinutes ?? "5", 10) || 5)) * 60_000),
            status: "open", createdAt: assignedAt,
          });
        }
        await tx.update(schema.leadOffers).set({ status: "CANCELLED", updatedAt: assignedAt }).where(and(
          eq(schema.leadOffers.tenantId, context.tenantId),
          eq(schema.leadOffers.leadId, lead.id),
          inArray(schema.leadOffers.status, ["PENDING", "SENT", "DELIVERED", "READ"]),
        ));
        await tx.insert(schema.leadDistributionEvents).values({
          id: randomUUID(), tenantId: context.tenantId, leadId: lead.id, fromBranchId: lead.branchId,
          toBranchId: target.branchId, fromQueueId: lead.queueId, toQueueId: targetQueueId,
          previousOwnerId: input.fromUserId, newOwnerId: input.toUserId, action: "assigned",
          source: context.role === "director" ? "manual_director" : "manual_manager", strategy: "manual",
          reason: postSaleExemptQueueName
            ? `Transferência manual de carteira com isenção da fila "${postSaleExemptQueueName}"; bloqueios de negócio dispensados (DEC-133).`
            : "Transferência manual de carteira entre unidades; fila e campanha não restringem a atribuição.",
          metadata: { assignmentScope: "manual_cross_unit_override", previousStatus: lead.status, serviceRestarted: activeLead },
          actorId: context.userId, createdAt: assignedAt,
        });
        await tx.insert(schema.auditLogs).values({ id: randomUUID(), userId: context.userId, entidade: "lead", entidadeId: lead.id, acao: postSaleExemptQueueName ? postSaleTransferAuditAction(postSaleExemptQueueName) : "lead.manual_cross_unit_transfer" });
        if (activeLead) await tx.insert(schema.leadInteractions).values({ id: randomUUID(), leadId: lead.id, userId: context.userId, tipo: "system_alert", conteudo: "Atribuição transferida manualmente para outra unidade e corretor; atendimento e SLA reiniciados, com histórico preservado." });
      }
    });

    invalidateTenantContextCache(); // role/unit/status changes apply at once
    void publishLeadInvalidation({ tenantId: context.tenantId, actorId: context.userId, branchIds: [source.branchId, target.branchId].filter((id): id is string => Boolean(id)), brokerIds: [input.fromUserId, input.toUserId] }).catch(() => undefined);
    return { success: true };
  } catch (e) {
    const message = e instanceof Error ? e.message : "Erro desconhecido ao transferir leads.";
    return { success: false, error: message };
  }
}

/** Busca convites pendentes associados a membros sem userId ativo */
export async function getPendingInvitesAction() {
  const context = await getRequiredTenantContext();
  await requireCargoCapability(context, "convidar_corretor");
  const db = getDatabase();
  return db.select({
    id: schema.brokerInvitations.id,
    brokerProfileId: schema.brokerInvitations.brokerProfileId,
    email: schema.brokerInvitations.email,
    status: schema.brokerInvitations.status,
    expiresAt: schema.brokerInvitations.expiresAt,
    deliveryStatus: schema.brokerInvitations.deliveryStatus,
    createdAt: schema.brokerInvitations.createdAt,
    name: schema.brokerProfiles.professionalName,
    phone: schema.brokerProfiles.phone,
  })
    .from(schema.brokerInvitations)
    .innerJoin(schema.brokerProfiles, eq(schema.brokerInvitations.brokerProfileId, schema.brokerProfiles.id))
    .where(
      and(
        eq(schema.brokerInvitations.tenantId, context.tenantId),
        eq(schema.brokerInvitations.status, "PENDING"),
      ),
    )
    .orderBy(schema.brokerInvitations.createdAt);
}

type InvitationTarget = Parameters<typeof canRevokeTeamInvitation>[1];

/**
 * The invitation behind an id from any team screen: the invitation itself, or
 * the member's profile, membership or user (the Lite team list sends the
 * membership id). A member id only matches a pending invitation; an exact
 * invitation id matches whatever its status, so the caller can say it is no
 * longer pending.
 */
async function findTeamInvitation(tenantId: string, identifier: string) {
  const [invitation] = await getDatabase().select({
    id: schema.brokerInvitations.id,
    status: schema.brokerInvitations.status,
    userId: schema.brokerProfiles.userId,
    role: schema.brokerInvitations.role,
    branchId: schema.brokerInvitations.branchId,
    supervisorId: sql<string | null>`coalesce(${schema.tenantMemberships.supervisorId}, ${schema.brokerInvitations.supervisorId})`,
    membershipRole: schema.tenantMemberships.role,
    memberBranchId: schema.tenantMemberships.branchId,
  }).from(schema.brokerInvitations)
    .innerJoin(schema.brokerProfiles, and(eq(schema.brokerProfiles.id, schema.brokerInvitations.brokerProfileId), eq(schema.brokerProfiles.tenantId, tenantId)))
    .leftJoin(schema.tenantMemberships, and(eq(schema.tenantMemberships.userId, schema.brokerProfiles.userId), eq(schema.tenantMemberships.tenantId, tenantId)))
    .where(and(
      eq(schema.brokerInvitations.tenantId, tenantId),
      or(
        eq(schema.brokerInvitations.id, identifier),
        and(
          eq(schema.brokerInvitations.status, "PENDING"),
          or(eq(schema.brokerInvitations.brokerProfileId, identifier), eq(schema.brokerProfiles.userId, identifier), eq(schema.tenantMemberships.id, identifier)),
        ),
      ),
    ))
    .limit(1);
  if (!invitation) return null;
  const target: InvitationTarget = {
    userId: invitation.userId,
    role: invitation.membershipRole ?? invitation.role,
    branchId: invitation.memberBranchId ?? invitation.branchId,
    supervisorId: invitation.supervisorId,
  };
  return { id: invitation.id, status: invitation.status, target };
}

/** A member without a pending invitation (expired or never sent): resending creates a new one. */
async function findInvitationMember(tenantId: string, identifier: string): Promise<InvitationTarget | null> {
  const db = getDatabase();
  const [membership] = await db.select({
    userId: schema.tenantMemberships.userId,
    role: schema.tenantMemberships.role,
    branchId: schema.tenantMemberships.branchId,
    supervisorId: schema.tenantMemberships.supervisorId,
  }).from(schema.tenantMemberships)
    .where(and(eq(schema.tenantMemberships.tenantId, tenantId), or(eq(schema.tenantMemberships.id, identifier), eq(schema.tenantMemberships.userId, identifier))))
    .limit(1);
  if (membership) return membership;
  const [profile] = await db.select({ userId: schema.brokerProfiles.userId, branchId: schema.brokerProfiles.branchId })
    .from(schema.brokerProfiles)
    .where(and(eq(schema.brokerProfiles.tenantId, tenantId), eq(schema.brokerProfiles.id, identifier)))
    .limit(1);
  return profile ? { userId: profile.userId, role: "broker", branchId: profile.branchId, supervisorId: null } : null;
}

export async function resendInviteAction(_prev: TeamActionState, formData: FormData): Promise<TeamActionState> {
  try {
    const identifier = String(formData.get("memberId") ?? formData.get("invitationId") ?? "").trim();
    const context = await getRequiredTenantContext();
    await requireCargoCapability(context, "convidar_corretor");
    const invitation = await findTeamInvitation(context.tenantId, identifier);
    // An expired invitation is renewed too: its member decides the scope.
    const target = invitation?.target ?? await findInvitationMember(context.tenantId, identifier);
    if (!target) throw new Error("Convite ou membro não encontrado.");
    if (!canRevokeTeamInvitation(context, target)) throw new Error("Este convite está fora do seu escopo de gestão.");
    const result = await resendTeamInvitation(identifier);
    invalidateTenantContextCache(); // role/unit/status changes apply at once
    return { success: true, ...result };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Erro ao reenviar convite." };
  }
}

export async function revokeInviteAction(_prev: TeamActionState, formData: FormData): Promise<TeamActionState> {
  try {
    const invitationId = String(formData.get("invitationId") ?? "").trim();
    const context = await getRequiredTenantContext();
    await requireCargoCapability(context, "convidar_corretor");
    const db = getDatabase();

    const invitation = await findTeamInvitation(context.tenantId, invitationId);
    if (!invitation) throw new Error("Convite não encontrado.");
    if (invitation.status !== "PENDING") throw new Error("Este convite não está mais pendente.");
    if (!canRevokeTeamInvitation(context, invitation.target)) throw new Error("Este convite está fora do seu escopo de gestão.");

    await db
      .update(schema.brokerInvitations)
      .set({ status: "REVOKED", revokedAt: new Date() })
      .where(and(eq(schema.brokerInvitations.id, invitation.id), eq(schema.brokerInvitations.tenantId, context.tenantId), eq(schema.brokerInvitations.status, "PENDING")));

    await db.insert(schema.auditLogs).values({ id: randomUUID(), userId: context.userId, entidade: "broker_invitation", entidadeId: invitation.id, acao: "revogou_convite" });
    invalidateTenantContextCache(); // role/unit/status changes apply at once
    return { success: true };
  } catch (e) {
    return { success: false, error: e instanceof Error ? e.message : "Erro ao revogar convite." };
  }
}

export async function importBrokersAction(
  _prev: TeamActionState,
  formData: FormData
): Promise<TeamActionState & { report?: string }> {
  try {
    const context = await getRequiredTenantContext();
    await requireCargoCapability(context, "convidar_corretor");
    if (context.role !== "director" && context.role !== "manager") {
      throw new Error("Não autorizado.");
    }
    const file = formData.get("file") as File;
    if (!file || file.size === 0) {
      throw new Error("Arquivo CSV inválido ou vazio.");
    }
    const text = await file.text();
    const headerLine = text.split(/\r?\n/, 1)[0]?.toLowerCase() ?? "";
    const delimiter = headerLine.includes(";") ? ";" : ",";
    const rows = parseCsv(text, delimiter).map((row) => Object.fromEntries(
      Object.entries(row).map(([key, value]) => [key.replace(/^\uFEFF/, "").trim().toLowerCase(), value]),
    ));
    if (rows.length === 0) throw new Error("O arquivo CSV deve conter um cabeçalho e pelo menos uma linha de dados.");
    const headers = Object.keys(rows[0]);
    if (!headers.includes("nome") || !headers.includes("telefone")) {
      throw new Error("O cabeçalho do CSV deve conter nome e telefone. E-mail, CPF e unidade são opcionais.");
    }

    const db = getDatabase();
    let imported = 0;
    let queued = 0;
    const errors: string[] = [];
    const createdInvitations: Array<{
      invitationId: string;
      branchId: string;
      phone: string;
      name: string;
    }> = [];
    const phonesInFile = new Set<string>();
    const emailsInFile = new Set<string>();

    await db.transaction(async (tx) => {
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        const lineNumber = i + 2;
        const name = String(row.nome ?? "").trim();
        const email = String(row.email ?? "").trim().toLowerCase() || null;
        const phone = String(row.telefone ?? "").replace(/\D/g, "");
        const cpf = String(row.cpf ?? "").replace(/\D/g, "") || null;

        if (!name || phone.length < 10 || phone.length > 15) {
          errors.push(`Linha ${lineNumber}: informe nome e um telefone internacional válido.`);
          continue;
        }
        if (email && !z.string().email().safeParse(email).success) {
          errors.push(`Linha ${lineNumber}: e-mail inválido.`);
          continue;
        }
        if (phonesInFile.has(phone)) {
          errors.push(`Linha ${lineNumber}: telefone repetido no arquivo.`);
          continue;
        }
        if (email && emailsInFile.has(email)) {
          errors.push(`Linha ${lineNumber}: e-mail repetido no arquivo.`);
          continue;
        }
        phonesInFile.add(phone);
        if (email) emailsInFile.add(email);

        const [existingEmail] = email ? await tx
          .select({ id: schema.brokerProfiles.id })
          .from(schema.brokerProfiles)
          .where(and(eq(schema.brokerProfiles.invitedEmail, email), eq(schema.brokerProfiles.tenantId, context.tenantId)))
          .limit(1) : [];
        if (existingEmail) {
          errors.push(`Linha ${lineNumber}: e-mail ${email} já cadastrado.`);
          continue;
        }

        const [existingIdentity] = email ? await tx
          .select({ id: schema.user.id })
          .from(schema.user)
          .where(eq(schema.user.email, email))
          .limit(1) : [];
        if (existingIdentity) {
          errors.push(`Linha ${lineNumber}: o e-mail ${email} já pertence a uma conta existente.`);
          continue;
        }

        const [existingPhone] = await tx
          .select({ id: schema.brokerProfiles.id })
          .from(schema.brokerProfiles)
          .where(and(eq(schema.brokerProfiles.phone, phone), eq(schema.brokerProfiles.tenantId, context.tenantId)))
          .limit(1);
        if (existingPhone) {
          errors.push(`Linha ${lineNumber}: telefone já cadastrado.`);
          continue;
        }

        const [existingCpf] = cpf ? await tx
          .select({ id: schema.brokerProfiles.id })
          .from(schema.brokerProfiles)
          .where(and(eq(schema.brokerProfiles.cpf, cpf), eq(schema.brokerProfiles.tenantId, context.tenantId)))
          .limit(1) : [];
        if (existingCpf) {
          errors.push(`Linha ${lineNumber}: CPF ${cpf} já cadastrado.`);
          continue;
        }

        let targetBranchId = context.branchId;
        if (context.role === "director") {
          const branchVal = String(row.unidade ?? "").trim();
          if (branchVal) {
            const [matchedBranch] = await tx
              .select({ id: schema.branches.id })
              .from(schema.branches)
              .where(
                and(
                  eq(schema.branches.tenantId, context.tenantId),
                  eq(schema.branches.status, "active"),
                  sql`(${schema.branches.id} = ${branchVal} or lower(${schema.branches.name}) = lower(${branchVal}))`
                )
              )
              .limit(1);
            if (matchedBranch) {
              targetBranchId = matchedBranch.id;
            } else {
              errors.push(`Linha ${lineNumber}: Unidade "${branchVal}" não encontrada.`);
              continue;
            }
          } else {
            const [firstBranch] = await tx
              .select({ id: schema.branches.id })
              .from(schema.branches)
              .where(and(eq(schema.branches.tenantId, context.tenantId), eq(schema.branches.status, "active")))
              .limit(1);
            if (firstBranch) {
              targetBranchId = firstBranch.id;
            } else {
              errors.push(`Linha ${lineNumber}: Nenhuma filial ativa cadastrada.`);
              continue;
            }
          }
        }

        if (!targetBranchId) {
          errors.push(`Linha ${lineNumber}: Unidade não especificada.`);
          continue;
        }

        const internalCode = await generateNextInternalCode(tx, context.tenantId);
        const brokerProfileId = randomUUID();

        await tx.insert(schema.brokerProfiles).values({
          id: brokerProfileId,
          tenantId: context.tenantId,
          branchId: targetBranchId,
          userId: null,
          internalCode,
          professionalName: name,
          phone,
          invitedEmail: email,
          cpf,
          lifecycleStatus: "INVITED",
          managerId: context.userId,
          invitedAt: new Date(),
          createdAt: new Date(),
          updatedAt: new Date(),
        });

        const invitation = await createBrokerInvitation(
          tx,
          context.tenantId,
          targetBranchId,
          brokerProfileId,
          email,
          "broker",
          "broker",
        );
        createdInvitations.push({ invitationId: invitation.id, branchId: targetBranchId, phone, name });

        await tx.insert(schema.auditLogs).values({
          id: randomUUID(),
          userId: context.userId,
          entidade: "broker_profile",
          entidadeId: brokerProfileId,
          acao: "importou_corretor_pendente",
        });

        imported++;
      }
    });

    for (const invitation of createdInvitations) {
      const status = await enqueueBrokerInvitation({
        tenantId: context.tenantId,
        branchId: invitation.branchId,
        invitationId: invitation.invitationId,
        destinationPhone: invitation.phone,
        name: invitation.name,
        jobTitle: "broker",
        role: "broker",
        requestedBy: context.userId,
        scheduleDelivery: false,
      });
      if (status === "queued") queued += 1;
    }
    if (queued > 0) {
      scheduleAfterResponse("team-csv-invitation-outbound", () => processMetaOutboundBatch(3, context.tenantId));
    }

    let reportMessage = `Importação concluída. ${imported} corretores ficaram pendentes de ativação; ${queued} convites foram enfileirados no WhatsApp oficial.`;
    if (errors.length > 0) {
      reportMessage += ` Erros encontrados:\n${errors.join("\n")}`;
    }
    invalidateTenantContextCache(); // role/unit/status changes apply at once
    void publishTeamInvalidation({ tenantId: context.tenantId, actorId: context.userId, affectedUserIds: [] }).catch(() => undefined);
    return { success: true, report: reportMessage };
  } catch (e) {
    const message = e instanceof Error ? e.message : "Erro desconhecido ao importar.";
    return { success: false, error: message };
  }
}

export async function generateResetPasswordLinkAction(
  _prev: TeamActionState & { resetUrl?: string },
  formData: FormData,
): Promise<TeamActionState & { resetUrl?: string; resetWhatsApp?: "sent" | "failed" | "no_phone" }> {
  try {
    await requireCargoCapability(await getRequiredTenantContext(), "convidar_corretor");
    const userId = String(formData.get("userId") ?? "").trim();
    if (!userId) throw new Error("ID do usuário é obrigatório.");

    const result = await generatePasswordResetLinkForMember(userId);
    invalidateTenantContextCache(); // role/unit/status changes apply at once
    return { success: true, resetUrl: result.resetUrl, resetWhatsApp: result.whatsappStatus };
  } catch (e) {
    const message = e instanceof Error ? e.message : "Erro ao gerar link de redefinição de senha.";
    return { success: false, error: message };
  }
}

