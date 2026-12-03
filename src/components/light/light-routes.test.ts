import { describe, expect, it } from "vitest";

import {
  getLightMoreDestinations,
  isLightRouteAllowed,
  LIGHT_TABS,
  resolveLightRoute,
} from "./light-routes";

describe("Light routes", () => {
  it("abre /tarefas para corretor e supervisor Lite, com título próprio (25/11)", () => {
    expect(isLightRouteAllowed("/tarefas")).toBe(true);
    expect(isLightRouteAllowed("/tarefas", "supervisor")).toBe(true);
    expect(isLightRouteAllowed("/tarefas/dashboard", "supervisor")).toBe(false);
    expect(resolveLightRoute("/tarefas")).toMatchObject({ title: "Tarefas", tab: "mais", parentHref: "/dashboard" });
  });

  it("gates Minha jornada in Mais, keeps it broker-only and gives Placar its own title", () => {
    expect(isLightRouteAllowed("/jornada")).toBe(true);
    expect(isLightRouteAllowed("/jornada", "supervisor")).toBe(false);
    expect(getLightMoreDestinations({ journey: false }).some((d) => d.href === "/jornada")).toBe(false);
    expect(getLightMoreDestinations({ journey: true })).toContainEqual({ href: "/jornada", label: "Minha jornada", requires: "journey" });
    expect(getLightMoreDestinations({ journey: true }, "supervisor").some((d) => d.href === "/jornada")).toBe(false);
    expect(resolveLightRoute("/jornada")).toMatchObject({ title: "Minha jornada", parentHref: "/dashboard" });
    expect(resolveLightRoute("/settings", new URLSearchParams("tab=placar"))).toMatchObject({ title: "Placar", parentHref: "/settings" });
  });
  it("moves the journey into Desempenho and promotes Minha carteira with the reorganized Início", () => {
    const v2 = getLightMoreDestinations({ journey: true, dutyCalendar: true, quoteSimulator: true, homeV2: true });
    expect(v2.map((item) => item.label)).toEqual(["Minha carteira", "Minhas solicitações", "Plantões", "Agenda", "Desempenho", "Cotação", "Notificações", "Configurações"]);
    expect(v2.some((item) => item.href === "/jornada")).toBe(false);
    expect(getLightMoreDestinations({ homeV2: true }, "supervisor").some((item) => item.label === "Minha carteira")).toBe(false);
    expect(resolveLightRoute("/jornada", new URLSearchParams("de=desempenho"))).toMatchObject({ title: "Minha jornada", parentHref: "/desempenho" });
  });
  it("keeps Plantões in Mais as the single entry with the reorganized Início, even with the calendar off (etapa 3)", () => {
    expect(getLightMoreDestinations({ dutyCalendar: false, homeV2: true }).some((item) => item.href === "/plantoes")).toBe(true);
    expect(getLightMoreDestinations({ dutyCalendar: false }).some((item) => item.href === "/plantoes")).toBe(false);
    expect(resolveLightRoute("/plantoes/agora")).toMatchObject({ parentHref: "/plantoes" });
  });
  it("mostra Call Âncora só com a flag liberada e resolve a rota Lite", () => {
    expect(getLightMoreDestinations({ callAncora: false }).some((item) => item.href === "/call-ancora")).toBe(false);
    expect(getLightMoreDestinations({ callAncora: true })).toContainEqual({ href: "/call-ancora", label: "Call Âncora", requires: "callAncora" });
    expect(getLightMoreDestinations({ callAncora: true }, "supervisor").some((item) => item.href === "/call-ancora")).toBe(true);
    expect(getLightMoreDestinations({ callAncora: true }, "manager").some((item) => item.href === "/call-ancora")).toBe(true);
    expect(getLightMoreDestinations({ callAncora: false }, "manager").some((item) => item.href === "/call-ancora")).toBe(false);
    expect(isLightRouteAllowed("/call-ancora")).toBe(true);
    expect(isLightRouteAllowed("/call-ancora", "supervisor")).toBe(true);
    expect(isLightRouteAllowed("/call-ancora", "manager")).toBe(true);
    expect(resolveLightRoute("/call-ancora")).toMatchObject({ title: "Call Âncora", tab: "mais", parentHref: "/dashboard" });
  });
  it("keeps the allowed route list used by the dashboard layout", () => {
    for (const path of ["/dashboard", "/minha-fila", "/agenda", "/desempenho", "/leads/abc", "/conversas/broker", "/clientes/1", "/l/token", "/settings", "/notificacoes", "/call-ancora"]) {
      expect(isLightRouteAllowed(path)).toBe(true);
    }
    expect(isLightRouteAllowed("/agenda", "supervisor")).toBe(false);
    expect(isLightRouteAllowed("/desempenho", "manager")).toBe(false);
    expect(isLightRouteAllowed("/negociacoes", "broker")).toBe(false);
    for (const path of ["/equipe", "/relatorios", "/vendas", "/integrations/whatsapp"]) {
      expect(isLightRouteAllowed(path)).toBe(false);
    }
  });

  it("exposes Início, Fila and Insights as bar tabs", () => {
    expect(LIGHT_TABS.map((tab) => [tab.label, tab.href])).toEqual([
      ["Início", "/dashboard"],
      ["Fila", "/leads?tab=minha-fila"],
      ["Dicas de Atendimento", "/conversas/broker"],
    ]);
  });

  it("treats tab roots as first level and everything else as internal with a parent", () => {
    expect(resolveLightRoute("/dashboard")).toMatchObject({ title: "Início", tab: "inicio", isRoot: true, parentHref: null });
    // No tab bar since the chat redesign: the queue goes back to Início.
    expect(resolveLightRoute("/minha-fila?filter=awaiting")).toMatchObject({ tab: "fila", isRoot: false, parentHref: "/dashboard" });
    expect(resolveLightRoute("/conversas/broker")).toMatchObject({ tab: "insights", isRoot: true });
    expect(resolveLightRoute("/leads/123")).toMatchObject({ title: "Lead", tab: "fila", isRoot: false, parentHref: "/minha-fila" });
    expect(resolveLightRoute("/leads/123").hidesTabBar).toBe(true);
    // The lead is a chat; ?ficha=1 is the full record and goes back to the chat.
    expect(resolveLightRoute("/leads/123").chat).toBe(true);
    const ficha = resolveLightRoute("/leads/123", new URLSearchParams("ficha=1"));
    expect(ficha.chat).toBeFalsy();
    expect(ficha).toMatchObject({ parentHref: "/leads/123", backToParent: true });
    expect(resolveLightRoute("/minha-fila").hidesTabBar).toBe(true);
    expect(resolveLightRoute("/clientes")).toMatchObject({ tab: "mais", parentHref: "/dashboard" });
    expect(resolveLightRoute("/negociacoes")).toMatchObject({ title: "Negociações", tab: "mais", parentHref: "/dashboard" });
    expect(resolveLightRoute("/clientes/9")).toMatchObject({ parentHref: "/clientes" });
    expect(resolveLightRoute("/algo-desconhecido")).toMatchObject({ isRoot: false, parentHref: "/dashboard" });
  });

  it("shows capability destinations in Mais only when enabled", () => {
    expect(getLightMoreDestinations({}).map((item) => item.href)).toEqual(["/clientes", "/solicitacoes", "/notificacoes", "/settings"]);
    expect(getLightMoreDestinations({ quoteSimulator: true, dutyCalendar: true }).map((item) => item.href))
      .toEqual(["/cotacao", "/plantoes", "/clientes", "/solicitacoes", "/notificacoes", "/settings"]);
  });

  it("gives every Light destination a title, a parent and the right tab", () => {
    const table: Array<[string, { title: string; tab: string; isRoot: boolean; parentHref: string | null }]> = [
      ["/dashboard", { title: "Início", tab: "inicio", isRoot: true, parentHref: null }],
      ["/minha-fila", { title: "Fila", tab: "fila", isRoot: false, parentHref: "/dashboard" }],
      ["/agenda", { title: "Agenda", tab: "mais", isRoot: false, parentHref: "/dashboard" }],
      ["/desempenho", { title: "Desempenho", tab: "mais", isRoot: false, parentHref: "/dashboard" }],
      ["/plantoes/agora", { title: "Meu plantão agora", tab: "inicio", isRoot: false, parentHref: "/plantoes" }],
      ["/conversas/broker", { title: "Dicas de Atendimento", tab: "insights", isRoot: true, parentHref: null }],
      ["/notificacoes", { title: "Notificações", tab: "mais", isRoot: false, parentHref: "/dashboard" }],
      ["/clientes", { title: "Clientes", tab: "mais", isRoot: false, parentHref: "/dashboard" }],
      ["/clientes/abc", { title: "Cliente", tab: "mais", isRoot: false, parentHref: "/clientes" }],
      ["/cotacao", { title: "Cotação", tab: "mais", isRoot: false, parentHref: "/dashboard" }],
      ["/plantoes", { title: "Plantões", tab: "mais", isRoot: false, parentHref: "/dashboard" }],
      ["/settings", { title: "Configurações", tab: "mais", isRoot: false, parentHref: "/dashboard" }],
      ["/primeiro-acesso", { title: "Primeiro acesso", tab: "inicio", isRoot: true, parentHref: null }],
    ];
    for (const [path, expected] of table) expect(resolveLightRoute(path), path).toMatchObject(expected);
  });

  it("opens a conversation as an internal screen that goes back to the Insights list", () => {
    expect(resolveLightRoute("/conversas/broker", new URLSearchParams("leadId=abc"))).toMatchObject({
      title: "Conversa", tab: "insights", isRoot: false, parentHref: "/conversas/broker?todas=1",
    });
    // Without a conversation, Insights is the assistant chat; ?todas=1 is the full list.
    expect(resolveLightRoute("/conversas/broker", new URLSearchParams(""))).toMatchObject({ isRoot: true, chat: true });
    expect(resolveLightRoute("/conversas/broker", new URLSearchParams("todas=1"))).toMatchObject({ isRoot: false, parentHref: "/conversas/broker" });
  });

  it("sends the feedback form back to its lead and keeps the tab bar", () => {
    const route = resolveLightRoute("/leads/abc/feedback");
    expect(route).toMatchObject({ title: "Atualização", tab: "fila", parentHref: "/leads/abc" });
    expect(route.hidesTabBar).toBeUndefined();
  });

  it("hides the tab bar on the screens that carry their own action bar or no navigation", () => {
    for (const path of ["/leads/abc", "/cotacao", "/primeiro-acesso"]) expect(resolveLightRoute(path).hidesTabBar, path).toBe(true);
  });

  it("opens a settings section as an internal screen that goes back to the list", () => {
    expect(resolveLightRoute("/settings", new URLSearchParams(""))).toMatchObject({ title: "Configurações", parentHref: "/dashboard" });
    expect(resolveLightRoute("/settings", new URLSearchParams("tab=seguranca"))).toMatchObject({
      title: "Segurança", tab: "mais", isRoot: false, parentHref: "/settings", backToParent: true,
    });
    expect(resolveLightRoute("/settings", new URLSearchParams("tab=passkey")).title).toBe("Segurança");
    expect(resolveLightRoute("/settings", new URLSearchParams("tab=disponibilidade")).hidesTabBar).toBe(true);
    expect(resolveLightRoute("/settings", new URLSearchParams("tab=conta")).hidesTabBar).toBeFalsy();
  });
});
