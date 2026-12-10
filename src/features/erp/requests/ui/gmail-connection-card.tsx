"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Mail } from "@/components/icons";

import { LiteActionButton } from "@/components/lite/controls";

import { disconnectGmailAction } from "../actions";
import { GMAIL_CONNECT_ERRORS, type GmailConnectionView } from "../email-import/gmail-connection-core";
import { formatWhenLower } from "../format";
import { IconAlert } from "./icons";
import styles from "./requests.module.css";

const START = "/api/integrations/google/gmail/start";

/**
 * Caixa de adiantamentos (07/12/2026): o financeiro conecta a conta Google que recebe os pedidos por e-mail, pela
 * tela de permissão do próprio Google. Uma linha só: estado da conexão e a ação que cabe a ele.
 */
export function GmailConnectionCard({ view }: { view: GmailConnectionView }) {
  const router = useRouter();
  const params = useSearchParams();
  const error = params.get("gmail") === "erro" ? GMAIL_CONNECT_ERRORS[params.get("motivo") ?? ""] ?? GMAIL_CONNECT_ERRORS.exchange : null;

  const copy = view.state === "connected"
    ? { title: "Caixa de adiantamentos conectada", sub: `${view.email} · desde ${formatWhenLower(view.connectedAt)}` }
    : view.state === "revoked"
      ? { title: `O Google cortou o acesso a ${view.email}`, sub: "Os e-mails continuam na caixa. Reconecte para o CRM voltar a ler." }
      : view.state === "disconnected"
        ? { title: "Caixa de adiantamentos", sub: "Conecte a conta Google que recebe os pedidos. O CRM lê os e-mails e responde na mesma conversa." }
        : { title: "Caixa de adiantamentos", sub: GMAIL_CONNECT_ERRORS.unconfigured };

  return (
    <section className={styles.card} aria-label="Caixa de adiantamentos">
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", padding: "12px 16px" }}>
        <div className={`${styles.inline}${view.state === "revoked" ? ` ${styles.warn}` : ""}`} style={{ flex: "1 1 320px", background: view.state === "revoked" ? undefined : "transparent", padding: 0 }}>
          {view.state === "revoked" ? <IconAlert /> : <Mail aria-hidden="true" strokeWidth={1.75} />}
          <div style={{ minWidth: 0 }}>
            <b style={{ fontWeight: 500 }}>{copy.title}</b>
            <p className={styles.sub} style={{ margin: "2px 0 0" }}>{copy.sub}</p>
          </div>
        </div>
        {view.state === "connected" ? (
          <LiteActionButton
            tone="secondary"
            size="sm"
            busyLabel="Desconectando…"
            doneLabel="Desconectada"
            onAction={async () => {
              const result = await disconnectGmailAction();
              return result.ok ? { ok: true as const } : { ok: false as const, message: result.error };
            }}
            keeps="A conta continua conectada."
            errorFallback="Não consegui desconectar agora."
            onDone={() => router.refresh()}
          >
            Desconectar
          </LiteActionButton>
        ) : view.state !== "unconfigured" ? (
          <a className={styles.btn} href={START}>{view.state === "revoked" ? "Reconectar" : "Conectar conta Google"}</a>
        ) : null}
      </div>
      {error ? (
        <div style={{ padding: "0 16px 12px" }}>
          <p className={`${styles.inline} ${styles.bad}`} role="alert" style={{ margin: 0 }}><IconAlert />{error}</p>
        </div>
      ) : null}
    </section>
  );
}
