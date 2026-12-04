"use client";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field";
import type { ErpActionResult } from "../contracts";

/**
 * Apagar de vez (só o diretor, 04/12/2026): o primeiro clique pede a confirmação, o segundo apaga. Sem desfazer, por
 * isso a confirmação diz o que some junto.
 */
export function PurgeButton({ label, warning, run, onDone }: { label: string; warning: string; run: () => Promise<ErpActionResult>; onDone: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!confirming) return <div><Button type="button" variant="outline" onClick={() => { setError(null); setConfirming(true); }}>{label}</Button></div>;
  return <div className="flex flex-col gap-2 rounded-[var(--radius-panel,1.5rem)] bg-[var(--surface-muted)] p-4">
    <p className="text-sm">{warning} Não dá para desfazer.</p>
    {error ? <FieldError>{error}</FieldError> : null}
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="destructive" loading={pending} onClick={() => start(async () => {
        const result = await run();
        if (!result.ok) return setError(result.message);
        onDone();
      })}>Apagar de vez</Button>
      <Button type="button" variant="ghost" disabled={pending} onClick={() => setConfirming(false)}>Cancelar</Button>
    </div>
  </div>;
}
