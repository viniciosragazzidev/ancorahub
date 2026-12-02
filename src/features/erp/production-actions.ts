"use server";

import { revalidatePath } from "next/cache";

import { erpAction } from "./action-result";
import { applyProductionImport, linkProductionByCode, linkProductionEntry, previewProductionImport } from "./production";
import { ErpError } from "./contracts";
import { z } from "zod";

type Result<T> = { ok: true; data: T } | { ok: false; message: string };

async function run<T>(work: () => Promise<T>): Promise<Result<T>> {
  let data: T | undefined;
  const result = await erpAction(async () => { data = await work(); return { message: "ok" }; });
  return result.ok ? { ok: true, data: data as T } : { ok: false, message: result.message };
}

/** Prévia da planilha: lê, casa cada linha com um corretor e não grava nada. */
export async function previewProductionImportAction(form: FormData) {
  return run(() => previewProductionImport(form.get("file"), form.get("competence")));
}

/** Grava a produção do mês com os vínculos escolhidos na prévia (`links` em JSON: código → corretor ou null). */
export async function applyProductionImportAction(form: FormData) {
  return run(async () => {
    let links: unknown = {};
    try { links = JSON.parse(String(form.get("links") ?? "{}")); } catch { throw new ErpError("Os vínculos da prévia vieram incompletos. Gere a prévia de novo."); }
    const result = await applyProductionImport(form.get("file"), form.get("competence"), links);
    revalidatePath("/financeiro/producao");
    return result;
  });
}

/** Liga pelo código as linhas sem vínculo do mês (código salvo ou escrito no nome do corretor). */
export async function linkProductionByCodeAction(competence: string) {
  return run(async () => {
    const result = await linkProductionByCode(competence);
    revalidatePath("/financeiro/producao");
    return result;
  });
}

export async function linkProductionEntryAction(entryId: string, brokerId: string | null) {
  return run(async () => {
    const result = await linkProductionEntry(z.string().parse(entryId), brokerId);
    revalidatePath("/financeiro/producao");
    return result;
  });
}
