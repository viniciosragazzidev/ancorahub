"use client";

import { TreinarEmpty, TreinarHeader } from "@/features/conversation-intelligence/components/treinar-workspace";
import t from "@/features/conversation-intelligence/components/treinar.module.css";

/** Não carregou (artifact "IA · Treinar a IA", quadro Estados). */
export default function TreinarIaError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className={t.page}>
      <TreinarHeader />
      <div className={t.card}>
        <TreinarEmpty
          title="Não consegui carregar os casos"
          text="As revisões que você já salvou continuam valendo."
          action={<button type="button" className={t.ghost} onClick={reset}>Tentar de novo</button>}
        />
      </div>
    </div>
  );
}
