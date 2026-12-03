import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { getDatabase, schema } from "@/shared/db";
import { normalizeInvitationToken } from "@/features/team/invitation-token";
import { signupTeamPreview } from "@/features/team/supervisor-signup";
import { OnboardingNotice } from "../primeiro-acesso/onboarding-notice";
import { OnboardingWizard } from "../primeiro-acesso/onboarding-wizard";

export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; equipe?: string }>;
}) {
  const { token: rawToken, equipe } = await searchParams;
  if (equipe !== undefined) {
    const team = await signupTeamPreview(equipe).catch(() => null);
    if (!team) return <OnboardingNotice title="Link indisponível" description="Peça ao supervisor um novo link de cadastro da equipe." />;
    return <OnboardingWizard teamToken={equipe} invitation={{ ...team, id: "cadastro-equipe", email: null }}
      profile={{ professionalName: "", phone: "", cpf: null, internalCode: "" }} />;
  }
  const token = normalizeInvitationToken(rawToken);
  if (!token) {
    return <OnboardingNotice title="Acesso inválido" description="O token de convite não foi fornecido na URL de acesso." />;
  }

  const tokenHash = createHash("sha256").update(token).digest("hex");
  const db = getDatabase();
  const [invitation] = await db
    .select({
      id: schema.brokerInvitations.id,
      email: schema.brokerInvitations.email,
      status: schema.brokerInvitations.status,
      expiresAt: schema.brokerInvitations.expiresAt,
      brokerProfileId: schema.brokerInvitations.brokerProfileId,
      tenantId: schema.brokerInvitations.tenantId,
      branchId: schema.brokerInvitations.branchId,
      tenantName: schema.tenants.name,
      branchName: schema.branches.name,
    })
    .from(schema.brokerInvitations)
    .innerJoin(schema.tenants, eq(schema.brokerInvitations.tenantId, schema.tenants.id))
    .innerJoin(schema.branches, eq(schema.brokerInvitations.branchId, schema.branches.id))
    .where(eq(schema.brokerInvitations.tokenHash, tokenHash))
    .limit(1);

  if (!invitation) {
    redirect("/login");
  }

  if (invitation.status === "EXPIRED" || new Date() >= invitation.expiresAt) {
    redirect("/login");
  }

  if (invitation.status !== "PENDING") {
    return <OnboardingNotice title="Convite inválido ou expirado" description="Este link de ativação é de uso único, expirou ou foi revogado pelo gestor." />;
  }

  const [profile] = await db
    .select()
    .from(schema.brokerProfiles)
    .where(eq(schema.brokerProfiles.id, invitation.brokerProfileId))
    .limit(1);

  if (!profile) {
    return <OnboardingNotice title="Perfil não encontrado" description="Não foi possível localizar o perfil profissional associado." />;
  }

  // O assistente já vem na moldura Lite das telas de acesso (a mesma do /primeiro-acesso).
  return <OnboardingWizard invitation={invitation} profile={profile} />;
}

