/**
 * Supervisor no visual de gestão (1/12/2026, pedido do diretor): o mesmo visual do diretor e do gestor, com a
 * operação limitada à equipe dele. Fonte única das rotas que ele abre; o menu lateral e o layout do painel leem daqui.
 * Tudo que não está aqui é negado no servidor (fail closed), e cada tela liberada filtra os dados pela equipe
 * (`supervisorTeamScope`, `inSupervisorTeam`). Ficam de fora: distribuição (regras, filas, saúde, resumo), escala e
 * plantões da unidade, arquivados, pós-venda, configuração da IA, integrações, marketing, financeiro, comissões,
 * cargos, configurações da unidade e super-admin.
 * Plano: docs/implementations/active/2026-12-01-supervisor-visual-gestao.md
 */

const ID = "[^/]+";

/** Rotas que o supervisor abre. Cada uma confere a equipe na própria página ou consulta. */
export const SUPERVISOR_ALLOWED_ROUTES: readonly RegExp[] = [
  /^\/dashboard$/,
  // Solicitações de comissão e adiantamento (03/12/2026).
  /^\/equipe\/solicitacoes$/,
  /^\/solicitacoes(?:\/nova)?$/,
  new RegExp(`^/solicitacoes/${ID}$`),
  new RegExp(`^/dashboard/c/${ID}$`),
  /^\/relatorios$/,
  new RegExp(`^/relatorios/drill/${ID}$`),
  /^\/noc$/,
  /^\/conversas$/,
  /^\/mensagens$/,
  new RegExp(`^/mensagens/${ID}$`),
  /^\/chat-interno(?:\/.*)?$/,
  /^\/leads$/,
  /^\/leads\/sem-resposta$/,
  new RegExp(`^/leads/(?!dashboard$|arquivados$|distribuicao(?:/|$)|novo$|importar$|sem-resposta$)${ID}$`),
  /^\/tarefas$/,
  /^\/tarefas\/ligacoes$/,
  /^\/call-ancora$/,
  // Equipe dele: a página, a edição, as listas, o plantão e as telas que já existiam.
  /^\/equipe$/,
  /^\/equipe\/minha$/,
  /^\/equipe\/minha\/configurar$/,
  /^\/equipe\/listas$/,
  /^\/equipe\/plantao$/,
  /^\/equipe\/controle$/,
  /^\/equipe\/observacoes$/,
  /^\/equipe\/desempenho$/,
  /^\/equipe\/transferencia$/,
  /^\/equipe\/repassar$/,
  // Perfil de um corretor da equipe (a página nega quem é de fora).
  new RegExp(`^/equipe/(?!cargos$|convidar$|dashboard$|recuperacoes$|pos-venda$|plantoes$|minha$|listas$|plantao$|controle$|observacoes$|desempenho$|transferencia$|repassar$)${ID}$`),
  new RegExp(`^/plantoes/corretor/${ID}$`),
  // WhatsApp da equipe saiu (1/12/2026): a tela mostra os números oficiais da empresa, que são da direção.
  /^\/relacionamento$/,
  /^\/vendas$/,
  /^\/vendas\/dashboard$/,
  new RegExp(`^/vendas/(?!automatizada$|dashboard$)${ID}$`),
  /^\/propostas$/,
  /^\/negociacoes$/,
  /^\/clientes$/,
  new RegExp(`^/clientes/${ID}$`),
  /^\/documentos$/,
  // Ferramentas de venda (validador de comprovante e afins), como na versão oficial.
  /^\/ferramentas$/,
  /^\/ferramentas\/validador-comprovante$/,
  /^\/notificacoes$/,
  /^\/settings$/,
  /^\/primeiro-acesso(\/.*)?$/,
  /^\/welcome(\/.*)?$/,
  /^\/access-denied$/,
  /^\/not-found$/,
];

function pathOnly(pathname: string) {
  return (pathname.split(/[?#]/, 1)[0] || "/").replace(/(.)\/+$/, "$1");
}

/** O supervisor pode abrir este endereço? Caminho vazio (sem cabeçalho) fica a cargo da página. */
export function isSupervisorRouteAllowed(pathname: string): boolean {
  const path = pathOnly(pathname);
  return SUPERVISOR_ALLOWED_ROUTES.some((route) => route.test(path));
}

/** Primeira tela do supervisor: o Início da equipe. */
export const SUPERVISOR_HOME_PATH = "/dashboard";

/** Abas de Ajustes que o supervisor vê: só a própria conta e a segurança. */
export const SUPERVISOR_SETTINGS_TABS = ["conta", "seguranca"] as const;

/**
 * Telas da própria equipe do supervisor (Minha equipe, listas, plantão, controle, observações, desempenho,
 * transferência e repasse): são do papel, não do cargo. Um cargo personalizado sem a rota Equipe não as esconde nem
 * bloqueia (1/12/2026, supervisor com cargo ficava sem a área Equipe). Cada tela confere a equipe no servidor.
 */
const SUPERVISOR_OWN_TEAM_PATH = /^\/equipe\/(?:minha|minha\/configurar|listas|plantao|controle|observacoes|desempenho|transferencia|repassar)$/;

/** Chat interno: liberado para todo supervisor (1/12/2026), com ou sem cargo. */
const SUPERVISOR_CHAT_PATH = /^\/chat-interno(?:\/.*)?$/;

export function isSupervisorOwnTeamPath(pathname: string): boolean {
  const path = pathOnly(pathname);
  return SUPERVISOR_OWN_TEAM_PATH.test(path) || SUPERVISOR_CHAT_PATH.test(path);
}
