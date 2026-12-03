import { redirect } from "next/navigation";

import { isSupervisorManagementShell, isSupervisorWorkspace } from "@/features/broker-workspace/lite-audience";
import { TeamEditDrawer } from "@/features/supervisor-scope/team-edit-drawer";
import { signupEnabled } from "@/features/team/supervisor-signup";
import { NewMemberButton, SignupLinkButton } from "@/features/supervisor-scope/team-member-drawers";
import { MyTeamPage } from "@/features/supervisor-workspace/my-team-page";
import { getSupervisorTeamPageData } from "@/features/supervisor-workspace/my-team-queries";
import { isTeamMemberProfileEnabled } from "@/features/team/member-profile";
import { getTeamDetail } from "@/features/team/teams-overview";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";

import { TeamDetailViva } from "../_components/team-detail-viva";

const TABS = ["corretores", "empresa", "lista"] as const;

function Unavailable() {
  return <section className="arc-venancor min-h-full bg-[var(--surface)] px-4 py-8 text-[var(--foreground)]" aria-labelledby="team-unavailable-title"><div className="mx-auto max-w-3xl rounded-[var(--radius-panel)] bg-[var(--surface-muted)] p-5" role="status"><h1 id="team-unavailable-title" className="text-lg font-medium">Minha equipe está indisponível</h1><p className="mt-2 text-sm text-[var(--text-muted)]">Não foi possível abrir sua equipe agora. Tente de novo em instantes.</p></div></section>;
}

export default async function MySupervisorTeamRoute({ searchParams }: { searchParams: Promise<{ aba?: string }> }) {
  const context = await getRequiredTenantContext();
  if (context.role !== "supervisor" || !(await isSupervisorWorkspace(context))) redirect("/access-denied");
  const { aba } = await searchParams;

  // Versão completa (1/12/2026): a mesma tela da equipe que a gestão vê, com "Editar equipe" no lugar do voltar.
  if (await isSupervisorManagementShell(context)) {
    const [detail, data, canViewProfile, canGenerateLink] = await Promise.all([
      getTeamDetail(context, context.userId).catch(() => null),
      getSupervisorTeamPageData().catch(() => null),
      isTeamMemberProfileEnabled(),
      signupEnabled().catch(() => false),
    ]);
    if (!detail || !data) return <Unavailable />;
    const tab = TABS.find((value) => value === aba) ?? "corretores";
    return <TeamDetailViva detail={detail} tab={tab} canViewProfile={canViewProfile} own={{
      actions: <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><NewMemberButton branchId={data.branchId} />{canGenerateLink ? <SignupLinkButton /> : null}<TeamEditDrawer data={data} /></div>,
      members: data.members.map((member) => ({ id: member.id, name: member.name, email: member.email, phone: member.phone, cpf: member.cpf, brokerCode: member.brokerCode })),
    }} />;
  }

  // Versão simples (app): como antes.
  const data = await getSupervisorTeamPageData().catch(() => null);
  if (!data) return <Unavailable />;
  // ?aba=unidade|convites opens that tab (links from the chat).
  return <MyTeamPage initialData={data} initialTab={aba === "unidade" ? "unit" : aba === "convites" ? "invites" : "members"} />;
}
