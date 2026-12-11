import "server-only";

import { randomUUID } from "node:crypto";
import { and, eq, inArray, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { isPreRegistrationEmail } from "./pre-registration-core";
import { absorbPreRegistration } from "./pre-registration";

import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { requireCanCreateRole } from "@/shared/auth/team-permissions";
import { getDatabase, schema } from "@/shared/db";
import { getLiteAudience, isSupervisorWorkspace } from "@/features/broker-workspace/lite-audience";
import { brokerOpenToSupervisor } from "./broker-open-to-supervisor";
import { supervisedBrokersField } from "./supervised-brokers";
import { generateNextInternalCode, createBrokerInvitation } from "./onboarding-helpers";
import { enqueueBrokerInvitation } from "./broker-invitation-delivery";
import { classifyExistingTeamIdentity } from "./identity-reuse-policy";
import { isContextUnit } from "@/shared/auth/unit-scope";
import { roleForCargo } from "@/shared/auth/cargos";

export const createUserInput = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.preprocess(
    (value) => typeof value === "string" && value.trim() === "" ? null : value,
    z.string().trim().email().max(254).transform((value) => value.toLowerCase()).nullable(),
  ),
  phone: z.string().trim().min(8).max(30),
  cpf: z.string().trim().max(20).optional().or(z.literal("")),
  brokerCode: z.preprocess(
    (value) => typeof value === "string" && value.trim() === "" ? undefined : value,
    // 07/12/2026: código da empresa, só números (até 5), como o "86" de "Anderson Nascimento 86".
    z.string().trim().regex(/^[0-9]{1,5}$/, "O código do corretor tem só números, até 5.").transform((value) => String(Number(value))).optional(),
  ),
  // The UI sends the job title and profile separately. Older clients could
  // accidentally send the title (e.g. "marketing") as role; normalize that
  // value server-side so only the two supported access profiles reach the
  // permission guard. A manager request still goes through requireCanCreateRole.
  role: z.preprocess((value) => value === "director" ? "director" : value === "manager" ? "manager" : value === "supervisor" ? "supervisor" : "broker", z.enum(["director", "manager", "supervisor", "broker"])),
  jobTitle: z.enum(schema.teamJobTitleValues).default("broker"),
  branchId: z.string().uuid(),
  customRoleId: z.preprocess(
    (value) => typeof value === "string" && (value.trim() === "" || value === "__none__") ? null : value,
    z.string().uuid().nullable().optional(),
  ),
  // Vínculo do corretor (02/12/2026): escolhido no convite; vazio deixa para definir depois no perfil.
  bond: z.preprocess(
    (value) => typeof value === "string" && value.trim() === "" ? null : value,
    z.enum(["interno", "externo"]).nullable().optional(),
  ),
  // Plantão, Financeiro e Adm são cargos do tipo do diretor: o cargo decide o perfil de acesso (03/12/2026).
}).transform((input) => ({ ...input, name: brokerNameWithCode(input.name, input.jobTitle === "broker" ? input.brokerCode : undefined), role: roleForCargo(input.jobTitle) ?? input.role }));

/** O código fica no fim do nome do corretor ("Rafael Souza 86"); nome que já tem número foi cadastrado assim e fica como está. */
export function brokerNameWithCode(name: string, code: string | undefined) {
  return code && !/[0-9]/.test(name) ? `${name} ${code}` : name;
}

export async function createTeamUser(rawInput: unknown) {
  const input = createUserInput.parse(rawInput);
  const context = requireCanCreateRole(await getRequiredTenantContext(), input.role);
  const liteAudience = context.role === "manager" || context.role === "supervisor"
    ? await getLiteAudience(context)
    : null;
  // Gestor (qualquer modo, 10/11): só cria acesso na própria unidade, e precisa ter unidade.
  if (context.role === "manager" && (!context.branchId || !isContextUnit(context, input.branchId))) {
    throw new Error("Gestores só podem criar acessos na própria unidade.");
  }
  if (context.role === "supervisor" && (
    input.role !== "broker" || !context.supervisorTeamScope || !context.branchId || !isContextUnit(context, input.branchId) || !(await isSupervisorWorkspace(context))
  )) {
    throw new Error("Supervisores só podem convidar corretores para a própria equipe.");
  }
  const rawIds = rawInput && typeof rawInput === "object" ? (rawInput as Record<string, unknown>).supervisedBrokerIds : undefined;
  const parsedSupervisedBrokerIds = supervisedBrokersField.safeParse(rawIds);
  if (!parsedSupervisedBrokerIds.success) throw new Error(parsedSupervisedBrokerIds.error.issues[0]?.message ?? "Confira os corretores escolhidos.");
  const selectedBrokerIds = [...new Set(parsedSupervisedBrokerIds.data ?? [])];
  if (selectedBrokerIds.length !== (parsedSupervisedBrokerIds.data ?? []).length) {
    throw new Error("Não repita corretores na equipe do supervisor.");
  }
  if (selectedBrokerIds.length && (context.role !== "manager" || liteAudience !== "manager" || input.role !== "supervisor")) {
    throw new Error("A seleção de corretores está disponível somente ao gestor ao convidar um supervisor.");
  }

  const db = getDatabase();
  const bond = input.role === "broker" ? input.bond ?? null : null;
  // Import sob demanda: o módulo de regras do ERP é pesado e só importa quando há vínculo a gravar.
  const bondReady = bond ? await (await import("@/features/erp/rules/advance-rules-server")).isBrokerBondReady(db) : false;

  if (input.customRoleId) {
    if (input.role === "director") throw new Error("Cargos personalizados não podem ser vinculados a um acesso de Diretor.");
    const [customRole] = await db.select({ id: schema.customRoles.id, scope: schema.customRoles.scope })
      .from(schema.customRoles)
      .where(and(eq(schema.customRoles.id, input.customRoleId), eq(schema.customRoles.tenantId, context.tenantId), eq(schema.customRoles.status, "active")))
      .limit(1);
    if (!customRole) throw new Error("Escolha um cargo personalizado ativo da própria empresa.");
  }

  if (input.brokerCode && (input.role !== "broker" || input.jobTitle !== "broker")) {
    throw new Error("O código do corretor só pode ser informado para membros com cargo de corretor.");
  }
  // 07/12/2026: quem cria o acesso de um corretor (diretor, gestor ou supervisor) informa o código dele.
  if (input.jobTitle === "broker" && !input.brokerCode) {
    throw new Error("Informe o código do corretor.");
  }

  const [branch] = await db
    .select()
    .from(schema.branches)
    .where(
      and(
        eq(schema.branches.id, input.branchId),
        eq(schema.branches.tenantId, context.tenantId),
        eq(schema.branches.status, "active"),
      ),
    )
    .limit(1);
  if (!branch) throw new Error("A filial selecionada não pertence ao tenant ativo ou está inativa.");

  const [existingEmail] = input.email ? await db
    .select({ id: schema.brokerProfiles.id })
    .from(schema.brokerProfiles)
    .where(and(eq(schema.brokerProfiles.invitedEmail, input.email), eq(schema.brokerProfiles.tenantId, context.tenantId)))
    .limit(1) : [];
  if (existingEmail) throw new Error("Já existe um corretor com este e-mail.");

  const normalizedCpf = input.cpf?.replace(/\D/g, "") || null;
  const [existingCpf] = normalizedCpf ? await db
    .select({ id: schema.brokerProfiles.id })
    .from(schema.brokerProfiles)
    .where(and(eq(schema.brokerProfiles.cpf, normalizedCpf), eq(schema.brokerProfiles.tenantId, context.tenantId)))
    .limit(1) : [];
  const normalizedPhone = input.phone.replace(/\D/g, "");
  if (normalizedPhone.length < 10 || normalizedPhone.length > 15) throw new Error("Informe um telefone internacional válido.");
  const [existingPhone] = await db
    .select({ id: schema.brokerProfiles.id })
    .from(schema.brokerProfiles)
    .where(and(eq(schema.brokerProfiles.tenantId, context.tenantId), eq(schema.brokerProfiles.phone, normalizedPhone)))
    .limit(1);
  if (existingPhone) throw new Error("Já existe um acesso com este telefone nesta corretora.");
  if (existingCpf) throw new Error("Já existe um corretor com este CPF.");

  const [existingUser] = input.email ? await db
    .select({ id: schema.user.id })
    .from(schema.user)
    .where(eq(schema.user.email, input.email))
    .limit(1) : [];

  // Cadastro inicial feito pelo e-mail de adiantamento com este código (08/12/2026): completa esse cadastro em vez de
  // recusar o código, e o primeiro acesso reaproveita o mesmo usuário, com os contratos que já entraram.
  const [preRegistered] = input.brokerCode ? await db
    .select({ id: schema.brokerProfiles.id, userId: schema.brokerProfiles.userId, email: schema.user.email })
    .from(schema.brokerProfiles)
    .innerJoin(schema.user, eq(schema.user.id, schema.brokerProfiles.userId))
    .where(and(eq(schema.brokerProfiles.tenantId, context.tenantId), eq(schema.brokerProfiles.internalCode, input.brokerCode), eq(schema.brokerProfiles.lifecycleStatus, "DRAFT")))
    .limit(1) : [];
  const preRegistered_ = preRegistered?.userId && isPreRegistrationEmail(preRegistered.email) ? { profileId: preRegistered.id, userId: preRegistered.userId } : null;
  if (preRegistered_ && !input.email) throw new Error("Informe o e-mail do corretor: os contratos que já chegaram no código dele vão junto.");
  // E-mail que já tem acesso (11/12/2026): esse acesso fica com o código e os pedidos da pré-proposta, sem recusar.
  const preRegistration = preRegistered_ && !existingUser ? preRegistered_ : null;
  const absorbIntoExisting = Boolean(preRegistered_ && existingUser);

  let reusableUserId: string | null = preRegistration?.userId ?? null;
  if (existingUser) {
    const [identity] = await db
      .select({ id: schema.user.id, active: schema.user.active, status: schema.user.status })
      .from(schema.user)
      .where(eq(schema.user.id, existingUser.id))
      .limit(1);
    const [tenantMembership] = await db
      .select({ id: schema.tenantMemberships.id })
      .from(schema.tenantMemberships)
      .where(and(
        eq(schema.tenantMemberships.tenantId, context.tenantId),
        eq(schema.tenantMemberships.userId, existingUser.id),
      ))
      .limit(1);
    const identityDecision = classifyExistingTeamIdentity(identity ?? null, tenantMembership ?? null);
    if (identityDecision.kind === "tenant-conflict") {
      throw new Error("Este e-mail já pertence a um membro desta corretora. Reative o acesso existente ou use outro e-mail.");
    }
    if (identityDecision.kind === "reuse" || identityDecision.kind === "reactivate") {
      reusableUserId = identityDecision.userId;
    }
  }

  const brokerProfileId = preRegistration?.profileId ?? randomUUID();
  let inviteToken = "";
  let invitationId = "";

  await db.transaction(async (tx) => {
    if (selectedBrokerIds.length) {
      const eligible = await tx.select({ userId: schema.tenantMemberships.userId })
        .from(schema.tenantMemberships)
        .innerJoin(schema.user, eq(schema.user.id, schema.tenantMemberships.userId))
        .where(and(
          eq(schema.tenantMemberships.tenantId, context.tenantId),
          eq(schema.tenantMemberships.branchId, input.branchId),
          eq(schema.tenantMemberships.role, "broker"),
          eq(schema.tenantMemberships.status, "active"),
          eq(schema.user.status, "active"),
          eq(schema.user.active, true),
          brokerOpenToSupervisor(),
          inArray(schema.tenantMemberships.userId, selectedBrokerIds),
        )).for("update");
      if (eligible.length !== selectedBrokerIds.length) {
        throw new Error("Escolha apenas corretores ativos e livres da sua unidade.");
      }
    }
    let internalCode = input.brokerCode ?? null;
    if (internalCode && absorbIntoExisting && reusableUserId) {
      await absorbPreRegistration(tx, { tenantId: context.tenantId, code: internalCode, actorId: context.userId, target: { profileId: null, userId: reusableUserId } });
    }
    if (internalCode && !preRegistration) {
      const [existingCode] = await tx
        .select({ id: schema.brokerProfiles.id })
        .from(schema.brokerProfiles)
        .where(and(
          eq(schema.brokerProfiles.tenantId, context.tenantId),
          // Pré-proposta já juntada a um corretor fica arquivada e não segura mais o código.
          ne(schema.brokerProfiles.lifecycleStatus, "ARCHIVED"),
          or(
            eq(schema.brokerProfiles.internalCode, internalCode),
            // O mesmo número escrito no nome de outro corretor também conta ("Anderson Nascimento 86").
            sql`${schema.brokerProfiles.professionalName} ~ ${`(^|[^0-9])0*${internalCode}([^0-9]|$)`}`,
          ),
        ))
        .limit(1);
      if (existingCode) throw new Error("Já existe um corretor com este código nesta corretora.");
    } else {
      internalCode = await generateNextInternalCode(tx, context.tenantId);
    }

    if (preRegistration) {
      await tx.update(schema.brokerProfiles).set({
        branchId: input.branchId, professionalName: input.name, phone: normalizedPhone, invitedEmail: input.email, cpf: normalizedCpf,
        lifecycleStatus: "INVITED", managerId: context.userId, invitedAt: new Date(), updatedAt: new Date(),
      }).where(and(eq(schema.brokerProfiles.id, preRegistration.profileId), eq(schema.brokerProfiles.tenantId, context.tenantId)));
      // O e-mail real entra no usuário do cadastro inicial: o aceite do convite acha este usuário e o reativa.
      await tx.update(schema.user).set({ name: input.name, email: input.email ?? undefined, updatedAt: new Date() }).where(eq(schema.user.id, preRegistration.userId));
      await tx.update(schema.tenantMemberships).set({ branchId: input.branchId, role: "broker", jobTitle: input.jobTitle, updatedAt: new Date() })
        .where(and(eq(schema.tenantMemberships.tenantId, context.tenantId), eq(schema.tenantMemberships.userId, preRegistration.userId)));
    } else await tx.insert(schema.brokerProfiles).values({
      id: brokerProfileId,
      tenantId: context.tenantId,
      branchId: input.branchId,
      // A identidade pode ter sido preservada após uma exclusão. Vinculá-la
      // ao novo perfil permite que o aceite do convite conclua o onboarding
      // sem tentar criar uma segunda identidade global com o mesmo e-mail.
      userId: reusableUserId,
      internalCode,
      professionalName: input.name,
      phone: normalizedPhone,
      invitedEmail: input.email,
      cpf: normalizedCpf,
      lifecycleStatus: "INVITED",
      managerId: context.userId,
      invitedAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    if (bond && bondReady) {
      await tx.execute(sql`UPDATE broker_profiles SET vinculo = ${bond} WHERE id = ${brokerProfileId} AND tenant_id = ${context.tenantId}`);
    }

    const invitation = await createBrokerInvitation(
      tx,
      context.tenantId,
      input.branchId,
      brokerProfileId,
      input.email,
      input.role,
      input.jobTitle,
      input.customRoleId ?? null,
      {
        // Corretor entra sob a supervisão de quem convidou: o supervisor (na equipe dele) ou o gestor (02/12/2026), que
        // depois pode transferir a um supervisor ou deixar um supervisor requerer. Diretor: sem responsável, como antes.
        supervisorId: input.role === "broker" && (context.role === "supervisor" || context.role === "manager") ? context.userId : null,
        supervisedBrokerIds: selectedBrokerIds,
      },
    );
    const { token } = invitation;
    inviteToken = token;
    invitationId = invitation.id;

    await tx.insert(schema.auditLogs).values({
      id: randomUUID(),
      userId: context.userId,
      entidade: "broker_profile",
      entidadeId: brokerProfileId,
      acao: reusableUserId ? "recriou_corretor_onboarding" : "criou_corretor_onboarding",
    });
    if (selectedBrokerIds.length) {
      await tx.insert(schema.auditLogs).values({
        id: randomUUID(),
        userId: context.userId,
        entidade: "broker_invitation",
        entidadeId: invitation.id,
        acao: `supervisor_team.invitation_members_selected:${selectedBrokerIds.length}`,
      });
    }
    if (reusableUserId) {
      await tx.insert(schema.auditLogs).values({
        id: randomUUID(),
        userId: context.userId,
        entidade: "user",
        entidadeId: reusableUserId,
        acao: "reutilizou_identidade_global_em_reconvite",
      });
    }
  });

  const whatsappStatus = await enqueueBrokerInvitation({
    tenantId: context.tenantId,
    branchId: input.branchId,
    invitationId,
    destinationPhone: normalizedPhone,
    name: input.name,
    jobTitle: input.jobTitle,
    role: input.role,
    requestedBy: context.userId,
  });

  return { token: inviteToken, invitationId, whatsappStatus };
}
