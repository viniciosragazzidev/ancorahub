"use client";

/**
 * "Requalificação dos frios" na aba Qualidade dos leads (30/11/2026), cópia 1:1 do artifact "Requalificação dos frios"
 * (https://claude.ai/artifact/QMzxNzEajGb76bfqgzMwVf): frios no período, requalificados, recuperados, faltam, a próxima
 * rodada automática (ao vivo) e a mesma conta por fila. Números do período e da fila da tela; a próxima rodada é do agora.
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { CalendarClock, RefreshCcw, Snowflake, TrendingUp } from "@/components/icons";

import { IconTile, LivePill, ProgressRing, RowChevron } from "@/components/lite/vivo";
import type { NextRequalification, RequalificationCounts, RequalificationSummary } from "@/features/dashboard/requalification/requalification-summary";
import type { LiveStatus } from "@/features/live-status/types";

import q from "./qualidade-funil.module.css";
import r from "./requalification-area.module.css";

const n = (value: number) => value.toLocaleString("pt-BR");
const plural = (value: number, one: string, many: string) => `${n(value)} ${value === 1 ? one : many}`;
const pct = (part: number, total: number) => (total > 0 ? Math.round((part / total) * 100) : 0);
const POLL_MS = 60_000;

function clock(date: Date, now: Date) {
  const time = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date);
  const day = (value: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(value);
  if (day(date) === day(now)) return `às ${time}`;
  const tomorrow = new Date(now.getTime() + 24 * 3_600_000);
  return day(date) === day(tomorrow) ? `amanhã às ${time}` : `${new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" }).format(date)} às ${time}`;
}

function inMinutes(date: Date, now: Date) {
  const minutes = Math.round((date.getTime() - now.getTime()) / 60_000);
  if (minutes <= 0) return "agora";
  if (minutes < 60) return `em ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `em ${hours} h ${rest} min` : `em ${hours} h`;
}

/** A faixa viva já calcula a próxima rodada da empresa inteira; sem filtro de fila, ela mantém o cartão em dia. */
function useLiveNext(initial: NextRequalification, enabled: boolean, serverNow: Date) {
  const [next, setNext] = useState(initial);
  // O relógio parte do horário do servidor (o mesmo da conta) e anda com o tempo passado desde a montagem.
  const [now, setNow] = useState(serverNow);
  useEffect(() => { setNext(initial); }, [initial]);
  useEffect(() => {
    const mountedAt = Date.now();
    const base = serverNow.getTime();
    setNow(new Date(base));
    const tick = window.setInterval(() => setNow(new Date(base + (Date.now() - mountedAt))), 30_000);
    if (!enabled) return () => window.clearInterval(tick);
    const poll = window.setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const response = await fetch("/api/live-status", { cache: "no-store" });
        if (!response.ok) return;
        const body = (await response.json()) as { statuses?: LiveStatus[] };
        const cold = body.statuses?.find((status) => status.id === "frios");
        if (!cold) return;
        const waiting = cold.breakdown?.find((item) => item.label === "esperando as 3 h")?.value;
        setNext((current) => {
          if (cold.nextEvent) {
            const recipients = current.state === "scheduled" ? current.recipients : 0;
            return { state: "scheduled", at: new Date(cold.nextEvent.at), recipients, waiting: waiting ?? (current.state === "scheduled" ? current.waiting : 0) };
          }
          if (cold.note?.includes("desligada")) return { state: "off" };
          if (cold.note?.includes("régua")) return { state: "turbo" };
          return { state: "none" };
        });
      } catch {
        // Sem rede: fica o último dado; a próxima volta tenta de novo.
      }
    }, POLL_MS);
    return () => { window.clearInterval(tick); window.clearInterval(poll); };
  }, [enabled, serverNow]);
  return { next, now };
}

function Stat({ tone, icon, label, children, detail }: { tone: "teal" | "violet" | "blue" | "amber"; icon: React.ReactNode; label: string; children: React.ReactNode; detail?: React.ReactNode }) {
  return (
    <article className={`${q.card} ${r.stat}`}>
      <div className={r.statTop}>
        <IconTile tone={tone}>{icon}</IconTile>
        <h3 className={r.label}>{label}</h3>
      </div>
      {children}
      {detail}
    </article>
  );
}

function missingText(counts: RequalificationCounts) {
  const parts = [
    counts.waiting ? `${n(counts.waiting)} esperando as 3 h` : null,
    counts.outsideWindow ? `${n(counts.outsideWindow)} fora da janela` : null,
    counts.noAnswer ? `${plural(counts.noAnswer, "tentado", "tentados")} sem resposta` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "Nenhum frio esperando";
}

function NextCard({ next, now, href }: { next: NextRequalification; now: Date; href: string }) {
  return (
    <article className={`${q.card} ${r.next}`} aria-live="polite">
      {next.state === "scheduled" ? <LivePill /> : null}
      <div className={r.nextMain}>
        <h3 className={r.label}>Próxima requalificação</h3>
        {next.state === "scheduled" ? (
          <p className={r.nextValue}>
            {clock(next.at, now)}{" "}
            <span className={r.nextSub}>
              <span className={r.desktopDetail}>· </span>{inMinutes(next.at, now)}{next.recipients ? ` · ${plural(next.recipients, "vai receber", "vão receber")}` : ""}
              {next.waiting > next.recipients ? ` · ${n(next.waiting)} esperando` : ""}
            </span>
          </p>
        ) : (
          <p className={r.nextValue}>
            {next.state === "off" ? "Régua automática desligada" : next.state === "turbo" ? "A régua de lembretes cuida dos frios" : "Nenhum frio esperando a tentativa"}
          </p>
        )}
      </div>
      <p className={r.rule}>
        {next.state === "off"
          ? "Só a requalificação manual, na Distribuição."
          : "Régua automática: uma tentativa 3 h depois de esfriar, das 8h às 20h. Esfriou há mais de 24 h, só manual."}
      </p>
      <Link href={href} className={r.link}>
        Revisar os frios
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
      </Link>
    </article>
  );
}

export function RequalificationArea({ summary, reviewHref, live, now: serverNow }: { summary: RequalificationSummary; reviewHref: string; live: boolean; now: Date }) {
  const { next, now } = useLiveNext(summary.next, live, serverNow);
  const { totals, byQueue } = summary;
  const missing = totals.waiting + totals.outsideWindow;
  return (
    <section className={r.area} aria-labelledby="q-requal">
      <div className={r.head}>
        <h2 id="q-requal" className={q.ttl}>Requalificação dos frios</h2>
        <span className={r.aside}>Leads que esfriaram neste período e a tentativa de trazê-los de volta</span>
      </div>

      {summary.truncated ? <p className={q.note} role="status">Período muito longo: a conta usa só os leads mais recentes. Escolha um período menor para ver tudo.</p> : null}

      {totals.cold ? (
        <div className={r.grid}>
          <Stat tone="teal" icon={<Snowflake />} label="Frios no período"
            detail={<p className={r.detail}>{plural(totals.coldNow, "ainda frio sem corretor", "ainda frios sem corretor")}</p>}>
            <p className={r.value}>{n(totals.cold)} <span className={`${r.unit} ${r.desktopUnit}`}>{totals.cold === 1 ? "lead" : "leads"}</span></p>
          </Stat>
          <Stat tone="violet" icon={<RefreshCcw />} label="Requalificados"
            detail={(
              <>
                <div className={r.chips}>
                  <span className={`${r.chip} ${r.chipTone}`}>{n(totals.once)} com 1 tentativa</span>
                  {totals.twicePlus ? <span className={r.chip}>{n(totals.twicePlus)} com 2 ou mais</span> : null}
                </div>
                <p className={`${r.detail} ${r.phoneDetail}`}>{n(totals.once)} com 1{totals.twicePlus ? ` · ${n(totals.twicePlus)} com 2+` : ""}</p>
              </>
            )}>
            <p className={r.value}>{n(totals.requalified)} <span className={`${r.unit} ${r.desktopUnit}`}>de {n(totals.cold)}</span></p>
          </Stat>
          <Stat tone="blue" icon={<TrendingUp />} label="Recuperados"
            detail={<p className={r.detail}>{plural(totals.responded, "respondeu", "responderam")}{totals.recovered ? ` · ${plural(totals.hot, "quente", "quentes")}, ${plural(totals.warm, "morno", "mornos")}` : ""}</p>}>
            <div className={r.ringRow}>
              <ProgressRing done={totals.recovered} total={totals.requalified} size="lg" label={`${n(totals.recovered)} de ${n(totals.requalified)} requalificados viraram bons`} />
              <p className={r.value}>{n(totals.recovered)} <span className={`${r.unit} ${r.desktopUnit}`}>viraram bons</span><span className={`${r.unit} ${r.phoneInline}`}>{` ${pct(totals.recovered, totals.requalified)}%`}</span></p>
            </div>
          </Stat>
          <Stat tone="amber" icon={<CalendarClock />} label="Faltam"
            detail={<p className={r.detail}>{missingText(totals)}</p>}>
            <p className={r.value}>{n(missing)} <span className={`${r.unit} ${r.desktopUnit}`}>sem tentativa</span></p>
          </Stat>
        </div>
      ) : (
        <article className={`${q.card} ${r.empty}`} role="status">
          <h3 className={r.emptyTitle}>Nenhum lead esfriou neste período</h3>
          <p className={q.help}>Quando um lead esfria sem corretor, ele aparece aqui com a tentativa de requalificação.</p>
        </article>
      )}

      <NextCard next={next} now={now} href={reviewHref} />

      {byQueue.length > 1 ? (
        <article className={`${q.card} ${r.table}`} aria-labelledby="q-requal-fila">
          <h3 id="q-requal-fila" className={r.tableTitle}>Por fila</h3>
          <div className={r.tableRows} role="table" aria-label="Requalificação por fila">
            <div className={`${r.trow} ${r.th}`} role="row">
              <span role="columnheader">Fila</span>
              <span role="columnheader" className={r.r}>Frios</span>
              <span role="columnheader" className={r.r}>Requalificados</span>
              <span role="columnheader" className={r.r}>Recuperados</span>
              <span role="columnheader" className={r.r}>Faltam</span>
              <span role="columnheader" className={r.r}>Sem resposta</span>
              <span aria-hidden="true" />
            </div>
            {byQueue.map((queue) => (
              <Link key={queue.queueId ?? "none"} href={reviewHref} className={r.trow} role="row" aria-label={`${queue.name}: revisar os frios`}>
                <span role="cell" className={r.name}>{queue.name}</span>
                <span role="cell" className={r.r}>{n(queue.counts.cold)}</span>
                <span role="cell" className={r.r}>{n(queue.counts.requalified)}</span>
                <span role="cell" className={r.r}>{n(queue.counts.recovered)}</span>
                <span role="cell" className={r.r}>{n(queue.counts.waiting + queue.counts.outsideWindow)}</span>
                <span role="cell" className={r.r}>{n(queue.counts.noAnswer)}</span>
                <RowChevron />
              </Link>
            ))}
          </div>
          <div className={r.phoneList}>
            {byQueue.map((queue) => (
              <Link key={queue.queueId ?? "none"} href={reviewHref} className={r.prow}>
                <span className={r.prowText}>
                  <span className={r.prowName}>{queue.name}</span>
                  <span className={r.prowSub}>{n(queue.counts.cold)} frios · {n(queue.counts.requalified)} requalif. · {n(queue.counts.recovered)} recup. · {n(queue.counts.waiting + queue.counts.outsideWindow)} faltam</span>
                </span>
                <RowChevron />
              </Link>
            ))}
          </div>
        </article>
      ) : null}

      <p className={r.foot}>Recuperado: respondeu depois da tentativa e a qualificação marcou morno ou quente.</p>
    </section>
  );
}
