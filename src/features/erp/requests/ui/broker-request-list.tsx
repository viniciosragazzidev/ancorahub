import Link from "next/link";

import { BROKER_STATUS_LABEL, BROKER_STATUS_TONE, KIND_LABEL } from "../contracts";
import { formatCents, formatDayMonth, initials, todayIso } from "../format";
import type { RequestListItem } from "../service";
import { BackButton } from "./back-button";
import { IconPlus } from "./icons";
import styles from "./requests.module.css";

const cx = (...names: Array<string | false | null | undefined>) => names.filter(Boolean).map((name) => styles[name as string] ?? name).join(" ");

function secondLine(item: RequestListItem) {
  if (item.status === "approved" && item.paymentDueDate) return `Pagamento previsto ${formatDayMonth(item.paymentDueDate)}`;
  if (item.status === "paid" && item.paidAt) return `Pago em ${formatDayMonth(todayIso(new Date(item.paidAt)))}`;
  return `${KIND_LABEL[item.kind]} · ${formatCents(item.amountCents)}`;
}

/** Tela 05: Minhas solicitações. Devolvidas primeiro, depois as em andamento, as aprovadas e as pagas. */
export function BrokerRequestList({ items, monthCount, error }: { items: RequestListItem[]; monthCount: number; error: string | null }) {
  const order = { returned: 0, supervisor_review: 1, finance_review: 2, manager_review: 3, approved: 4, paid: 5, cancelled: 6, draft: 7 } as const;
  const sorted = [...items].sort((a, b) => order[a.status] - order[b.status]);
  return (
    <main className={cx("r", "ph0ne", "page")}>
      <header className={styles.mh}>
        <BackButton fallback="/dashboard" />
        <div className={styles.tt}><b>Minhas solicitações</b><span className={styles.num}>{monthCount} neste mês</span></div>
        <Link href="/solicitacoes/nova" className={styles.ic} aria-label="Nova Solicitação"><IconPlus /></Link>
      </header>
      <section className={styles.mb} style={{ gap: 4 }}>
        {error ? (
          <div className={styles.empty}><p className={styles.et}>Não deu para carregar as solicitações</p><p className={styles.es}>{error}</p><Link href="/solicitacoes" className={styles.btn}>Tentar de novo</Link></div>
        ) : sorted.length ? (
          <div className={styles.list}>
            {sorted.map((item) => (
              <Link key={item.id} href={`/solicitacoes/${item.id}`} className={styles.li} style={{ textDecoration: "none" }}>
                <span className={styles.av} aria-hidden="true">{initials(item.clientName)}</span>
                <span className={styles.who}><b>{item.clientName}</b><span className={styles.num}>{secondLine(item)}</span></span>
                <span className={cx("bd", `t-${BROKER_STATUS_TONE[item.status]}`)}>{BROKER_STATUS_LABEL[item.status]}</span>
              </Link>
            ))}
          </div>
        ) : (
          <div className={styles.empty}>
            <p className={styles.et}>Nenhuma solicitação ainda</p>
            <p className={styles.es}>Mande a proposta e o comprovante e a Sasá preenche o resto.</p>
            <Link href="/solicitacoes/nova" className={styles.btn}>Nova Solicitação</Link>
          </div>
        )}
      </section>
    </main>
  );
}
