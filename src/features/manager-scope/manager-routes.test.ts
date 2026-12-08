import { describe, expect, it } from "vitest";

import { canShowNavTab, NAV_AREAS, visibleNavAreas, type NavAccessUser } from "@/shared/navigation/nav-registry";
import { hasPermission, PERMISSIONS, type PermissionKey } from "@/shared/auth/permissions";

import { isManagerAiAreaPathAllowed, isManagerRouteAllowed, isOutsideManagerScope, MANAGER_SETTINGS_TABS } from "./manager-routes";

const ALLOWED = [
  "/dashboard",
  "/equipe",
  "/equipe/plantoes",
  "/equipe/pos-venda",
  "/equipe/convidar",
  "/equipe/7f1c2b9e-0000-4000-8000-000000000001",
  "/unidades/branch-1",
  "/plantoes/corretor/broker-1",
  "/plantoes/corretor/broker-1?plantao=schedule-1",
  "/leads/7f1c2b9e-0000-4000-8000-000000000002",
  "/tarefas",
  "/tarefas?escopo=minhas",
  // 28/11: modo de gestão do diretor, limitado à unidade.
  "/noc", "/relatorios", "/relatorios/drill/abc", "/conversas", "/conversas?leadId=lead-1", "/leads", "/leads?view=kanban",
  "/leads/arquivados", "/leads/sem-resposta", "/tarefas/dashboard", "/distribuicao", "/distribuicao?view=plantao", "/vendas", "/vendas?tab=propostas",
  "/vendas/dashboard", "/vendas/sale-1", "/propostas", "/negociacoes", "/clientes", "/clientes/abc", "/documentos",
  "/ia/perguntas",
  "/ia/perguntas?aba=abertas",
  "/notificacoes",
  "/settings",
  "/settings?tab=seguranca",
  "/primeiro-acesso",
  "/access-denied",
];

// Gestão da empresa inteira: configuração do sistema, regras, filas e saúde da distribuição, plantão do diretor,
// venda automatizada, comissões, ferramentas, marketing, atendimento IA, financeiro e integrações.
const BLOCKED = [
  "/", "/leads/dashboard", "/leads/distribuicao", "/leads/distribuicao/plantao", "/leads/distribuicao/plantao/abc",
  "/distribuicao/dashboard", "/conversas/dashboard", "/conversas/broker", "/mensagens", "/mensagens/abc",
  "/vendas/automatizada", "/clientes/abc/editar", "/configuracoes/comissoes",
  "/ferramentas", "/ferramentas/validador-comprovante", "/marketing", "/marketing/campanhas", "/marketing/importacoes",
  "/qualificacao", "/qualificacao/turbo", "/atendimento/situacoes", "/atendimento/mensagens", "/atendimento/fluxo",
  "/fluxos-whatsapp", "/assistente", "/integrations", "/integrations/meta", "/integrations/whatsapp",
  "/settings/feedback-templates", "/settings/waha-diagnostic", "/settings/extension", "/settings/whatsapp",
  "/equipe/cargos", "/equipe/recuperacoes", "/equipe/dashboard", "/equipe/minha",
  "/equipe/plantao", "/equipe/desempenho", "/equipe/transferencia", "/equipe/repassar", "/gestao", "/gestao/equipes/abc",
  "/relacionamento", "/assinatura", "/guia", "/guia/webhook", "/relatorios/drill",
  "/empresas", "/integridade", "/cotacao", "/plantoes", "/plantoes/agora", "/filiais", "/roadmap",
  "/dashboard/drill/abc", "/dashboard/c/jornada", "/extensao", "/internal/design-system",
  // Atendimento IA segue fechado; só /ia/perguntas abriu (26/11).
  "/ia", "/ia/alertas", "/ia/execucoes", "/ia/execucoes?falhas=1", "/ia/perguntas/abc", "/ia/perguntasx",
];

describe("rotas do gestor de unidade (10/11, ampliadas em 28/11)", () => {
  it.each(ALLOWED)("libera %s", (path) => {
    expect(isManagerRouteAllowed(path)).toBe(true);
  });

  it.each(BLOCKED)("bloqueia %s", (path) => {
    expect(isManagerRouteAllowed(path)).toBe(false);
  });

  it("na área da IA o gestor só abre Perguntas para a direção (26/11)", () => {
    expect(isManagerAiAreaPathAllowed("/ia/perguntas")).toBe(true);
    expect(isManagerAiAreaPathAllowed("/ia/perguntas/")).toBe(true);
    expect(isManagerAiAreaPathAllowed("/ia/perguntas?x=1")).toBe(true);
    expect(isManagerAiAreaPathAllowed("/ia/treinar")).toBe(true);
    for (const path of ["/ia", "/ia/alertas", "/ia/execucoes", "/ia/perguntas/abc"]) expect(isManagerAiAreaPathAllowed(path)).toBe(false);
  });

  it("Ajustes do gestor ficam só com conta e segurança", () => {
    expect([...MANAGER_SETTINGS_TABS]).toEqual(["conta", "seguranca"]);
  });

  it("só o gestor de unidade perde as áreas de sistema; marketing e financeiro (papel manager) seguem", () => {
    expect(isOutsideManagerScope("manager")).toBe(true);
    expect(isOutsideManagerScope("manager", "manager")).toBe(true);
    expect(isOutsideManagerScope("manager", "broker")).toBe(true);
    expect(isOutsideManagerScope("manager", "marketing")).toBe(false);
    expect(isOutsideManagerScope("manager", "finance")).toBe(false);
    for (const role of ["director", "supervisor", "broker"]) expect(isOutsideManagerScope(role, role)).toBe(false);
  });
});

function userFor(role: "director" | "manager" | "supervisor" | "broker"): NavAccessUser {
  const permissions = (Object.keys(PERMISSIONS) as PermissionKey[]).filter((key) => hasPermission(role, key));
  return { roleKey: role, jobTitle: role, permissions, negotiationsEnabled: true, postSaleAuditEnabled: true, relationshipCenterEnabled: true };
}

describe("menu do gestor (10/11, modo de gestão do diretor desde 28/11)", () => {
  it("mostra as áreas do diretor só com o que é da unidade", () => {
    const areas = visibleNavAreas(userFor("manager"));
    expect(areas.map(({ area, tabs }) => [area.id, tabs.map((tab) => tab.id)])).toEqual([
      ["inicio", ["painel"]],
      ["conversas", ["conversas"]],
      ["leads", ["leads", "sem-resposta", "pos-venda", "arquivados", "tarefas", "ligacoes"]],
      ["distribuicao", ["resumo-unidade"]],
      ["comercial", ["vendas", "propostas", "negociacoes", "clientes", "documentos"]],
      ["equipe", ["pessoas", "plantoes-unidade"]],
      ["atendimento-ia", ["perguntas-direcao", "treinar-ia"]],
      ["configuracoes", ["ajustes"]],
    ]);
  });

  it("toda aba visível ao gestor é uma rota que o servidor libera", () => {
    const manager = userFor("manager");
    for (const area of NAV_AREAS) {
      for (const tab of area.tabs) {
        if (canShowNavTab(tab, manager)) expect(isManagerRouteAllowed(tab.href)).toBe(true);
      }
    }
  });

  it("a área da IA do gestor abre direto em /ia/perguntas; marketing e financeiro não veem a aba", () => {
    const ia = visibleNavAreas(userFor("manager")).find(({ area }) => area.id === "atendimento-ia");
    expect(ia?.href).toBe("/ia/perguntas");
    for (const jobTitle of ["marketing", "finance"]) {
      const user = { ...userFor("manager"), jobTitle };
      const tabs = visibleNavAreas(user).find(({ area }) => area.id === "atendimento-ia")?.tabs ?? [];
      expect(tabs.map((tab) => tab.id)).not.toContain("perguntas-direcao");
    }
  });

  it("o diretor continua com as áreas de sistema e não vê a aba de plantões do gestor", () => {
    const ids = visibleNavAreas(userFor("director")).map(({ area }) => area.id);
    expect(ids).toEqual(expect.arrayContaining(["distribuicao", "comercial", "atendimento-ia", "marketing", "configuracoes"]));
    const equipe = visibleNavAreas(userFor("director")).find(({ area }) => area.id === "equipe");
    expect(equipe?.tabs.map((tab) => tab.id)).not.toContain("plantoes-unidade");
  });

  it("o gestor perdeu as capacidades de distribuição, atendimento IA, marketing e integrações", () => {
    for (const key of ["acessar_qualificacao_ia", "lead_queues_view", "lead_queues_manage", "distribution_settings_manage", "duty_schedules_manage", "distribution_audit_view", "leads_bulk_assign", "leads_route_to_unit", "importar_leads_meta", "ver_importacoes_meta", "acessar_campanhas_meta", "acessar_integracao_meta", "importar_planilhas", "gerenciar_materiais_divulgacao"] as PermissionKey[]) {
      expect(hasPermission("manager", key)).toBe(false);
      expect(hasPermission("director", key)).toBe(true);
    }
  });
});
