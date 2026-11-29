import { notFound } from "next/navigation";

import { AppShell } from "@/components/app-shell";
import { DragScroll } from "@/components/lite/drag-scroll";
import { LiteMobileBar } from "@/components/lite/mobile-bar";
import type { UserDisplayInfo } from "@/shared/auth/actions";

import { EquipeShellScreen, MembroShellScreen, UnidadesShellScreen } from "../diretor-shell-real/onda4-screens";

/**
 * Prévia leve da Equipe na moldura real (?tela=equipe|membro|unidades), só em desenvolvimento. A prévia geral
 * (/dev/diretor-shell-real) importa todas as telas e estoura a memória do servidor de teste; esta importa só as da Equipe.
 */
const PERMISSIONS = ["acessar_dashboard", "acessar_conversas", "acessar_leads", "acessar_qualificacao_ia", "acessar_vendas", "convidar_corretor", "acessar_configuracoes_pessoais", "acessar_campanhas_meta", "acessar_ferramentas"];

export default async function EquipeShellPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  const params = await searchParams;
  const screen = typeof params.tela === "string" ? params.tela : "equipe";
  const pathname = screen === "membro" ? "/equipe/user-4" : "/equipe";
  const previewUser: UserDisplayInfo = {
    name: "Marina Exemplo",
    role: "Diretor",
    roleKey: "director",
    jobTitle: "director",
    permissions: PERMISSIONS,
    redirectLogout: "/dashboard",
    isPlatformAdmin: false,
    activeRoleOverride: null,
    userProfileEnabled: true,
    relationshipCenterEnabled: true,
  };
  return (
    <AppShell
      isLightBroker={false}
      initialChatRail={null}
      directorLiteEnabled
      initialSidebarUser={previewUser}
      initialSidebarPathname={pathname}
      initialSidebarOnDuty={false}
      user={{ name: previewUser.name, email: "fixture@ancora.example", role: "Diretor", jobTitle: "director", isPlatformAdmin: false }}
      branding={{ brandColor: null, logoUrl: null, tenantName: "Âncora Saúde" }}
      viewAs={{ canViewAs: false, viewingAs: null }}
    >
      <DragScroll />
      <LiteMobileBar />
      {screen === "membro" ? <MembroShellScreen /> : screen === "unidades" ? <UnidadesShellScreen /> : <EquipeShellScreen />}
    </AppShell>
  );
}
