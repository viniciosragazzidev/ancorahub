"use client";

/**
 * Retorno de troca de rota em todas as telas (02/12/2026, pedido do diretor: "cliquei em Desempenho, nada mudou, depois
 * de 10 s mudou"). O loading.tsx só aparece na hora quando a rota já foi pré-carregada; sem isso o clique ficava mudo.
 *
 * Nível 0 do FEEDBACK.md (navegação é ação frequente): só visual, sem som nem vibração.
 * - No clique de um link interno o link ganha `data-nav-pending` (o item do menu marca na hora) e, passados 120 ms,
 *   aparece a barra do topo (a mesma do loading.tsx), para não piscar em navegação instantânea.
 * - Some quando o endereço muda (rota nova montada), no voltar do navegador ou depois de 20 s.
 */
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { RouteLoadingBar } from "@/components/route-loading";

const SAFETY_MS = 20_000;

function internalTarget(event: MouseEvent): HTMLAnchorElement | null {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  const anchor = (event.target as Element | null)?.closest?.("a[href]");
  if (!(anchor instanceof HTMLAnchorElement)) return null;
  if (anchor.target && anchor.target !== "_self") return null;
  if (anchor.hasAttribute("download") || anchor.dataset.noNavFeedback !== undefined) return null;
  const url = new URL(anchor.href, window.location.href);
  if (url.origin !== window.location.origin) return null;
  // Mesmo endereço (ou só a âncora #) não troca de rota.
  if (url.pathname === window.location.pathname && url.search === window.location.search) return null;
  return anchor;
}

export function NavigationFeedback() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, setPending] = useState(false);
  const anchorRef = useRef<HTMLAnchorElement | null>(null);
  const timerRef = useRef<number | null>(null);

  const stop = () => {
    anchorRef.current?.removeAttribute("data-nav-pending");
    anchorRef.current = null;
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = null;
    setPending(false);
  };

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const anchor = internalTarget(event);
      if (!anchor) return;
      anchorRef.current?.removeAttribute("data-nav-pending");
      anchor.setAttribute("data-nav-pending", "true");
      anchorRef.current = anchor;
      setPending(true);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(stop, SAFETY_MS);
    };
    // Captura: o Link do Next cancela o clique padrão, então lemos antes dele.
    document.addEventListener("click", onClick, true);
    window.addEventListener("popstate", stop);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("popstate", stop);
    };
  }, []);

  // Rota nova montada: o endereço mudou.
  const address = `${pathname}?${searchParams?.toString() ?? ""}`;
  useEffect(() => { stop(); }, [address]);

  if (!pending) return null;
  return (
    <>
      <RouteLoadingBar />
      <span className="sr-only" role="status">Carregando a página</span>
    </>
  );
}
