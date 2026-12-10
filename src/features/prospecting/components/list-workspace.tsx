"use client";

/** Lista de prospecções (quadro Main, Estados e Celular), 1:1 com o artifact "Marketing · Prospecção". */
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { LiteMenu } from "@/components/lite/controls";

import type { CampaignStatus } from "../core";
import type { CampaignListItem, CreditsView, ListData } from "../screen";
import { ChevronDown, PlusIcon, SearchIcon } from "./icons";
import { NovaProspeccaoSheet } from "./nova-prospeccao";
import s from "./prospeccao.module.css";

const nf = new Intl.NumberFormat("pt-BR");

export function relativeWhen(iso: string, now = new Date()) {
  const date = new Date(iso);
  const minutes = Math.round((now.getTime() - date.getTime()) / 60_000);
  if (minutes < 5) return "agora";
  const day = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d);
  const today = day(now);
  if (day(date) === today) return `hoje, ${new Intl.DateTimeFormat("pt-BR", { hour: "numeric", timeZone: "America/Sao_Paulo" }).format(date)}h`;
  const days = Math.round((new Date(today).getTime() - new Date(day(date)).getTime()) / 86_400_000);
  if (days === 1) return "ontem";
  if (days < 7) return `${days} dias`;
  return new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short", timeZone: "America/Sao_Paulo" }).format(date).replace(".", "");
}

export function StatusCell({ status, progressPct }: { status: CampaignStatus; progressPct: number }) {
  if (status === "searching") {
    return (
      <div className={s.progressCell}>
        <span className={`${s.secondary} ${s.num}`}>Buscando, {progressPct}%</span>
        <span className={s.track}><span className={s.fill} style={{ width: `${progressPct}%` }} /></span>
      </div>
    );
  }
  if (status === "ready") return <span className={`${s.status} ${s.ok}`}><span className={s.dot} />Pronta</span>;
  if (status === "failed") return <span className={`${s.status} ${s.bad}`}><span className={s.dot} />Falhou ao buscar</span>;
  if (status === "paused") return <span className={`${s.status} ${s.secondary}`}><span className={s.ring} />Pausada por você</span>;
  return <span className={`${s.status} ${s.muted}`}><span className={s.ring} />Encerrada</span>;
}

function mobileStatus(item: CampaignListItem) {
  if (item.status === "searching") return `Buscando, ${item.progressPct}%`;
  const label = item.status === "ready" ? "Pronta" : item.status === "paused" ? "Pausada por você" : item.status === "failed" ? "Falhou ao buscar" : "Encerrada";
  return item.status === "ready" || item.status === "closed" ? `${label} · ${nf.format(item.companies)} empresas` : label;
}

export function CreditsMenu({ credits }: { credits: CreditsView }) {
  return (
    <LiteMenu
      label="Créditos do mês"
      triggerClassName={`${s.menuTrigger} ${s.num}`}
      trigger={<>Créditos do mês: {nf.format(credits.used)} de {nf.format(credits.limit)}<ChevronDown /></>}
      items={[
        { id: "left", label: `Sobram ${nf.format(Math.max(0, credits.limit - credits.used))} créditos`, onSelect: () => undefined, disabled: true },
        { id: "renew", label: `Renovam em ${credits.renewsOn}`, onSelect: () => undefined, disabled: true },
      ]}
    />
  );
}

/** Faixa de créditos a partir de 80% do mês (quadro Estados). */
export function CreditsBanner({ credits }: { credits: CreditsView }) {
  const ratio = credits.limit ? credits.used / credits.limit : 0;
  if (ratio >= 1) {
    return (
      <div className={`${s.strip} ${s.num}`} role="status">
        <div className={s.stripRow}><span className={`${s.dot} ${s.bad}`} style={{ background: "var(--danger)" }} /><p className={`${s.stripTitle} ${s.bad}`}>Os créditos do mês acabaram</p></div>
        <p className={s.stripText}>Buscas novas param até {credits.renewsOn}. As empresas encontradas e as conversas em andamento continuam.</p>
      </div>
    );
  }
  if (ratio >= 0.8) {
    return (
      <div className={`${s.banner} ${s.num}`} role="status">
        <span className={s.dot} style={{ background: "var(--warning)" }} />
        <p className={s.bannerText}>Você já usou {nf.format(credits.used)} de {nf.format(credits.limit)} créditos do mês. As buscas seguem até o limite.</p>
      </div>
    );
  }
  return null;
}

export function ListHeader({ credits, onNew, showNew = true, toApprove = 0 }: { credits: CreditsView | null; onNew: () => void; toApprove?: number; /** Vazio: a ação azul fica só no cartão (uma por tela). */ showNew?: boolean }) {
  return (
    <div className={`${s.head} ${s.listHead}`}>
      <div className={s.headText}>
        <h1 className={s.title}>Prospecção</h1>
        <p className={`${s.lede} ${s.dOnly}`}>Empresas do Rio que podem contratar plano PME. Você aprova cada uma antes da Sasá falar com ela.</p>
        <p className={`${s.lede} ${s.mOnly} ${s.num}`}>{toApprove ? `${nf.format(toApprove)} ${toApprove === 1 ? "empresa esperando" : "empresas esperando"} sua aprovação` : "Empresas do Rio que podem contratar plano PME."}</p>
      </div>
      {credits ? <span className={s.dOnly}><CreditsMenu credits={credits} /></span> : null}
      {showNew ? <button type="button" className={`${s.primary} ${s.w176}`} onClick={onNew}><span className={s.dOnly}><PlusIcon /></span>Nova prospecção</button> : null}
    </div>
  );
}

export function ProspectingEmpty({ onNew }: { onNew: () => void }) {
  return (
    <div className={s.empty}>
      <span className={s.emptyIcon}><SearchIcon /></span>
      <h2 className={s.emptyTitle}>Nenhuma prospecção ainda</h2>
      <p className={s.emptyText}>Diga que tipo de empresa você quer e onde. A Sasá encontra as que podem contratar plano PME.</p>
      <button type="button" className={`${s.primary} ${s.w176}`} style={{ marginTop: 4 }} onClick={onNew}>Nova prospecção</button>
    </div>
  );
}

export function ProspectingListWorkspace({ data, openNew = false }: { data: Extract<ListData, { available: true }>; openNew?: boolean }) {
  const router = useRouter();
  const [tab, setTab] = useState<"active" | "closed">("active");
  const [creating, setCreating] = useState(openNew);
  const active = data.campaigns.filter((c) => c.status !== "closed");
  const closed = data.campaigns.filter((c) => c.status === "closed");
  const rows = tab === "active" ? active : closed;
  const monthLeft = data.credits.limit - data.credits.used;

  // Enquanto alguma busca anda, a lista se atualiza sozinha.
  const searching = active.some((c) => c.status === "searching");
  useEffect(() => {
    if (!searching) return;
    const timer = window.setInterval(() => router.refresh(), 15_000);
    return () => window.clearInterval(timer);
  }, [searching, router]);

  const open = (id: string) => router.push(`/marketing/prospeccao/${id}`);

  return (
    <div className={s.page}>
      <ListHeader credits={data.credits} onNew={() => setCreating(true)} showNew={data.campaigns.length > 0} toApprove={data.toApproveTotal} />
      <CreditsBanner credits={data.credits} />

      <div className={s.card}>
        {data.campaigns.length === 0 ? (
          <ProspectingEmpty onNew={() => setCreating(true)} />
        ) : (
          <>
            <div className={s.cardHead}>
              <div role="tablist" aria-label="Prospecções" className={`${s.tabs} ${s.dTabs}`}>
                <button type="button" role="tab" aria-selected={tab === "active"} className={`${s.tab} ${s.num}`} onClick={() => setTab("active")}>Ativas <span className={s.tabCount}>{active.length}</span></button>
                <button type="button" role="tab" aria-selected={tab === "closed"} className={`${s.tab} ${s.num}`} onClick={() => setTab("closed")}>Encerradas <span className={s.tabCount}>{closed.length}</span></button>
              </div>
              {data.toApproveTotal ? <p className={`${s.headNote} ${s.num}`}><strong>{nf.format(data.toApproveTotal)} {data.toApproveTotal === 1 ? "empresa" : "empresas"}</strong> esperando sua aprovação</p> : null}
            </div>
            {rows.length ? (
              <>
                <div className={s.tableWrap}>
                  <table className={s.table}>
                    <thead>
                      <tr>
                        <th scope="col" style={{ width: "34%" }}>Prospecção</th>
                        <th scope="col" style={{ width: "16%" }}>Situação</th>
                        <th scope="col" className={s.right} style={{ width: "10%" }}>Empresas</th>
                        <th scope="col" className={s.right} style={{ width: "11%" }}>Para aprovar</th>
                        <th scope="col" className={s.right} style={{ width: "10%" }}>Interessadas</th>
                        <th scope="col" className={s.right} style={{ width: "9%" }}>Créditos</th>
                        <th scope="col" className={s.right} style={{ width: "10%" }}>Atualizada</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => (
                        <tr key={row.id} onClick={() => open(row.id)}>
                          <td>
                            <a href={`/marketing/prospeccao/${row.id}`} className={`${s.rowLink} ${s.nameCol}`} onClick={(e) => { e.preventDefault(); open(row.id); }}>
                              <span className={s.cell}><span className={s.strong}>{row.name}</span><span className={s.sub}>{row.subtitle}</span></span>
                            </a>
                          </td>
                          <td><StatusCell status={row.status} progressPct={row.progressPct} /></td>
                          <td className={`${s.right} ${s.num}`}>{nf.format(row.companies)}</td>
                          <td className={`${s.right} ${s.num}`} style={{ fontWeight: 500 }}>{nf.format(row.toApprove)}</td>
                          <td className={`${s.right} ${s.num}`}>{nf.format(row.interested)}</td>
                          <td className={`${s.right} ${s.num} ${s.secondary}`}>{nf.format(row.credits)}</td>
                          <td className={`${s.right} ${s.num} ${s.muted}`}>{relativeWhen(row.updatedAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className={s.mList}>
                  {rows.map((row) => (
                    <button key={row.id} type="button" className={s.mRow} onClick={() => open(row.id)}>
                      <span className={s.mRowText}><span className={s.strong} style={{ fontSize: 14 }}>{row.name}</span><span className={`${s.sub} ${s.num}`}>{mobileStatus(row)}</span></span>
                      <span className={`${s.mRight} ${s.num}`} style={{ color: row.toApprove ? "var(--foreground)" : "var(--text-muted)" }}>{row.toApprove ? `${nf.format(row.toApprove)} para aprovar` : "0"}</span>
                    </button>
                  ))}
                </div>
                <div className={`${s.foot} ${s.num}`}>
                  {tab === "active"
                    ? `${rows.length} ${rows.length === 1 ? "prospecção ativa" : "prospecções ativas"}. Os créditos renovam em ${data.credits.renewsOn}.`
                    : `${rows.length} ${rows.length === 1 ? "prospecção encerrada" : "prospecções encerradas"}.`}
                </div>
              </>
            ) : (
              <div className={`${s.empty} ${s.emptySmall}`}>
                <h2 className={s.emptyTitleSm}>{tab === "active" ? "Nenhuma prospecção ativa" : "Nenhuma prospecção encerrada"}</h2>
                <p className={s.emptyText}>{tab === "active" ? "Crie uma nova para a Sasá encontrar empresas." : "As prospecções que você encerrar ficam aqui."}</p>
              </div>
            )}
          </>
        )}
      </div>
      <p className={`${s.mOnly} ${s.small} ${s.num}`}>Créditos do mês: {nf.format(data.credits.used)} de {nf.format(data.credits.limit)}</p>

      <NovaProspeccaoSheet open={creating} onOpenChange={setCreating} monthLeft={monthLeft} />
    </div>
  );
}
