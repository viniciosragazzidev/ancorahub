/**
 * Gestor de unidade (papel manager fora de marketing e financeiro). Fonte única das rotas que ele pode abrir; o menu
 * lateral, o layout do painel e os layouts de cada área leem daqui. Tudo que não está aqui é negado no servidor
 * (fail closed), e cada tela liberada filtra os dados pela unidade da sessão (`context.branchId`).
 * 10/11: versão antiga, só equipe, plantões e painel. 28/11: volta ao mesmo modo de gestão do diretor (visual Lite),
 * com tudo que é da unidade: painel, ao vivo, conversas, leads, arquivados, tarefas, resumo da distribuição, vendas,
 * propostas, negociações, clientes, documentos e relatórios. Seguem só do diretor: regras, filas e saúde da
 * distribuição, financeiro e ERP da empresa, comissões, marketing, integrações, cargos e configuração da IA.
 * Planos: docs/implementations/active/2026-11-10-gestor-versao-antiga-escopo-unidade.md e
 * docs/implementations/active/2026-11-28-gestor-modo-gestao-unidade.md
 */

const ID = "[^/]+";

/** Rotas que o gestor abre. Cada uma confere a unidade da sessão na própria página. */
export const MANAGER_ALLOWED_ROUTES: readonly RegExp[] = [
  /^\/dashboard$/,
  /^\/equipe$/,
  /^\/equipe\/plantoes$/,
  // Autorizações pedidas pelo financeiro (03/12/2026).
  /^\/autorizacoes$/,
  /^\/equipe\/pos-venda$/,
  /^\/equipe\/convidar$/,
  new RegExp(`^/equipe/(?!cargos$|convidar$|dashboard$|recuperacoes$|pos-venda$|minha$|plantao$|plantoes$|repassar$|transferencia$|desempenho$)${ID}$`),
  new RegExp(`^/unidades/${ID}$`),
  new RegExp(`^/plantoes/corretor/${ID}$`),
  // Lead da unidade (a página confere a unidade do lead).
  new RegExp(`^/leads/(?!dashboard$|arquivados$|distribuicao$|novo$|importar$)${ID}$`),
  // 28/11: modo de gestão do diretor, limitado à unidade. Cada página filtra pela unidade da sessão.
  /^\/noc$/,
  /^\/relatorios$/,
  new RegExp(`^/relatorios/drill/${ID}$`),
  /^\/chat-interno(?:\/.*)?$/,
  /^\/conversas$/,
  /^\/leads$/,
  /^\/leads\/arquivados$/,
  /^\/tarefas\/dashboard$/,
  // Distribuição: só o Resumo da unidade, só leitura (regras, filas, saúde e plantão do diretor seguem fora).
  /^\/distribuicao$/,
  /^\/vendas$/,
  /^\/vendas\/dashboard$/,
  new RegExp(`^/vendas/(?!automatizada$|dashboard$)${ID}$`),
  /^\/propostas$/,
  /^\/negociacoes$/,
  /^\/clientes$/,
  new RegExp(`^/clientes/${ID}$`),
  /^\/documentos$/,
  // Tarefas dos leads da unidade (25/11): a página escopa pela unidade da sessão; o painel /tarefas/dashboard segue fora.
  /^\/tarefas$/,
  // Ligações da unidade (26/11): a página escopa pelas pessoas da unidade da sessão.
  /^\/tarefas\/ligacoes$/,
  // Perguntas para a direção (26/11): o gestor responde as dos leads da unidade. O resto de /ia segue fechado.
  /^\/ia\/perguntas$/,
  // Treinar a IA (07/12/2026): o gestor revisa as decisões da IA nos leads das unidades dele.
  /^\/ia\/treinar$/,
  /^\/notificacoes$/,
  /^\/settings$/,
  /^\/primeiro-acesso(\/.*)?$/,
  /^\/welcome(\/.*)?$/,
  /^\/access-denied$/,
  /^\/not-found$/,
];

function pathOnly(pathname: string) {
  const path = (pathname.split(/[?#]/, 1)[0] || "/").replace(/(.)\/+$/, "$1");
  return path;
}

/** O gestor pode abrir este endereço? Caminho vazio (sem cabeçalho) fica a cargo da página. */
export function isManagerRouteAllowed(pathname: string): boolean {
  const path = pathOnly(pathname);
  return MANAGER_ALLOWED_ROUTES.some((route) => route.test(path));
}

/** Única tela da área da IA (/ia) que o gestor de unidade abre (26/11). */
export const MANAGER_AI_AREA_PATH = "/ia/perguntas";
/** Treinar a IA (07/12/2026): a outra tela da área da IA que o gestor abre. */
export const MANAGER_AI_TRAINING_PATH = "/ia/treinar";

/**
 * Área da IA para quem tem papel manager (gestor, marketing e financeiro, como antes): só Perguntas para a direção.
 * Caminho vazio (sem cabeçalho) fica a cargo da página, que confere de novo.
 */
export function isManagerAiAreaPathAllowed(pathname: string): boolean {
  const path = pathOnly(pathname);
  return path === MANAGER_AI_AREA_PATH || path === MANAGER_AI_TRAINING_PATH;
}

/** Única aba da distribuição que o gestor de unidade abre (28/11): o Resumo, só leitura. */
export const MANAGER_DISTRIBUTION_VIEW = "resumo_dia" as const;

/** Primeira tela do gestor: a equipe da unidade. */
export const MANAGER_HOME_PATH = "/equipe";

/** Abas de Ajustes que o gestor vê: só a própria conta e a segurança (nada da empresa, unidade ou atendimento). */
export const MANAGER_SETTINGS_TABS = ["conta", "seguranca"] as const;

/** Funções com papel "manager" que NÃO são gestor de unidade (marketing e financeiro usam o papel manager). */
const NON_UNIT_MANAGER_JOB_TITLES: ReadonlySet<string> = new Set(["marketing", "finance", "admin_manager"]);

/**
 * É o gestor de unidade, que perdeu as áreas de sistema (distribuição, atendimento IA, marketing, integrações,
 * configuração) em 10/11? Papel manager, fora das funções marketing e financeiro. Sem a função informada, conta
 * como gestor (fail closed). Função comum (sem estreitar o tipo do papel) para entrar antes das checagens antigas.
 */
export function isOutsideManagerScope(role: string, jobTitle?: string | null): boolean {
  return role === "manager" && !(jobTitle && NON_UNIT_MANAGER_JOB_TITLES.has(jobTitle));
}

export const MANAGER_DISTRIBUTION_REFUSAL = "A distribuição e os plantões são geridos pelo diretor. O gestor acompanha os plantões da unidade.";
