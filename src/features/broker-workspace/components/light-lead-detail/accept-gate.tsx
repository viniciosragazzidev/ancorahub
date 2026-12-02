"use client";

import { Button } from "@/components/arc/button/button";
import { AcceptLeadIcon, acceptLeadButtonClass } from "@/features/broker-workspace/components/accept-lead-style";

import styles from "./accept-gate.module.css";

/**
 * Aceite em um toque (01/12/2026): o link do lead novo abre só o nome do cliente e "Aceitar".
 * Aceitou: a tela vira os dados do lead e o WhatsApp do cliente abre (handleAccept).
 */
export function AcceptGate({ name, accepting, onAccept }: { name: string; accepting: boolean; onAccept: () => void }) {
  return (
    <main className={`arc-venancor ${styles.root}`}>
      <div className={styles.center}>
        <h1 className={styles.name}>{name}</h1>
        <Button className={`${acceptLeadButtonClass} ${styles.accept}`} loading={accepting} disabled={accepting} onClick={onAccept}>
          <AcceptLeadIcon />
          {accepting ? "Aceitando…" : "Aceitar"}
        </Button>
      </div>
    </main>
  );
}
