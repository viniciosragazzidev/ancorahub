/**
 * Single source of truth for the broker app (Light mode) navigation: allowed
 * routes, bottom-bar tabs, "Mais" destinations, screen titles and parent routes.
 * Pure data and functions, so the server layout and the client chrome share it.
 */

/** Routes a Light broker may open. Anything else redirects to /dashboard (see (dashboard)/layout.tsx). */
export const LIGHT_ALLOWED_PREFIXES = [
  "/dashboard",
  "/minha-fila",
  "/jornada",
  "/agenda",
  // Tarefas por prazo (25/11): o corretor vê só as suas (a página força "Minhas").
  "/tarefas",
  "/desempenho",
  "/cotacao",
  "/plantoes",
  "/leads",
  "/clientes",
  "/conversas",
  "/l/",
  "/settings",
  "/notificacoes",
  "/relacionamento",
  "/primeiro-acesso",
  "/extensao",
  "/call-ancora",
  // Meu financeiro (somente leitura): a página ainda confere a chave, o módulo financeiro do ERP e a permissão.
  "/meu-financeiro",
  // Solicitações de comissão e adiantamento (03/12/2026): Nova Solicitação, minhas solicitações e o detalhe.
  "/solicitacoes",
] as const;

/**
 * Supervisor Lite: route by route (never a bare prefix, which would let the
 * normal management screens like /leads/distribuicao in under the Lite chrome).
 */
const ID = "[^/]+";
export const LIGHT_SUPERVISOR_ALLOWED_ROUTES: readonly RegExp[] = [
  /^\/dashboard$/,
  /^\/call-ancora$/,
  /^\/negociacoes$/,
  new RegExp(`^/dashboard/c/${ID}$`),
  /^\/leads$/,
  new RegExp(`^/leads/(?!dashboard$|arquivados$|distribuicao(?:/|$))${ID}$`),
  /^\/clientes$/,
  new RegExp(`^/clientes/${ID}$`),
  /^\/equipe$/,
  /^\/equipe\/minha$/,
  /^\/equipe\/controle$/,
  /^\/equipe\/observacoes$/,
  /^\/equipe\/plantao$/,
  // Solicitações da equipe (03/12/2026) e as do próprio supervisor que vende.
  /^\/equipe\/solicitacoes$/,
  /^\/solicitacoes(?:\/nova)?$/,
  new RegExp(`^/solicitacoes/${ID}$`),
  /^\/plantoes\/corretor\/[^/]+$/,
  /^\/equipe\/minha\/configurar$/,
  /^\/equipe\/desempenho$/,
  /^\/equipe\/transferencia$/,
  /^\/gestao$/,
  /^\/gestao\/equipes\/[^/]+$/,
  new RegExp(`^/equipe/(?!cargos$|convidar$|dashboard$|recuperacoes$)${ID}$`),
  /^\/relacionamento$/,
  // Tarefas da equipe (25/11): a página escopa aos corretores do supervisor.
  /^\/tarefas$/,
  // Ligações da equipe (26/11): a página escopa aos corretores do supervisor.
  /^\/tarefas\/ligacoes$/,
  /^\/notificacoes$/,
  /^\/settings$/,
  /^\/primeiro-acesso(\/.*)?$/,
  /^\/chat-interno(?:\/.*)?$/,
  /^\/mensagens$/,
  new RegExp(`^/mensagens/${ID}$`),
];

/** The manager Lite starts with the unit dashboard and lead work only. */
export const LIGHT_MANAGER_ALLOWED_ROUTES: readonly RegExp[] = [
  /^\/dashboard$/,
  /^\/call-ancora$/,
  /^\/negociacoes$/,
  /^\/leads$/,
  new RegExp(`^/leads/(?!dashboard$|arquivados$|distribuicao$)${ID}$`),
  /^\/notificacoes$/,
  /^\/settings$/,
  /^\/primeiro-acesso$/,
  /^\/equipe$/,
  new RegExp(`^/equipe/(?!cargos(?:/|$)|convidar(?:/|$)|dashboard(?:/|$)|recuperacoes(?:/|$)|minha(?:/|$)|plantao(?:/|$)|controle(?:/|$)|observacoes(?:/|$)|repassar(?:/|$)|transferencia(?:/|$))${ID}$`),
  /^\/clientes$/,
  new RegExp(`^/clientes/${ID}$`),
  /^\/chat-interno(?:\/.*)?$/,
  /^\/mensagens$/,
  new RegExp(`^/mensagens/${ID}$`),
  /^\/empresas$/,
  /^\/plantoes\/corretor\/[^/]+$/,
  /^\/gestao$/,
  /^\/relacionamento$/,
  /^\/gestao\/equipes\/[^/]+$/,
  new RegExp(`^/unidades/${ID}$`),
  // Plantão da unidade (05/11): a página só mostra a aba Plantão e o que é exclusivo da unidade.
  /^\/distribuicao$/,
  /^\/leads\/distribuicao$/,
  /^\/leads\/distribuicao\/plantao\/[^/]+$/,
  // Autorizações pedidas pelo financeiro (03/12/2026): o gestor responde como gerente comercial.
  /^\/autorizacoes$/,
];

export function isLightRouteAllowed(pathname: string, audience: "broker" | "supervisor" | "manager" = "broker") {
  if (audience === "manager") {
    const path = pathname.split("?")[0] ?? pathname;
    return LIGHT_MANAGER_ALLOWED_ROUTES.some((route) => route.test(path));
  }
  if (audience === "supervisor") {
    const path = pathname.split("?")[0] ?? pathname;
    return LIGHT_SUPERVISOR_ALLOWED_ROUTES.some((route) => route.test(path));
  }
  return LIGHT_ALLOWED_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(prefix));
}

/** "Mais" of the supervisor. */
export const LIGHT_SUPERVISOR_DESTINATIONS: readonly LightMoreDestination[] = [
  { href: "/call-ancora", label: "Call Âncora", requires: "callAncora" },
  { href: "/equipe/controle", label: "Controle da equipe" },
  { href: "/equipe/observacoes", label: "Observações da equipe" },
  { href: "/equipe/minha", label: "Minha equipe" },
  { href: "/equipe/solicitacoes", label: "Solicitações da equipe" },
  { href: "/chat-interno", label: "Chat interno" },
  { href: "/negociacoes", label: "Negociações da equipe", requires: "negotiations" },
  { href: "/equipe/desempenho", label: "Placar da equipe", requires: "teamRanking" },
  { href: "/equipe/transferencia", label: "Pedir corretor de outra equipe" },
  { href: "/relacionamento", label: "Central de relacionamento", requires: "relationshipCenter" },
  { href: "/clientes", label: "Clientes da equipe" },
  { href: "/mensagens", label: "Mensagens da equipe" },
  { href: "/notificacoes", label: "Notificações" },
  { href: "/settings", label: "Configurações" },
];

export const LIGHT_MANAGER_DESTINATIONS: readonly LightMoreDestination[] = [
  { href: "/call-ancora", label: "Call Âncora", requires: "callAncora" },
  { href: "/leads", label: "Leads da unidade" },
  { href: "/negociacoes", label: "Negociações", requires: "negotiations" },
  { href: "/equipe", label: "Equipe" },
  { href: "/autorizacoes", label: "Autorizações" },
  { href: "/chat-interno", label: "Chat interno" },
  { href: "/distribuicao?view=plantao", label: "Plantão da unidade" },
  { href: "/gestao", label: "Gestão", requires: "teamManagement" },
  { href: "/clientes", label: "Clientes" },
  { href: "/mensagens", label: "Mensagens" },
  { href: "/empresas", label: "Empresas" },
  { href: "/notificacoes", label: "Notificações" },
  { href: "/settings", label: "Configurações" },
];

export type LightTabId = "inicio" | "fila" | "insights" | "mais";

export type LightTab = { id: Exclude<LightTabId, "mais">; href: string; label: string };

/** The three destinations that live directly in the bar; "Mais" opens the sheet. */
export const LIGHT_TABS: readonly LightTab[] = [
  { id: "inicio", href: "/dashboard", label: "Início" },
  // The final URL: /minha-fila is a redirect (next.config.ts) that cost a round trip per tap (24/10).
  { id: "fila", href: "/leads?tab=minha-fila", label: "Fila" },
  { id: "insights", href: "/conversas/broker", label: "Dicas de Atendimento" },
];

export type LightMoreDestination = {
  href: string;
  label: string;
  /** Hidden unless the matching capability is on. */
  requires?: "quoteSimulator" | "dutyCalendar" | "relationshipCenter" | "journey" | "teamRanking" | "teamManagement" | "negotiations" | "callAncora";
};

export const LIGHT_MORE_DESTINATIONS: readonly LightMoreDestination[] = [
  { href: "/jornada", label: "Minha jornada", requires: "journey" },
  { href: "/cotacao", label: "Cotação", requires: "quoteSimulator" },
  { href: "/plantoes", label: "Plantões", requires: "dutyCalendar" },
  { href: "/clientes", label: "Clientes" },
  { href: "/solicitacoes", label: "Minhas solicitações" },
  { href: "/relacionamento", label: "Mural da gestão", requires: "relationshipCenter" },
  { href: "/notificacoes", label: "Notificações" },
  { href: "/call-ancora", label: "Call Âncora", requires: "callAncora" },
  { href: "/settings", label: "Configurações" },
];

/**
 * "Mais" do corretor com o Início reorganizado (BROKER_NAV_REORG): Minha carteira em destaque, Agenda e Desempenho
 * com caminho próprio e a Jornada dentro do Desempenho (sai daqui). Plantões é a entrada única (etapa 3): plantão
 * atual sempre, calendário e escala quando o calendário estiver ligado.
 */
export const LIGHT_MORE_DESTINATIONS_V2: readonly LightMoreDestination[] = [
  { href: "/clientes", label: "Minha carteira" },
  { href: "/solicitacoes", label: "Minhas solicitações" },
  { href: "/plantoes", label: "Plantões" },
  { href: "/agenda", label: "Agenda" },
  { href: "/desempenho", label: "Desempenho" },
  { href: "/cotacao", label: "Cotação", requires: "quoteSimulator" },
  { href: "/relacionamento", label: "Mural da gestão", requires: "relationshipCenter" },
  { href: "/notificacoes", label: "Notificações" },
  { href: "/call-ancora", label: "Call Âncora", requires: "callAncora" },
  { href: "/settings", label: "Configurações" },
];

export function getLightMoreDestinations(capabilities: { quoteSimulator?: boolean; dutyCalendar?: boolean; relationshipCenter?: boolean; journey?: boolean; teamRanking?: boolean; teamManagement?: boolean; negotiations?: boolean; callAncora?: boolean; homeV2?: boolean }, audience: "broker" | "supervisor" | "manager" = "broker") {
  const list = audience === "manager" ? LIGHT_MANAGER_DESTINATIONS : audience === "supervisor" ? LIGHT_SUPERVISOR_DESTINATIONS : capabilities.homeV2 ? LIGHT_MORE_DESTINATIONS_V2 : LIGHT_MORE_DESTINATIONS;
  return list.filter((item) => !item.requires || capabilities[item.requires]);
}

export type LightRoute = {
  /** Title shown in the app header. */
  title: string;
  /** Tab highlighted in the bar/rail; "mais" for destinations behind the sheet. */
  tab: LightTabId;
  /** First-level screen of a tab: no back button. */
  isRoot: boolean;
  /** Where "back" goes when there is no usable history. */
  parentHref: string | null;
  /** Detail screens with their own fixed action bar hide the floating tab bar. */
  hidesTabBar?: boolean;
  /** Back always goes to the parent (used when the screen state lives in the URL, not in history). */
  backToParent?: boolean;
  /** Chat screens (2026-10-09 chat redesign) draw their own header and need no tab bar, header or rail. */
  chat?: boolean;
};

/** Query parameters a rule may read (URLSearchParams and Next ReadonlyURLSearchParams both fit). */
export type LightSearchParams = { get(name: string): string | null };

type RouteRule = { test: (path: string) => boolean; route: LightRoute | ((path: string, search: LightSearchParams | null) => LightRoute) };

const exact = (target: string) => (path: string) => path === target;
const under = (target: string) => (path: string) => path.startsWith(`${target}/`);

const SETTINGS_SECTIONS: Record<string, { title: string; hidesTabBar?: boolean }> = {
  placar: { title: "Placar" },
  acessibilidade: { title: "Acessibilidade" },
  conta: { title: "Minha conta" },
  // The availability screen has its own save bar where the tab bar would be.
  disponibilidade: { title: "Disponibilidade", hidesTabBar: true },
  whatsapp: { title: "WhatsApp" },
  seguranca: { title: "Segurança" },
  passkey: { title: "Segurança" },
  extensao: { title: "Extensão" },
};

// Order matters: first match wins, most specific first.
const RULES: readonly RouteRule[] = [
  { test: exact("/negociacoes"), route: { title: "Negociações", tab: "mais", isRoot: false, parentHref: "/dashboard" } },
  // Aberta pelo Desempenho (Início reorganizado), a seta volta para lá.
  { test: exact("/jornada"), route: (_path, search) => ({ title: "Minha jornada", tab: "mais", isRoot: false, parentHref: search?.get("de") === "desempenho" ? "/desempenho" : "/dashboard", hidesTabBar: true }) },
  { test: exact("/solicitacoes"), route: { title: "Minhas solicitações", tab: "mais", isRoot: false, parentHref: "/dashboard", chat: true } },
  { test: exact("/solicitacoes/nova"), route: { title: "Nova Solicitação", tab: "mais", isRoot: false, parentHref: "/solicitacoes", chat: true, hidesTabBar: true } },
  { test: (path) => /^\/solicitacoes\/(?!nova$)[^/]+$/.test(path), route: { title: "Solicitação", tab: "mais", isRoot: false, parentHref: "/solicitacoes", chat: true, hidesTabBar: true } },
  { test: exact("/equipe/solicitacoes"), route: { title: "Solicitações", tab: "mais", isRoot: false, parentHref: "/dashboard" } },
  { test: exact("/autorizacoes"), route: { title: "Autorizações", tab: "mais", isRoot: false, parentHref: "/dashboard" } },
  { test: exact("/meu-financeiro"), route: { title: "Meu financeiro", tab: "mais", isRoot: false, parentHref: "/dashboard" } },
  { test: exact("/call-ancora"), route: { title: "Call Âncora", tab: "mais", isRoot: false, parentHref: "/dashboard" } },
  { test: exact("/agenda"), route: { title: "Agenda", tab: "mais", isRoot: false, parentHref: "/dashboard" } },
  { test: exact("/tarefas"), route: { title: "Tarefas", tab: "mais", isRoot: false, parentHref: "/dashboard" } },
  { test: exact("/tarefas/ligacoes"), route: { title: "Ligações", tab: "mais", isRoot: false, parentHref: "/tarefas" } },
  { test: exact("/desempenho"), route: { title: "Desempenho", tab: "mais", isRoot: false, parentHref: "/dashboard" } },
  { test: exact("/dashboard"), route: { title: "Início", tab: "inicio", isRoot: true, parentHref: null, chat: true, hidesTabBar: true } },
  { test: under("/dashboard/c"), route: { title: "Conversa", tab: "inicio", isRoot: false, parentHref: "/dashboard", chat: true, hidesTabBar: true } },
  { test: under("/dashboard"), route: { title: "Detalhe", tab: "inicio", isRoot: false, parentHref: "/dashboard" } },
  // No tab bar since the chat redesign: the queue goes back to Início (the conversations).
  { test: exact("/minha-fila"), route: { title: "Fila", tab: "fila", isRoot: false, parentHref: "/dashboard", hidesTabBar: true } },
  // Always to Início: going back through history here could return to the lead it was opened from.
  { test: exact("/leads"), route: { title: "Fila", tab: "fila", isRoot: false, parentHref: "/dashboard", backToParent: true, hidesTabBar: true } },
  // Feedback is a short form with no action bar: it goes back to its lead and keeps the tab bar.
  {
    test: (path) => /^\/leads\/[^/]+\/feedback$/.test(path),
    route: (path) => ({ title: "Atualização", tab: "fila", isRoot: false, parentHref: path.replace(/\/feedback$/, "") }),
  },
  // Registrar venda em conversa (19/11): chat em tela cheia com cabeçalho próprio, sem barra de abas.
  {
    test: (path) => /^\/leads\/[^/]+\/registrar-venda$/.test(path),
    route: (path) => ({ title: "Registrar venda", tab: "fila", isRoot: false, parentHref: path.replace(/\/registrar-venda$/, ""), hidesTabBar: true, chat: true }),
  },
  // The lead is a chat (2026-10-09); ?ficha=1 is the full record with its own header.
  {
    test: under("/leads"),
    route: (path, search) =>
      search?.get("ficha") === "1"
        ? { title: "Lead", tab: "fila", isRoot: false, parentHref: path, hidesTabBar: true, backToParent: true }
        : { title: "Lead", tab: "fila", isRoot: false, parentHref: "/minha-fila", hidesTabBar: true, chat: true },
  },
  // Insights is a list; with ?leadId a conversation is open and back returns to the list.
  {
    test: exact("/conversas/broker"),
    route: (_path, search) =>
      search?.get("insight")
        ? { title: "Análise", tab: "insights", isRoot: false, parentHref: "/conversas/broker", chat: true, hidesTabBar: true }
        : search?.get("leadId")
        ? { title: "Conversa", tab: "insights", isRoot: false, parentHref: "/conversas/broker?todas=1", backToParent: true }
        : search?.get("todas") === "1"
          ? { title: "Conversas", tab: "insights", isRoot: false, parentHref: "/conversas/broker", backToParent: true, chat: true, hidesTabBar: true }
          // The Insights assistant is a chat (2026-10-09) with its own header.
          : { title: "Dicas de Atendimento", tab: "insights", isRoot: true, parentHref: null, chat: true, hidesTabBar: true },
  },
  { test: under("/conversas"), route: { title: "Conversa", tab: "insights", isRoot: false, parentHref: "/conversas/broker" } },
  { test: exact("/conversas"), route: { title: "Insights", tab: "insights", isRoot: false, parentHref: "/conversas/broker" } },
  // The quote is a guided chat (2026-10-09); ?completo=1 is the full simulator.
  {
    test: exact("/cotacao"),
    route: (_path, search) =>
      search?.get("completo") === "1"
        ? { title: "Cotação", tab: "mais", isRoot: false, parentHref: "/cotacao", hidesTabBar: true, backToParent: true }
        : { title: "Cotação", tab: "mais", isRoot: false, parentHref: "/dashboard", hidesTabBar: true, chat: true },
  },
  { test: exact("/plantoes/agora"), route: { title: "Meu plantão agora", tab: "inicio", isRoot: false, parentHref: "/plantoes" } },
  { test: exact("/plantoes"), route: { title: "Plantões", tab: "mais", isRoot: false, parentHref: "/dashboard" } },
  { test: exact("/relacionamento"), route: { title: "Mural da gestão", tab: "mais", isRoot: false, parentHref: "/dashboard" } },
  { test: exact("/gestao"), route: { title: "Gestão", tab: "mais", isRoot: false, parentHref: "/dashboard" } },
  { test: under("/gestao"), route: { title: "Equipe", tab: "mais", isRoot: false, parentHref: "/gestao" } },
  { test: exact("/equipe/repassar"), route: { title: "Repassar lead", tab: "inicio", isRoot: false, parentHref: "/leads" } },
  { test: exact("/equipe/transferencia"), route: { title: "Pedir transferência", tab: "mais", isRoot: false, parentHref: "/equipe" } },
  { test: exact("/equipe/controle"), route: { title: "Controle da equipe", tab: "mais", isRoot: false, parentHref: "/dashboard" } },
  { test: exact("/equipe/observacoes"), route: { title: "Observações da equipe", tab: "mais", isRoot: false, parentHref: "/equipe/controle" } },
  { test: under("/plantoes/corretor"), route: { title: "Plantão do corretor", tab: "mais", isRoot: false, parentHref: "/equipe/minha" } },
  { test: exact("/equipe/minha"), route: { title: "Minha equipe", tab: "mais", isRoot: false, parentHref: "/dashboard" } },
  { test: exact("/equipe/minha/configurar"), route: { title: "Configuração da equipe", tab: "mais", isRoot: false, parentHref: "/equipe/minha" } },
  { test: exact("/equipe/desempenho"), route: { title: "Placar da equipe", tab: "mais", isRoot: false, parentHref: "/equipe/minha" } },
  { test: exact("/equipe/plantao"), route: { title: "Plantão da equipe", tab: "mais", isRoot: false, parentHref: "/equipe/minha" } },
  { test: exact("/equipe"), route: { title: "Minha unidade", tab: "mais", isRoot: false, parentHref: "/dashboard" } },
  { test: under("/equipe"), route: { title: "Corretor", tab: "mais", isRoot: false, parentHref: "/equipe" } },
  { test: exact("/chat-interno"), route: { title: "Chat interno", tab: "mais", isRoot: false, parentHref: "/dashboard" } },
  { test: under("/chat-interno"), route: { title: "Chat interno", tab: "mais", isRoot: false, parentHref: "/chat-interno", backToParent: true } },
  { test: exact("/mensagens"), route: { title: "Mensagens", tab: "mais", isRoot: false, parentHref: "/dashboard" } },
  { test: under("/mensagens"), route: { title: "Conversa", tab: "mais", isRoot: false, parentHref: "/mensagens", backToParent: true } },
  { test: under("/unidades"), route: { title: "Minha unidade", tab: "mais", isRoot: false, parentHref: "/equipe" } },
  { test: exact("/clientes"), route: { title: "Clientes", tab: "mais", isRoot: false, parentHref: "/dashboard" } },
  { test: under("/clientes"), route: { title: "Cliente", tab: "mais", isRoot: false, parentHref: "/clientes" } },
  { test: exact("/empresas"), route: { title: "Empresas", tab: "mais", isRoot: false, parentHref: "/dashboard" } },
  // Settings is a list of sections; ?tab opens one and back returns to the list.
  {
    test: exact("/settings"),
    route: (_path, search) => {
      const section = SETTINGS_SECTIONS[search?.get("tab") ?? ""];
      return section
        ? { title: section.title, tab: "mais", isRoot: false, parentHref: "/settings", backToParent: true, hidesTabBar: section.hidesTabBar }
        : { title: "Configurações", tab: "mais", isRoot: false, parentHref: "/dashboard" };
    },
  },
  { test: exact("/extensao/conectar"), route: { title: "Conectar extensão", tab: "mais", isRoot: false, parentHref: "/settings", backToParent: true } },
  { test: under("/settings"), route: { title: "Configurações", tab: "mais", isRoot: false, parentHref: "/settings" } },
  { test: exact("/notificacoes"), route: { title: "Notificações", tab: "mais", isRoot: false, parentHref: "/dashboard" } },
  // Onboarding: a single guided screen, no tabs and nowhere to go back to.
  { test: exact("/primeiro-acesso"), route: { title: "Primeiro acesso", tab: "inicio", isRoot: true, parentHref: null, hidesTabBar: true } },
];

const FALLBACK_ROUTE: LightRoute = { title: "Ancora", tab: "inicio", isRoot: false, parentHref: "/dashboard" };

/** Contexto que só o servidor sabe (chaves e audiência); a tabela de rotas continua a mesma para todos. */
export type LightRouteOptions = {
  /** Corretor com a Minha carteira ligada (etapa 4a): `/clientes` vira "Minha carteira". Supervisor e gestor seguem "Clientes". */
  brokerMyWallet?: boolean;
};

/** Resolves title, active tab and parent for a pathname; only a few rules read the query (Insights). */
export function resolveLightRoute(pathname: string, search: LightSearchParams | null = null, options: LightRouteOptions = {}): LightRoute {
  const path = pathname.split("?")[0].replace(/(.)\/+$/, "$1");
  if (options.brokerMyWallet && path === "/clientes") return { title: "Minha carteira", tab: "mais", isRoot: false, parentHref: "/dashboard" };
  // Minha carteira em uma entrada só: a fila de leads é a aba Em atendimento, com o mesmo título.
  if (options.brokerMyWallet && path === "/leads") return { title: "Minha carteira", tab: "fila", isRoot: false, parentHref: "/dashboard", backToParent: true, hidesTabBar: true };
  if (path === "/implantacoes") return { title: "Implantação", tab: "mais", isRoot: false, parentHref: "/dashboard" };
  if (path === "/financeiro") return { title: "Financeiro", tab: "mais", isRoot: false, parentHref: "/dashboard" };
  if (/^\/financeiro\/lancamentos\/[^/]+$/.test(path)) return { title: "Lançamento financeiro", tab: "mais", isRoot: false, parentHref: "/financeiro", backToParent: true };
  if (path === "/financeiro/adiantamentos") return { title: "Adiantamentos", tab: "mais", isRoot: false, parentHref: "/financeiro", backToParent: true };
  const erpFinance: Record<string, string> = { "/financeiro/comissoes": "Comissões", "/financeiro/recebiveis": "Recebíveis", "/financeiro/despesas": "Despesas", "/financeiro/conciliacao": "Conciliação", "/financeiro/repasses": "Repasses", "/financeiro/recibos": "Recibos", "/financeiro/fluxo-caixa": "Fluxo de caixa", "/financeiro/fechamentos": "Fechamentos" };
  if (erpFinance[path]) return { title: erpFinance[path], tab: "mais", isRoot: false, parentHref: "/financeiro", backToParent: true };
  if (/^\/financeiro\/(repasses|recibos)\/[^/]+$/.test(path)) return { title: path.includes("recibos") ? "Recibo" : "Repasse", tab: "mais", isRoot: false, parentHref: path.includes("recibos") ? "/financeiro/recibos" : "/financeiro/repasses", backToParent: true };
  const erpAreas: Record<string, string> = { "/indicacoes": "Indicações", "/metas": "Metas", "/campanhas-incentivo": "Incentivos", "/tv": "Modo TV", "/relatorios/producao": "Produção", "/relatorios/operadoras": "Operadoras", "/relatorios/crescimento": "Crescimento", "/relatorios/diario": "Análise diária" };
  if (erpAreas[path]) return { title: erpAreas[path], tab: "mais", isRoot: false, parentHref: path.startsWith("/relatorios/") ? "/relatorios" : "/dashboard", backToParent: path.startsWith("/relatorios/") };
  if (/^\/campanhas-incentivo\/[^/]+$/.test(path)) return { title: "Campanha de incentivo", tab: "mais", isRoot: false, parentHref: "/campanhas-incentivo", backToParent: true };
  if (path === "/administracao/importacoes") return { title: "Importações", tab: "mais", isRoot: false, parentHref: "/dashboard" };
  if (/^\/administracao\/importacoes\/[^/]+$/.test(path)) return { title: "Conferir lote", tab: "mais", isRoot: false, parentHref: "/administracao/importacoes", backToParent: true };
  const rule = RULES.find((candidate) => candidate.test(path));
  if (!rule) return FALLBACK_ROUTE;
  return typeof rule.route === "function" ? rule.route(path, search) : rule.route;
}
