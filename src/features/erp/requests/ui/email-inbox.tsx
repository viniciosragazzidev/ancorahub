"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { LiteActionButton } from "@/components/lite/controls";

import { importEmailWithBrokerAction } from "../actions";
import { formatWhen } from "../format";
import { IconAlert } from "./icons";
import styles from "./requests.module.css";

export type EmailInboxItem = { id: string; from: string | null; subject: string; link: string; reason: string | null; code: string | null; receivedAt: string | null };
export type EmailInboxBroker = { id: string; name: string; code: string | null };

/**
 * Adiantamento por e-mail (04/12/2026): e-mails que não viraram solicitação porque o corretor não foi achado.
 * Nunca são descartados: o financeiro escolhe o corretor e a solicitação nasce pelo mesmo caminho.
 */
export function EmailInbox({ items, brokers }: { items: EmailInboxItem[]; brokers: EmailInboxBroker[] }) {
  if (!items.length) return null;
  return (
    <section aria-label="E-mails para analisar sem corretor" style={{ borderBottom: "1px solid var(--border)" }}>
      <div className={styles.cardHead}><p className={styles.gt} style={{ margin: 0 }}>Para analisar: e-mails sem corretor <span className={styles.n}>{items.length}</span></p></div>
      <ul style={{ listStyle: "none", margin: 0, padding: "0 16px 16px", display: "flex", flexDirection: "column", gap: 12 }}>
        {items.map((item) => <EmailInboxRow key={item.id} item={item} brokers={brokers} />)}
      </ul>
    </section>
  );
}

function EmailInboxRow({ item, brokers }: { item: EmailInboxItem; brokers: EmailInboxBroker[] }) {
  const router = useRouter();
  const suggested = item.code ? brokers.find((broker) => broker.code === item.code)?.id ?? "" : "";
  const [brokerId, setBrokerId] = useState(suggested);
  const reasons = item.reason?.split("\n").filter(Boolean) ?? [];
  return (
    <li className={styles.grp}>
      <div className={`${styles.inline} ${styles.warn}`}>
        <IconAlert />
        <div style={{ minWidth: 0 }}>
          <b style={{ fontWeight: 500 }}>{item.subject || "(sem assunto)"}</b>
          <p className={styles.sub} style={{ margin: "2px 0 0" }}>{[item.from, item.receivedAt ? formatWhen(item.receivedAt) : null].filter(Boolean).join(" · ")} · <a className={styles.link} style={{ minHeight: 0 }} href={item.link} target="_blank" rel="noreferrer">Abrir o e-mail</a></p>
          {reasons.length ? <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>{reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul> : null}
        </div>
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <label className={styles.field} style={{ flex: "1 1 240px" }}>
          <span className={styles.sub}>Corretor</span>
          <select className={styles.inp} value={brokerId} onChange={(event) => setBrokerId(event.target.value)} aria-label={`Corretor do e-mail ${item.subject}`}>
            <option value="">Escolha o corretor</option>
            {brokers.map((broker) => <option key={broker.id} value={broker.id}>{broker.code ? `${broker.name} · ${broker.code}` : broker.name}</option>)}
          </select>
        </label>
        <LiteActionButton
          busyLabel="Criando…"
          doneLabel="Solicitação criada"
          onAction={async () => {
            if (!brokerId) return { ok: false as const, message: "Escolha o corretor." };
            const result = await importEmailWithBrokerAction({ importId: item.id, brokerId });
            return result.ok ? { ok: true as const } : { ok: false as const, message: result.error };
          }}
          keeps="O e-mail continua aqui."
          errorFallback="Não consegui criar agora."
          onDone={() => router.refresh()}
        >
          Criar solicitação
        </LiteActionButton>
      </div>
    </li>
  );
}
