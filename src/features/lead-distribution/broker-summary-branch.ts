import { contextUnitValue } from "@/shared/auth/unit-scope";
/**
 * Unidade do resumo: o gestor (de unidade ou com cargo) só lê a própria unidade; sem unidade, nada (28/11: o gestor de
 * unidade lê o Resumo da distribuição, só leitura). O diretor escolhe a unidade ou vê todas.
 */
export function resolveBrokerSummaryBranch(context: { role: string; branchId?: string | null; branchIds?: readonly string[] }, requested?: string | null) {
  if (context.role === "manager") {
    if (!context.branchId) throw new Error("Seu acesso como gestor não está vinculado a nenhuma unidade.");
    // Gestor em "Todas as unidades" (03/12/2026): a escolhida no filtro, se for dele; senão todas as dele.
    if (context.branchIds && context.branchIds.length > 1) return requested && context.branchIds.includes(requested) ? requested : contextUnitValue(context)!;
    return context.branchId;
  }
  return requested || undefined;
}
