"use client";

/**
 * Funil de recuperação (/qualificacao/recuperacao, plano §8.3). Cópia 1:1 do artifact "Crescimento · Configurar IA"
 * (29/11/2026, https://claude.ai/artifact/5672ATuAL4L13uK6Q6Jkhn#artboard-Recuperacao): números do período numa faixa
 * de 8, a fila de ligação, a tabela por forma de follow-up, a meta com a tabela por semana e a saúde do envio. Título,
 * resumo e filtros ficam na moldura da página. Só lê os dados prontos (servidor ou laboratório).
 */
import Link from "next/link";

import { Card, cf, Strip } from "@/app/(dashboard)/qualificacao/_components/configurar/configurar-kit";
import { cm } from "@/features/comercial-lite/comercial-kit";
import { cn } from "@/lib/utils";

import { CallQueuePanel } from "./call-queue-panel";
import { rate, RECOVERY_BASELINE_PER_WEEK, RECOVERY_TARGET_PER_WEEK, type RecoveryFunnelData } from "../metrics-core";

const n = (value: number) => value.toLocaleString("pt-BR");
const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const weekLabel = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });
const TEMPLATE_STATUS: Record<string, string> = { MISSING: "não enviado", PENDING: "em análise na Meta", REJECTED: "rejeitado", PAUSED: "pausado", DISABLED: "desativado" };
const pct = (value: number | null) => (value === null ? "—" : `${value.toLocaleString("pt-BR")}%`);
const STEP_COLUMNS = "minmax(0, 1.2fr) 100px minmax(0, 1fr) 170px 110px 110px";
const WEEK_COLUMNS = "minmax(0, 1fr) 130px 150px 200px 110px";

export function recoverySummary(data: RecoveryFunnelData) {
  return `${n(data.numbers.recovered)} ${data.numbers.recovered === 1 ? "recuperado" : "recuperados"} · ${data.periodText.toLowerCase()} · ${data.queueName ?? "todas as filas"}`;
}

export function RecoveryFunnelView({ data, canEdit = false }: { data: RecoveryFunnelData; canEdit?: boolean }) {
  const { numbers, steps, weeks, health } = data;
  const lastFull = weeks.length > 1 ? weeks[weeks.length - 2] : weeks[weeks.length - 1];
  const lastTotal = lastFull ? lastFull.recovered + lastFull.recoveredControl : 0;
  const optOutRate = rate(health.optOuts, health.sends);
  const statusLine = data.recoveryEnabled
    ? `Cadência de recuperação ligada · controle de ${data.controlPct}%. Leads de anúncio.`
    : "Cadência de recuperação desligada: os números mostram o que já existe hoje (lembretes do turbo e follow-up de silêncio).";
  const weeksDesc = [...weeks].reverse();

  return (
    <>
      <p className={cf.line} aria-live="polite" style={{ marginTop: -8 }}>{statusLine}{data.touchesTableMissing ? " A migration 0234 ainda não foi aplicada: os toques novos não aparecem." : ""}</p>

      <Strip label="Números do período" items={[
        { label: "Entraram", value: n(numbers.entered), detail: `${n(numbers.qualifying)} em qualificação` },
        { label: "Quentes", value: n(numbers.hot), detail: `${pct(rate(numbers.hot, numbers.entered))} dos que entraram` },
        { label: "Recuperados", value: n(numbers.recovered), detail: `${pct(rate(numbers.recovered, numbers.entered))} dos que entraram` },
        { label: "Em follow-up", value: n(numbers.inFollowUp), detail: "lembretes em andamento" },
        { label: "Parou no meio", value: n(numbers.stoppedMidway), small: true, warn: numbers.stoppedMidway > 0 },
        { label: "Nunca respondeu", value: n(numbers.neverReplied), small: true },
        { label: "Fila de ligação", value: n(numbers.callQueue), small: true, detail: `${n(numbers.nurture)} em nutrição` },
        { label: "Não contatar", value: n(numbers.doNotContact), small: true },
      ]} />

      {data.callQueue ? <CallQueuePanel rows={data.callQueue} heldCold={data.heldCold ?? 0} enabled={Boolean(data.callQueueEnabled)} canEdit={canEdit} /> : null}

      <Card id="recovery-steps-title" title="Por forma de follow-up" description="Quantos saíram, quantos foram pulados e por quê, quem respondeu em 24 h e o custo estimado na Meta.">
        {steps.length ? (
          <>
            <div className={cm.desktopOnly}>
              <div className={cn(cm.row, cm.th, cf.thMuted)} style={{ gridTemplateColumns: STEP_COLUMNS }}>
                <span>Forma</span><span className={cf.right}>Enviados</span><span>Pulados</span><span className={cf.right}>Responderam em 24 h</span><span className={cf.right}>Recuperados</span><span className={cf.right}>Custo Meta</span>
              </div>
              {steps.map((row) => (
                <div key={row.step} className={cn(cm.row, cm.num, cf.static)} style={{ gridTemplateColumns: STEP_COLUMNS, background: row.skipped > row.sent ? "color-mix(in oklab, var(--c-warning) 5%, white)" : undefined }}>
                  <span className={cm.t1}>{row.label}</span>
                  <span className={cf.right}>{n(row.sent)}</span>
                  <span className={cm.muted}>{row.skipped ? `${n(row.skipped)}${row.topSkipReason ? ` · ${row.topSkipReason}` : ""}` : "Nenhum"}</span>
                  <span className={cf.right}>{n(row.replied)} ({pct(rate(row.replied, row.sent))})</span>
                  <span className={cf.right}>{n(row.recovered)}</span>
                  <span className={cf.right}>{row.costBrl ? brl.format(row.costBrl) : <span className={cm.muted}>Sem custo</span>}</span>
                </div>
              ))}
            </div>
            <div className={cm.mobileOnly}>
              {steps.map((row) => (
                <div key={row.step} className={cm.mRow} style={{ cursor: "default" }}>
                  <div className={cm.mBody}><span className={cm.t1}>{row.label}</span><span className={cm.sub}>{n(row.sent)} enviados · {n(row.replied)} responderam · {row.costBrl ? brl.format(row.costBrl) : "sem custo"}</span></div>
                  <span className={cm.num}>{n(row.recovered)}</span>
                </div>
              ))}
            </div>
          </>
        ) : (
          <div className={cm.empty}><p className={cm.emptyText}>Nenhum lembrete ou follow-up no período.</p></div>
        )}
      </Card>

      <Card id="recovery-goal-title" title="Meta: dobrar os recuperados" description="O grupo de controle recebe só o que existe hoje; a diferença entre as taxas é o efeito da cadência. Sem conclusão antes de 6 a 8 semanas.">
        <Strip inCard label="Meta" items={[
          { label: "Última semana", value: n(lastTotal), detail: `de ${n(RECOVERY_TARGET_PER_WEEK)} (meta)`, warn: lastTotal < RECOVERY_BASELINE_PER_WEEK },
          { label: "Linha de base", value: n(RECOVERY_BASELINE_PER_WEEK), detail: "por semana, out a nov/2026" },
          { label: "Falta para a meta", value: n(Math.max(0, RECOVERY_TARGET_PER_WEEK - lastTotal)), detail: "na última semana fechada" },
        ]} />
        {weeksDesc.length ? (
          <>
            <div className={cm.desktopOnly}>
              <div className={cn(cm.row, cm.th, cf.thMuted)} style={{ gridTemplateColumns: WEEK_COLUMNS }}>
                <span>Semana</span><span className={cf.right}>Recuperados</span><span className={cf.right}>Taxa (cadência)</span><span className={cf.right}>Taxa do controle ({data.controlPct}%)</span><span className={cf.right}>Da meta</span>
              </div>
              {weeksDesc.map((row) => (
                <div key={row.weekStart} className={cn(cm.row, cm.num, cf.static)} style={{ gridTemplateColumns: WEEK_COLUMNS }}>
                  <span>Semana de {weekLabel.format(new Date(row.weekStart))}</span>
                  <span className={cn(cf.right, cm.t1)}>{n(row.recovered + row.recoveredControl)}</span>
                  <span className={cf.right}>{pct(rate(row.recovered, row.entered))}</span>
                  <span className={cf.right}>{row.enteredControl ? `${pct(rate(row.recoveredControl, row.enteredControl))} de ${n(row.enteredControl)}` : <span className={cm.muted}>—</span>}</span>
                  <span className={cf.right}>{pct(rate(row.recovered + row.recoveredControl, RECOVERY_TARGET_PER_WEEK))}</span>
                </div>
              ))}
            </div>
            <div className={cm.mobileOnly}>
              {weeksDesc.map((row) => (
                <div key={row.weekStart} className={cm.mRow} style={{ cursor: "default" }}>
                  <div className={cm.mBody}><span className={cm.t1}>Semana de {weekLabel.format(new Date(row.weekStart))}</span><span className={cm.sub}>{pct(rate(row.recovered, row.entered))} cadência · {row.enteredControl ? `${pct(rate(row.recoveredControl, row.enteredControl))} controle` : "sem controle"}</span></div>
                  <span className={cm.num}>{n(row.recovered + row.recoveredControl)}</span>
                </div>
              ))}
            </div>
          </>
        ) : (
          <div className={cm.empty}><p className={cm.emptyText}>Sem semanas no período.</p></div>
        )}
      </Card>

      <Card id="recovery-health-title" title="Saúde do envio" description="Opt-out, limite da Meta e modelos que ainda não estão aprovados.">
        <Strip inCard label="Saúde" items={[
          { label: "Envios", value: n(health.sends), detail: "lembretes e follow-ups" },
          { label: "Pediram para sair", value: n(health.optOuts), detail: `${pct(optOutRate)} dos envios`, warn: optOutRate !== null && optOutRate > 2 },
          { label: "Limite da Meta", value: n(health.limit131049), detail: "mensagens barradas (131049)", warn: health.limit131049 > 0 },
          { label: "Modelos não aprovados", value: n(health.templatesNotApproved.length), detail: health.templatesNotApproved.length ? "os passos deles são pulados" : "todos aprovados", warn: health.templatesNotApproved.length > 0 },
        ]} />
        {health.templatesNotApproved.length ? (
          <div className={cf.foot}>
            <span>{health.templatesNotApproved.map((template) => `${template.label} (${TEMPLATE_STATUS[template.status] ?? template.status.toLowerCase()})`).join(" · ")}</span>
            <Link href="/qualificacao/turbo" className={cf.footLink}>Enviar para aprovação</Link>
          </div>
        ) : null}
      </Card>
    </>
  );
}
