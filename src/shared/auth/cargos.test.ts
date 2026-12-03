import { describe, expect, it } from "vitest";

import { CARGO_MODELOS } from "@/features/custom-roles/presets";
import { canAccessRoute, resolveEffectiveAccess } from "@/features/custom-roles/effective-access";
import { getRouteDefinition } from "@/features/custom-roles/routes";
import { authorizerRolesOf, isFinance } from "@/features/erp/requests/access";
import { teamJobTitleValues } from "@/shared/db/schema";
import { groupNavItems, NAV_AREAS, resolveNavLocation, visibleNavAreas, type NavAccessUser } from "@/shared/navigation/nav-registry";

import { builtInCargoId, builtInCargoOf, builtInCargoPermissions, CARGOS, roleForCargo, TEAM_JOB_TITLE_LABELS, TEAM_JOB_TITLES } from "./cargos";

/** Acesso efetivo de quem tem o cargo embutido, como o servidor calcula. */
function accessOf(role: string, jobTitle: string) {
  const id = builtInCargoId(role, jobTitle);
  return resolveEffectiveAccess({ role, jobTitle, cargo: id ? { status: "active", permissions: builtInCargoPermissions(id)! } : null });
}

function navUser(role: "director" | "manager", jobTitle: string, erpPaths: string[] = []): NavAccessUser {
  const access = accessOf(role, jobTitle);
  return { roleKey: role, jobTitle, permissions: [...access.capabilities, ...access.routes], erpPaths };
}

const canOpen = (role: string, jobTitle: string, path: string) => canAccessRoute(accessOf(role, jobTitle), getRouteDefinition(path));

describe("lista única de cargos", () => {
  it("é a mesma do banco e todo cargo tem rótulo", () => {
    expect([...TEAM_JOB_TITLES]).toEqual([...teamJobTitleValues]);
    for (const value of TEAM_JOB_TITLES) expect(TEAM_JOB_TITLE_LABELS[value]).toBeTruthy();
    expect(TEAM_JOB_TITLE_LABELS.admin_manager).toBe("Adm");
    expect(TEAM_JOB_TITLE_LABELS.plantao).toBe("Plantão");
  });

  it("escolher Plantão, Financeiro ou Adm define o perfil de acesso", () => {
    expect(roleForCargo("plantao")).toBe("director");
    expect(roleForCargo("finance")).toBe("manager");
    expect(roleForCargo("admin_manager")).toBe("manager");
    expect(roleForCargo("broker")).toBeNull();
  });

  it("o cargo embutido só vale com o papel base (nada muda antes da migração)", () => {
    expect(builtInCargoOf("manager", "finance")?.key).toBe("finance");
    expect(builtInCargoOf("broker", "finance")).toBeNull();
    expect(builtInCargoOf("director", "plantao")?.key).toBe("plantao");
    expect(builtInCargoOf("director", "director")).toBeNull();
    expect(builtInCargoOf("manager", "manager")).toBeNull();
  });
});

describe("Plantão (Tainá)", () => {
  it("tem os acessos do \"Plantões\" do banco: o modelo mais Início, relatórios, agente de IA e convidar corretor", () => {
    const modelo = CARGO_MODELOS.find((item) => item.id === "plantoes")!.permissions;
    expect([...CARGOS.plantao.permissions!].sort()).toEqual([...modelo, "route:dashboard", "acessar_relatorios", "usar_agente_ia", "convidar_corretor"].sort());
    expect(canOpen("director", "plantao", "/dashboard")).toBe(true);
  });

  it("abre leads, distribuição e plantões; não abre vendas nem financeiro, e não decide pagamentos", () => {
    expect(canOpen("director", "plantao", "/leads")).toBe(true);
    expect(canOpen("director", "plantao", "/distribuicao")).toBe(true);
    expect(canOpen("director", "plantao", "/plantoes")).toBe(true);
    expect(canOpen("director", "plantao", "/vendas")).toBe(false);
    expect(canOpen("director", "plantao", "/financeiro")).toBe(false);
    expect(isFinance({ userId: "t", role: "director", jobTitle: "plantao" })).toBe(false);
    expect(authorizerRolesOf({ userId: "t", role: "director", jobTitle: "plantao" })).toEqual([]);
  });
});

describe("Financeiro", () => {
  it("abre as solicitações, os pagamentos e os lançamentos (o /dashboard leva às solicitações); não abre leads nem conversas", () => {
    for (const path of ["/dashboard", "/financeiro/solicitacoes", "/financeiro/pagamentos", "/financeiro/adiantamentos", "/financeiro/comissoes"]) expect(canOpen("manager", "finance", path)).toBe(true);
    for (const path of ["/leads", "/conversas", "/equipe", "/autorizacoes", "/distribuicao"]) expect(canOpen("manager", "finance", path)).toBe(false);
  });

  it("menu do diretor só com Comercial: as abas do Financeiro que servem a ele, sem início próprio", () => {
    const user = navUser("manager", "finance", ["/financeiro", "/financeiro/adiantamentos", "/financeiro/comissoes"]);
    const areas = visibleNavAreas(user);
    expect(areas.map((entry) => entry.area.id)).toEqual(["financeiro"]);
    expect(groupNavItems(areas.map((entry) => entry.area)).map((entry) => entry.group.label)).toEqual(["Comercial"]);
    expect(areas[0]!.tabs.map((tab) => tab.label)).toEqual(["Lançamentos", "Comissões", "Solicitações", "Pagamentos", "Adiantamentos"]);
  });

  it("sem o ERP liberado para ele, o menu não fica vazio: Comercial com Solicitações e Pagamentos", () => {
    const areas = visibleNavAreas(navUser("manager", "finance", []));
    expect(groupNavItems(areas.map((entry) => entry.area)).map((entry) => entry.group.label)).toEqual(["Comercial"]);
    expect(areas[0]!.tabs.map((tab) => tab.label)).toEqual(["Solicitações", "Pagamentos"]);
  });

  it("o gestor e o plantão não ganham as filas do Financeiro", () => {
    const gestor = resolveEffectiveAccess({ role: "manager", jobTitle: "manager", cargo: null });
    const tabs = visibleNavAreas({ roleKey: "manager", jobTitle: "manager", permissions: [...gestor.capabilities] }).flatMap((entry) => entry.tabs.map((tab) => `${entry.area.id}:${tab.id}`));
    expect(tabs).not.toContain("financeiro:solicitacoes");
    const plantao = visibleNavAreas(navUser("director", "plantao", [])).flatMap((entry) => entry.tabs.map((tab) => `${entry.area.id}:${tab.id}`));
    expect(plantao).not.toContain("financeiro:solicitacoes");
  });

  it("as filas acendem a aba do Financeiro, para ele e para o diretor", () => {
    expect(resolveNavLocation("/financeiro/solicitacoes", new URLSearchParams("tipo=comissao"), "finance")?.tab.id).toBe("solicitacoes");
    expect(resolveNavLocation("/financeiro/pagamentos", null, "finance")?.area.id).toBe("financeiro");
    expect(resolveNavLocation("/financeiro/solicitacoes", null, "director")?.area.id).toBe("financeiro");
  });
});

describe("Gerente Financeiro", () => {
  it("é perfil diretor e escolher o cargo define o perfil", () => {
    expect(roleForCargo("finance_manager")).toBe("director");
    expect(TEAM_JOB_TITLE_LABELS.finance_manager).toBe("Gerente Financeiro");
  });

  it("abre tudo de gestão: início, relatórios, conversas, chat, leads, plantões, comercial com o financeiro e equipe", () => {
    for (const path of ["/dashboard", "/relatorios", "/conversas", "/chat-interno", "/leads", "/distribuicao", "/plantoes", "/vendas", "/clientes", "/financeiro", "/financeiro/solicitacoes", "/financeiro/adiantamentos", "/financeiro/comissoes", "/financeiro/fechamentos", "/equipe", "/autorizacoes", "/configuracoes/comissoes"]) expect(canOpen("director", "finance_manager", path), path).toBe(true);
  });

  it("não abre a parte técnica: marketing, IA, integrações, WhatsApp, bots e importações", () => {
    for (const path of ["/marketing", "/marketing/campanhas", "/qualificacao", "/atendimento", "/integrations", "/integrations/whatsapp", "/fluxos-whatsapp", "/mensagens", "/extensao", "/assistente", "/administracao/importacoes", "/administracao/erp"]) expect(canOpen("director", "finance_manager", path), path).toBe(false);
  });

  it("no menu: sem Marketing, IA nem filas; na Distribuição só Plantões", () => {
    const user = navUser("director", "finance_manager", ["/financeiro", "/financeiro/adiantamentos", "/financeiro/comissoes"]);
    const areas = visibleNavAreas(user);
    const ids = areas.map((entry) => entry.area.id);
    for (const id of ["inicio", "conversas", "leads", "comercial", "financeiro", "equipe"]) expect(ids).toContain(id);
    for (const id of ["marketing", "atendimento-ia"]) expect(ids).not.toContain(id);
    expect(areas.find((entry) => entry.area.id === "distribuicao")?.tabs.map((tab) => tab.id)).toEqual(["plantoes"]);
    expect(areas.find((entry) => entry.area.id === "configuracoes")?.tabs.map((tab) => tab.id) ?? []).not.toContain("integracoes");
  });
});

describe("Adm (Keila)", () => {
  it("abre o início, as autorizações e a conferência do ERP; não abre leads nem pagamentos do financeiro", () => {
    for (const path of ["/dashboard", "/autorizacoes", "/financeiro"]) expect(canOpen("manager", "admin_manager", path)).toBe(true);
    for (const path of ["/leads", "/conversas", "/equipe", "/financeiro/adiantamentos"]) expect(canOpen("manager", "admin_manager", path)).toBe(false);
    expect(authorizerRolesOf({ userId: "k", role: "manager", jobTitle: "admin_manager" })).toEqual(["admin_manager"]);
  });

  it("menu: Início, Autorizações e Conferência do ERP; Autorizações acende o item dela", () => {
    const areas = visibleNavAreas(navUser("manager", "admin_manager"));
    expect(areas.map((entry) => entry.area.label)).toEqual(["Início", "Autorizações", "Conferência do ERP"]);
    expect(resolveNavLocation("/autorizacoes", null, "admin_manager")?.area.id).toBe("autorizacoes-adm");
    expect(resolveNavLocation("/autorizacoes", null, "manager")?.area.id).toBe("financeiro");
  });
});

describe("Gestor", () => {
  it("mantém o menu de hoje e ganha Aprovação de pagamentos", () => {
    const access = resolveEffectiveAccess({ role: "manager", jobTitle: "manager", cargo: null });
    const user: NavAccessUser = { roleKey: "manager", jobTitle: "manager", permissions: [...access.capabilities] };
    const tabs = visibleNavAreas(user).flatMap((entry) => entry.tabs.map((tab) => `${entry.area.id}:${tab.id}`));
    expect(tabs).toContain("financeiro:aprovacao-pagamentos");
    expect(tabs).not.toContain("autorizacoes-adm:autorizacoes");
  });

  it("as áreas dos cargos não aparecem para o diretor", () => {
    const everything: NavAccessUser = { roleKey: "director", jobTitle: "director", permissions: [...resolveEffectiveAccess({ role: "director", jobTitle: "director", cargo: null }).capabilities], erpPaths: NAV_AREAS.flatMap((area) => area.tabs.map((tab) => tab.href.split("?")[0]!)) };
    const ids = visibleNavAreas(everything).map((entry) => entry.area.id);
    for (const id of ["autorizacoes-adm", "conferencia-erp"]) expect(ids).not.toContain(id);
  });
});
