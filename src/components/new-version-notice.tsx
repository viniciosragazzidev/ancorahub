"use client";

/**
 * Aviso "versão nova" (02/12/2026): aparece quando um deploy entrou no ar enquanto a página estava aberta. A tela
 * não recarrega sozinha (quem está montando uma escala não perde nada); a pessoa atualiza quando terminar.
 */
import { useEffect, useState } from "react";

import page from "@/components/lite/page/lite-page.module.css";
import { NEW_VERSION_EVENT } from "@/shared/app-version/client";

import styles from "./new-version-notice.module.css";

export function NewVersionNotice() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(NEW_VERSION_EVENT, show);
    return () => window.removeEventListener(NEW_VERSION_EVENT, show);
  }, []);
  if (!open) return null;
  return (
    <div className={`arc-venancor ${styles.notice}`} role="status" aria-live="polite">
      <p className={styles.text}>Saiu uma versão nova do sistema. Atualize quando terminar o que está fazendo.</p>
      <div className={styles.actions}>
        <button type="button" className={page.button} onClick={() => setOpen(false)}>Depois</button>
        <button type="button" className={page.primaryButton} onClick={() => window.location.reload()}>Atualizar agora</button>
      </div>
    </div>
  );
}
