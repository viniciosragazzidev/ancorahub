"use client";

/**
 * Inícios do Financeiro e da Adm (03/12/2026): marcação portada 1:1 do artifact "ERP · Início do Financeiro e da Adm".
 * Só o essencial fica fixo: um cartão grande com a fila, um cartão de atenção e os números que abrem a aba certa.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition, type ReactNode } from "react";
import { AlertCircle, ChevronRight, RefreshCw, WifiOff } from "lucide-react";

import { KIND_LABEL } from "../contracts";
import { formatCents, formatDayMonth, formatWhenLower } from "../format";
import type { AdmHome, FinanceHome, HomeItem, HomeTotal } from "../home";
import styles from "./home.module.css";

const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");

const WEEKDAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

/** "Quinta, 3 de dezembro" a partir de yyyy-mm-dd. */
export function formatHomeDate(isoDate: string) {
  const [y, m, d] = isoDate.split("-").map(Number) as [number, number, number];
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${WEEKDAYS[weekday]}, ${d} de ${MONTHS[m - 1]}`;
}

export function greeting(firstName: string) {
  return firstName ? `Bom dia, ${firstName}` : "Bom dia";
}

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

function code(item: HomeItem) {
  return item.brokerCode ? `Cód. ${item.brokerCode}` : null;
}

/** Atualiza ao voltar para a aba e a cada minuto; mostra "Atualizando…" sem tirar os números. Sem rede: avisa desde quando. */
function useLiveHome() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [offlineSince, setOfflineSince] = useState<Date | null>(null);
  useEffect(() => {
    const refresh = () => { if (navigator.onLine) startTransition(() => router.refresh()); };
    const onVisible = () => { if (document.visibilityState === "visible") refresh(); };
    const goOffline = () => setOfflineSince(new Date());
    const goOnline = () => { setOfflineSince(null); refresh(); };
    if (!navigator.onLine) setOfflineSince(new Date());
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("offline", goOffline);
    window.addEventListener("online", goOnline);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("offline", goOffline);
      window.removeEventListener("online", goOnline);
    };
  }, [router]);
  const retry = () => startTransition(() => router.refresh());
  return { pending, offlineSince, retry };
}

function Shell({ title, date, pending, offlineSince, children }: { title: string; date: string; pending: boolean; offlineSince: Date | null; children: ReactNode }) {
  const since = offlineSince ? `${String(offlineSince.getHours()).padStart(2, "0")}h${String(offlineSince.getMinutes()).padStart(2, "0")}` : null;
  return (
    <div className={cx("arc-venancor", styles.r)}>
      <main className={styles.main}>
        <header className={styles.top}>
          <div><h1 className={styles.h1}>{title}</h1><p className={styles.sub}>{formatHomeDate(date)}</p></div>
          {pending ? <span className={styles.upd} role="status"><RefreshCw aria-hidden="true" /> Atualizando…</span> : null}
        </header>
        {since ? <div className={styles.offl} role="status"><WifiOff aria-hidden="true" /><p>Sem conexão desde {since} <span>· mostrando os últimos números</span></p></div> : null}
        {children}
      </main>
    </div>
  );
}

function SmallCard({ href, title, value, detail }: { href: string; title: string; value: string; detail: string }) {
  return (
    <>
      <Link className={cx(styles.kc, styles.smallCard)} href={href}>
        <div className={styles.kh}><h2 className={styles.kt}>{title}</h2><ChevronRight aria-hidden="true" /></div>
        <p className={cx(styles.kv, styles.num)}>{value}</p>
        <p className={styles.ks}>{detail}</p>
      </Link>
      <Link className={styles.mini} href={href}>
        <b>{title}</b>
        <span className={styles.mv}>{value}<span>{detail}</span></span>
        <ChevronRight aria-hidden="true" />
      </Link>
    </>
  );
}

function money(total: HomeTotal, nothing = "Nenhum agora") {
  return total.count ? formatCents(total.cents) : nothing;
}

/** Erro do início inteiro: a causa, o que continua valendo e "Tentar de novo". */
export function RoleHomeError({ title, date, message }: { title: string; date: string; message: string }) {
  const { pending, offlineSince, retry } = useLiveHome();
  return (
    <Shell title={title} date={date} pending={pending} offlineSince={offlineSince}>
      <section className={styles.kc} style={{ gap: 12 }}>
        <div className={cx(styles.inline, styles.bad)} role="alert"><AlertCircle aria-hidden="true" /><span>{message}</span></div>
        <div><button type="button" className={styles.btn} onClick={retry}><RefreshCw aria-hidden="true" /> Tentar de novo</button></div>
      </section>
    </Shell>
  );
}

export function FinanceHomeView({ firstName, date, home, erpFailed, firstTime }: { firstName: string; date: string; home: FinanceHome; erpFailed: boolean; firstTime: boolean }) {
  const { pending, offlineSince, retry } = useLiveHome();
  const { toApprove, late } = home;
  const allClear = !toApprove.count && !late.count && !home.today.count;
  return (
    <Shell title={allClear ? "Tudo em dia" : greeting(firstName)} date={date} pending={pending} offlineSince={offlineSince}>
      <div className={styles.g3}>
        <section className={cx(styles.kc, styles.span2)} aria-labelledby="fin-aprovar">
          <div className={styles.kh}><h2 className={styles.kt} id="fin-aprovar">Para aprovar</h2></div>
          {firstTime ? (
            <div className={styles.empty}>
              <p className={styles.et}>Os pedidos dos corretores aparecem aqui</p>
              <p className={styles.es}>Quando um corretor mandar uma solicitação de comissão ou adiantamento, ela chega aqui para você aprovar.</p>
            </div>
          ) : toApprove.count ? (
            <>
              <p className={cx(styles.kv, styles.big, styles.num)}>{plural(toApprove.count, "solicitação", "solicitações")}</p>
              <p className={styles.ks}>
                {formatCents(toApprove.cents)}{toApprove.count > 1 ? " no total" : ""}
                <span className={styles.deskOnly}>{toApprove.count > 1 ? ` · ${plural(toApprove.advances, "adiantamento", "adiantamentos")} e ${plural(toApprove.commissions, "comissão", "comissões")}` : ""}</span>
              </p>
              <div className={cx(styles.rows, styles.cap3)}>
                {toApprove.items.map((item) => (
                  <Link key={item.id} className={styles.rw} href={`/financeiro/solicitacoes?id=${item.id}`}>
                    <span className={styles.who}>
                      <b>{item.brokerName}</b>
                      <span className={styles.deskOnlyBlock}>{[code(item), item.submittedAt ? `chegou ${formatWhenLower(item.submittedAt)}` : null].filter(Boolean).join(" · ")}</span>
                      <span className={styles.phoneOnly}>{item.clientName}</span>
                    </span>
                    <span className={cx(styles.who, styles.mid)}><b className={styles.plain}>{item.clientName}</b><span>{item.carrierPlan || "Sem operadora"}</span></span>
                    <span className={styles.val}>{formatCents(item.amountCents)}<span>{KIND_LABEL[item.kind]}</span></span>
                  </Link>
                ))}
              </div>
              <div className={styles.kf}>
                <span className={styles.kx}>{toApprove.oldestAt ? `${toApprove.count > 1 ? "Mais antiga chegou" : "Chegou"} ${formatWhenLower(toApprove.oldestAt)}` : ""}</span>
                {toApprove.count > 1
                  ? <Link className={cx(styles.cta, styles.sm)} href="/financeiro/solicitacoes">Ver todos ({toApprove.count})</Link>
                  : <Link className={cx(styles.cta, styles.sm)} href={`/financeiro/solicitacoes?id=${toApprove.items[0]?.id ?? ""}`}>Abrir pedido</Link>}
              </div>
            </>
          ) : (
            <><p className={cx(styles.kv, styles.num)}>Nenhum agora</p><p className={styles.ks}>Quando um corretor mandar, aparece aqui</p></>
          )}
        </section>
        <section className={cx(styles.kc, styles.lateCard)} aria-labelledby="fin-atrasados">
          <div className={styles.kh}><h2 className={styles.kt} id="fin-atrasados">Atrasados</h2>{late.count ? <span className={cx(styles.bd, styles.tBad)}>{plural(late.count, "atrasado", "atrasados")}</span> : null}</div>
          <p className={cx(styles.kv, styles.num)}>{money(late)}</p>
          <p className={styles.ks}>{late.count ? "Passaram da data prevista sem baixa no ERP" : "Nada passou da data prevista"}</p>
          {late.count ? (
            <>
              <div className={styles.rows}>
                {late.items.map((item) => (
                  <Link key={item.id} className={cx(styles.rw, styles.two)} href="/financeiro/pagamentos">
                    <span className={styles.who}><b>{item.brokerName}</b><span>{item.clientName}</span></span>
                    <span className={styles.val}>{formatCents(item.amountCents)}<span>{item.paymentDueDate ? `venceu ${formatDayMonth(item.paymentDueDate)}` : ""}</span></span>
                  </Link>
                ))}
              </div>
              <div className={styles.kf}><span className={styles.kx}>{late.count > late.items.length ? `E mais ${late.count - late.items.length}` : ""}</span><Link className={styles.btn} href="/financeiro/pagamentos">Ver atrasados</Link></div>
              <Link className={cx(styles.cover, styles.phoneOnly)} href="/financeiro/pagamentos" aria-label="Ver atrasados" />
            </>
          ) : null}
        </section>
      </div>
      <div className={styles.g4}>
        <SmallCard href="/financeiro/pagamentos" title="Marcados para hoje" value={money(home.today)} detail={home.today.count ? plural(home.today.count, "pagamento", "pagamentos") : "Nada marcado para hoje"} />
        <SmallCard href="/financeiro/pagamentos" title="Próximos 7 dias" value={money(home.nextWeek)} detail={home.nextWeek.count ? plural(home.nextWeek.count, "pagamento", "pagamentos") : "Nada marcado na semana"} />
        {erpFailed ? (
          <section className={styles.kc}>
            <div className={styles.kh}><h2 className={styles.kt}>Conferência no ERP</h2></div>
            <div className={cx(styles.inline, styles.bad)} role="alert" style={{ marginTop: 6 }}><AlertCircle aria-hidden="true" /><span>Não carregou</span></div>
            <div className={styles.kf} style={{ paddingTop: 12 }}><button type="button" className={styles.btn} onClick={retry}><RefreshCw aria-hidden="true" /> Tentar de novo</button></div>
          </section>
        ) : (
          <SmallCard href="/financeiro/pagamentos" title="Conferência no ERP" value={money(home.erpReview)} detail={home.erpReview.count ? `${plural(home.erpReview.count, "lançamento", "lançamentos")} com a Adm` : "A Adm confere no ERP"} />
        )}
        <SmallCard href="/financeiro/pagamentos?visao=mes" title="Pagos no mês" value={money(home.paidThisMonth, "R$ 0,00")} detail={home.paidThisMonth.count ? `${plural(home.paidThisMonth.count, "pagamento", "pagamentos")} aos corretores` : "Nenhum pagamento ainda"} />
      </div>
    </Shell>
  );
}

export type ErpReviewItem = { id: string; beneficiaryName: string; kindLabel: string; reference: string; amountCents: number; createdAt: string };
export type ErpReviewSummary = HomeTotal & { items: ErpReviewItem[] };

export function AdmHomeView({ firstName, date, home, review, reviewHref }: { firstName: string; date: string; home: AdmHome; review: ErpReviewSummary | null; reviewHref: string }) {
  const { pending, offlineSince, retry } = useLiveHome();
  const { toAuthorize } = home;
  const allClear = !toAuthorize.count && !review?.count;
  return (
    <Shell title={allClear ? "Tudo em dia" : greeting(firstName)} date={date} pending={pending} offlineSince={offlineSince}>
      <div className={styles.g3}>
        <section className={cx(styles.kc, styles.span2)} aria-labelledby="adm-autorizar">
          <div className={styles.kh}><h2 className={styles.kt} id="adm-autorizar">Esperando sua autorização</h2></div>
          {toAuthorize.count ? (
            <>
              <p className={cx(styles.kv, styles.big, styles.num)}>{plural(toAuthorize.count, "pedido", "pedidos")}</p>
              <p className={styles.ks}>{formatCents(toAuthorize.cents)}{toAuthorize.count > 1 ? " no total" : ""}<span className={styles.deskOnly}> · o financeiro pediu sua autorização</span></p>
              <div className={cx(styles.rows, styles.cap3)}>
                {toAuthorize.items.map((item) => (
                  <Link key={item.id} className={styles.rw} href={`/autorizacoes?id=${item.id}`}>
                    <span className={styles.who}>
                      <b>{item.brokerName}</b>
                      <span className={styles.deskOnlyBlock}>{item.askedBy ? `Pedido por ${item.askedBy.split(" ")[0]}${item.askedAt ? ` · ${formatWhenLower(item.askedAt)}` : ""}` : ""}</span>
                      <span className={styles.phoneOnly}>{item.reason ?? item.clientName}</span>
                    </span>
                    <span className={cx(styles.who, styles.mid)}><b className={styles.plain}>{item.clientName}</b><span>{item.reason ?? "Sem motivo escrito"}</span></span>
                    <span className={styles.val}>{formatCents(item.amountCents)}<span>{KIND_LABEL[item.kind]}</span></span>
                  </Link>
                ))}
              </div>
              <div className={styles.kf}>
                <span className={styles.kx}>{toAuthorize.oldestAt ? `${toAuthorize.count > 1 ? "Mais antigo esperando desde" : "Esperando desde"} ${formatWhenLower(toAuthorize.oldestAt)}` : ""}</span>
                {toAuthorize.count > 1
                  ? <Link className={cx(styles.cta, styles.sm)} href="/autorizacoes">Ver todos ({toAuthorize.count})</Link>
                  : <Link className={cx(styles.cta, styles.sm)} href={`/autorizacoes?id=${toAuthorize.items[0]?.id ?? ""}`}>Abrir pedido</Link>}
              </div>
            </>
          ) : (
            <><p className={cx(styles.kv, styles.num)}>Nenhum agora</p><p className={styles.ks}>Quando o financeiro pedir sua autorização, aparece aqui</p></>
          )}
        </section>
        {review === null ? (
          <section className={cx(styles.kc, styles.smallCard)}>
            <div className={styles.kh}><h2 className={styles.kt}>Lançamentos para conferir</h2></div>
            <div className={cx(styles.inline, styles.bad)} role="alert" style={{ marginTop: 6 }}><AlertCircle aria-hidden="true" /><span>Não carregou</span></div>
            <div className={styles.kf} style={{ paddingTop: 12 }}><button type="button" className={styles.btn} onClick={retry}><RefreshCw aria-hidden="true" /> Tentar de novo</button></div>
          </section>
        ) : (
          <section className={cx(styles.kc, styles.smallCard)} aria-labelledby="adm-conferir">
            <div className={styles.kh}><h2 className={styles.kt} id="adm-conferir">Lançamentos para conferir</h2></div>
            <p className={cx(styles.kv, styles.num)}>{review.count ? plural(review.count, "lançamento", "lançamentos") : "Nenhum agora"}</p>
            <p className={styles.ks}>{review.count ? `${formatCents(review.cents)} preparados pelo financeiro` : "O que o financeiro preparar aparece aqui"}</p>
            {review.count ? (
              <>
                <div className={styles.rows}>
                  {review.items.map((item) => (
                    <Link key={item.id} className={cx(styles.rw, styles.two)} href={`/financeiro/lancamentos/${item.id}`}>
                      <span className={styles.who}><b>{item.beneficiaryName}</b><span>{item.kindLabel} · {item.reference}</span></span>
                      <span className={styles.val}>{formatCents(item.amountCents)}<span>{formatWhenLower(item.createdAt)}</span></span>
                    </Link>
                  ))}
                </div>
                <div className={styles.kf}><span className={styles.kx}>{review.count > review.items.length ? `E mais ${review.count - review.items.length}` : ""}</span><Link className={styles.btn} href={reviewHref}>Abrir conferência</Link></div>
              </>
            ) : null}
          </section>
        )}
        {review ? <Link className={styles.mini} href={reviewHref}><b>Lançamentos para conferir</b><span className={styles.mv}>{review.count ? plural(review.count, "lançamento", "lançamentos") : "Nenhum agora"}<span>{review.count ? formatCents(review.cents) : ""}</span></span><ChevronRight aria-hidden="true" /></Link> : null}
      </div>
      <div className={styles.g2}>
        <SmallCard href="/autorizacoes" title="Autorizados no mês" value={plural(home.authorizedThisMonth.count, "pedido", "pedidos")} detail={formatCents(home.authorizedThisMonth.cents)} />
        <SmallCard href="/autorizacoes" title="Recusados no mês" value={plural(home.refusedThisMonth.count, "pedido", "pedidos")} detail={home.refusedThisMonth.count ? `${formatCents(home.refusedThisMonth.cents)} · voltaram ao financeiro com o motivo` : formatCents(0)} />
      </div>
    </Shell>
  );
}

/** Primeira carga: esqueleto do mesmo tamanho dos cartões. */
export function RoleHomeSkeleton() {
  const bar = (width: number, height: number, marginTop = 0) => <span className={styles.sk} style={{ width, height, marginTop }} />;
  return (
    <div className={cx("arc-venancor", styles.r)} aria-busy="true" aria-label="Carregando o início">
      <main className={styles.main}>
        <header className={styles.top}><div>{bar(220, 22)}{bar(160, 14, 8)}</div></header>
        <div className={styles.g3}>
          <section className={cx(styles.kc, styles.span2)}>{bar(120, 14)}{bar(260, 36, 6)}{bar(200, 14, 4)}<div className={styles.rows}>{[0, 1, 2].map((key) => <div key={key} className={cx(styles.rw, styles.two)}>{bar(180, 14)}{bar(80, 14)}</div>)}</div></section>
          <section className={styles.kc}>{bar(100, 14)}{bar(160, 28, 6)}{bar(180, 14, 4)}</section>
        </div>
        <div className={styles.g4}>{[0, 1, 2, 3].map((key) => <section key={key} className={styles.kc}>{bar(130, 14)}{bar(140, 28, 6)}{bar(90, 14, 4)}</section>)}</div>
      </main>
    </div>
  );
}
