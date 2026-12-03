import { describe, expect, it } from "vitest";
import { getLightMoreDestinations, isLightRouteAllowed, LIGHT_MANAGER_ALLOWED_ROUTES } from "./light-routes";

describe("manager Lite routes", () => {
  it("allows only the manager's first Lite destinations and a single lead detail segment", () => {
    for (const path of ["/dashboard", "/negociacoes", "/leads", "/leads/abc", "/notificacoes", "/settings", "/primeiro-acesso", "/equipe", "/equipe/member-1", "/clientes", "/clientes/client-1", "/empresas", "/unidades/branch-1", "/distribuicao", "/leads/distribuicao", "/leads/distribuicao/plantao/schedule-1"]) {
      expect(isLightRouteAllowed(path, "manager"), path).toBe(true);
    }
    for (const path of ["/dashboard/c/ancora", "/leads/dashboard", "/leads/arquivados", "/distribuicao/dashboard", "/leads/a/b", "/leads/distribuicao/plantao", "/leads/distribuicao/plantao/a/b", "/equipe/cargos", "/equipe/convidar", "/equipe/dashboard", "/equipe/recuperacoes", "/equipe/minha", "/equipe/plantao", "/equipe/controle", "/equipe/observacoes", "/equipe/repassar", "/equipe/transferencia", "/equipe/a/b", "/clientes/a/b", "/empresas/abc", "/empresas/abc/leads", "/unidades", "/unidades/branch-1/subpage", "/relatorios", "/cotacao", "/primeiro-acesso/etapa"]) {
      expect(isLightRouteAllowed(path, "manager"), path).toBe(false);
    }
    // 25: 23 com o Call Âncora (b6c5041f), mais o chat interno e as autorizações de pagamento (03/12).
    expect(LIGHT_MANAGER_ALLOWED_ROUTES).toHaveLength(25);
    expect(isLightRouteAllowed("/call-ancora", "manager")).toBe(true);
    expect(isLightRouteAllowed("/gestao", "manager")).toBe(true);
    expect(isLightRouteAllowed("/gestao/a/b", "manager")).toBe(false);
    expect(isLightRouteAllowed("/mensagens", "manager")).toBe(true);
    expect(isLightRouteAllowed("/mensagens/lead-1", "manager")).toBe(true);
    expect(isLightRouteAllowed("/mensagens/a/b", "manager")).toBe(false);
    expect(isLightRouteAllowed("/empresas", "manager")).toBe(true);
  });

  it("shows unit leads, team, unit plantão, clients, companies, notifications and settings in Mais", () => {
    expect(getLightMoreDestinations({ quoteSimulator: true, dutyCalendar: true, relationshipCenter: true, negotiations: true }, "manager").map((item) => item.href))
      .toEqual(["/leads", "/negociacoes", "/equipe", "/autorizacoes", "/chat-interno", "/distribuicao?view=plantao", "/clientes", "/mensagens", "/empresas", "/notificacoes", "/settings"]);
  });
});
