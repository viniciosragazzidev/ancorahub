/**
 * Unidade do resumo: o gestor (de unidade ou com cargo) só lê a própria unidade; sem unidade, nada (28/11: o gestor de
 * unidade lê o Resumo da distribuição, só leitura). O diretor escolhe a unidade ou vê todas.
 */
export function resolveBrokerSummaryBranch(context: { role: string; branchId?: string | null }, requested?: string | null) {
  if (context.role === "manager") {
    if (!context.branchId) throw new Error("Seu acesso como gestor não está vinculado a nenhuma unidade.");
    return context.branchId;
  }
  return requested || undefined;
}
