"use client";

import { useEffect, useState } from "react";
import { Settings2 } from "@/components/icons/lucide-marker";

import { Button } from "@/components/arc/button/button";
import { LiteActionButton, type LiteActionOutcome } from "@/components/lite/controls/action-button";
import { Switch } from "@/components/arc/switch/switch";

import type { CallAncoraSettings } from "../settings-rules";

type NumberKey = {
  [K in keyof CallAncoraSettings]: CallAncoraSettings[K] extends number ? K : never;
}[keyof CallAncoraSettings];

/** "2026-11-01" vira "01/11/2026". */
const formatDate = (value: string) => value.split("-").reverse().join("/");

const NUMBER_FIELDS: { key: NumberKey; label: string; hint: string; min: number; max: number; suffix: string }[] = [
  { key: "dailyContactsPerBroker", label: "Contatos por corretor por dia", hint: "Cada ligação classificada conta um contato.", min: 1, max: 1000, suffix: "contatos" },
  { key: "tenantDailyCredits", label: "Créditos diários da empresa", hint: "Total de contatos por dia somando todos os corretores. 0 é sem limite.", min: 0, max: 100000, suffix: "créditos" },
  { key: "leadPeriodMaxAgeDays", label: "Leads criados há no máximo", hint: "Período dos leads: o frio mais antigo que entra na fila.", min: 1, max: 3650, suffix: "dias" },
  { key: "leadPeriodMinAgeDays", label: "Leads criados há pelo menos", hint: "0 inclui os frios de hoje.", min: 0, max: 3650, suffix: "dias" },
  { key: "maxAttemptsPerLead", label: "Tentativas por lead", hint: "Depois disso o lead sai do Call Âncora.", min: 1, max: 10, suffix: "tentativas" },
  { key: "attemptCooldownHours", label: "Intervalo entre tentativas", hint: "Tempo mínimo antes de ligar de novo para o mesmo lead.", min: 1, max: 168, suffix: "horas" },
  { key: "windowStartHour", label: "Início das ligações", hint: "Horário de São Paulo.", min: 0, max: 23, suffix: "h" },
  { key: "windowEndHour", label: "Fim das ligações", hint: "As ligações param neste horário.", min: 1, max: 24, suffix: "h" },
];

/** Desligamento automático no celular (estimativas só por tempo). */
const HANGUP_FIELDS: { key: NumberKey; label: string; hint: string; min: number; max: number; suffix: string }[] = [
  { key: "ringTimeoutSeconds", label: "Tempo de toque", hint: "Sem atender depois disso, o celular desliga e marca Não atendeu.", min: 15, max: 40, suffix: "s" },
  { key: "quickActiveSeconds", label: "Atendeu rápido demais", hint: "Atendida antes disso: provável caixa postal, o celular desliga.", min: 2, max: 8, suffix: "s" },
  { key: "voicemailAfterSeconds", label: "Caixa postal tardia", hint: "Atendida depois disso: a operadora mandou para a caixa postal.", min: 15, max: 60, suffix: "s" },
];

/** Tela do diretor: limites e regras do Call Âncora da empresa. */
export function CallAncoraSettingsPanel() {
  const [settings, setSettings] = useState<CallAncoraSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Frios que ficam fora só pela data de início; null quando a contagem não veio. */
  const [outsideByDate, setOutsideByDate] = useState<number | null>(null);
  /** A contagem mostrada vale para a data salva; editar a data esconde até salvar de novo. */
  const [savedFromDate, setSavedFromDate] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/call-ancora/settings", { cache: "no-store" })
      .then(async (response) => {
        const payload = await response.json() as { settings?: CallAncoraSettings; outsideByDate?: number | null; error?: string };
        if (!response.ok || !payload.settings) throw new Error(payload.error || "Não foi possível carregar as configurações.");
        if (!cancelled) {
          setSettings(payload.settings);
          setOutsideByDate(payload.outsideByDate ?? null);
          setSavedFromDate(payload.settings.leadsFromDate);
        }
      })
      .catch((reason: unknown) => { if (!cancelled) setError(reason instanceof Error ? reason.message : "Não foi possível carregar as configurações."); });
    return () => { cancelled = true; };
  }, []);

  const update = <K extends keyof CallAncoraSettings>(key: K, value: CallAncoraSettings[K]) => {
    setSettings((current) => (current ? { ...current, [key]: value } : current));
  };

  /** Salvar (LiteActionButton): "Salvas" só depois que o servidor confirma; a falha mostra a causa no botão. */
  const save = async (): Promise<LiteActionOutcome> => {
    if (!settings) return { ok: false, message: "As configurações ainda não carregaram." };
    setError(null);
    try {
      const response = await fetch("/api/call-ancora/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(settings) });
      const payload = await response.json().catch(() => null) as { settings?: CallAncoraSettings; outsideByDate?: number | null; error?: string } | null;
      if (!response.ok || !payload?.settings) throw new Error(payload?.error || "Não foi possível salvar.");
      setSettings(payload.settings);
      setOutsideByDate(payload.outsideByDate ?? null);
      setSavedFromDate(payload.settings.leadsFromDate);
      return { ok: true };
    } catch (reason) {
      return { ok: false, message: reason instanceof Error ? reason.message : "Não foi possível salvar." };
    }
  };

  return (
    <section className="mb-6 rounded-2xl border border-(--border) bg-(--surface) p-4 md:p-5" aria-labelledby="call-ancora-settings-title">
      <div className="flex items-center gap-3">
        <span className="grid size-10 place-items-center rounded-xl bg-(--accent-subtle) text-(--accent-strong)"><Settings2 className="size-5" aria-hidden="true" /></span>
        <div>
          <h2 id="call-ancora-settings-title" className="font-semibold text-(--foreground)">Configurações do Call Âncora</h2>
          <p className="text-xs text-(--text-secondary)">Valem para todos os corretores da empresa. Só o diretor altera.</p>
        </div>
      </div>

      {error ? <p className="mt-4 rounded-xl border border-(--danger)/25 bg-(--danger)/5 px-4 py-3 text-sm text-(--danger)" role="alert">{error}</p> : null}
      {!settings ? (
        !error ? <p className="mt-4 text-sm text-(--text-secondary)" role="status">Carregando…</p> : null
      ) : (
        <>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            {NUMBER_FIELDS.map((field) => (
              <label key={field.key} className="flex flex-col gap-1">
                <span className="text-sm font-medium text-(--foreground)">{field.label}</span>
                <span className="flex items-center gap-2">
                  <input
                    type="number"
                    inputMode="numeric"
                    min={field.min}
                    max={field.max}
                    value={settings[field.key]}
                    onChange={(event) => update(field.key, Number(event.target.value))}
                    className="min-h-11 w-32 rounded-xl border border-(--border) bg-(--background) px-3 text-sm tabular-nums text-(--foreground)"
                  />
                  <span className="text-sm text-(--text-secondary)">{field.suffix}</span>
                </span>
                <span className="text-xs leading-5 text-(--text-muted)">{field.hint}</span>
              </label>
            ))}
          </div>

          <div className="mt-5 flex flex-col gap-1">
            <label htmlFor="call-ancora-leads-from" className="text-sm font-medium text-(--foreground)">Só leads a partir de</label>
            <span className="flex flex-wrap items-center gap-2">
              <input
                id="call-ancora-leads-from"
                type="date"
                value={settings.leadsFromDate ?? ""}
                onChange={(event) => update("leadsFromDate", event.target.value || null)}
                className="min-h-11 rounded-xl border border-(--border) bg-(--background) px-3 text-base tabular-nums text-(--foreground) md:text-sm"
              />
              {settings.leadsFromDate ? <Button variant="ghost" size="sm" className="min-h-11 rounded-full px-3" onClick={() => update("leadsFromDate", null)}>Sem data</Button> : null}
            </span>
            <span className="text-xs leading-5 text-(--text-muted)">Leads criados antes desta data, no horário de São Paulo, ficam fora da fila. Eles não são apagados. Vazio: sem filtro.</span>
            {settings.leadsFromDate && settings.leadsFromDate === savedFromDate && outsideByDate !== null ? (
              <span className="text-xs leading-5 text-(--text-secondary)" role="status">
                <span className="font-medium tabular-nums text-(--foreground)">{outsideByDate}</span> {outsideByDate === 1 ? "frio fica fora" : "frios ficam fora"} da fila por ser de antes de {formatDate(settings.leadsFromDate)}.
              </span>
            ) : null}
          </div>

          <div className="mt-5 grid gap-3">
            <div className="flex items-center justify-between gap-4 rounded-xl bg-(--surface-muted) px-4 py-3">
              <div>
                <p id="call-ancora-saturday" className="text-sm font-medium text-(--foreground)">Ligar aos sábados</p>
                <p className="text-xs text-(--text-secondary)">Domingo nunca tem ligação.</p>
              </div>
              <Switch aria-labelledby="call-ancora-saturday" checked={settings.saturdayEnabled} onCheckedChange={(checked) => update("saturdayEnabled", checked)} />
            </div>
            <div className="flex items-center justify-between gap-4 rounded-xl bg-(--surface-muted) px-4 py-3">
              <div>
                <p id="call-ancora-autodial-default" className="text-sm font-medium text-(--foreground)">Discagem automática</p>
                <p className="text-xs text-(--text-secondary)">Depois do feedback, o celular liga para o próximo sozinho após a contagem. O corretor não muda isso.</p>
              </div>
              <Switch aria-labelledby="call-ancora-autodial-default" checked={settings.autoDialByDefault} onCheckedChange={(checked) => update("autoDialByDefault", checked)} />
            </div>
          </div>

          <div className="mt-5 rounded-xl border border-(--border) p-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p id="call-ancora-auto-hangup" className="text-sm font-medium text-(--foreground)">Desligar sozinho caixa postal e não atendidas</p>
                <p className="text-xs text-(--text-secondary)">Vale para todos os celulares. São estimativas por tempo: o app não ouve a ligação.</p>
              </div>
              <Switch aria-labelledby="call-ancora-auto-hangup" checked={settings.autoHangupEnabled} onCheckedChange={(checked) => update("autoHangupEnabled", checked)} />
            </div>
            <div className={`mt-4 grid gap-4 sm:grid-cols-3 transition-opacity duration-200 ${settings.autoHangupEnabled ? "" : "opacity-50"}`}>
              {HANGUP_FIELDS.map((field) => (
                <label key={field.key} className="flex flex-col gap-1">
                  <span className="text-sm font-medium text-(--foreground)">{field.label}</span>
                  <span className="flex items-center gap-2">
                    <input
                      type="number"
                      inputMode="numeric"
                      min={field.min}
                      max={field.max}
                      disabled={!settings.autoHangupEnabled}
                      value={settings[field.key]}
                      onChange={(event) => update(field.key, Number(event.target.value))}
                      className="min-h-11 w-24 rounded-xl border border-(--border) bg-(--background) px-3 text-sm tabular-nums text-(--foreground)"
                    />
                    <span className="text-sm text-(--text-secondary)">{field.suffix}</span>
                  </span>
                  <span className="text-xs leading-5 text-(--text-muted)">{field.hint} De {field.min} a {field.max} s.</span>
                </label>
              ))}
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <LiteActionButton size="sm" busyLabel="Salvando…" doneLabel="Configurações salvas" keeps="As configurações anteriores continuam valendo." onAction={save}>Salvar configurações</LiteActionButton>
          </div>
        </>
      )}
    </section>
  );
}
