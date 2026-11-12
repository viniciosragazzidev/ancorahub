/**
 * Regras puras do filtro "Corretor" da central de conversas (sem banco e sem `server-only`, testáveis).
 * Quem vê escolhe entre os corretores do próprio escopo: diretor, todos do tenant; gestor, só da unidade;
 * supervisor, só da equipe. Corretor não vê o filtro.
 */

export const TAMANHO_MAXIMO_PARAM = 128;
export const JANELA_CONVERSAS_DIAS = 30;

export type PapelFiltro = "director" | "manager" | "supervisor" | "broker" | (string & {});

/** Só papéis com equipe veem o filtro. Corretor e qualquer outro papel não veem. */
export function filtroCorretorDisponivel(papel: PapelFiltro): boolean {
  return papel === "director" || papel === "manager" || papel === "supervisor";
}

/** Valor do parâmetro `corretor` (ou `brokerId` legado), ou null quando vazio ou malformado. */
export function lerParamCorretor(valor: string | undefined | null): string | null {
  if (typeof valor !== "string") return null;
  const limpo = valor.trim();
  return limpo && limpo.length <= TAMANHO_MAXIMO_PARAM ? limpo : null;
}

/** Corretor escolhido só vale se estiver na lista que o viewer pode ver. Sem escolha (null) é "Todos". */
export function corretorEscolhidoValido(escolhido: string | null, lista: readonly { id: string }[]): boolean {
  return escolhido === null || lista.some((corretor) => corretor.id === escolhido);
}

export type OpcaoCorretor = { value: string; label: string; count?: number };

/**
 * Opções do seletor: "Todos os corretores" primeiro, depois cada corretor com a contagem de conversas.
 * Nome vazio vira "Corretor sem nome" para não aparecer uma opção em branco.
 */
export function opcoesCorretor(lista: readonly { id: string; nome: string | null; conversas: number }[]): OpcaoCorretor[] {
  return [
    { value: "", label: "Todos os corretores" },
    ...lista.map((corretor) => ({
      value: corretor.id,
      label: corretor.nome?.trim() || "Corretor sem nome",
      count: corretor.conversas,
    })),
  ];
}

/** Texto do estado vazio quando o filtro está aplicado e não há conversas. */
export function mensagemSemConversasDoCorretor(conversasVisiveis: number, corretorAplicado: boolean): string | null {
  return corretorAplicado && conversasVisiveis === 0 ? "Nenhuma conversa deste corretor" : null;
}
