"use client";

import { useTransition } from "react";

import { toast } from "@/components/ui/sonner";
import { setExperienceModeAction } from "@/features/broker-workspace/experience-mode";

/**
 * Supervisor (1/12/2026): alterna entre a versão de hoje (app, modo Lite) e a versão completa (visual de gestão,
 * só a equipe dele). A escolha fica gravada no usuário; nada da versão antiga foi apagado.
 */
export function SupervisorVersionSwitch({ target, className, onDone }: { target: "full" | "simple"; className?: string; onDone?: () => void }) {
  const [pending, startTransition] = useTransition();
  const label = target === "full" ? "Abrir a versão completa" : "Voltar para a versão simples";
  const hint = target === "full" ? "o mesmo sistema da gestão, só com a sua equipe" : "o app de hoje, com o Início em conversa";
  function go() {
    if (pending) return;
    startTransition(async () => {
      const result = await setExperienceModeAction(target === "full" ? "NORMAL" : "LIGHT").catch(() => null);
      if (!result?.success) {
        toast.error(result?.error ?? "Não deu para trocar de versão. Tente de novo.");
        return;
      }
      onDone?.();
      window.location.assign("/dashboard");
    });
  }
  return (
    <button type="button" onClick={go} disabled={pending} aria-busy={pending} className={className}>
      <span>
        {pending ? "Trocando de versão…" : label}
        <span className="block text-xs font-normal text-(--text-muted)">{hint}</span>
      </span>
    </button>
  );
}
