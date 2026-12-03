"use server";

import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { and, eq, inArray, ne } from "drizzle-orm";
import { z } from "zod";

import { claimSignupLink } from "@/features/team/supervisor-signup";
import { getDatabase, schema, type DatabaseExecutor } from "@/shared/db";
import { buildCredentialAccount } from "@/shared/auth/credential-account";
import { brokerOpenToSupervisor } from "@/features/team/broker-open-to-supervisor";
import { classifyExistingTeamIdentity } from "@/features/team/identity-reuse-policy";
import { enqueueBrokerAccountActivationNotice, type BrokerAccountActivationNoticeStatus } from "@/features/team/broker-account-activation-delivery";
import { isOnboardingPasswordLongEnough } from "@/features/team/onboarding-password-policy";
import { promotePendingRosterEntries } from "@/features/lead-distribution/duty-roster-pending";
import { claimPendingInvitation } from "./invitation-accept-claim";

const completeOnboardingSchema = z.object({
  invitationId: z.string().uuid().optional(),
  teamToken: z.string().regex(/^[A-Za-z0-9_-]{43}$/).optional(),
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  name: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(8).max(30),
  cpf: z.string().trim().max(20).optional().or(z.literal("")),
  birthDate: z.string().trim().min(10).max(10), // YYYY-MM-DD
  password: z.string().refine(isOnboardingPasswordLongEnough, "Digite uma senha.").max(128),
  termsAccepted: z.literal("on"),
});

export type OnboardingResult = { success?: boolean; error?: string; email?: string; activationNoticeStatus?: BrokerAccountActivationNoticeStatus; /** The e-mail already had a login active in another company: its password was kept. */ keptExistingPassword?: boolean };

async function activate(db: DatabaseExecutor, input: z.infer<typeof completeOnboardingSchema>, invitationId: string) {
  // 1. Fetch and validate invitation
  const [invitation] = await db
    .select()
    .from(schema.brokerInvitations)
    .where(and(eq(schema.brokerInvitations.id, invitationId), eq(schema.brokerInvitations.status, "PENDING")))
    .limit(1);

  if (!invitation) {
    throw new Error("Convite inválido ou já utilizado.");
  }

  if (new Date() > invitation.expiresAt) {
    throw new Error("O convite expirou. Solicite um novo link ao gestor.");
  }

  // 2. Fetch and validate broker profile
  const [profile] = await db
    .select()
    .from(schema.brokerProfiles)
    .where(and(
      eq(schema.brokerProfiles.id, invitation.brokerProfileId),
      eq(schema.brokerProfiles.tenantId, invitation.tenantId),
    ))
    .limit(1);

  if (!profile) {
    throw new Error("Perfil de corretor correspondente não encontrado.");
  }
  const accessEmail = invitation.email?.trim().toLowerCase() || input.email;
  if (invitation.email && invitation.email.toLowerCase() !== input.email) {
    throw new Error("O e-mail informado não corresponde ao convite.");
  }
  const [emailInTenant] = await db
    .select({ id: schema.brokerProfiles.id })
    .from(schema.brokerProfiles)
    .where(and(
      eq(schema.brokerProfiles.tenantId, invitation.tenantId),
      eq(schema.brokerProfiles.invitedEmail, accessEmail),
      ne(schema.brokerProfiles.id, profile.id),
    ))
    .limit(1);
  if (emailInTenant) throw new Error("Este e-mail já pertence a outro membro desta corretora.");

  // 3. Clean and validate CPF matches the profile one
  const cleanInputCpf = input.cpf?.replace(/\D/g, "") || "";
  const cleanProfileCpf = profile.cpf?.replace(/\D/g, "") || "";
  if (cleanInputCpf && cleanProfileCpf && cleanInputCpf !== cleanProfileCpf) {
    throw new Error("O CPF informado não coincide com o CPF cadastrado pelo gestor.");
  }

  // 4. Validate email in user table
  const [existingUser] = await db
    .select({ id: schema.user.id })
    .from(schema.user)
    .where(eq(schema.user.email, accessEmail))
    .limit(1);

  if (input.teamToken && existingUser) {
    throw new Error("Este link é para um novo acesso. Se você já possui conta, fale com o supervisor.");
  }
  const [identity] = existingUser ? await db
    .select({ id: schema.user.id, active: schema.user.active, status: schema.user.status })
    .from(schema.user)
    .where(eq(schema.user.id, existingUser.id))
    .limit(1) : [];
  const [membershipForIdentity] = existingUser ? await db
    .select({ id: schema.tenantMemberships.id })
    .from(schema.tenantMemberships)
    .where(and(
      eq(schema.tenantMemberships.tenantId, invitation.tenantId),
      eq(schema.tenantMemberships.userId, existingUser.id),
    ))
    .limit(1) : [];
  const identityDecision = classifyExistingTeamIdentity(identity ?? null, membershipForIdentity ?? null, profile.userId);
  if (identityDecision.kind === "tenant-conflict") {
    throw new Error("Este e-mail já pertence a outro membro desta corretora.");
  }
  const userId = identityDecision.kind === "reuse" || identityDecision.kind === "reactivate"
    ? identityDecision.userId
    : randomUUID();

  const hashedPassword = await hashPassword(input.password);
  // An existing login active in another company keeps its password: an
  // invite must never change someone's access elsewhere. With no other
  // active company, the password typed here is the one that works.
  const activeElsewhere = identityDecision.kind === "reuse"
    ? await db.select({ id: schema.tenantMemberships.id }).from(schema.tenantMemberships).where(and(
      eq(schema.tenantMemberships.userId, identityDecision.userId),
      ne(schema.tenantMemberships.tenantId, invitation.tenantId),
      eq(schema.tenantMemberships.status, "active"),
    )).limit(1)
    : [];
  const setPasswordOnReuse = identityDecision.kind === "reuse" && activeElsewhere.length === 0;
  const keptExistingPassword = identityDecision.kind === "reuse" && !setPasswordOnReuse;

  // 5. Run transactional activation
  await db.transaction(async (tx) => {
    const acceptedAt = new Date();
    const claimedInvitation = await claimPendingInvitation(tx, { id: invitation.id, tenantId: invitation.tenantId, email: accessEmail, now: acceptedAt });
    if (!claimedInvitation) throw new Error("O convite expirou ou já foi usado por outra pessoa. Peça um novo convite ao gestor.");
    let acceptedSupervisorId: string | null = null;
    if (invitation.role === "broker" && invitation.supervisorId) {
      const [supervisor] = await tx.select({ userId: schema.tenantMemberships.userId })
        .from(schema.tenantMemberships)
        .innerJoin(schema.user, eq(schema.user.id, schema.tenantMemberships.userId))
        .where(and(
          eq(schema.tenantMemberships.tenantId, invitation.tenantId),
          eq(schema.tenantMemberships.userId, invitation.supervisorId),
          eq(schema.tenantMemberships.branchId, invitation.branchId),
          // Supervisor da equipe, ou o gestor que convidou (o corretor entra sob a supervisão dele, 02/12/2026).
          inArray(schema.tenantMemberships.role, ["supervisor", "manager"]),
          eq(schema.tenantMemberships.status, "active"),
          eq(schema.user.status, "active"),
          eq(schema.user.active, true),
        )).limit(1).for("update");
      if (!supervisor) throw new Error("A equipe deste convite não está mais ativa. Peça um novo convite ao gestor.");
      acceptedSupervisorId = supervisor.userId;
    }

    if (!existingUser) {
      await tx.insert(schema.user).values({
        id: userId,
        name: input.name,
        email: accessEmail,
        emailVerified: !input.teamToken,
        active: true,
        status: "active",
      });
    } else if (identityDecision.kind === "reactivate") {
      await tx.update(schema.user).set({
        name: input.name,
        email: accessEmail,
        emailVerified: true,
        active: true,
        status: "active",
        updatedAt: new Date(),
      }).where(eq(schema.user.id, userId));
    }

    // A deleted tenant member may still have a valid global credential.
    // Preserve that credential so re-adding the member does not change
    // access in another tenant. Only brand-new identities receive a
    // password account here.
    const [credentialAccount] = await tx
      .select({ id: schema.account.id })
      .from(schema.account)
      .where(eq(schema.account.userId, userId))
      .limit(1);
    if (!credentialAccount) {
      await tx.insert(schema.account).values(buildCredentialAccount({
        id: randomUUID(),
        userId,
        password: hashedPassword,
      }));
    } else if (identityDecision.kind === "reactivate" || setPasswordOnReuse) {
      await tx
        .update(schema.account)
        .set({ password: hashedPassword, updatedAt: new Date() })
        .where(and(
          eq(schema.account.userId, userId),
          eq(schema.account.providerId, "credential"),
        ));
    }

    // Upsert tenant membership
    const [existingMembership] = await tx
      .select({ id: schema.tenantMemberships.id })
      .from(schema.tenantMemberships)
      .where(
        and(
          eq(schema.tenantMemberships.tenantId, invitation.tenantId),
          eq(schema.tenantMemberships.userId, userId)
        )
      )
      .limit(1);

    if (existingMembership) {
      await tx
        .update(schema.tenantMemberships)
        .set({
          branchId: invitation.branchId,
          role: invitation.role,
          jobTitle: invitation.jobTitle as typeof schema.teamJobTitleValues[number],
          customRoleId: invitation.customRoleId,
          supervisorId: acceptedSupervisorId,
          status: "active",
          updatedAt: new Date(),
        })
        .where(eq(schema.tenantMemberships.id, existingMembership.id));
    } else {
      const membershipId = randomUUID();
      await tx.insert(schema.tenantMemberships).values({
        id: membershipId,
        tenantId: invitation.tenantId,
        userId,
        branchId: invitation.branchId,
        supervisorId: acceptedSupervisorId,
        role: invitation.role,
        jobTitle: invitation.jobTitle as typeof schema.teamJobTitleValues[number],
        customRoleId: invitation.customRoleId,
        status: "active",
      });
    }

    if (invitation.role === "supervisor" && invitation.supervisedBrokerIds.length) {
      const requestedIds = [...new Set(invitation.supervisedBrokerIds.filter((id): id is string => typeof id === "string" && id.length > 0))];
      if (requestedIds.length) {
        const stillAvailable = await tx.select({ userId: schema.tenantMemberships.userId })
          .from(schema.tenantMemberships)
          .innerJoin(schema.user, eq(schema.user.id, schema.tenantMemberships.userId))
          .where(and(
            eq(schema.tenantMemberships.tenantId, invitation.tenantId),
            eq(schema.tenantMemberships.branchId, invitation.branchId),
            eq(schema.tenantMemberships.role, "broker"),
            eq(schema.tenantMemberships.status, "active"),
            eq(schema.user.status, "active"),
            eq(schema.user.active, true),
            brokerOpenToSupervisor(),
            inArray(schema.tenantMemberships.userId, requestedIds),
          )).for("update");
        const availableIds = stillAvailable.map((row) => row.userId);
        if (availableIds.length) {
          await tx.update(schema.tenantMemberships).set({ supervisorId: userId, updatedAt: new Date() })
            .where(and(
              eq(schema.tenantMemberships.tenantId, invitation.tenantId),
              eq(schema.tenantMemberships.branchId, invitation.branchId),
              eq(schema.tenantMemberships.role, "broker"),
              eq(schema.tenantMemberships.status, "active"),
              brokerOpenToSupervisor(),
              inArray(schema.tenantMemberships.userId, availableIds),
            ));
        }
        await tx.insert(schema.auditLogs).values({
          id: randomUUID(),
          userId,
          entidade: "supervisor_team",
          entidadeId: userId,
          acao: `supervisor_team.invitation_members_assigned:${availableIds.length}`,
        });
        if (availableIds.length !== requestedIds.length) {
          await tx.insert(schema.auditLogs).values({
            id: randomUUID(),
            userId,
            entidade: "supervisor_team",
            entidadeId: userId,
            acao: `supervisor_team.invitation_members_skipped:${requestedIds.length - availableIds.length}`,
          });
        }
      }
    }

    // Update broker profile
    await tx
      .update(schema.brokerProfiles)
      .set({
        userId,
        lifecycleStatus: "ACTIVE",
        activatedAt: new Date(),
        professionalName: input.name,
        phone: input.phone,
        invitedEmail: accessEmail,
        cpf: cleanInputCpf || profile.cpf,
        updatedAt: new Date(),
      })
      .where(and(eq(schema.brokerProfiles.id, profile.id), eq(schema.brokerProfiles.tenantId, invitation.tenantId)));

    // Plantões the broker was put on before having an account become real roster rows now.
    await promotePendingRosterEntries(tx, { tenantId: invitation.tenantId, brokerProfileId: profile.id, userId, branchId: invitation.branchId ?? profile.branchId });

    // Set onboarding complete
    const onboardingId = randomUUID();
    const onboardingValues = {
      id: onboardingId,
      userId,
      tenantId: invitation.tenantId,
      status: "COMPLETED",
      completedAt: new Date(),
      updatedAt: new Date(),
    } as const;
    const insertedOnboarding = await tx
      .insert(schema.userOnboarding)
      .values(onboardingValues)
      .onConflictDoNothing()
      .returning({ id: schema.userOnboarding.id });
    if (insertedOnboarding.length === 0) {
      await tx
        .update(schema.userOnboarding)
        .set({ status: "COMPLETED", completedAt: onboardingValues.completedAt, updatedAt: onboardingValues.updatedAt })
        .where(and(eq(schema.userOnboarding.userId, userId), eq(schema.userOnboarding.tenantId, invitation.tenantId)));
    }

    // Save terms acceptance
    await tx.insert(schema.termsAcceptances).values({
      id: randomUUID(),
      tenantId: invitation.tenantId,
      userId,
      termsVersion: "v1.0",
      acceptedAt: new Date(),
    });

    // Save audit log
    await tx.insert(schema.auditLogs).values({
      id: randomUUID(),
      userId,
      entidade: "user_onboarding",
      entidadeId: onboardingId,
      acao: "concluiu_onboarding",
    });

    if (identityDecision.kind === "reactivate") {
      await tx.insert(schema.auditLogs).values({
        id: randomUUID(),
        userId,
        entidade: "user",
        entidadeId: userId,
        acao: "reativou_identidade_em_reconvite",
      });
    }
  });

  return { invitation, accessEmail, keptExistingPassword, userId };
}

export async function completeOnboardingAction(
  _prev: OnboardingResult,
  formData: FormData
): Promise<OnboardingResult> {
  try {
    const input = completeOnboardingSchema.parse(Object.fromEntries(formData));
    const db = getDatabase();

    const token = input.teamToken;
    const activation = token
      ? await db.transaction(async (tx) => {
        const invitationId = await claimSignupLink(tx, token, input);
        return activate(tx, { ...input, phone: input.phone.replace(/\D/g, "") }, invitationId);
      })
      : await activate(db, input, z.string().uuid().parse(input.invitationId));
    const { invitation, accessEmail, keptExistingPassword, userId } = activation;

    // Activation is already committed at this point. The notification is a
    // durable, idempotent follow-up and can never roll back a valid account.
    let activationNoticeStatus: BrokerAccountActivationNoticeStatus = "failed";
    try {
      activationNoticeStatus = await enqueueBrokerAccountActivationNotice({
        tenantId: invitation.tenantId,
        invitationId: invitation.id,
        memberName: input.name,
        requestedBy: userId,
      });
    } catch {
      // Keep onboarding successful if the optional communication follow-up is
      // unavailable; the audit/outbox path records the operational failure.
    }

    return { success: true, email: accessEmail, activationNoticeStatus, keptExistingPassword };
  } catch (e) {
    if (formData.has("teamToken")) {
      if (e instanceof z.ZodError) return { success: false, error: "Confira os dados informados, incluindo o e-mail, o CPF e o telefone com DDD." };
      const knownMessage = e instanceof Error && /^(Este link|Já existe um|Informe um|Este e-mail)/.test(e.message);
      return { success: false, error: knownMessage ? e.message : "Não foi possível concluir o cadastro. Confira os dados ou peça um novo link ao supervisor." };
    }
    const message = e instanceof Error ? e.message : "Erro desconhecido ao concluir o onboarding.";
    return { success: false, error: message };
  }
}
