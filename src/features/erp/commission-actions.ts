"use server";
import { revalidatePath } from "next/cache";
import { erpAction } from "./action-result";
import { bringScheduleToConference } from "./commissions";
import { purgeScheduleInstallment } from "./purge";
import type { ErpActionResult } from "./contracts";

export async function bringScheduleAction(_previous: ErpActionResult, form: FormData): Promise<ErpActionResult> {
  return erpAction(async () => {
    const result = await bringScheduleToConference({ saleId: form.get("saleId") });
    revalidatePath("/financeiro", "layout");
    return { message: result.created ? `${result.created} parcela(s) enviada(s) para conferência. Anexe a evidência e peça a aprovação independente.` : "Nenhuma parcela pendente nova para conferir nesta venda." };
  });
}

/** Diretor apaga a parcela do cronograma e o lançamento dela (04/12/2026). */
export async function purgeInstallmentAction(id: string): Promise<ErpActionResult> {
  return erpAction(async () => { await purgeScheduleInstallment({ id }); revalidatePath("/financeiro", "layout"); return { message: "Parcela apagada." }; });
}
