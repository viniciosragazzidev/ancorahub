"use client";

import { ListHeaderStatic, LoadError } from "@/features/prospecting/components/states";
import s from "@/features/prospecting/components/prospeccao.module.css";

/** Não carregou (quadro Estados). */
export default function ProspeccaoError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className={s.page}>
      <ListHeaderStatic />
      <LoadError onRetry={reset} />
    </div>
  );
}
