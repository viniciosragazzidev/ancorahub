/** Títulos e destinos de retorno do chrome do diretor, sem alterar rotas. */
import { isNavTabRoot } from "@/shared/navigation/nav-registry";

export type DirectorRoute = {
  title: string;
  parentHref: string | null;
};

type RouteRule = {
  test: (pathname: string) => boolean;
  route: DirectorRoute | ((pathname: string) => DirectorRoute);
};

const exact = (path: string) => (pathname: string) => pathname === path;
const detailSegment = (pattern: RegExp, title: string, parentHref: string | ((pathname: string) => string)): RouteRule => ({
  test: (pathname) => pattern.test(pathname),
  route: (pathname) => ({ title, parentHref: typeof parentHref === "function" ? parentHref(pathname) : parentHref }),
});
const detail = (pattern: RegExp, title: string, parent: (pathname: string) => string): RouteRule => ({
  test: (pathname) => pattern.test(pathname),
  route: (pathname) => ({ title, parentHref: parent(pathname) }),
});

const ROUTES: readonly RouteRule[] = [
  detail(/^\/financeiro\/lancamentos\/[^/]+$/, "Lançamento financeiro", () => "/financeiro"),
  detail(/^\/administracao\/importacoes\/[^/]+$/, "Conferir lote", () => "/administracao/importacoes"),
  { test: exact("/implantacoes"), route: { title: "Implantação", parentHref: null } },
  { test: exact("/financeiro"), route: { title: "Financeiro", parentHref: null } },
  { test: exact("/financeiro/solicitacoes"), route: { title: "Solicitações", parentHref: "/financeiro" } },
  { test: exact("/financeiro/pagamentos"), route: { title: "Pagamentos", parentHref: "/financeiro" } },
  { test: exact("/autorizacoes"), route: { title: "Autorizações", parentHref: null } },
  { test: exact("/financeiro/adiantamentos"), route: { title: "Adiantamentos", parentHref: "/financeiro" } },
  { test: exact("/financeiro/fluxo-caixa"), route: { title: "Movimentação de caixa", parentHref: "/financeiro" } },
  { test: exact("/financeiro/fechamentos"), route: { title: "Fechamentos", parentHref: "/financeiro" } },
  { test: exact("/administracao/importacoes"), route: { title: "Importações", parentHref: null } },
  { test: exact("/administracao/erp"), route: { title: "Módulos ERP", parentHref: null } },
  detail(/^\/leads\/[^/]+\/feedback$/, "Atualização do lead", (path) => path.replace(/\/feedback$/, "")),
  detailSegment(/^\/leads\/(?!arquivados$|dashboard$|distribuicao$)[^/]+$/, "Lead", "/leads"),
  detail(/^\/clientes\/[^/]+$/, "Cliente", () => "/clientes"),
  detailSegment(/^\/vendas\/(?!dashboard$|automatizada$)[^/]+$/, "Venda", "/vendas"),
  detailSegment(/^\/equipe\/(?!cargos$|convidar$|recuperacoes$|desempenho$|plantao$|repassar$|transferencia$|minha$|dashboard$)[^/]+$/, "Perfil do corretor", "/equipe"),
  detail(/^\/gestao\/equipes\/[^/]+$/, "Equipe", () => "/gestao"),
  // Página de uma equipe (30/11/2026): no celular, o voltar da barra leva à lista de equipes.
  detail(/^\/equipe\/equipes\/[^/]+$/, "Equipe", () => "/equipe?visao=equipes"),
  detail(/^\/unidades\/[^/]+$/, "Unidade", () => "/equipe?visao=unidades"),
  detail(/^\/marketing\/campanhas\/[^/]+$/, "Campanha", () => "/marketing/campanhas"),
  detail(/^\/marketing\/prospeccao\/[^/]+$/, "Prospecção", () => "/marketing/prospeccao"),
  detail(/^\/relatorios\/drill\/[^/]+$/, "Detalhe do relatório", () => "/relatorios"),
  detail(/^\/dashboard\/drill\/[^/]+$/, "Detalhe do painel", () => "/dashboard"),
  detail(/^\/leads\/distribuicao\/plantao\/[^/]+$/, "Plantão", () => "/distribuicao?view=plantao"),
  detail(/^\/plantoes\/corretor\/[^/]+$/, "Plantão do corretor", () => "/plantoes"),
  { test: exact("/equipe/cargos"), route: { title: "Cargos", parentHref: "/equipe" } },
  { test: exact("/equipe/convidar"), route: { title: "Convidar corretor", parentHref: "/equipe" } },
  { test: exact("/equipe/recuperacoes"), route: { title: "Recuperações", parentHref: "/equipe" } },
  { test: exact("/equipe/desempenho"), route: { title: "Desempenho da equipe", parentHref: "/equipe" } },
  { test: exact("/equipe/plantao"), route: { title: "Plantão da equipe", parentHref: "/equipe" } },
  { test: exact("/equipe/repassar"), route: { title: "Repassar leads", parentHref: "/equipe" } },
  { test: exact("/equipe/transferencia"), route: { title: "Transferir corretor", parentHref: "/equipe" } },
  { test: exact("/equipe/minha"), route: { title: "Minha equipe", parentHref: "/equipe" } },
  { test: exact("/dashboard"), route: { title: "Início", parentHref: null } },
  { test: exact("/negociacoes"), route: { title: "Negociações", parentHref: "/dashboard" } },
  { test: exact("/vendas/automatizada"), route: { title: "Venda Automatizada", parentHref: null } },
  { test: exact("/dev/negociacoes-preview"), route: { title: "Negociações", parentHref: "/dashboard" } },
  { test: exact("/leads"), route: { title: "Leads", parentHref: null } },
  { test: exact("/conversas"), route: { title: "Conversas", parentHref: null } },
  { test: exact("/equipe"), route: { title: "Equipe", parentHref: null } },
  { test: exact("/distribuicao"), route: { title: "Distribuição", parentHref: null } },
  { test: exact("/documentos"), route: { title: "Documentos", parentHref: null } },
  { test: exact("/plantoes"), route: { title: "Plantões", parentHref: null } },
  { test: exact("/plantoes/agora"), route: { title: "Plantões", parentHref: null } },
  { test: exact("/qualificacao"), route: { title: "Qualificação", parentHref: null } },
  { test: exact("/integrations/whatsapp"), route: { title: "WhatsApp", parentHref: null } },
  { test: exact("/marketing/campanhas"), route: { title: "Campanhas", parentHref: null } },
  { test: exact("/marketing/links"), route: { title: "Links rastreáveis", parentHref: null } },
  { test: exact("/marketing/prospeccao"), route: { title: "Prospecção", parentHref: null } },
  { test: exact("/notificacoes"), route: { title: "Notificações", parentHref: null } },
  { test: exact("/settings"), route: { title: "Configurações", parentHref: null } },
  { test: exact("/relatorios"), route: { title: "Relatórios", parentHref: null } },
  { test: exact("/agenda"), route: { title: "Agenda", parentHref: null } },
  { test: exact("/desempenho"), route: { title: "Desempenho", parentHref: null } },
  { test: exact("/minha-fila"), route: { title: "Minha fila", parentHref: null } },
];

function titleFromPath(pathname: string) {
  const finalSegment = pathname.split("/").filter(Boolean).at(-1);
  if (!finalSegment) return "AncoraHub";
  const sentence = finalSegment.replace(/[-_]/g, " ").replace(/\s+/g, " ").trim().toLocaleLowerCase("pt-BR");
  return sentence.charAt(0).toLocaleUpperCase("pt-BR") + sentence.slice(1);
}

/** Retorna pai apenas para detalhes conhecidos; abas e telas principais mantêm o menu. */
export function resolveDirectorRoute(pathname: string): DirectorRoute {
  const normalized = pathname.split("?")[0]?.replace(/\/+$/, "") || "/";
  const match = ROUTES.find((rule) => rule.test(normalized));
  if (!match) return { title: titleFromPath(normalized), parentHref: null };
  const route = typeof match.route === "function" ? match.route(normalized) : match.route;
  // Abas de uma área são irmãs: trocam pela barra de abas, sem "voltar".
  return isNavTabRoot(normalized) ? { ...route, parentHref: null } : route;
}
