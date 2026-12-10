"use client";

/**
 * Fluxo de atendimento no visual Lite: 1:1 com o artifact "Crescimento: ensinar a IA" (29/11/2026,
 * https://claude.ai/artifact/9pw91oyCcjn9V48jtktM8f). As mesmas perguntas, ordem, textos, validação e Server Action.
 * A lista mostra a ordem, o texto em uso e os controles (subir, descer, ligar); o texto de cada pergunta é editado na
 * gaveta da pergunta. Só quem pode editar (`canEdit`, como hoje) altera; as alterações pendentes ficam na barra
 * flutuante com "Desfazer" e "Salvar fluxo".
 */
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronUp } from "@/components/icons";

import { Switch } from "@/components/arc/switch/switch";
import { LiteActionButton } from "@/components/lite/controls/action-button";
import { LiteSidePanel } from "@/components/lite/data/side-panel";
import { EnsinarStrip, ensinar as e } from "@/components/lite/ensinar/ensinar-1a1";
import type { QualificationFieldKey } from "@/features/qualification-engine/reply-composer";
import { saveQualificationFlowAction } from "@/features/qualification-flow/actions";
import { QUALIFICATION_FIELDS, questionTextProblem } from "@/features/qualification-flow/domain";

type Row = { key: QualificationFieldKey; enabled: boolean; text: string };

const fieldByKey = new Map(QUALIFICATION_FIELDS.map((field) => [field.key, field]));

function initialRows(enabledOrder: QualificationFieldKey[], texts: Partial<Record<QualificationFieldKey, string>>): Row[] {
  const off = QUALIFICATION_FIELDS.map((field) => field.key).filter((key) => !enabledOrder.includes(key));
  return [...enabledOrder.map((key) => ({ key, enabled: true })), ...off.map((key) => ({ key, enabled: false }))].map((row) => ({ ...row, text: texts[row.key] ?? "" }));
}

export function FlowEditorLite({ enabledOrder, texts, canEdit }: { enabledOrder: QualificationFieldKey[]; texts: Partial<Record<QualificationFieldKey, string>>; canEdit: boolean }) {
  const router = useRouter();
  const [rows, setRows] = useState(() => initialRows(enabledOrder, texts));
  const [openKey, setOpenKey] = useState<QualificationFieldKey | null>(null);
  const savedSignature = useMemo(() => JSON.stringify(initialRows(enabledOrder, texts)), [enabledOrder, texts]);
  const dirty = JSON.stringify(rows) !== savedSignature;
  const enabledCount = rows.filter((row) => row.enabled).length;
  const customCount = rows.filter((row) => row.text.trim()).length;
  const problems = rows.map((row) => (row.text.trim() ? questionTextProblem(row.key, row.text) : null));
  const steps = rows.map((row, index) => (row.enabled ? rows.slice(0, index + 1).filter((item) => item.enabled).length : 0));

  function move(index: number, delta: -1 | 1) {
    setRows((current) => {
      const target = index + delta;
      if (target < 0 || target >= current.length) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target]!, next[index]!];
      return next;
    });
  }

  function update(index: number, patch: Partial<Row>) {
    setRows((current) => current.map((row, position) => (position === index ? { ...row, ...patch } : row)));
  }

  async function save() {
    const problem = problems.find(Boolean);
    if (problem) return { ok: false as const, message: problem };
    const result = await saveQualificationFlowAction({ order: rows.filter((row) => row.enabled).map((row) => row.key), texts: Object.fromEntries(rows.map((row) => [row.key, row.text])) });
    if (!result.success) return { ok: false as const, message: result.error };
    router.refresh();
    return { ok: true as const };
  }

  const openIndex = openKey ? rows.findIndex((row) => row.key === openKey) : -1;
  const openRow = openIndex >= 0 ? rows[openIndex]! : null;
  const openField = openRow ? fieldByKey.get(openRow.key)! : null;
  const openProblem = openIndex >= 0 ? problems[openIndex] : null;

  const arrows = (index: number, label: string) => (
    <>
      <button type="button" className={`${e.icon} ${e.iconQuiet}`} aria-label={`Subir ${label}`} disabled={index === 0} onClick={() => move(index, -1)}><ChevronUp aria-hidden="true" /></button>
      <button type="button" className={`${e.icon} ${e.iconQuiet}`} aria-label={`Descer ${label}`} disabled={index === rows.length - 1} onClick={() => move(index, 1)}><ChevronDown aria-hidden="true" /></button>
    </>
  );

  return (
    <div className={e.page}>
      <EnsinarStrip
        cells={[
          { label: "Perguntas ligadas", value: `${enabledCount} de ${rows.length}`, hint: "a IA pergunta nesta ordem" },
          { label: "Com texto seu", value: customCount.toLocaleString("pt-BR"), hint: "as outras usam o texto do sistema" },
          { label: "Desligadas", value: (rows.length - enabledCount).toLocaleString("pt-BR"), hint: "a IA não pergunta" },
        ]}
      />
      <section className={e.card} aria-labelledby="flow-title">
        <div className={e.head}>
          <div className={e.headText}>
            <h2 id="flow-title" className={e.title}>Perguntas da qualificação</h2>
            <p className={e.desc}>Uma por vez, pulando o que o cliente já respondeu. Abra uma pergunta para {canEdit ? "mudar o texto" : "ver o texto"}.</p>
          </div>
        </div>
        <ol className={e.steps}>
          {rows.map((row, index) => {
            const field = fieldByKey.get(row.key)!;
            const step = steps[index];
            const problem = problems[index];
            const text = row.text.trim() || field.defaultText;
            return (
              <li key={row.key} className={e.step} data-off={row.enabled ? undefined : "true"}>
                <span className={e.dot} aria-hidden="true">{row.enabled ? step : "-"}</span>
                <button type="button" className={e.stepOpen} onClick={() => setOpenKey(row.key)} aria-label={`Abrir pergunta ${field.label}`}>
                  <span className={e.t}>{field.label}</span>
                  <span className={`${e.s} ${problem ? e.problem : ""}`}>{problem ?? (row.enabled ? `${text}${row.text.trim() ? " · texto seu" : ""}` : "Desligada")}</span>
                </button>
                {canEdit ? (
                  <span className={e.ctrl}>
                    <span className={`${e.ctrl} ${e.ctrlArrows}`}>{arrows(index, field.label)}</span>
                    <Switch aria-label={`${row.enabled ? "Desligar" : "Ligar"} ${field.label}`} checked={row.enabled} onCheckedChange={(checked) => update(index, { enabled: Boolean(checked) })} />
                  </span>
                ) : null}
              </li>
            );
          })}
        </ol>
      </section>

      <LiteSidePanel open={openRow !== null} onOpenChange={(open) => { if (!open) setOpenKey(null); }} title={openField?.label ?? "Pergunta"} description={openRow ? (openRow.enabled ? `${steps[openIndex]}ª pergunta` : "Desligada") : undefined}>
        {openRow && openField ? (
          <>
            <section className={e.block}>
              <h3 className={e.blockTitle}>Texto da pergunta</h3>
              <label className="sr-only" htmlFor={`flow-text-${openRow.key}`}>Texto da pergunta {openField.label}</label>
              <textarea
                id={`flow-text-${openRow.key}`}
                className={e.area}
                value={openRow.text}
                placeholder={openField.defaultText}
                disabled={!canEdit || !openRow.enabled}
                rows={3}
                maxLength={300}
                aria-invalid={Boolean(openProblem)}
                onChange={(event) => update(openIndex, { text: event.target.value })}
              />
              <p className={`${e.note} ${openProblem ? e.problem : ""}`}>
                {openProblem ?? (openRow.text.trim() ? `Texto seu. Deixe vazio para usar o do sistema: "${openField.defaultText}"` : "Texto do sistema. Escreva para trocar.")}
              </p>
            </section>
            {canEdit ? (
              <section className={e.block}>
                <h3 className={e.blockTitle}>Ordem e uso</h3>
                <div className={e.settingRow}>
                  <span className={e.grow}>{openRow.enabled ? `${steps[openIndex]}ª de ${enabledCount} ligadas` : "Fora da ordem"}</span>
                  {arrows(openIndex, openField.label)}
                </div>
                <div className={e.settingRow}>
                  <span className={e.grow}>A IA faz esta pergunta</span>
                  <Switch aria-label="Pergunta ligada" checked={openRow.enabled} onCheckedChange={(checked) => update(openIndex, { enabled: Boolean(checked) })} />
                </div>
              </section>
            ) : null}
            <p className={e.note} style={{ margin: "12px 4px 0" }}>{canEdit ? "As mudanças entram na barra \"Alterações não salvas\" e valem para as próximas conversas depois de Salvar fluxo." : "Só o Diretor altera o fluxo."}</p>
            <div className={e.sheetActions}><button type="button" className={`${e.btn} ${e.primary}`} onClick={() => setOpenKey(null)}>Pronto</button></div>
          </>
        ) : null}
      </LiteSidePanel>

      {canEdit && dirty ? (
        <div role="region" aria-label="Alterações não salvas" className={e.bar}>
          <span className={e.barText}>Alterações não salvas</span>
          <button type="button" className={e.btn} onClick={() => setRows(initialRows(enabledOrder, texts))}>Desfazer</button>
          <LiteActionButton
            busyLabel="Salvando…"
            doneLabel="Fluxo salvo"
            keeps="O fluxo de antes continua valendo."
            errorFallback="Não deu para salvar o fluxo agora."
            disabled={enabledCount === 0}
            buttonClassName={`${e.btn} ${e.primary}`}
            onAction={save}
          >
            Salvar fluxo
          </LiteActionButton>
        </div>
      ) : null}
    </div>
  );
}
