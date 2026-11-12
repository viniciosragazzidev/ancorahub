"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { LiteSelect, type LiteOption } from "@/components/lite/controls/select";

/**
 * Filtro "Corretor" da central de conversas. A escolha vai para a URL (`?corretor=`), preservando as
 * outras abas e filtros. O servidor é quem aplica o filtro: aqui só se escreve a URL.
 */
export function CorretorFiltroBar({
  opcoes,
  selecionado,
  mensagemVazia,
}: {
  opcoes: LiteOption[];
  selecionado: string;
  mensagemVazia: string | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  function escolher(valor: string) {
    const proximos = new URLSearchParams(params.toString());
    // Um só filtro de corretor por vez: o parâmetro antigo sai quando o novo entra.
    proximos.delete("brokerId");
    if (valor) proximos.set("corretor", valor);
    else proximos.delete("corretor");
    const query = proximos.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  return (
    <div className="flex shrink-0 flex-wrap items-end gap-3 border-b border-border bg-card px-4 py-3">
      <div className="w-full max-w-sm">
        <LiteSelect
          label="Corretor"
          value={selecionado}
          options={opcoes}
          onChange={escolher}
          placeholder="Todos os corretores"
          searchPlaceholder="Buscar corretor"
        />
      </div>
      {mensagemVazia ? (
        <p role="status" className="pb-2 text-sm text-muted-foreground">
          {mensagemVazia}
        </p>
      ) : null}
    </div>
  );
}
