"use client";

/**
 * Qualificação turbo no Lite (Crescimento · Configurar IA, 29/11/2026): cópia 1:1 do artifact
 * https://claude.ai/artifact/5672ATuAL4L13uK6Q6Jkhn#artboard-Turbo. Página própria (título, resumo, "Configurações" e
 * "Enviar N à Meta" no topo), números dos modelos numa faixa, os modelos numa tabela com gaveta no clique e o cartão
 * da recuperação. Mesmos templates, configurações e Server Actions; só quem pode editar (`data.canEdit`) envia e altera.
 *
 * Feedback (FEEDBACK.md, nível 1): cada opção salva confirma no topo da gaveta depois do servidor; a falha desfaz a
 * troca e mostra a causa com "Tentar de novo". Enviar à Meta é trabalho externo (a aprovação demora): o resultado da
 * Meta segue no toast, e a falha do envio fica na página, com "Tentar de novo".
 */
import { useState, useTransition } from "react";
import Link from "next/link";

import { PlSheet } from "@/app/(dashboard)/leads/distribuicao/plantao/_components/plantoes-1a1-kit";
import { Card, cf, Strip, ToggleRow } from "@/app/(dashboard)/qualificacao/_components/configurar/configurar-kit";
import { toast } from "@/components/ui/sonner";
import { ComercialPage, cm } from "@/features/comercial-lite/comercial-kit";
import { RecoverySettingsLite } from "@/features/lead-recovery/components/recovery-settings-lite";
import { recoveryBlockers, type RecoverySettings } from "@/features/lead-recovery/settings-core";
import { useFeedback } from "@/lib/feedback/use-feedback";
import { cn } from "@/lib/utils";

import { submitRecommendedTemplatesAction, updateTurboSettingsAction, type TurboAdminData } from "../actions";
import { ActionNote, BusyLabel, useActionStatus } from "./action-status-lite";
import { SILENCE_FOLLOW_UP_CHANNEL_OPTIONS, SILENCE_FOLLOW_UP_DESCRIPTION } from "./silence-follow-up-copy";

type TemplateRow = TurboAdminData["templates"][number];

const TOUCH_LABEL: Record<string, string> = { t0: "1ª mensagem", t1: "Lembrete 20 min", t2: "Reengajamento 3h", t3: "Oferta de ligação", t4: "Despedida", reactivation: "Reativação", s4: "Recuperação D+2", s5: "Recuperação D+4", s6: "Recuperação D+7", nurture: "Nutrição mensal" };
const STATUS: Record<string, { label: string; tone?: "success" | "warning" | "danger" }> = {
  APPROVED: { label: "Aprovado", tone: "success" },
  PENDING: { label: "Em análise na Meta", tone: "warning" },
  REJECTED: { label: "Rejeitado", tone: "danger" },
  PAUSED: { label: "Pausado pela Meta", tone: "danger" },
  DISABLED: { label: "Desativado", tone: "danger" },
  MISSING: { label: "Não enviado" },
};
const COLUMNS = "minmax(0, 2fr) 170px 120px 170px 24px";

function categoryLabel(category: string | null) {
  if (!category) return "";
  return category.toUpperCase() === "MARKETING" ? "Marketing" : category.toUpperCase() === "UTILITY" ? "Utilidade" : category;
}

function statusOf(row: TemplateRow) {
  return STATUS[row.status] ?? { label: row.status };
}

function statusClass(tone?: "success" | "warning" | "danger") {
  return tone === "success" ? cm.bGood : tone === "warning" ? cm.bWarn : tone === "danger" ? cf.bad : undefined;
}

function plural(count: number, one: string, many: string) {
  return `${count.toLocaleString("pt-BR")} ${count === 1 ? one : many}`;
}

export function turboSummary(data: TurboAdminData) {
  const approved = data.templates.filter((template) => template.status === "APPROVED").length;
  return `${plural(data.templates.length, "modelo", "modelos")} · ${plural(approved, "aprovado", "aprovados")} · turbo ${data.settings.enabled ? "ligado" : "desligado"}`;
}

function TurboSettingsLite({ data }: { data: TurboAdminData }) {
  const [settings, setSettings] = useState(data.settings);
  const [isPending, startTransition] = useTransition();
  const { status, run } = useActionStatus();
  const save = (next: typeof settings) => {
    setSettings(next);
    startTransition(async () => {
      const done = await run("settings", async () => {
        const result = await updateTurboSettingsAction(next);
        if (!result.success) return { ok: false as const, error: result.error };
        setSettings(next);
        return result;
      }, { done: "Configuração salva", fallback: "Não deu para salvar a configuração agora.", keeps: "As opções anteriores continuam valendo." });
      if (!done) setSettings(data.settings);
    });
  };
  const disabled = !data.canEdit || isPending;
  return (
    <>
      {isPending ? <p className={cf.status} role="status">Salvando…</p> : status.settings ? <ActionNote status={status.settings} /> : null}
      <div>
        <ToggleRow id="turbo-enabled" title="Primeira mensagem inteligente" description="Escolhe a mensagem pelo tipo de anúncio e testa variantes. Desligado, volta ao template configurado em Atendimento." checked={settings.enabled} disabled={disabled} onChange={(value) => save({ ...settings, enabled: value })} />
        <ToggleRow id="turbo-cadence" title="Lembretes automáticos" description="Para quem não respondeu: 20 min, 3h, no dia seguinte e despedida em 3 dias, só entre 8h e 20h." checked={settings.cadence} disabled={disabled || !settings.enabled} onChange={(value) => save({ ...settings, cadence: value })} />
        <ToggleRow id="turbo-learn" title="Aprender sozinho" description="Depois de 50 envios por variante, usa mais a mensagem que tem mais respostas e segue testando 10%." checked={settings.learn} disabled={disabled || !settings.enabled} onChange={(value) => save({ ...settings, learn: value })} />
        <ToggleRow id="turbo-silence-followup" title="Follow-up de quem parou de responder" description={SILENCE_FOLLOW_UP_DESCRIPTION} checked={settings.silenceFollowUp} disabled={disabled} onChange={(value) => save({ ...settings, silenceFollowUp: value })} />
      </div>
      <div className={cf.blk}>
        <label className={cf.field}>
          <span className={cf.label}>Canal do follow-up</span>
          <select className={cf.select} value={settings.silenceFollowUpChannel} disabled={disabled || !settings.silenceFollowUp} onChange={(event) => save({ ...settings, silenceFollowUpChannel: event.target.value as typeof settings.silenceFollowUpChannel })}>
            {SILENCE_FOLLOW_UP_CHANNEL_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
          <span className={cf.hint}>No mesmo canal da conversa, se ele falhar tenta o outro. Meta só dentro de 24 h da última mensagem do cliente; WAHA só se o lead tem número WAHA.</span>
        </label>
        <label className={cf.field}>
          <span className={cf.label}>Nome da empresa nas mensagens</span>
          <input
            className={cf.input}
            defaultValue={settings.companyDisplayName}
            maxLength={60}
            disabled={disabled}
            placeholder="Ex.: Âncora Saúde"
            onBlur={(event) => {
              const value = event.target.value.trim();
              if (value !== settings.companyDisplayName) save({ ...settings, companyDisplayName: value });
            }}
          />
          <span className={cf.hint}>Vazio usa o nome cadastrado em Configurações, na seção Empresa.</span>
        </label>
        {!data.canEdit ? <p className={cf.hint}>Só o diretor altera estas opções.</p> : null}
      </div>
    </>
  );
}

export function TurboAdminLite({ data, recovery }: { data: TurboAdminData; recovery?: RecoverySettings | null }) {
  const [isPending, startTransition] = useTransition();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [openedName, setOpenedName] = useState<string | null>(null);
  const missing = data.templates.filter((row) => row.status === "MISSING" || row.status === "REJECTED");
  const approved = data.templates.filter((row) => row.status === "APPROVED").length;
  const pending = data.templates.filter((row) => row.status === "PENDING").length;
  const opened = data.templates.find((row) => row.name === openedName) ?? null;

  const { status, fail, clear } = useActionStatus();
  const fire = useFeedback();
  const submit = () => {
    clear("submit");
    fire("tap");
    startTransition(async () => {
      let result: Awaited<ReturnType<typeof submitRecommendedTemplatesAction>>;
      try {
        result = await submitRecommendedTemplatesAction();
      } catch (error) {
        fail("submit", error, { fallback: "Não deu para enviar os templates agora.", keeps: "Os templates continuam como estavam.", retry: submit });
        return;
      }
      if (!result.success) {
        fail("submit", result.error, { fallback: "Não deu para enviar os templates agora.", keeps: "Os templates continuam como estavam.", retry: submit });
        return;
      }
      // A aprovação da Meta é externa e demora: o resultado dela segue no toast.
      if (result.submitted.length) {
        fire("confirm");
        toast.success(`${result.submitted.length} templates enviados para aprovação da Meta.`);
      }
      if (result.failed.length) {
        if (!result.submitted.length) fire("error");
        toast.error(`${result.failed.length} não foram aceitos pela Meta. ${result.failed.map((item) => `${item.name}: ${item.error}`).join(" · ")}`);
      }
      if (!result.submitted.length && !result.failed.length) toast.info("Todos os templates já estão na Meta.");
    });
  };
  const canSubmit = data.canEdit && missing.length > 0 && data.metaConnected;
  const submitLabel = missing.length ? `Enviar ${missing.length} à Meta` : "Todos enviados";
  const blockers = recovery ? recoveryBlockers(recovery) : [];

  return (
    <ComercialPage
      title="Qualificação turbo"
      summary={turboSummary(data)}
      actions={(
        <div className={cf.headActions}>
          <button type="button" className={cn(cm.pill, cm.quiet, cf.grow)} onClick={() => setSettingsOpen(true)}>Configurações</button>
          {data.canEdit ? (
            <button type="button" className={cn(cm.pill, cm.primary, cf.grow)} onClick={submit} disabled={isPending || !canSubmit} aria-busy={isPending || undefined}>
              <BusyLabel busy={isPending} label="Enviando…">{submitLabel}</BusyLabel>
            </button>
          ) : null}
        </div>
      )}
    >
      {status.submit?.state === "error" ? <ActionNote status={status.submit} /> : null}
      {!data.metaConnected ? <p className={cn(cf.note, cf.noteWarn)} role="status">Conecte o número oficial da Meta em Integrações, WhatsApp, para enviar os modelos.</p> : null}

      <Strip label="Modelos na Meta" items={[
        { label: "Modelos", value: data.templates.length.toLocaleString("pt-BR"), detail: "da sequência da qualificação" },
        { label: "Aprovados", value: approved.toLocaleString("pt-BR"), detail: `${approved} de ${data.templates.length} aprovados` },
        { label: "Em análise", value: pending.toLocaleString("pt-BR"), detail: "aguardando a Meta" },
        { label: "Faltam enviar", value: missing.length.toLocaleString("pt-BR"), detail: missing.length ? "os passos deles são pulados" : "nada pendente", warn: missing.length > 0 },
      ]} />

      <Card id="turbo-templates-title" title="Modelos da qualificação" description="Primeira mensagem e lembrete são utilidade (R$ 0,035); reengajamento é marketing (R$ 0,32). Modelos ainda não aprovados são pulados sem afetar o atendimento.">
        {data.templates.length ? (
          <>
            <div className={cm.desktopOnly}>
              <div className={cn(cm.row, cm.th, cf.thMuted)} style={{ gridTemplateColumns: COLUMNS }}>
                <span>Mensagem</span><span>Quando</span><span>Categoria</span><span>Na Meta</span><span />
              </div>
              {data.templates.map((row) => {
                const rowStatus = statusOf(row);
                return (
                  <div key={row.name} className={cm.row} style={{ gridTemplateColumns: COLUMNS }} role="button" tabIndex={0} aria-label={`Abrir ${row.label}`} onClick={() => setOpenedName(row.name)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setOpenedName(row.name); } }}>
                    <span><span className={cm.t1}>{row.label}</span><span className={cm.sub}>{row.body}</span></span>
                    <span className={cm.muted}>{TOUCH_LABEL[row.touch] ?? row.touch}</span>
                    <span className={cm.muted}>{categoryLabel(row.category ?? row.expectedCategory)}</span>
                    <span><span className={cn(cm.badge, statusClass(rowStatus.tone))}>{rowStatus.label}</span></span>
                    <span className={cf.chev} aria-hidden="true">›</span>
                  </div>
                );
              })}
            </div>
            <div className={cm.mobileOnly}>
              {data.templates.map((row) => {
                const rowStatus = statusOf(row);
                return (
                  <button key={row.name} type="button" className={cn(cm.mRow, cf.mButton)} onClick={() => setOpenedName(row.name)}>
                    <span className={cm.mBody}><span className={cm.t1}>{row.label}</span><span className={cm.sub}>{TOUCH_LABEL[row.touch] ?? row.touch} · {categoryLabel(row.category ?? row.expectedCategory)}</span></span>
                    <span className={cn(cm.badge, statusClass(rowStatus.tone))}>{rowStatus.label}</span>
                  </button>
                );
              })}
            </div>
          </>
        ) : (
          <div className={cm.empty}><p className={cm.emptyTitle}>Nenhum modelo recomendado</p></div>
        )}
      </Card>

      {recovery ? (
        <Card
          id="recovery-settings-title"
          center
          title="Recuperação de leads"
          description={blockers.length
            ? `Desligada. ${blockers.join(" ")}`
            : `Ligada · ${[recovery.stoppedMidway && "parou no meio", recovery.warmBridge && "morno", recovery.callQueue && "fila de ligação", recovery.nurture && "nutrição"].filter(Boolean).join(", ") || "nenhum segmento"} · controle de ${recovery.controlPct}%.`}
          aside={(
            <div className={cf.acts}>
              <Link href="/qualificacao/recuperacao" className={cn(cm.pill, cm.quiet)}>Ver o funil</Link>
              <button type="button" className={cn(cm.pill, cm.quiet)} onClick={() => setRecoveryOpen(true)}>Configurar</button>
            </div>
          )}
        />
      ) : null}

      <p className={cf.line}>
        Os resultados (quem respondeu, qual mensagem funciona melhor, custo) ficam no <Link href="/dashboard?tab=funnel">Funil de qualificação do painel</Link>.
      </p>

      <PlSheet
        open={Boolean(opened)}
        onOpenChange={(open) => { if (!open) setOpenedName(null); }}
        title={opened?.label ?? "Modelo"}
        description={opened ? `${TOUCH_LABEL[opened.touch] ?? opened.touch}.` : undefined}
        badges={opened ? (
          <>
            <span className={cn(cm.badge, statusClass(statusOf(opened).tone))}>{statusOf(opened).label}</span>
            <span className={cm.badge}>{categoryLabel(opened.category ?? opened.expectedCategory)}</span>
          </>
        ) : null}
        footer={opened && data.canEdit && (opened.status === "MISSING" || opened.status === "REJECTED") ? (
          <button type="button" className={cn(cm.pill, cm.primary)} style={{ flex: 1 }} onClick={submit} disabled={isPending || !canSubmit} aria-busy={isPending || undefined}>
            <BusyLabel busy={isPending} label="Enviando…">{missing.length === 1 ? "Enviar o pendente à Meta" : `Enviar os ${missing.length} pendentes à Meta`}</BusyLabel>
          </button>
        ) : undefined}
      >
        {opened ? (
          <>
            <div className={cf.blk}>
              <h3 className={cf.blkTitle}>Mensagem</h3>
              <p className={cn(cf.bub, cf.bot, cf.bubFull)}>{opened.body}</p>
              {opened.buttons.length ? <span className={cf.chips}>{opened.buttons.map((button) => <span key={button} className={cm.badge}>{button}</span>)}</span> : null}
            </div>
            <div className={cf.blk}>
              <h3 className={cf.blkTitle}>Na Meta</h3>
              <dl className={cm.dl} style={{ gridTemplateColumns: "130px 1fr" }}>
                <dt>Nome técnico</dt><dd className={cf.mono}>{opened.name}</dd>
                <dt>Categoria</dt>
                <dd>
                  {categoryLabel(opened.category ?? opened.expectedCategory)}
                  {opened.category && opened.category.toUpperCase() !== opened.expectedCategory ? <span className={cm.sub} style={{ color: "var(--c-warning)" }}>A Meta mudou a categoria (esperada: {categoryLabel(opened.expectedCategory)})</span> : null}
                </dd>
                <dt>Status</dt><dd>{statusOf(opened).label}</dd>
                {opened.rejectedReason ? <><dt>Motivo</dt><dd>{opened.rejectedReason}</dd></> : null}
                <dt>Qualidade</dt><dd>{opened.quality ? opened.quality.toLowerCase() : <span className={cm.muted}>Sem dado</span>}</dd>
              </dl>
            </div>
            {opened.status !== "APPROVED" ? <p className={cf.note}>Enquanto não for aprovado, o passo dele é pulado sem afetar o atendimento.</p> : null}
            {status.submit?.state === "error" ? <ActionNote status={status.submit} /> : null}
          </>
        ) : null}
      </PlSheet>

      <PlSheet open={settingsOpen} onOpenChange={setSettingsOpen} title="Qualificação turbo" description="Primeira mensagem por tipo de anúncio, testes A/B e lembretes. Cada troca vale na hora.">
        <TurboSettingsLite data={data} />
      </PlSheet>

      {recovery ? (
        <PlSheet open={recoveryOpen} onOpenChange={setRecoveryOpen} title="Recuperação de leads" description="Cadência única para quem parou no meio, ponte do morno, fila de ligação e nutrição. Tudo nasce desligado.">
          <div>
            <RecoverySettingsLite initial={recovery} canEdit={data.canEdit} />
          </div>
        </PlSheet>
      ) : null}
    </ComercialPage>
  );
}
