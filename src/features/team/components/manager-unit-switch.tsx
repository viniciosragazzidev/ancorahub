"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "@/components/ui/sonner";

import { LiteSelect } from "@/components/lite/controls";

import { setManagerActiveUnitAction } from "../manager-active-unit-actions";

/**
 * Unidade do gestor no menu (03/12/2026): o gestor com mais de uma unidade escolhe qual está vendo. Todas as telas da
 * gestão (painel, leads, distribuição, conversas, vendas...) passam a mostrar a unidade escolhida.
 * Feedback nível 1: a troca aparece na hora; se o servidor recusar, volta e mostra a causa.
 */
export function ManagerUnitSwitch({ options, current }: { options: { value: string; label: string }[]; current: string }) {
  const router = useRouter();
  const [value, setValue] = useState(current);
  const [, startTransition] = useTransition();
  const choose = (next: string) => {
    if (next === value) return;
    const previous = value;
    setValue(next);
    startTransition(async () => {
      const result = await setManagerActiveUnitAction(next);
      if (!result.ok) {
        setValue(previous);
        toast.error(result.error, { description: "Você continua vendo a unidade de antes." });
        return;
      }
      router.refresh();
    });
  };
  return <LiteSelect label="Unidade" value={value} options={options} onChange={choose} />;
}
