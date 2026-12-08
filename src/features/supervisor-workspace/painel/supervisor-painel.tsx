"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { formatMinutes, funnelHeadline, PAINEL_VISIBLE_ALERTS, type PainelAlert } from "./painel-core";
import type { PainelBroker, SupervisorPainelData } from "./painel-data";
import s from "./supervisor-painel.module.css";

const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");

const P = ({ d }: { d: ReactNode }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
);
const ic = {
  clock: <P d={<><circle cx="12" cy="12" r="8" /><path d="M12 8v4l3 2" /></>} />,
  user: <P d={<><circle cx="12" cy="8" r="3.5" /><path d="M5 20c1-4 4-5.5 7-5.5s6 1.5 7 5.5" /></>} />,
  team: <P d={<><circle cx="9" cy="9" r="3" /><circle cx="17" cy="10" r="2.5" /><path d="M3 19c.8-3 3.2-4.5 6-4.5s5.2 1.5 6 4.5M15 15.5c2.5 0 4.4 1.2 5 3.5" /></>} />,
  check: <P d={<path d="M5 12l4 4 10-10" />} />,
  chart: <P d={<path d="M5 19V11M12 19V5M19 19v-6" />} />,
  off: <P d={<><circle cx="12" cy="12" r="8" /><path d="M8 12h8" /></>} />,
  doc: <P d={<><path d="M7 3h7l4 4v14H7z" /><path d="M14 3v4h4" /></>} />,
  inbox: <P d={<><path d="M4 13l3-8h10l3 8v6H4z" /><path d="M4 13h5l1 2h4l1-2h5" /></>} />,
  filter: <P d={<path d="M4 5h16l-6 8v6l-4-2v-4z" />} />,
  route: <P d={<><circle cx="6" cy="18" r="2" /><circle cx="18" cy="6" r="2" /><path d="M8 18h6a4 4 0 0 0 0-8h-4a4 4 0 0 1 0-8h6" /></>} />,
  money: <P d={<><path d="M4 7h16v10H4z" /><circle cx="12" cy="12" r="2.5" /></>} />,
  sun: <P d={<><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5" /></>} />,
  heart: <P d={<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" />} />,
  x: <P d={<path d="M6 6l12 12M18 6L6 18" />} />,
  send: <P d={<path d="M4 12l16-8-6 16-2-7z" />} />,
};
const ALERT_ICON: Record<PainelAlert["kind"], ReactNode> = { waiting: ic.clock, offline: ic.off, first_contact: ic.user, offer: ic.send, stalled: ic.doc, duty: ic.sun };
const TEAM_TONES = [s.tBlue, s.tViolet, s.tTeal, s.tAmber, s.tPink, s.tOrange];

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts.at(-1)![0] : "")).toUpperCase() || "?";
}
function shortName(name: string) {
  const parts = name.trim().split(/\s+/);
  return parts.length > 1 ? `${parts[0]} ${parts.at(-1)}` : name;
}

function Chev({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className={s.chev}>
      {children}
      <svg viewBox="0 0 24 24" aria-hidden="true"><path className={s.chevL} d="M5 12h13" /><path className={s.chevC} d="M10 6l6 6-6 6" /></svg>
    </Link>
  );
}

function Ring({ value, max, size, tone, children, label }: { value: number; max: number; size: "sm" | "md" | "lg"; tone: string; children: ReactNode; label: string }) {
  const px = size === "lg" ? 96 : size === "sm" ? 32 : 44;
  const stroke = size === "lg" ? 10 : 4;
  const r = px / 2 - stroke / 2 - 1;
  const length = 2 * Math.PI * r;
  const fraction = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  const [offset, setOffset] = useState(length);
  useEffect(() => { const id = requestAnimationFrame(() => setOffset(length * (1 - fraction))); return () => cancelAnimationFrame(id); }, [length, fraction]);
  return (
    <span className={cx(s.ring, size === "lg" && s.ringLg, size === "sm" && s.ringSm, tone)} role="img" aria-label={label}>
      <svg width={px} height={px} aria-hidden="true">
        <circle className={s.ringTrack} cx={px / 2} cy={px / 2} r={r} fill="none" strokeWidth={stroke} />
        <circle className={s.ringArc} cx={px / 2} cy={px / 2} r={r} fill="none" strokeWidth={stroke} strokeDasharray={length} strokeDashoffset={offset} />
      </svg>
      <b aria-hidden="true">{children}</b>
    </span>
  );
}

/** Tempo de espera correndo ao vivo (mm:ss até 1h, depois 1h05). */
function LiveTimer({ since }: { since: string }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => { setNow(Date.now()); const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);
  const start = new Date(since).getTime();
  const seconds = Math.max(0, Math.floor(((now ?? start) - start) / 1000));
  const text = seconds < 3600 ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}` : formatMinutes(seconds / 60);
  return <span className={s.tick} suppressHydrationWarning>{now == null ? "…" : text}</span>;
}

type LineCfg = { data: number[]; n: number; max: number; grid: number[]; target?: number; targetLabel?: string; proj?: number; projLabel?: string; labels: string[] };

/** Linha com área, meta tracejada, projeção pontilhada e o ponto de agora pulsando; medida no tamanho real. */
function LineChart({ cfg, height, label }: { cfg: LineCfg; height: number; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    setWidth(el.clientWidth);
    return () => observer.disconnect();
  }, []);
  const W = width, H = height, L = 28, R = 16, T = 12, B = 22;
  const iw = Math.max(1, W - L - R), ih = H - T - B;
  const xs = (i: number) => L + (cfg.n > 1 ? (i * iw) / (cfg.n - 1) : 0);
  const ys = (v: number) => T + ih - (Math.min(v, cfg.max) / cfg.max) * ih;
  const pts = cfg.data.map((v, i) => [xs(i), ys(v)] as const);
  const d = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" ");
  const last = pts.at(-1);
  return (
    <div ref={ref} className={s.fig} style={{ height }} role="img" aria-label={label}>
      {W > 0 && last ? (
        <svg width={W} height={H} aria-hidden="true">
          {cfg.grid.map((g) => (
            <g key={g}><line className={s.cg} x1={L} x2={W - R} y1={ys(g)} y2={ys(g)} /><text className={s.cax} x={L - 6} y={ys(g) + 4} textAnchor="end">{g}</text></g>
          ))}
          <path className={s.ca} d={`${d} L${last[0]} ${T + ih} L${pts[0]![0]} ${T + ih} Z`} />
          {cfg.target != null ? <><line className={s.cavg} x1={L} x2={W - R} y1={ys(cfg.target)} y2={ys(cfg.target)} /><text className={s.cavgl} x={W - R} y={ys(cfg.target) - 6} textAnchor="end">{cfg.targetLabel}</text></> : null}
          {cfg.proj != null ? <><path className={s.cp} d={`M${last[0]} ${last[1]} L${xs(cfg.n - 1)} ${ys(cfg.proj)}`} /><text className={s.cpl} x={xs(cfg.n - 1)} y={ys(cfg.proj) - 8} textAnchor="end">{cfg.projLabel}</text></> : null}
          <path className={s.cl} d={d} />
          <line className={s.cnow} x1={last[0]} x2={last[0]} y1={T} y2={T + ih} />
          <circle className={s.cring} cx={last[0]} cy={last[1]} r="9" />
          <circle className={s.cdot} cx={last[0]} cy={last[1]} r="4.5" />
          {cfg.labels.map((lb, i) => (lb ? <text key={i} className={s.cax} x={xs(i)} y={H - 4} textAnchor="middle">{lb}</text> : null))}
        </svg>
      ) : null}
    </div>
  );
}

function Spark({ bars }: { bars: number[] }) {
  const max = Math.max(1, ...bars);
  const w = 100 / Math.max(1, bars.length);
  return (
    <svg className={s.spark} viewBox="0 0 100 36" preserveAspectRatio="none" aria-hidden="true">
      {bars.map((v, i) => {
        const h = Math.max(2, (v / max) * 34);
        return <rect key={i} data-now={i === bars.length - 1 ? "true" : undefined} x={i * w + 1.5} y={36 - h} width={Math.max(1, w - 3)} height={h} rx="2" style={{ animationDelay: `${i * 50}ms` }} />;
      })}
    </svg>
  );
}

function AlertRow({ alert, index }: { alert: PainelAlert; index: number }) {
  const tone = alert.severity === "urgent" ? s.tDanger : s.tWarning;
  return (
    <div className={cx(s.al, tone, index === 0 && alert.severity === "urgent" && s.alTop)} style={{ animationDelay: `${120 + index * 80}ms` }}>
      <span className={s.tile}>{ALERT_ICON[alert.kind]}</span>
      <div>
        <span className={s.sv}>{alert.severity === "urgent" ? "Urgente" : "Atenção"}</span>
        <h3>{alert.title}{alert.since ? <> <LiveTimer since={alert.since} /></> : null}</h3>
        <p className={s.alMeta}>{alert.meta}</p>
        {alert.quote ? <span className={s.quote}>“{alert.quote}”</span> : null}
      </div>
      <div className={s.acts}>
        {alert.actions.map((action, j) => (
          <Link key={action.href} href={action.href} className={cx(s.btn, s.btnSm, index === 0 && j === 0 && s.btnPrimary)}>{action.label}</Link>
        ))}
      </div>
    </div>
  );
}

function hourLabel(hour: number) { return `${hour}h`; }

function TeamTable({ team, sla }: { team: PainelBroker[]; sla: number }) {
  const maxLoad = Math.max(8, ...team.map((b) => b.inService));
  const maxResp = Math.max(sla * 2, 1);
  return (
    <div className={s.tableWrap}>
      <table className={s.tm}>
        <thead>
          <tr><th>Corretor</th><th>Status</th><th>WhatsApp</th><th>Em atendimento</th><th>1ª resposta hoje <span className={s.dn}>· meta {sla}</span></th><th className={s.n}>Esperando resposta</th><th className={s.n}>Vendas no mês</th></tr>
        </thead>
        <tbody>
          {team.map((b, i) => {
            const slow = b.firstResponseMinutes != null && b.firstResponseMinutes > sla;
            return (
              <tr key={b.id}>
                <td><div className={s.who}><span className={cx(s.av, TEAM_TONES[i % TEAM_TONES.length])}>{initials(b.name)}</span><Link href={`/equipe/${encodeURIComponent(b.id)}`}>{shortName(b.name)}</Link></div></td>
                <td><StatusDot broker={b} /></td>
                <td>{b.whatsapp === "unknown" ? <span className={s.muted}>·</span> : <span className={cx(s.wa, b.whatsapp === "connected" ? s.waOk : s.waOff)}>{b.whatsapp === "connected" ? "Conectado" : "Desconectado"}</span>}</td>
                <td><div className={cx(s.hb, s.tViolet)}><div className={s.hbTr}><i style={{ width: `${(b.inService / maxLoad) * 100}%`, animationDelay: `${i * 70}ms` }} /></div><em>{b.inService}</em></div></td>
                <td>{b.firstResponseMinutes == null ? <span className={s.muted}>sem lead hoje</span> : (
                  <div className={cx(s.hb, slow ? s.tDanger : s.tTeal)}><div className={s.hbTr}><i style={{ width: `${Math.min(100, (b.firstResponseMinutes / maxResp) * 100)}%`, animationDelay: `${i * 70}ms` }} /><u style={{ left: `${(sla / maxResp) * 100}%` }} /></div><em className={slow ? s.dn : undefined}>{formatMinutes(b.firstResponseMinutes)}</em></div>
                )}</td>
                <td className={cx(s.n, b.waitingCount > 0 && s.dn)}>{b.waitingCount > 0 ? `${b.waitingCount}, maior ${formatMinutes(b.waitingMaxMinutes ?? 0)}` : <span className={s.muted}>nenhum</span>}</td>
                <td className={s.n}>
                  {b.goalTarget ? (
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><Ring value={b.salesMonth} max={b.goalTarget} size="sm" tone={b.salesMonth / b.goalTarget >= 0.5 ? s.tTeal : s.tAmber} label={`${b.salesMonth} de ${b.goalTarget} vendas`}>{""}</Ring>{b.salesMonth} de {b.goalTarget}</span>
                  ) : b.salesMonth}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function StatusDot({ broker }: { broker: PainelBroker }) {
  if (broker.availability === "offline") return <span className={cx(s.sdot, s.tNeutral)}>Offline</span>;
  if (broker.availability === "paused") return <span className={cx(s.sdot, s.tWarning)}>Em pausa</span>;
  return <span className={cx(s.sdot, s.tLive)}>{broker.onDuty ? "Online, no plantão" : "Online"}</span>;
}

export function SupervisorPainel({ data }: { data: SupervisorPainelData }) {
  const { alerts, strip, response, goal, funnel } = data;
  const healthTone = !data.health ? s.tNeutral : data.health.band === "Crítico" ? s.tDanger : data.health.band === "Atenção" ? s.tWarning : s.tTeal;
  const respNow = response.nowMinutes;
  const respSlow = respNow != null && respNow > response.slaMinutes;
  const respHours = response.hours;
  const respMax = Math.max(response.slaMinutes * 2, ...respHours.map((h) => h.minutes), 10);
  const entries = data.entries;
  const nowHour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", hour12: false }).format(new Date(data.generatedAt)));
  const peak = entries.reduce((best, row, i) => (row.whatsapp + row.form > (entries[best]?.whatsapp ?? 0) + (entries[best]?.form ?? 0) ? i : best), 0);
  const dotsPerCol = Math.max(7, ...entries.map((row) => row.whatsapp + row.form));
  const worst = funnel.worstIndex;
  const funnelTop = funnel.steps[0]?.count ?? 0;
  const lossMax = Math.max(1, ...data.losses.map((l) => l.total));
  const lossTotal = data.losses.reduce((sum, l) => sum + l.total, 0);
  const topLoss = data.losses[0];

  return (
    <div className={cx("arc-venancor", s.page)}>
      {/* Cabeçalho: a frase diz quantas coisas precisam dele; a saúde fica ao lado. */}
      <header className={s.hd}>
        <div>
          <h1>{data.greeting}, {data.firstName} <span className={s.live}><span className={s.liveDot} aria-hidden="true" />Ao vivo</span></h1>
          <p><b data-calm={alerts.total === 0 ? "true" : undefined}>{data.sentence.strong}</b> {data.sentence.rest}</p>
        </div>
        <div className={s.hdR}>
          {data.health ? (
            <div className={cx(s.health, healthTone)}>
              <Ring value={data.health.score} max={100} size="md" tone={healthTone} label={`Saúde da equipe ${data.health.score} de 100`}>{data.health.score}</Ring>
              <p><b>Equipe {data.health.band === "Atenção" ? "em atenção" : data.health.band === "Crítico" ? "em estado crítico" : data.health.band.toLowerCase()}</b>{data.health.reason ?? "Tudo dentro do combinado"}</p>
            </div>
          ) : null}
          <Link href="/relacionamento" className={s.btn}>Mandar recado</Link>
        </div>
      </header>

      {data.yesterday ? (
        <div className={cx(s.yest, s.tViolet)}>
          <span className={s.tile}>{ic.sun}</span>
          <span className={s.yestText}><b>Ontem:</b> {data.yesterday.received} {data.yesterday.received === 1 ? "lead" : "leads"}, {data.yesterday.sales} {data.yesterday.sales === 1 ? "venda" : "vendas"}{data.yesterday.firstResponseMinutes != null ? `, resposta média de ${formatMinutes(data.yesterday.firstResponseMinutes)}` : ""}.</span>
          <Chev href="/relatorios">Ver o dia</Chev>
        </div>
      ) : null}

      <div className={s.r1}>
        <section className={cx(s.card, alerts.total > 0 && s.alerts)} aria-labelledby="painel-alertas">
          <div className={s.ch}>
            <span className={s.cnt} data-zero={alerts.total === 0 ? "true" : undefined}>{alerts.total}</span>
            <h2 id="painel-alertas">Precisa de você agora</h2>
            <span className={s.live}><span className={s.liveDot} aria-hidden="true" />Ao vivo</span>
          </div>
          {alerts.visible.length ? alerts.visible.map((alert, i) => <AlertRow key={alert.id} alert={alert} index={i} />) : (
            <div className={cx(s.empty, s.tTeal)}>
              <span className={s.tile}>{ic.check}</span>
              <h3>Nada precisa de você agora</h3>
              <p>A equipe respondeu todos os clientes. Conferido às {new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }).format(new Date(data.generatedAt)).replace(":", "h")}.</p>
            </div>
          )}
          {alerts.total > PAINEL_VISIBLE_ALERTS || alerts.hiddenChips.length ? (
            <div className={s.more}>
              <div className={s.chips}>{alerts.hiddenChips.map((chip) => <span key={chip} className={s.mini}>{chip}</span>)}</div>
              <Link href="/equipe/controle" className={cx(s.btn, s.btnSm)}>Ver todos ({alerts.total})</Link>
            </div>
          ) : null}
        </section>

        <section className={cx(s.card, s.tBlue)} aria-labelledby="painel-resposta">
          <div className={s.ch}><span className={s.tile}>{ic.clock}</span><h2 id="painel-resposta">{respNow == null ? "1ª resposta da equipe hoje" : respSlow ? "A resposta está acima da meta agora" : "A equipe está respondendo dentro da meta"}</h2></div>
          {respNow == null ? <p className={s.cardEmpty}>Ainda não houve primeiro contato hoje.</p> : (
            <>
              <div className={s.big}><strong>{respNow}</strong><span>min na última hora</span><span className={cx(s.delta, respSlow ? s.tDanger : s.tTeal)}>{respSlow ? `acima da meta de ${response.slaMinutes}` : `meta de ${response.slaMinutes}`}</span></div>
              <LineChart
                height={220}
                label="Média da primeira resposta da equipe por hora de hoje"
                cfg={{ data: respHours.map((h) => h.minutes), n: Math.max(2, respHours.length), max: Math.ceil(respMax / 10) * 10, grid: [0, Math.ceil(respMax / 20) * 10, Math.ceil(respMax / 10) * 10], target: response.slaMinutes, targetLabel: `meta ${response.slaMinutes} min`, labels: respHours.map((h, i) => (i === respHours.length - 1 ? "agora" : i % 2 === 0 ? hourLabel(h.hour) : "")) }}
              />
              <p className={s.ct} style={{ margin: "10px 0 0" }}>Média da 1ª resposta por hora, dos leads da sua equipe.</p>
            </>
          )}
        </section>
      </div>

      {strip ? (
        <div className={s.strip}>
          <div className={cx(s.vs, s.tBlue)}>
            <div className={s.vh}><span className={s.tile}>{ic.inbox}</span><p>Entraram</p>{strip.arrived.previous != null ? <span className={s.delta}>{strip.arrived.total - strip.arrived.previous >= 0 ? "+" : "−"}{Math.abs(strip.arrived.total - strip.arrived.previous)}</span> : null}</div>
            <div className={s.vv}><strong>{strip.arrived.total}</strong><span>leads</span></div>
            <Spark bars={strip.arrived.bars} />
            <p className={s.vn}>{strip.arrived.previous != null ? `ontem até agora: ${strip.arrived.previous}` : "hoje"}</p>
          </div>
          <div className={cx(s.vs, s.tViolet)}>
            <div className={s.vh}><span className={s.tile}>{ic.filter}</span><p>Qualificados</p></div>
            <div className={s.vv}><strong>{strip.qualified.total}</strong><span>{strip.arrived.total ? `${Math.round((strip.qualified.total / strip.arrived.total) * 100)}%` : ""}</span></div>
            <Spark bars={strip.qualified.bars} />
            <p className={s.vn}>pela IA e pelo corretor</p>
          </div>
          <div className={cx(s.vs, s.tTeal)}>
            <div className={s.vh}><span className={s.tile}>{ic.route}</span><p>Distribuídos</p></div>
            <div className={s.vv}><strong>{strip.distributed.total}</strong><span>{strip.distributed.avgMinutes != null ? `em ${formatMinutes(strip.distributed.avgMinutes)}` : ""}</span></div>
            <Spark bars={strip.distributed.bars} />
            <p className={s.vn}>{strip.distributed.avgMinutes != null ? "tempo médio até o corretor" : strip.distributed.total ? "tempo até o corretor ainda sem medida" : "nenhum lead distribuído hoje"}</p>
          </div>
          <div className={cx(s.vs, s.tAmber)}>
            <div className={s.vh}><span className={s.tile}>{ic.money}</span><p>Vendas</p></div>
            <div className={s.vv}><strong>{strip.sales.total}</strong><span>hoje</span></div>
            <Spark bars={strip.sales.bars} />
            <p className={s.vn}>{strip.sales.month} no mês</p>
          </div>
        </div>
      ) : null}

      <div className={s.r2}>
        <section className={cx(s.card, s.tTeal)} aria-labelledby="painel-entradas">
          <div className={s.ch}><span className={s.tile}>{ic.inbox}</span><h2 id="painel-entradas">Entradas por hora</h2>
            <div className={s.legend}><span><i style={{ background: "var(--cat-teal-ink)" }} />WhatsApp {entries.reduce((a, r) => a + r.whatsapp, 0)}</span><span><i style={{ background: "var(--cat-teal)", opacity: 0.55 }} />Formulário {entries.reduce((a, r) => a + r.form, 0)}</span><span><i className={s.hatch} />Ainda não chegou</span></div>
          </div>
          {entries.length ? (
            <>
              <p className={s.ct}>{entries[peak] && entries[peak].whatsapp + entries[peak].form > 0 ? `O pico foi às ${hourLabel(entries[peak].hour)}.` : "Nenhum lead entrou ainda hoje."}</p>
              <div className={s.dm} style={{ gridTemplateColumns: `repeat(${entries.length}, minmax(0, 1fr))` }}>
                {entries.map((row, i) => {
                  const future = row.hour > nowHour;
                  return (
                    <div key={row.hour} className={s.dmc} data-future={future ? "true" : undefined}>
                      {Array.from({ length: Math.min(dotsPerCol, 12) }, (_, k) => (
                        <i key={k} data-k={!future && k < row.whatsapp ? "a" : !future && k < row.whatsapp + row.form ? "b" : undefined} style={{ animationDelay: `${i * 40 + k * 25}ms` }} />
                      ))}
                      {i === peak && row.whatsapp + row.form > 0 ? <span className={s.pk}>{row.whatsapp + row.form} no pico</span> : null}
                    </div>
                  );
                })}
              </div>
              <div className={s.dml} style={{ gridTemplateColumns: `repeat(${entries.length}, minmax(0, 1fr))` }}>
                {entries.map((row) => <span key={row.hour} data-now={row.hour === nowHour ? "true" : undefined}>{row.hour === nowHour ? "agora" : hourLabel(row.hour)}</span>)}
              </div>
            </>
          ) : <p className={s.cardEmpty}>Nenhum lead entrou ainda hoje.</p>}
        </section>

        <section className={cx(s.card, s.tLive)} aria-labelledby="painel-plantao">
          <div className={s.ch}><span className={s.tile}>{ic.sun}</span><h2 id="painel-plantao">Plantão de hoje</h2>{data.duty[0] ? <small>{data.duty[0].startsAt} às {data.duty[0].endsAt}</small> : null}</div>
          {data.duty.length ? data.duty.flatMap((group) => group.brokers.map((broker, i) => (
            <div key={`${group.name}-${broker.id}`} className={s.dutyRow}>
              <span className={cx(s.av, TEAM_TONES[i % TEAM_TONES.length])}>{initials(broker.name)}</span>
              <div><b>{shortName(broker.name)}</b><small>{group.name}, {group.startsAt} às {group.endsAt}</small></div>
              {broker.paused ? <span className={cx(s.sdot, s.tWarning)}>Pausado</span>
                : broker.presence === "confirmed" ? <span className={cx(s.sdot, s.tLive)}>Presente</span>
                  : broker.presence === "pending" ? <span className={cx(s.sdot, s.tWarning)}>Sem presença</span>
                    : broker.presence === "absent" ? <span className={cx(s.sdot, s.tDanger)}>Ausente</span>
                      : <span className={cx(s.sdot, s.tNeutral)}>Escalado</span>}
            </div>
          ))) : <p className={s.cardEmpty}>Ninguém da sua equipe está de plantão hoje.</p>}
          <div className={s.foot}><Chev href="/equipe/plantao">Ver plantão da equipe</Chev></div>
        </section>
      </div>

      <section className={s.card} aria-labelledby="painel-equipe">
        <div className={s.ch}><span className={cx(s.tile, s.tViolet)}>{ic.team}</span><h2 id="painel-equipe">Sua equipe agora</h2>
          <small>{data.team.filter((b) => b.availability === "available").length} online, {data.team.filter((b) => b.availability === "paused").length} em pausa, {data.team.filter((b) => b.availability === "offline").length} offline</small>
        </div>
        {data.team.length ? (
          <>
            <TeamTable team={data.team} sla={response.slaMinutes} />
            {data.team.map((b, i) => (
              <Link key={b.id} href={`/equipe/${encodeURIComponent(b.id)}`} className={s.mrow}>
                <span className={cx(s.av, TEAM_TONES[i % TEAM_TONES.length])}>{initials(b.name)}</span>
                <span className={s.mrowT}><b>{shortName(b.name)}</b><small>{b.availability === "offline" ? "Offline" : b.availability === "paused" ? "Em pausa" : b.onDuty ? "Online, no plantão" : "Online"}</small></span>
                <span className={s.mrowR}>{b.waitingCount ? <><span className={s.dn}>{b.waitingCount} esperando</span><br /></> : null}{b.firstResponseMinutes != null ? <span className={b.firstResponseMinutes > response.slaMinutes ? s.dn : undefined}>resp. {formatMinutes(b.firstResponseMinutes)}</span> : `${b.inService} em atendimento`}</span>
              </Link>
            ))}
          </>
        ) : (
          <div className={cx(s.empty, s.tViolet)}>
            <span className={s.tile}>{ic.team}</span>
            <h3>Você ainda não tem corretores</h3>
            <p>Peça ao gestor para ligar corretores à sua equipe ou convide um.</p>
            <Link href="/equipe/minha" className={cx(s.btn, s.btnSm, s.btnPrimary)} style={{ marginTop: 10 }}>Montar minha equipe</Link>
          </div>
        )}
      </section>

      <div className={s.r3}>
        <section className={cx(s.card, s.tAmber)} aria-labelledby="painel-meta">
          <div className={s.ch}><span className={s.tile}>{ic.chart}</span><h2 id="painel-meta">Meta do mês</h2></div>
          {goal ? (
            <>
              <div className={s.goalTop}>
                <Ring value={goal.current} max={goal.target} size="lg" tone={s.tAmber} label={`${goal.current} de ${goal.target} vendas`}>{goal.current}<small>de {goal.target}</small></Ring>
                <p>No ritmo atual<b>fecha {goal.projected}</b>{goal.projected >= goal.target ? "Dá para bater a meta." : `Faltam ${goal.target - goal.projected} vendas acima do ritmo em ${goal.remainingDays} dias úteis.`}</p>
              </div>
              <LineChart
                height={120}
                label="Vendas acumuladas no mês, ritmo e meta"
                cfg={{ data: goal.daily.length ? goal.daily : [0], n: goal.daily.length + goal.remainingDays, max: Math.ceil(Math.max(goal.target, goal.projected) * 1.12), grid: [0, Math.round(goal.target / 2), goal.target], target: goal.target, targetLabel: `meta ${goal.target}`, proj: goal.projected, projLabel: `ritmo: ${goal.projected}`, labels: Array.from({ length: goal.daily.length + goal.remainingDays }, (_, i) => (i === 0 ? "1º" : i === goal.daily.length + goal.remainingDays - 1 ? `${goal.daily.length + goal.remainingDays}º` : "")) }}
              />
              <div className={s.legend} style={{ marginTop: 8 }}><span><i style={{ background: "var(--cat-amber)" }} />Vendas</span><span><i style={{ background: "var(--cat-amber)", opacity: 0.5 }} />Ritmo</span><span><i style={{ background: "var(--danger)" }} />Meta</span></div>
            </>
          ) : (
            <div className={cx(s.empty, s.tAmber)}>
              <span className={s.tile}>{ic.chart}</span>
              <h3>Sua equipe ainda não tem meta neste mês</h3>
              <p>Com meta, este cartão mostra o ritmo e quem está atrás.</p>
              <Link href="/equipe/desempenho" className={cx(s.btn, s.btnSm, s.btnPrimary)} style={{ marginTop: 10 }}>Definir meta</Link>
            </div>
          )}
        </section>

        <section className={cx(s.card, s.tBlue)} aria-labelledby="painel-funil">
          <div className={s.ch}><span className={s.tile}>{ic.filter}</span><h2 id="painel-funil">{funnelTop >= 10 ? funnelHeadline(funnel) : "Funil do mês"}</h2></div>
          {funnelTop >= 10 ? (
            <>
              <p className={s.ct}>Leads da sua equipe recebidos neste mês, pela etapa em que estão.</p>
              {funnel.steps.map((step, i) => {
                const w = funnelTop ? (step.count / funnelTop) * 100 : 0;
                const prev = i ? (funnel.steps[i - 1]!.count / funnelTop) * 100 : w;
                return (
                  <div key={step.key}>
                    <div className={s.fr} data-hot={i === worst ? "true" : undefined}>
                      <span>{step.label}</span>
                      <div className={s.frTr}><s style={{ left: `${w}%`, width: `${Math.max(0, prev - w)}%` }} /><i style={{ width: `${w}%`, animationDelay: `${i * 70}ms` }} /></div>
                      <span className={s.n}>{step.count}</span>
                    </div>
                    {i === worst ? <p className={s.drop}>Só {step.kept}% seguem para esta etapa</p> : null}
                  </div>
                );
              })}
              <div className={s.legend} style={{ marginTop: 10 }}><span><i style={{ background: "var(--cat-blue)" }} />Seguiram</span><span><i className={s.hatch} />Pararam na etapa anterior</span></div>
              <div className={s.foot}><Chev href="/leads">Ver os leads</Chev></div>
            </>
          ) : <p className={s.cardEmpty}>Ainda poucos leads neste mês. Com 10 ou mais, o cartão mostra onde a equipe mais perde.</p>}
        </section>

        <section className={cx(s.card, s.tPink)} aria-labelledby="painel-perdas">
          <div className={s.ch}><span className={s.tile}>{ic.x}</span><h2 id="painel-perdas">{topLoss && lossTotal >= 5 ? `${topLoss.label} explica ${Math.round((topLoss.total / lossTotal) * 100)}% das perdas` : "Motivos de perda"}</h2>{lossTotal ? <small>{lossTotal} {lossTotal === 1 ? "perda" : "perdas"}</small> : null}</div>
          {data.losses.length ? (
            <>
              <p className={s.ct}>Motivos marcados pelos corretores neste mês.</p>
              {data.losses.map((loss, i) => (
                <div key={loss.label} className={s.lr}><span>{loss.label}</span><span className={s.n}>{loss.total}</span><div className={s.lrTr}><i style={{ width: `${(loss.total / lossMax) * 100}%`, animationDelay: `${i * 70}ms` }} /></div></div>
              ))}
            </>
          ) : <p className={s.cardEmpty}>Nenhuma perda marcada neste mês.</p>}
        </section>
      </div>

      {data.praise ? (
        <div className={cx(s.praise, s.tTeal)}>
          <span className={s.tile}>{ic.heart}</span>
          <p>{data.praise.text}</p>
          <Link href="/relacionamento" className={cx(s.btn, s.btnSm)}>Mandar parabéns</Link>
        </div>
      ) : null}
    </div>
  );
}
