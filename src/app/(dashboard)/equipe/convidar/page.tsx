import { redirect } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";

import { TeamInviteSection } from "../team-invite-section";
import { DashboardHeader } from "@/components/dashboard-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { getDatabase, schema } from "@/shared/db";
import { isDirectorLitePageOnServer } from "@/features/director-lite/style-flag";
import { isCustomRolesEnabled } from "@/features/custom-roles/service";
import { getPendingInvites } from "@/features/team/pending-invites";
import { Invite1a1 } from "../_components/invite-1a1";
import { isContextUnit } from "@/shared/auth/unit-scope";

export default async function CreateTeamMemberPage() {
  const context = await getRequiredTenantContext();
  if (context.role === "broker") redirect("/access-denied");

  const branches = await getDatabase()
    .select({ id: schema.branches.id, name: schema.branches.name })
    .from(schema.branches)
    .where(eq(schema.branches.tenantId, context.tenantId));

  if (await isDirectorLitePageOnServer(context, "/equipe/convidar")) {
    // Convidar 1:1 (28/11/2026): formulário em seções e os convites pendentes ao lado.
    const [invites, customRoles] = await Promise.all([
      getPendingInvites(context).catch((error) => {
        console.error("[equipe/convidar] convites pendentes indisponíveis", error instanceof Error ? error.message : error);
        return [];
      }),
      context.role === "director"
        ? isCustomRolesEnabled(context.tenantId).then((enabled) => enabled
          ? getDatabase().select({ id: schema.customRoles.id, name: schema.customRoles.name, scope: schema.customRoles.scope }).from(schema.customRoles).where(and(eq(schema.customRoles.tenantId, context.tenantId), eq(schema.customRoles.status, "active"))).orderBy(asc(schema.customRoles.name))
          : []).catch(() => [])
        : Promise.resolve([]),
    ]);
    const visibleBranches = context.role === "manager" && context.branchId ? branches.filter((branch) => isContextUnit(context, branch.id)) : branches;
    return (
      <Invite1a1
        branches={visibleBranches}
        canInviteManager={context.role === "director"}
        canInviteSupervisor={context.role === "director" || context.role === "manager"}
        canInviteDirector={context.role === "director"}
        customRoles={customRoles}
        invites={invites}
        renderedAt={new Date().toISOString()}
      />
    );
  }

  return (
    <>
      <DashboardHeader breadcrumb="Gestao de equipe" title="Criar membro" />
      <main className="flex min-h-full flex-col gap-6 bg-background p-4 lg:p-6">
        {/* Contexto de página legado, preservado para eventual restauração:
        <div>
          <p className="text-xs font-medium text-primary">GESTAO DE EQUIPE</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">Criar membro</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Informe apenas os dados básicos. A senha será criada pelo colaborador no primeiro acesso.
          </p>
        </div>
        */}
        <Card className="max-w-xl border-border bg-card shadow-none">
          <CardHeader>
            <CardTitle>Novo Funcionário</CardTitle>
            <CardDescription>
              {context.role === "director"
                ? "Você pode criar Diretores, Gestores e Corretores."
                : "Você pode criar apenas Corretores."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <TeamInviteSection
              branches={branches}
              canInviteManager={context.role === "director"}
              canInviteDirector={context.role === "director"}
            />
          </CardContent>
        </Card>
      </main>
    </>
  );
}
