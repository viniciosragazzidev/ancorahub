"use client";

/**
 * "Dicas" em Minha conta (Lite, 08/12/2026): liga ou desliga as dicas guiadas e as Dicas da Sasá, e "Rever dicas"
 * mostra todas de novo. Nível 1 do FEEDBACK.md: o estado novo só fica depois que o servidor confirma.
 */
import { useState } from "react";

import { Switch } from "@/components/arc/switch/switch";
import styles from "@/components/lite/page/lite-sections.module.css";
import { resetGuidedTipsAction, setGuidedTipsOffAction } from "@/features/guided-tips/actions";
import type { GuidedTipsState } from "@/features/guided-tips/state";

import { ActionNote, useActionStatus } from "./action-status-lite";

function announce(state: GuidedTipsState, reset: boolean) {
  window.dispatchEvent(new CustomEvent("guided-tips-change", { detail: { off: state.off, reset } }));
}

export function GuidedTipsSettingsLite({ initial }: { initial: GuidedTipsState }) {
  const [state, setState] = useState(initial);
  const { status, run } = useActionStatus();
  const busy = status.tips?.state === "busy";

  return (
    <section className={styles.group} aria-labelledby="guided-tips-title">
      <div className={styles.row}>
        <div className={styles.rowText}>
          <h3 id="guided-tips-title" className={styles.rowTitle}>Dicas</h3>
          <p className={styles.rowDescription}>O item do menu pisca e um balão explica a área. De vez em quando a Sasá traz um mini tutorial.</p>
        </div>
      </div>
      <div className={styles.row}>
        <div className={styles.rowText}>
          <span id="guided-tips-show" className={styles.rowTitle}>Mostrar dicas</span>
          <span className={styles.rowDescription}>Desligado, nenhuma dica aparece.</span>
        </div>
        <Switch
          aria-labelledby="guided-tips-show"
          checked={!state.off}
          disabled={busy}
          aria-busy={busy || undefined}
          onCheckedChange={(checked) => void run("tips", async () => {
            const result = await setGuidedTipsOffAction(!checked);
            if (result.success && result.state) { setState(result.state); announce(result.state, false); }
            return result;
          }, { done: checked ? "Dicas ligadas." : "Dicas desligadas.", fallback: "Não foi possível salvar as dicas.", keeps: "A escolha anterior continua valendo." })}
        />
      </div>
      <div className={styles.row}>
        <div className={styles.rowText}>
          <span className={styles.rowTitle}>Rever dicas</span>
          <span className={styles.rowDescription}>Todas as dicas voltam a aparecer, como no primeiro dia.</span>
        </div>
        <button
          type="button"
          className="inline-flex min-h-11 items-center rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 text-sm text-[var(--foreground)] hover:bg-[var(--surface-muted)] disabled:opacity-60"
          disabled={busy}
          onClick={() => void run("tips", async () => {
            const result = await resetGuidedTipsAction();
            if (result.success && result.state) { setState(result.state); announce(result.state, true); }
            return result;
          }, { done: "As dicas voltam a aparecer.", fallback: "Não foi possível voltar as dicas.", keeps: "As dicas vistas continuam guardadas." })}
        >
          Rever dicas
        </button>
      </div>
      {status.tips ? <div className={styles.row}><ActionNote status={status.tips} /></div> : null}
    </section>
  );
}
