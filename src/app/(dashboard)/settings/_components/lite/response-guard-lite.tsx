"use client";

/**
 * Cartão "Ninguém fica sem resposta" nas configurações Lite (27/11/2026): o vigia de cliente esperando da empresa.
 * Interruptor geral, os 4 tempos (corretor, equipe, direção e redistribuição, em minutos úteis), "Redistribuir sozinho"
 * e "Resposta da IA fora do horário". Só o diretor edita; gestor e supervisor veem os valores.
 *
 * Feedback (FEEDBACK.md, nível 1): LiteActionButton com repouso, enviando, confirmado e falhou; o sucesso só depois do
 * servidor; a falha mostra a causa, o que continua valendo e "Tentar de novo". Tempos fora de ordem são barrados aqui
 * com a mesma regra do servidor (`validateResponseGuardSettings`).
 */
import { useId, useState } from "react";

import { Switch } from "@/components/arc/switch/switch";
import { LiteActionButton } from "@/components/lite/controls";
import form from "@/components/lite/page/lite-form.module.css";
import page from "@/components/lite/page/lite-page.module.css";
import styles from "@/components/lite/page/lite-sections.module.css";
import { saveResponseGuardSettingsAction } from "@/features/customer-waiting/settings-actions";
import { validateResponseGuardSettings, type ResponseGuardSettings } from "@/features/customer-waiting/response-guard-settings";

type MinuteField = "brokerMinutes" | "teamMinutes" | "directorMinutes" | "redistributeMinutes";

const MINUTE_FIELDS: Array<{ id: MinuteField; label: string; hint: string }> = [
  { id: "brokerMinutes", label: "Aviso ao corretor (min)", hint: "Push e sino para o corretor do lead." },
  { id: "teamMinutes", label: "Aviso à equipe (min)", hint: "Corretor de novo, supervisor e gestor da unidade." },
  { id: "directorMinutes", label: "Aviso à direção (min)", hint: "O lead aparece como urgente." },
  { id: "redistributeMinutes", label: "Redistribuição (min)", hint: "Último degrau: confere com o cliente antes de trocar o corretor." },
];

type Draft = Omit<ResponseGuardSettings, MinuteField> & Record<MinuteField, string>;

const toDraft = (settings: ResponseGuardSettings): Draft => ({
  ...settings,
  brokerMinutes: String(settings.brokerMinutes),
  teamMinutes: String(settings.teamMinutes),
  directorMinutes: String(settings.directorMinutes),
  redistributeMinutes: String(settings.redistributeMinutes),
});

/** O que a tela manda salvar: números inteiros nos tempos. */
export function responseGuardDraftToInput(draft: Draft) {
  const number = (value: string) => (value.trim() === "" ? Number.NaN : Number(value));
  return {
    enabled: draft.enabled,
    autoRedistribute: draft.autoRedistribute,
    afterHoursReply: draft.afterHoursReply,
    brokerMinutes: number(draft.brokerMinutes),
    teamMinutes: number(draft.teamMinutes),
    directorMinutes: number(draft.directorMinutes),
    redistributeMinutes: number(draft.redistributeMinutes),
  };
}

function SwitchRow({ title, description, checked, onChange, disabled }: { title: string; description: string; checked: boolean; onChange: (value: boolean) => void; disabled: boolean }) {
  const id = useId();
  return (
    <div className={styles.row}>
      <div className={styles.rowText}>
        <p id={id} className={styles.rowTitle}>{title}</p>
        <p className={styles.rowDescription}>{description}</p>
      </div>
      <Switch aria-labelledby={id} checked={checked} disabled={disabled} onCheckedChange={(value) => onChange(Boolean(value))} />
    </div>
  );
}

export function ResponseGuardLite({ initial, canEdit }: { initial: ResponseGuardSettings; canEdit: boolean }) {
  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState<Draft>(() => toDraft(initial));
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((current) => ({ ...current, [key]: value }));
  const check = validateResponseGuardSettings(responseGuardDraftToInput(draft));
  const dirty = JSON.stringify(responseGuardDraftToInput(draft)) !== JSON.stringify(responseGuardDraftToInput(toDraft(saved)));

  return (
    <section className={styles.group} aria-label="Ninguém fica sem resposta">
      <SwitchRow
        title="Vigiar clientes esperando resposta"
        description="Conta o tempo só em horário comercial, de segunda a sexta, das 8h às 18h. Resposta de qualquer pessoa da equipe zera."
        checked={draft.enabled}
        onChange={(value) => set("enabled", value)}
        disabled={!canEdit}
      />
      <div className={styles.formBody}>
        <div className={styles.fields}>
          {MINUTE_FIELDS.map((field) => (
            <label key={field.id} className={form.field}>
              <span className={form.label}>{field.label}</span>
              <input
                className={`${form.input} ${page.numeric}`}
                type="number"
                inputMode="numeric"
                min={5}
                max={1440}
                step={1}
                value={draft[field.id]}
                onChange={(event) => set(field.id, event.target.value)}
                disabled={!canEdit || !draft.enabled}
              />
              <span className={form.hint}>{field.hint}</span>
            </label>
          ))}
        </div>
        {canEdit && !check.ok ? <p className={styles.error} role="alert">{check.error}</p> : null}
      </div>
      <SwitchRow
        title="Redistribuir sozinho"
        description="No último tempo, o lead só vai para outro corretor se o cliente confirmar que ninguém o atendeu e o corretor não responder ao último aviso. Lead em documentação, em análise ou de diretor só avisa."
        checked={draft.autoRedistribute}
        onChange={(value) => set("autoRedistribute", value)}
        disabled={!canEdit || !draft.enabled}
      />
      <SwitchRow
        title="Resposta da IA fora do horário"
        description="A IA responde uma vez que recebeu a mensagem e que o corretor vai responder, sem prometer horário."
        checked={draft.afterHoursReply}
        onChange={(value) => set("afterHoursReply", value)}
        disabled={!canEdit || !draft.enabled}
      />
      {canEdit ? (
        <div className={styles.footer}>
          <div className={styles.footerEnd}>
            <LiteActionButton
              busyLabel="Salvando…"
              doneLabel="Vigia salvo"
              keeps="A configuração anterior continua valendo."
              errorFallback="Não deu para salvar o vigia de resposta agora."
              disabled={!check.ok || !dirty}
              onAction={async () => {
                const result = await saveResponseGuardSettingsAction(responseGuardDraftToInput(draft));
                if (!result.ok) return result;
                setSaved(result.settings);
                setDraft(toDraft(result.settings));
                return { ok: true };
              }}
            >
              Salvar vigia
            </LiteActionButton>
          </div>
        </div>
      ) : (
        <div className={styles.footer}>
          <p className={styles.note}>Só o diretor altera estes tempos.</p>
        </div>
      )}
    </section>
  );
}
