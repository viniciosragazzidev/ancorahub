import { notFound, redirect } from "next/navigation";

import { isTeamMemberProfileEnabled } from "@/features/team/member-profile";
import { canSeeTeams, getTeamDetail } from "@/features/team/teams-overview";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";

import { TeamDetailViva } from "../../_components/team-detail-viva";

const TABS = ["corretores", "empresa", "lista"] as const;

/**
 * Página de uma equipe (16/11/2026; estilo vivo em 30/11/2026): capa da equipe, os números e, no cartão, os
 * corretores e os leads da empresa e da lista importada. O título fica na própria página (sem o cabeçalho antigo).
 */
export default async function TeamPage({ params, searchParams }: { params: Promise<{ supervisorId: string }>; searchParams: Promise<{ aba?: string }> }) {
  const context = await getRequiredTenantContext();
  if (!canSeeTeams(context)) redirect("/access-denied");
  const [{ supervisorId }, { aba }] = await Promise.all([params, searchParams]);
  const [detail, canViewProfile] = await Promise.all([getTeamDetail(context, decodeURIComponent(supervisorId)), isTeamMemberProfileEnabled()]);
  if (!detail) notFound();
  const tab = TABS.find((value) => value === aba) ?? "corretores";
  return <TeamDetailViva detail={detail} tab={tab} canViewProfile={canViewProfile} />;
}
