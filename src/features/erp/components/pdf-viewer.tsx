"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import styles from "./pdf-viewer.module.css";

export type PdfDocument = { url: string; title: string; subtitle?: string; fileName: string };

/**
 * Painel flutuante em tela cheia com o PDF (04/12/2026): comprovante de pagamento e recibo de repasse.
 * Baixa o arquivo uma vez e mostra, baixa ou imprime o mesmo arquivo. Esc fecha.
 */
export function PdfViewer({ doc, onClose }: { doc: PdfDocument | null; onClose: () => void }) {
  const [state, setState] = useState<{ src: string | null; error: string | null }>({ src: null, error: null });
  const [attempt, setAttempt] = useState(0);
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    if (!doc) return;
    let objectUrl: string | null = null;
    let alive = true;
    setState({ src: null, error: null });
    fetch(doc.url, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) {
          const body = await response.json().catch(() => null) as { error?: string } | null;
          throw new Error(body?.error ?? "Não consegui abrir o documento.");
        }
        objectUrl = URL.createObjectURL(await response.blob());
        if (alive) setState({ src: objectUrl, error: null });
      })
      .catch((error: unknown) => { if (alive) setState({ src: null, error: error instanceof Error ? error.message : "Não consegui abrir o documento." }); });
    return () => { alive = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [doc, attempt]);

  useEffect(() => {
    if (!doc) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = overflow; };
  }, [doc, onClose]);

  if (!doc || typeof document === "undefined") return null;
  const print = () => {
    const target = frame.current?.contentWindow;
    try { target?.focus(); target?.print(); } catch { if (state.src) window.open(state.src, "_blank", "noopener"); }
  };
  return createPortal(
    <div className={`arc-venancor ${styles.scrim}`} onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className={styles.panel} role="dialog" aria-modal="true" aria-label={doc.title}>
        <div className={styles.bar}>
          <p className={styles.title}>{doc.title}{doc.subtitle ? <span className={styles.sub}> · {doc.subtitle}</span> : null}</p>
          {state.src ? <a className={styles.btn} href={state.src} download={doc.fileName}><IconDownload /> Baixar</a> : <button type="button" className={styles.btn} disabled><IconDownload /> Baixar</button>}
          <button type="button" className={`${styles.btn} ${styles.primary}`} disabled={!state.src} onClick={print}><IconPrint /> Imprimir</button>
          <button type="button" className={`${styles.btn} ${styles.close}`} aria-label="Fechar" onClick={onClose}><IconClose /></button>
        </div>
        {state.src ? <iframe ref={frame} className={styles.frame} src={state.src} title={doc.title} />
          : state.error ? <div className={styles.state} role="alert"><p>{state.error}</p><button type="button" className={styles.btn} onClick={() => setAttempt((value) => value + 1)}>Tentar de novo</button></div>
          : <div className={styles.state} role="status">Gerando o documento…</div>}
      </div>
    </div>,
    document.body,
  );
}

function IconDownload() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 4v11" /><path d="m7 10 5 5 5-5" /><path d="M5 20h14" /></svg>;
}
function IconPrint() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 9V4h10v5" /><rect x="4" y="9" width="16" height="8" rx="2" /><path d="M7 14h10v6H7z" /></svg>;
}
function IconClose() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>;
}

/** Endereços dos PDFs. */
export const proofDocument = (row: { id: string; number: string }, subtitle?: string): PdfDocument => ({ url: `/api/erp/comprovantes/${row.id}`, title: `Comprovante ${row.number}`, subtitle, fileName: `comprovante-${row.number}.pdf` });
export const receiptDocument = (row: { id: string; number: string }, subtitle?: string): PdfDocument => ({ url: `/api/erp/recibos/${row.id}`, title: `Recibo ${row.number}`, subtitle, fileName: `recibo-${row.number}.pdf` });

/** Mesmo número do servidor (proofs.ts): CP-ano-8 primeiros do id. */
export const proofNumberOf = (row: { id: string; occurredOn: string }) => `CP-${row.occurredOn.slice(0, 4)}-${row.id.slice(0, 8).toUpperCase()}`;
/** Pagamento confirmado tem comprovante. */
export const hasProof = (row: { kind: string; status: string }) => row.kind === "payment" && row.status === "confirmed";
