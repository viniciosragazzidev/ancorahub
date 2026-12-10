"use client";

/**
 * Aba Reativação em Qualificação > Recuperação (10/12/2026, plano §10): quem recebe, ritmo, limites e a prévia de
 * quantos receberiam hoje. Nasce desligada e não envia nada enquanto os modelos não forem aprovados.
 */
import { useState, useTransition } from "react";

import { Switch } from "@/components/arc/switch/switch";
import form from "@/components/lite/page/lite-form.module.css";
import page from "@/components/lite/page/lite-page.module.css";
import sections from "@/components/lite/page/lite-sections.module.css";
import { AppSelect } from "@/components/ui/select";
import { submitRecommendedTemplatesAction } from "@/features/qualification-turbo/actions";
import { ActionNote, useActionStatus } from "@/features/qualification-turbo/components/action-status-lite";

import { saveReactivationSettingsAction } from "../actions";
import {
  REACTIVATION_GROUP_LABELS,
  REACTIVATION_GROUPS,
  REACTIVATION_TEMPLATES,
  type ReactivationGroup,
  type ReactivationPreview,
  type ReactivationSettings,
} from "../reactivation-core";
import type { ReactivationResults } from "../reactivation";

export type ReactivationTemplateStatus = { name: string; status: string; rejectedReason: string | null };

const TEMPLATE_STATUS: Record<string, { label: string; tone?: "success" | "warning" | "danger" }> = {
  APPROVED: { label: "Aprovado", tone: "success" },
  PENDING: { label: "Em análise na Meta", tone: "warning" },
  IN_APPEAL: { label: "Em recurso na Meta", tone: "warning" },
  REJECTED: { label: "Recusado", tone: "danger" },
  PAUSED: { label: "Pausado pela Meta", tone: "danger" },
  DISABLED: { label: "Desativado pela Meta", tone: "danger" },
  MISSING: { label: "Ainda não enviado" },
};

const n = (value: number) => value.toLocaleString("pt-BR");
const INTERVAL = [30, 45, 60, 90].map((value) => ({ value: String(value), label: `A cada ${value} dias` }));
const TOUCHES = [1, 2, 3].map((value) => ({ value: String(value), label: value === 1 ? "1 toque" : `${value} toques` }));
const DAILY = [25, 50, 100, 200, 500].map((value) => ({ value: String(value), label: `${value} por dia` }));
const PAUSE = [60, 90, 180].map((value) => ({ value: String(value), label: `${value} dias` }));
const CONTROL = [0, 5, 10, 20].map((value) => ({ value: String(value), label: value ? `${value}% dos leads` : "Sem controle" }));

function Row({ id, title, description, checked, onChange, disabled }: { id: string; title: string; description: string; checked: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  return (
    <div className={sections.row}>
      <div className={sections.rowText}>
        <span id={id} className={sections.rowTitle}>{title}</span>
        <span className={sections.rowDescription}>{description}</span>
      </div>
      <span style={{ display: "inline-grid", placeItems: "center", minWidth: 44, minHeight: 44 }}>
        <Switch aria-labelledby={id} checked={checked} onCheckedChange={onChange} disabled={disabled} />
      </span>
    </div>
  );
}

export function ReactivationPanel({ initial, initialPreview, canEdit, templates, legalReviewed, metaConnected, results }: {
  initial: ReactivationSettings;
  initialPreview: (ReactivationPreview & { truncated?: boolean }) | null;
  canEdit: boolean;
  /** Situação dos 4 modelos na Meta (WABA ativa). */
  templates: ReactivationTemplateStatus[];
  /** Conferência jurídica da recuperação registrada (DEC-197 exige). */
  legalReviewed: boolean;
  metaConnected: boolean;
  results: ReactivationResults | null;
}) {
  const [templateRows, setTemplateRows] = useState(templates);
  const [settings, setSettings] = useState(initial);
  const [preview, setPreview] = useState(initialPreview);
  const [isPending, startTransition] = useTransition();
  const { status, run } = useActionStatus();
  const save = (next: ReactivationSettings) => {
    const previous = settings;
    setSettings(next);
    startTransition(async () => {
      const done = await run("reactivation", async () => {
        const result = await saveReactivationSettingsAction(next);
        if (!result.ok) return { ok: false as const, error: result.error };
        setSettings(result.settings);
        if (result.preview) setPreview(result.preview);
        return { ok: true as const };
      }, { done: "Reativação salva", fallback: "Não deu para salvar a reativação agora.", keeps: "As opções anteriores continuam valendo." });
      if (!done) setSettings(previous);
    });
  };
  const disabled = !canEdit || isPending;
  const statusOf = (name: string) => templateRows.find((row) => row.name === name)?.status ?? "MISSING";
  const toSubmit = templateRows.filter((row) => row.status === "MISSING" || row.status === "REJECTED").map((row) => row.name);
  const approved = templateRows.filter((row) => row.status === "APPROVED").length;
  const blockers = [
    !settings.enabled && "A reativação está desligada.",
    !legalReviewed && "Falta registrar a conferência jurídica em Cadência de 7 dias.",
    !metaConnected && "Falta conectar o WhatsApp oficial (Meta).",
    metaConnected && approved === 0 && "Nenhum modelo aprovado na Meta ainda.",
  ].filter(Boolean) as string[];
  const submit = () => startTransition(async () => {
    await run("templates", async () => {
      const result = await submitRecommendedTemplatesAction(toSubmit);
      if (!result.success) return { ok: false as const, error: result.error };
      setTemplateRows((rows) => rows.map((row) => (result.submitted.includes(row.name) ? { ...row, status: "PENDING", rejectedReason: null } : row)));
      if (result.failed.length) return { ok: false as const, error: `A Meta recusou ${result.failed.length === 1 ? "1 modelo" : `${result.failed.length} modelos`}: ${result.failed[0].error}` };
      return { ok: true as const };
    }, { done: "Modelos enviados à Meta", fallback: "Não deu para enviar os modelos agora.", keeps: "Os modelos que já estavam na Meta continuam valendo." });
  });
  const setGroup = (group: ReactivationGroup, value: boolean) => save({ ...settings, groups: { ...settings.groups, [group]: value } });

  return (
    <div className={sections.group}>
      {isPending ? <p className={sections.note} role="status">Salvando…</p> : status.reactivation ? <div className={sections.formBody}><ActionNote status={status.reactivation} /></div> : null}
      <div className={sections.notice} data-tone={blockers.length ? "warning" : "success"} role="status">
        <p className={sections.note}>
          {blockers.length
            ? `Não envia agora. ${blockers.join(" ")}`
            : `Ligada. Envia de segunda a sábado, a partir das 10h, no horário da recuperação, até ${n(settings.dailyLimit)} por dia.${approved < templateRows.length ? " Só os grupos com modelo aprovado recebem." : ""}`}
        </p>
      </div>

      {results ? (
        <section aria-labelledby="reactivation-results-title" className={sections.formBody}>
          <h3 id="reactivation-results-title" className={page.sectionTitle}>Últimos 30 dias</h3>
          <p className={sections.note}>
            <span className="tabular-nums">{n(results.sent)}</span> enviadas · <span className="tabular-nums">{n(results.replies.wants_help)}</span> querem ver opções · <span className="tabular-nums">{n(results.replies.not_now)}</span> agora não · <span className="tabular-nums">{n(results.replies.resolved)}</span> já resolveram · <span className="tabular-nums">{n(results.replies.opt_out)}</span> pediram para sair
            {results.failed ? <> · <span className="tabular-nums">{n(results.failed)}</span> não saíram</> : null}
            {results.control ? <> · <span className="tabular-nums">{n(results.control)}</span> no grupo de controle</> : null}
          </p>
        </section>
      ) : null}

      <section aria-labelledby="reactivation-preview-title" className={sections.formBody}>
        <h3 id="reactivation-preview-title" className={page.sectionTitle}>Quem receberia hoje</h3>
        {preview ? (
          <>
            <p className={sections.note}>
              <span className="tabular-nums">{n(preview.eligible)}</span> leads podem receber. Com o limite, sairiam <span className="tabular-nums">{n(preview.wouldSend)}</span> no próximo dia útil.
            </p>
            {preview.excluded.length ? (
              <p className={sections.note}>Ficam de fora: {preview.excluded.slice(0, 5).map((item) => `${item.label} (${n(item.count)})`).join(" · ")}.</p>
            ) : null}
            {preview.truncated ? <p className={sections.note}>Base grande: a conta considera os 20.000 primeiros leads.</p> : null}
          </>
        ) : <p className={sections.note}>Não consegui calcular a prévia agora. A configuração continua valendo.</p>}
      </section>

      <Row id="reactivation-enabled" title="Reativação de frios" description="Interruptor geral. Mesmo ligado, só envia depois que os modelos forem aprovados." checked={settings.enabled} disabled={disabled} onChange={(value) => save({ ...settings, enabled: value })} />

      <p className={page.sectionTitle} style={{ padding: "16px 16px 0" }}>Quem recebe</p>
      {REACTIVATION_GROUPS.map((group) => {
        const counts = preview?.byGroup[group];
        const suffix = counts ? ` ${n(counts.eligible)} de ${n(counts.candidates)} podem receber hoje.` : "";
        return <Row key={group} id={`reactivation-${group}`} title={REACTIVATION_GROUP_LABELS[group].label} description={`${REACTIVATION_GROUP_LABELS[group].hint}${suffix}`} checked={settings.groups[group]} disabled={disabled} onChange={(value) => setGroup(group, value)} />;
      })}

      <p className={page.sectionTitle} style={{ padding: "16px 16px 0" }}>Ritmo e limites</p>
      <div className={sections.formBody}>
        <div className={form.field}>
          <span className={form.label}>Intervalo no mesmo lead</span>
          <AppSelect aria-label="Intervalo no mesmo lead" value={String(settings.intervalDays)} options={INTERVAL} disabled={disabled} onValueChange={(value) => save({ ...settings, intervalDays: Number(value) })} />
          <span className={form.hint}>Nunca menos de 30 dias. Conta também as outras mensagens automáticas.</span>
        </div>
        <div className={form.field}>
          <span className={form.label}>Toques no total, sem resposta</span>
          <AppSelect aria-label="Toques no total" value={String(settings.maxTouches)} options={TOUCHES} disabled={disabled} onValueChange={(value) => save({ ...settings, maxTouches: Number(value) })} />
        </div>
        <div className={form.field}>
          <span className={form.label}>Limite da empresa</span>
          <AppSelect aria-label="Limite da empresa" value={String(settings.dailyLimit)} options={DAILY} disabled={disabled} onValueChange={(value) => save({ ...settings, dailyLimit: Number(value) })} />
        </div>
        <div className={form.field}>
          <span className={form.label}>Pausa depois de “Agora não”</span>
          <AppSelect aria-label="Pausa depois de Agora não" value={String(settings.notNowPauseDays)} options={PAUSE} disabled={disabled} onValueChange={(value) => save({ ...settings, notNowPauseDays: Number(value) })} />
        </div>
        <div className={form.field}>
          <span className={form.label}>Grupo de controle</span>
          <AppSelect aria-label="Grupo de controle da reativação" value={String(settings.controlPct)} options={CONTROL} disabled={disabled} onValueChange={(value) => save({ ...settings, controlPct: Number(value) })} />
          <span className={form.hint}>Sorteado por lead e fixo. Mostra quanto a reativação traz de fato.</span>
        </div>
      </div>
      <Row id="reactivation-same-broker" title="“Quero ver opções” volta ao mesmo corretor" description="Se ele estiver ativo e o cliente não tiver reclamado dele. Senão, entra na distribuição." checked={settings.sameBroker} disabled={disabled} onChange={(value) => save({ ...settings, sameBroker: value })} />

      <p className={page.sectionTitle} style={{ padding: "16px 16px 0" }}>Modelos na Meta</p>
      {status.templates ? <div className={sections.formBody}><ActionNote status={status.templates} /></div> : null}
      <ul className={sections.formBody} style={{ listStyle: "none", margin: 0 }}>
        {REACTIVATION_GROUPS.map((group) => {
          const template = REACTIVATION_TEMPLATES[group];
          return (
            <li key={group} className={form.field}>
              <span className={form.label}>
                {REACTIVATION_GROUP_LABELS[group].label}{" "}
                <span className={page.badge} data-tone={TEMPLATE_STATUS[statusOf(template.name)]?.tone}>{TEMPLATE_STATUS[statusOf(template.name)]?.label ?? statusOf(template.name).toLowerCase()}</span>
              </span>
              <span className={sections.rowDescription} style={{ whiteSpace: "pre-wrap" }}>{template.body}</span>
              <span className={form.hint}>Botões: {template.buttons.join(" · ")}. Variáveis: {template.variables.join(", ")}.</span>
              {templateRows.find((row) => row.name === template.name)?.rejectedReason ? <span className={form.hint}>Motivo da recusa: {templateRows.find((row) => row.name === template.name)?.rejectedReason}</span> : null}
            </li>
          );
        })}
      </ul>
      {canEdit && metaConnected && toSubmit.length ? (
        <div className={sections.formBody}>
          <button type="button" className={page.button} onClick={submit} disabled={isPending} aria-busy={isPending || undefined}>
            {toSubmit.length === 1 ? "Enviar o modelo à Meta" : `Enviar os ${toSubmit.length} modelos à Meta`}
          </button>
          <span className={form.hint}>Categoria Marketing. A Meta costuma responder em até 24 h.</span>
        </div>
      ) : null}
      {!canEdit ? <p className={sections.note} style={{ padding: 16 }}>Só o diretor altera a reativação.</p> : null}
    </div>
  );
}
