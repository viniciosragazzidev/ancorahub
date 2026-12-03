"use server";

import { z } from "zod";
import { isSupervisorWorkspace } from "@/features/broker-workspace/lite-audience";
import { issueSignupLink } from "@/features/team/supervisor-signup";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";

export async function generateSignupLinkAction(rawBond: string) {
  const context = await getRequiredTenantContext();
  const bond = z.enum(["interno", "externo"]).safeParse(rawBond);
  if (!bond.success || !context.branchId || !(await isSupervisorWorkspace(context))) {
    return { error: "Confira sua unidade, o vínculo e a permissão de supervisor." };
  }
  const token = await issueSignupLink({
    tenantId: context.tenantId, supervisorId: context.userId, branchId: context.branchId, bond: bond.data,
  });
  const path = "/onboarding?equipe=" + token;
  const base = process.env.NODE_ENV === "production" ? process.env.NEXT_PUBLIC_APP_URL || process.env.BETTER_AUTH_URL : undefined;
  return { url: base ? new URL(path, base).href : path };
}
