"use client";

import Link from "next/link";
import { Popover } from "@base-ui/react/popover";

import styles from "./requests.module.css";

export type Pending = {
  /** O que falta ou travou, numa frase curta. */
  what: string;
  /** Quem resolve. */
  who: string;
  action?: { label: string; href: string } | { label: string; onClick: () => void; busy?: boolean };
};

/** Frase "O que falta. Quem resolve." vira os dois campos da pendência. */
export function splitPending(text: string): Pick<Pending, "what" | "who"> {
  const cut = text.indexOf(". ");
  if (cut < 0) return { what: text, who: "" };
  return { what: text.slice(0, cut + 1), who: text.slice(cut + 2) };
}

/**
 * Pendências da solicitação (03/12/2026, pedido do diretor): um "!" laranja ao lado do selo abre um flutuante, em
 * portal e por cima da tabela, com o que falta, quem resolve e a ação. A linha fica numa altura só.
 */
export function PendingsButton({ items, subject }: { items: Pending[]; subject: string }) {
  if (!items.length) return null;
  return (
    <Popover.Root>
      <Popover.Trigger className={styles.warnDot} aria-label={`Ver pendências de ${subject}`}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7.5v5.5M12 16.5v.01" /></svg>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner className="arc-venancor" data-skin="diretor" side="bottom" align="start" sideOffset={6} collisionPadding={12} style={{ zIndex: 60 }}>
          <Popover.Popup className={styles.menu} style={{ position: "static", width: 300, textAlign: "left" }}>
            <Popover.Title className={styles.pendTitle}>{items.length === 1 ? "1 pendência" : `${items.length} pendências`}</Popover.Title>
            <ul className={styles.pendList}>
              {items.map((item, index) => (
                <li key={index} className={styles.pend}>
                  <b>{item.what}</b>
                  {item.who ? <span>{item.who}</span> : null}
                  {item.action ? (
                    "href" in item.action
                      ? <Link className={styles.pendAct} href={item.action.href}>{item.action.label}</Link>
                      : <Popover.Close className={styles.pendAct} disabled={item.action.busy} onClick={item.action.onClick}>{item.action.busy ? "Salvando…" : item.action.label}</Popover.Close>
                  ) : null}
                </li>
              ))}
            </ul>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
