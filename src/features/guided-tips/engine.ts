/**
 * Regras das dicas guiadas (artifact aprovado em 08/12/2026), sem DOM, para testar.
 */
export const HINT_WIDTH = 300;
/** Altura que o balão costuma ter; serve só para não empilhar um balão sobre outro. */
export const HINT_HEIGHT = 150;
export const HINT_GAP_MS = 5 * 60_000;
export const SASA_GAP_MS = 5 * 60_000;
export const HINT_EVERY_NAVIGATIONS = 3;

export type Rect = { top: number; left: number; right: number; bottom: number; width: number; height: number };
export type Placement = { side: "l" | "t" | "b"; top?: number; bottom?: number; left: number; width?: number };

export function maxHints(isMobile: boolean, sasaOpen: boolean) {
  if (isMobile) return sasaOpen ? 0 : 1;
  return sasaOpen ? 3 : 4;
}

/** Item do menu lateral: balão à direita. Resto da tela: abaixo, ou acima quando não cabe. Celular: largura toda com 12px. */
export function placeHint(anchor: Rect, viewport: { width: number; height: number }, inRail: boolean): Placement {
  const isMobile = viewport.width < 768;
  if (!isMobile && inRail) {
    return { side: "l", left: Math.round(anchor.right + 14), top: Math.round(Math.max(12, anchor.top + anchor.height / 2 - 25)) };
  }
  const left = isMobile ? 12 : Math.round(Math.min(Math.max(anchor.left, 12), viewport.width - HINT_WIDTH - 12));
  const width = isMobile ? viewport.width - 24 : undefined;
  if (anchor.bottom + 12 + HINT_HEIGHT > viewport.height) {
    return { side: "b", left, width, bottom: Math.round(viewport.height - anchor.top + 12) };
  }
  return { side: "t", left, width, top: Math.round(anchor.bottom + 12) };
}

export function placementRect(placement: Placement, viewport: { width: number; height: number }): Rect {
  const width = placement.width ?? HINT_WIDTH;
  const top = placement.top ?? viewport.height - (placement.bottom ?? 0) - HINT_HEIGHT;
  return { top, left: placement.left, right: placement.left + width, bottom: top + HINT_HEIGHT, width, height: HINT_HEIGHT };
}

export function overlaps(a: Rect, b: Rect) {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

/** Depois da primeira visita: uma dica nova a cada 3 telas abertas, nunca menos de 5 minutos depois da anterior. */
export function periodicHintDue(navigations: number, lastHintAt: number, now: number) {
  return navigations > 0 && navigations % HINT_EVERY_NAVIGATIONS === 0 && now - lastHintAt >= HINT_GAP_MS;
}

/** Próxima Dica da Sasá: o respiro de 5 minutos e mais um sorteio de até 10, para não ter hora marcada. */
export function nextSasaDelay(lastSasaAt: number, now: number, random: number) {
  const wait = Math.max(0, lastSasaAt + SASA_GAP_MS - now);
  return wait + Math.round(60_000 + random * 9 * 60_000);
}

export function pathOfHref(href: string) {
  const end = href.search(/[?#]/);
  return end === -1 ? href : href.slice(0, end);
}
