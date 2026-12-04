type Result<T> = ({ ok: true } & T) | { ok: false; error: string };

async function post<T>(url: string, body: BodyInit, headers?: HeadersInit, offline = "Sem conexão agora. Os PDFs continuam escolhidos."): Promise<Result<T>> {
  try {
    const response = await fetch(url, { method: "POST", body, headers });
    const json = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
    if (!response.ok || !json) return { ok: false, error: json?.error ?? "Não consegui enviar agora. Confira a internet e tente de novo." };
    return { ok: true, ...json };
  } catch {
    return { ok: false, error: offline };
  }
}

export type StoredPdf = { key: string; name: string };

/** Sobe um PDF por pedido (o proxy guarda só 10 MB por pedido; as ações de servidor, só 1 MB). */
export function uploadRequestPdf(which: "proposal" | "proof" | "boleto", file: File) {
  const form = new FormData();
  form.set("which", which);
  form.set("file", file);
  return post<StoredPdf>("/api/solicitacoes/arquivo", form);
}

export function postRequestJson<T>(url: string, body: unknown) {
  return post<T>(url, JSON.stringify(body), { "content-type": "application/json" });
}

export const MAX_PDF_BYTES = 9 * 1024 * 1024;
