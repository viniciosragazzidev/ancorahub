"use client";

/**
 * Dicas guiadas e Dicas da Sasá (artifact aprovado em 08/12/2026). Não bloqueia nada: sem véu, sem modal, tudo
 * clicável com o balão aberto. Até 4 por vez no computador e 1 no celular, nível 0 do FEEDBACK.md (sem som).
 *
 * Substitui a janela de "Primeira visita", que saiu de todas as rotas no mesmo dia.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter } from "next/navigation";

import { useInterfaceMotionEnabled } from "@/components/motion/interface-motion-provider";

import { getGuidedTipsStateAction, markGuidedTipsSeenAction } from "./actions";
import { GUIDE_HINTS, SASA_TIPS, type GuidedRole, type GuideHint, type SasaTip } from "./catalog";
import { maxHints, nextSasaDelay, overlaps, pathOfHref, periodicHintDue, placeHint, placementRect, type Placement, type Rect } from "./engine";
import styles from "./guided-tips.module.css";

export type GuideNavTarget = { selectors: readonly string[]; href: string | null };

type Props = {
  role: GuidedRole;
  /** Menu lateral: onde está o item de um nome (a aba no painel ou o grupo no trilho) e para onde ele leva. */
  resolveNav?: (label: string) => GuideNavTarget | null;
  /** Aba atual do menu, para a dica tirada da descrição dela na primeira visita. */
  currentTab?: { id: string; label: string; description: string; selector: string } | null;
  /** O botão da Sasá só aparece se a pessoa pode abrir a tela dele. */
  canOpen: (href: string) => boolean;
  /** Corretor com o botão de falar no canto: a Sasá fica acima dele. */
  aboveVoice?: boolean;
};

type ShownHint = { hint: GuideHint; el: HTMLElement; href: string | null; placement: Placement; persist: boolean };
type Memory = { visited: string[]; navigations: number; lastHintAt: number; lastSasaAt: number };

const MEMORY_KEY = "ancora:guide:v1";
const NEXT_KEY = "ancora:guide:next";
const NAV_SCOPE = "[data-guide-nav]";

function readMemory(): Memory {
  try {
    const value = JSON.parse(window.localStorage.getItem(MEMORY_KEY) ?? "{}") as Partial<Memory>;
    return { visited: Array.isArray(value.visited) ? value.visited.slice(-200) : [], navigations: value.navigations ?? 0, lastHintAt: value.lastHintAt ?? 0, lastSasaAt: value.lastSasaAt ?? 0 };
  } catch {
    return { visited: [], navigations: 0, lastHintAt: 0, lastSasaAt: 0 };
  }
}

function writeMemory(memory: Memory) {
  try { window.localStorage.setItem(MEMORY_KEY, JSON.stringify(memory)); } catch { /* sem armazenamento: vale só nesta aba */ }
}

const norm = (value: string) => value.replace(/\s+/g, " ").trim().toLocaleLowerCase("pt-BR");

function isVisible(el: Element) {
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return false;
  if (rect.bottom <= 0 || rect.top >= window.innerHeight || rect.right <= 0 || rect.left >= window.innerWidth) return false;
  return window.getComputedStyle(el).visibility !== "hidden";
}

function findByText(text: string): HTMLElement | null {
  if (text.startsWith("css:")) {
    const found = Array.from(document.querySelectorAll<HTMLElement>(text.slice(4)));
    return found.find((el) => !el.closest("[data-guided-layer]") && isVisible(el)) ?? null;
  }
  const want = norm(text);
  const nodes = Array.from(document.querySelectorAll<HTMLElement>("a, button, [role='tab'], [role='button'], label, th, h2, h3"))
    .filter((el) => !el.closest("[data-guided-layer]"));
  const exact = nodes.find((el) => norm(el.textContent ?? "") === want && isVisible(el));
  if (exact) return exact;
  // Botão com contador ("Ativas 3"): o nome vem primeiro.
  return nodes.find((el) => el.matches("a, button, [role='tab']") && norm(el.textContent ?? "").startsWith(`${want} `) && isVisible(el)) ?? null;
}

function blocked() {
  const active = document.activeElement as HTMLElement | null;
  const typing = Boolean(active && !active.closest("[data-guided-layer]") && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.isContentEditable));
  const layer = document.querySelector("[role='dialog'], [aria-modal='true'], [role='menu'], [role='listbox']");
  return typing || Boolean(layer && !layer.closest("[data-guided-layer]") && isVisible(layer));
}

const viewport = () => ({ width: window.innerWidth, height: window.innerHeight });
const rectOf = (el: Element): Rect => { const r = el.getBoundingClientRect(); return { top: r.top, left: r.left, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
const SASA_ZONE = (): Rect => { const v = viewport(); return { top: v.height - 280, left: v.width - 400, right: v.width, bottom: v.height, width: 400, height: 280 }; };

export function GuidedTips({ role, resolveNav, currentTab, canOpen, aboveVoice = false }: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const motion = useInterfaceMotionEnabled();
  const [ready, setReady] = useState(false);
  const [off, setOff] = useState(true);
  const seenRef = useRef<Set<string>>(new Set());
  const skippedRef = useRef<Set<string>>(new Set());
  const [shown, setShown] = useState<ShownHint[]>([]);
  const [sasa, setSasa] = useState<{ tip: SasaTip; minimized: boolean } | null>(null);
  const [sasaClock, setSasaClock] = useState(0);
  const [mounted, setMounted] = useState(false);
  const totalRef = useRef(0);

  const hints = GUIDE_HINTS[role];
  // O menu redesenha a cada contador novo: a regra de acesso fica numa ref para não reiniciar o sorteio da Sasá.
  const canOpenRef = useRef(canOpen);
  useEffect(() => { canOpenRef.current = canOpen; });
  const sasaPool = useCallback(() => SASA_TIPS[role].filter((tip) => (!tip.go || canOpenRef.current(tip.go.href)) && !seenRef.current.has(tip.id) && !skippedRef.current.has(tip.id)), [role]);

  useEffect(() => {
    setMounted(true);
    let alive = true;
    void getGuidedTipsStateAction().then((state) => {
      if (!alive) return;
      seenRef.current = new Set(state.seen);
      setOff(state.off);
      setReady(true);
    });
    const onChange = (event: Event) => {
      const detail = (event as CustomEvent<{ off: boolean; reset: boolean }>).detail;
      if (detail.reset) { seenRef.current = new Set(); skippedRef.current = new Set(); }
      setOff(detail.off);
      if (detail.off) { setShown([]); setSasa(null); }
    };
    window.addEventListener("guided-tips-change", onChange);
    return () => { alive = false; window.removeEventListener("guided-tips-change", onChange); };
  }, []);

  const markSeen = useCallback((ids: string[]) => {
    const fresh = ids.filter((id) => !id.startsWith("next:") && !seenRef.current.has(id));
    if (fresh.length === 0) return;
    fresh.forEach((id) => seenRef.current.add(id));
    void markGuidedTipsSeenAction(fresh);
  }, []);

  const resolve = useCallback((hint: GuideHint): { el: HTMLElement; href: string | null } | null => {
    const nav = hint.anchor.startsWith("css:") ? null : resolveNav?.(hint.anchor);
    if (nav) {
      for (const selector of nav.selectors) {
        const el = Array.from(document.querySelectorAll<HTMLElement>(selector)).find(isVisible);
        if (el) return { el, href: nav.href && pathOfHref(nav.href) !== pathname ? nav.href : null };
      }
    }
    const el = findByText(hint.anchor);
    return el ? { el, href: null } : null;
  }, [resolveNav, pathname]);

  // Cada tela nova: some o que estava aberto e, 2 s depois e sem nada no meio, entram as dicas da vez.
  useEffect(() => {
    setShown([]);
    if (!ready || off) return;
    const memory = readMemory();
    const firstVisit = !memory.visited.includes(pathname);
    memory.navigations += 1;
    if (firstVisit) memory.visited = [...memory.visited, pathname].slice(-200);
    writeMemory(memory);

    let tries = 0;
    let timer = window.setTimeout(function run() {
      if (blocked() && tries++ < 10) { timer = window.setTimeout(run, 3000); return; }
      const isMobile = window.innerWidth < 768;
      const limit = maxHints(isMobile, Boolean(sasa && !sasa.minimized));
      if (limit === 0) return;

      const pool: { hint: GuideHint; persist: boolean; priority: number }[] = [];
      try {
        const raw = window.sessionStorage.getItem(NEXT_KEY);
        if (raw) {
          window.sessionStorage.removeItem(NEXT_KEY);
          const next = JSON.parse(raw) as { anchor: string; title: string; text: string; path: string; until: number };
          if (next.path === pathname && next.until > Date.now()) pool.push({ hint: { id: `next:${next.anchor}`, anchor: next.anchor, title: next.title, text: next.text }, persist: false, priority: 0 });
        }
      } catch { /* sem sessão: só não pisca o próximo passo */ }
      const covered = new Set(hints.map((hint) => norm(hint.title)));
      if (currentTab && !covered.has(norm(currentTab.label))) {
        pool.push({ hint: { id: `tab:${currentTab.id}`, anchor: `css:${currentTab.selector}`, title: currentTab.label, text: currentTab.description }, persist: true, priority: 2 });
      }
      hints.forEach((hint) => pool.push({ hint, persist: true, priority: 1 }));

      const resolved = pool
        .filter((entry) => !seenRef.current.has(entry.hint.id))
        .map((entry) => ({ ...entry, target: resolve(entry.hint) }))
        .filter((entry): entry is typeof entry & { target: { el: HTMLElement; href: string | null } } => entry.target !== null);
      const forced = resolved.filter((entry) => entry.priority === 0);
      let picked: typeof resolved;
      if (firstVisit) {
        // Primeira vez na tela: as dicas da própria tela e a do item do menu que leva a ela.
        const here = resolved.filter((entry) => entry.priority === 0 || entry.priority === 2 || !entry.target.el.closest(NAV_SCOPE) || entry.target.el.getAttribute("aria-current") === "page");
        picked = here;
      } else if (forced.length > 0) {
        picked = forced;
      } else if (periodicHintDue(memory.navigations, memory.lastHintAt, Date.now())) {
        // De vez em quando: o que a pessoa ainda não abriu vem primeiro.
        const notUsed = resolved.filter((entry) => !entry.target.href || !memory.visited.includes(pathOfHref(entry.target.href)));
        picked = (notUsed.length > 0 ? notUsed : resolved).slice(0, 1);
      } else {
        picked = [];
      }
      picked = [...forced, ...picked.filter((entry) => entry.priority !== 0)];

      const view = viewport();
      const taken: Rect[] = sasa && !sasa.minimized ? [SASA_ZONE()] : [];
      const next: ShownHint[] = [];
      for (const entry of picked) {
        if (next.length >= limit) break;
        const placement = placeHint(rectOf(entry.target.el), view, Boolean(entry.target.el.closest(NAV_SCOPE)));
        const box = placementRect(placement, view);
        // Balões nunca se cobrem: se não cabe, a dica espera a próxima vez.
        if (taken.some((rect) => overlaps(rect, box))) continue;
        taken.push(box);
        next.push({ hint: entry.hint, el: entry.target.el, href: entry.target.href, placement, persist: entry.persist });
      }
      if (next.length === 0) return;
      if (next.some((entry) => entry.persist)) writeMemory({ ...readMemory(), lastHintAt: Date.now() });
      setShown(next);
      totalRef.current = Math.max(next.length, resolved.filter((entry) => entry.priority !== 0).length);
    }, 2000);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- uma rodada por tela; o estado da Sasá é lido na hora
  }, [pathname, ready, off]);

  // O balão acompanha o item quando a tela rola ou muda de tamanho; clicar no item conta como vista.
  useEffect(() => {
    if (shown.length === 0) return;
    const value = motion ? "on" : "still";
    shown.forEach((entry) => entry.el.setAttribute("data-guide-pulse", value));
    let frame = 0;
    const reflow = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setShown((current) => current.flatMap((entry) => {
        if (!entry.el.isConnected) return [];
        return [{ ...entry, placement: placeHint(rectOf(entry.el), viewport(), Boolean(entry.el.closest(NAV_SCOPE))) }];
      })));
    };
    const clicks = shown.map((entry) => {
      const onClick = () => { if (entry.persist) markSeen([entry.hint.id]); setShown((current) => current.filter((item) => item.hint.id !== entry.hint.id)); };
      entry.el.addEventListener("click", onClick);
      return () => entry.el.removeEventListener("click", onClick);
    });
    window.addEventListener("resize", reflow);
    window.addEventListener("scroll", reflow, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", reflow);
      window.removeEventListener("scroll", reflow, true);
      clicks.forEach((off) => off());
      shown.forEach((entry) => entry.el.removeAttribute("data-guide-pulse"));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- liga uma vez por conjunto de balões
  }, [shown.map((entry) => entry.hint.id).join("|"), motion]);

  // Dicas da Sasá: qualquer dica do papel, em qualquer tela, num momento sorteado, com 5 minutos de respiro.
  useEffect(() => {
    if (!ready || off || sasa) return;
    let timer = window.setTimeout(function fire() {
      if (document.hidden || blocked()) { timer = window.setTimeout(fire, 30_000); return; }
      const pool = sasaPool();
      if (pool.length === 0) return;
      const tip = pool[Math.floor(Math.random() * pool.length)]!;
      writeMemory({ ...readMemory(), lastSasaAt: Date.now() });
      if (window.innerWidth < 768) setShown([]);
      setSasa({ tip, minimized: false });
    }, nextSasaDelay(readMemory().lastSasaAt, Date.now(), Math.random()));
    return () => window.clearTimeout(timer);
  }, [ready, off, sasa, sasaClock, sasaPool]);

  const closeSasa = (seen: boolean) => {
    if (sasa && seen) markSeen([sasa.tip.id]);
    setSasa(null);
    setSasaClock((value) => value + 1);
  };

  const nextSasa = () => {
    if (!sasa) return;
    skippedRef.current.add(sasa.tip.id);
    const pool = sasaPool();
    if (pool.length === 0) { skippedRef.current = new Set(); closeSasa(false); return; }
    setSasa({ tip: pool[Math.floor(Math.random() * pool.length)]!, minimized: false });
  };

  const goSasa = () => {
    if (!sasa?.tip.go) return;
    const { go } = sasa.tip;
    markSeen([sasa.tip.id]);
    if (go.next) {
      try {
        window.sessionStorage.setItem(NEXT_KEY, JSON.stringify({ anchor: go.next.anchor, title: sasa.tip.title, text: go.next.text, path: pathOfHref(go.href), until: Date.now() + 60_000 }));
      } catch { /* sem sessão: abre a tela sem piscar o passo */ }
    }
    setSasa(null);
    setSasaClock((value) => value + 1);
    if (pathOfHref(go.href) === pathname) {
      // Já está na tela: só mostra o próximo passo.
      setShown([]);
      router.push(go.href);
      window.setTimeout(() => showNextHere(), 800);
      return;
    }
    router.push(go.href);
  };

  const showNextHere = () => {
    try {
      const raw = window.sessionStorage.getItem(NEXT_KEY);
      if (!raw) return;
      window.sessionStorage.removeItem(NEXT_KEY);
      const next = JSON.parse(raw) as { anchor: string; title: string; text: string };
      const el = findByText(next.anchor);
      if (!el) return;
      setShown([{ hint: { id: `next:${next.anchor}`, anchor: next.anchor, title: next.title, text: next.text }, el, href: null, placement: placeHint(rectOf(el), viewport(), Boolean(el.closest(NAV_SCOPE))), persist: false }]);
    } catch { /* nada a mostrar */ }
  };

  if (!mounted || off || (shown.length === 0 && !sasa)) return null;

  const tipIndex = sasa ? SASA_TIPS[role].findIndex((tip) => tip.id === sasa.tip.id) : -1;
  const count = shown.length > 1 || totalRef.current > 1 ? totalRef.current : 0;

  return createPortal(
    <div className={`arc-venancor ${styles.layer} ${motion ? "" : styles.still}`} data-guided-layer="">
      {shown.map((entry, index) => {
        const { placement } = entry;
        return (
          <div
            key={entry.hint.id}
            className={`${styles.tip} ${styles[placement.side]}`}
            style={{ left: placement.left, top: placement.top, bottom: placement.bottom, width: placement.width }}
            role="note"
            aria-label={`Dica: ${entry.hint.title}`}
          >
            <h3>{entry.hint.title}</h3>
            <p>{entry.hint.text}</p>
            <div className={styles.acts}>
              <button
                className={styles.btn}
                type="button"
                onClick={() => { if (entry.persist) markSeen([entry.hint.id]); setShown((current) => current.filter((item) => item.hint.id !== entry.hint.id)); }}
              >
                Entendi
              </button>
              {entry.href ? (
                <button
                  className={styles.link}
                  type="button"
                  onClick={() => { if (entry.persist) markSeen([entry.hint.id]); setShown([]); router.push(entry.href!); }}
                >
                  Abrir {entry.hint.title}
                </button>
              ) : null}
              {count > 1 ? <span className={styles.count}>{index + 1} de {count}</span> : null}
            </div>
          </div>
        );
      })}

      {sasa && sasa.minimized ? (
        <button type="button" className={`${styles.smin} ${aboveVoice ? styles.voice : ""}`} aria-label={`Reabrir dica da Sasá: ${sasa.tip.title}`} onClick={() => setSasa({ ...sasa, minimized: false })}>
          {/* eslint-disable-next-line @next/next/no-img-element -- avatar pequeno e fixo, igual ao artifact */}
          <img src="/mascote/2026-11-18/sasa-logo-azul.webp" alt="" />
          <span className={styles.dot} aria-hidden="true" />
        </button>
      ) : null}

      {sasa && !sasa.minimized ? (
        <div className={`${styles.sasa} ${aboveVoice ? styles.voice : ""}`} role="note" aria-label={`Dicas da Sasá: ${sasa.tip.title}`}>
          {/* eslint-disable-next-line @next/next/no-img-element -- avatar pequeno e fixo, igual ao artifact */}
          <img src="/mascote/2026-11-18/sasa-logo-azul.webp" alt="Sasá" />
          <div className={styles.sbox}>
            <div className={styles.shead}>
              <b>Dicas da Sasá</b>
              {tipIndex >= 0 ? <span className={styles.count}>{tipIndex + 1} de {SASA_TIPS[role].length}</span> : null}
              <button className={styles.x} type="button" aria-label="Fechar dica" onClick={() => closeSasa(true)}>
                <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg>
              </button>
            </div>
            <h3>{sasa.tip.title}</h3>
            <ol className={styles.steps}>
              {sasa.tip.steps.map((step) => <li key={step}>{step}</li>)}
            </ol>
            <div className={styles.sacts}>
              {sasa.tip.go ? <button className={styles.primary} type="button" onClick={goSasa}>{sasa.tip.go.label}</button> : null}
              <button className={styles.ghost} type="button" onClick={nextSasa}>Próxima dica</button>
              <button className={styles.ghost} type="button" onClick={() => setSasa({ ...sasa, minimized: true })}>Depois</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>,
    document.body,
  );
}
