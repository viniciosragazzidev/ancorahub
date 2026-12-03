/** Envia PDFs para as rotas de solicitação (as ações de servidor aceitam só 1 MB). */
export async function postRequestForm<T>(url: string, form: FormData): Promise<({ ok: true } & T) | { ok: false; error: string }> {
  try {
    const response = await fetch(url, { method: "POST", body: form });
    const body = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
    if (!response.ok || !body) return { ok: false, error: body?.error ?? "Não consegui enviar agora. Confira a internet e tente de novo." };
    return { ok: true, ...body };
  } catch {
    return { ok: false, error: "Sem conexão agora. Os PDFs continuam escolhidos." };
  }
}

export const MAX_PDF_BYTES = 4 * 1024 * 1024;
