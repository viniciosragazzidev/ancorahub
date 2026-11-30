"use client";
/**
 * Gaveta "Regras de adiantamento" (30/11/2026): a lista das regras por operadora/plano e público, e o editor
 * (só diretor). Apagar pede segurar o botão. Os dados chegam quando a gaveta abre.
 */
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";

import { LiteActionButton } from "@/components/lite/controls/action-button";
import { HoldConfirmButton, SegmentedIndicator } from "@/components/lite/vivo";

import {
  ADVANCE_EFFECTS,
  AUDIENCE_LABELS,
  EFFECT_HINTS,
  EFFECT_LABELS,
  RULE_AUDIENCES,
  upsertAdvanceRule,
  type AdvanceEffect,
  type AdvanceRule,
  type RuleAudience,
} from "./advance-rules";
import { deleteAdvanceRuleAction, loadAdvanceRulesAction, saveAdvanceRuleAction, type AdvanceRulesData } from "./advance-rules-actions";
import { ErpRulesButton, RuleRow } from "./rules-drawer";
import s from "./rules.module.css";

type Draft = { id: string | null; carrierId: string; planId: string; audience: RuleAudience; effect: AdvanceEffect };
const EMPTY_DRAFT: Draft = { id: null, carrierId: "", planId: "", audience: "todos", effect: "primeira" };

/** `fixture`: só na prévia de desenvolvimento (sem servidor; salvar e apagar mudam só a tela). */
export function AdvanceRulesButton({ initialCount, fixture }: { initialCount: number; fixture?: AdvanceRulesData }) {
  const [count, setCount] = useState(initialCount);
  return (
    <ErpRulesButton
      title="Regras de adiantamento"
      description="Valem quando o adiantamento está ligado a uma venda."
      count={count}
    >
      <AdvanceRulesContent onCount={setCount} fixture={fixture} />
    </ErpRulesButton>
  );
}

/**
 * Onde operadora e plano entram hoje (30/11/2026): Materiais das operadoras. Importar o material de uma operadora cria
 * a operadora e os planos no catálogo; o catálogo global vem do super-admin. A tela é só do diretor.
 */
export const CATALOG_HREF = "/ferramentas/materiais-operadoras?importar=1";

function CatalogHint({ canOpen, empty = false }: { canOpen: boolean; empty?: boolean }) {
  const lead = empty ? "Nenhuma operadora no catálogo ainda." : "Falta operadora ou plano?";
  if (!canOpen) return <span className={s.feedback}>{lead} Só a direção cadastra, importando o material da operadora em Materiais das operadoras.</span>;
  return (
    <span className={s.feedback}>
      {lead} Importe o material da operadora (o catálogo cria a operadora) e aprove os planos na aba Revisão. <Link className={s.inlineLink} href={CATALOG_HREF}>Importar material</Link>
    </span>
  );
}

function orderRules(rules: readonly AdvanceRule[]) {
  return [...rules].sort((a, b) => a.carrierName.localeCompare(b.carrierName, "pt-BR") || (a.planName ?? "").localeCompare(b.planName ?? "", "pt-BR") || a.audience.localeCompare(b.audience));
}

function AdvanceRulesContent({ onCount, fixture }: { onCount: (count: number) => void; fixture?: AdvanceRulesData }) {
  const [data, setData] = useState<AdvanceRulesData | null>(fixture ?? null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (fixture) return;
    let alive = true;
    void loadAdvanceRulesAction().then((result) => {
      if (!alive) return;
      if (result.ok) {
        setData(result.data);
        onCount(result.data.rules.length);
      } else setError(result.message);
    });
    return () => { alive = false; };
  }, [onCount, fixture]);

  const rules = useMemo(() => orderRules(data?.rules ?? []), [data]);
  const carrier = data?.catalog.find((item) => item.id === draft?.carrierId) ?? null;

  if (error) return <p className={`${s.feedback} ${s.feedbackError}`} role="alert">{error}</p>;
  if (!data) return <p className={s.feedback} role="status">Carregando as regras…</p>;

  const applyRules = (next: AdvanceRule[], message: string) => {
    setData({ ...data, rules: next });
    onCount(next.length);
    setNotice({ ok: true, text: message });
  };

  const save = async () => {
    if (!draft || !draft.carrierId) return { ok: false as const, message: "Escolha a operadora." };
    if (fixture) {
      const carrierPick = data.catalog.find((item) => item.id === draft.carrierId);
      const planPick = carrierPick?.plans.find((plan) => plan.id === draft.planId) ?? null;
      const local: AdvanceRule = { id: draft.id ?? crypto.randomUUID(), carrierId: draft.carrierId, carrierName: carrierPick?.name ?? "", planId: planPick?.id ?? null, planName: planPick?.name ?? null, audience: draft.audience, effect: draft.effect, updatedAt: new Date().toISOString(), updatedBy: null };
      applyRules(upsertAdvanceRule(data.rules, local), "Regra salva (prévia).");
      setDraft(null);
      return { ok: true as const };
    }
    const result = await saveAdvanceRuleAction({ id: draft.id, carrierId: draft.carrierId, planId: draft.planId || null, audience: draft.audience, effect: draft.effect });
    if (!result.ok) return { ok: false as const, message: result.message };
    applyRules(result.rules, result.message);
    setDraft(null);
    return { ok: true as const };
  };

  const remove = async (rule: AdvanceRule) => {
    if (fixture) { applyRules(data.rules.filter((item) => item.id !== rule.id), "Regra apagada (prévia)."); return; }
    const result = await deleteAdvanceRuleAction(rule.id);
    if (result.ok) applyRules(result.rules, result.message);
    else setNotice({ ok: false, text: result.message });
  };

  const edit = (rule: AdvanceRule) => setDraft({ id: rule.id, carrierId: rule.carrierId, planId: rule.planId ?? "", audience: rule.audience, effect: rule.effect });

  return (
    <div className={s.block}>
      <p className={s.intro}>
        Cada regra diz quanto da comissão da venda pode ser adiantado: tudo, só a 1ª parcela ou nada. Plano vence operadora; interno ou externo vence todos os corretores. Sem regra, o valor é livre.
      </p>
      {!data.bondReady ? (
        <p className={`${s.note} ${s.noteWarn}`}>O vínculo interno ou externo dos corretores ainda não está no banco. Até a atualização, todo corretor conta como &quot;todos&quot; e só as regras para todos os corretores valem.</p>
      ) : null}

      {rules.length ? (
        <ul className={s.list} aria-label="Regras de adiantamento">
          {rules.map((rule) => (
            <RuleRow
              key={rule.id}
              initial={(rule.carrierName || "?").slice(0, 1).toLocaleUpperCase("pt-BR")}
              title={`${rule.carrierName || "Operadora"} · ${rule.planId ? rule.planName || "plano" : "todos os planos"}`}
              sub={AUDIENCE_LABELS[rule.audience]}
              effect={EFFECT_LABELS[rule.effect]}
              actions={data.canEdit ? (
                <>
                  <button type="button" className={s.linkBtn} onClick={() => edit(rule)} aria-label={`Editar a regra de ${rule.carrierName}`}>Editar</button>
                  <HoldConfirmButton className={s.holdDanger} onConfirm={() => void remove(rule)} holdingLabel="Segure para apagar…" tone="danger">Segure para apagar</HoldConfirmButton>
                </>
              ) : null}
            />
          ))}
        </ul>
      ) : (
        <p className={s.empty}>Nenhuma regra ainda. Todos os adiantamentos são livres.</p>
      )}

      {notice ? <p className={`${s.feedback} ${notice.ok ? "" : s.feedbackError}`} role="status">{notice.text}</p> : null}

      {data.canEdit && !draft ? (
        <div className={s.formActions}>
          <button type="button" className={s.linkBtn} onClick={() => { setNotice(null); setDraft({ ...EMPTY_DRAFT, carrierId: data.catalog[0]?.id ?? "" }); }} disabled={!data.catalog.length}>
            + Nova regra
          </button>
          {!data.catalog.length ? <CatalogHint canOpen={data.canOpenCatalog} empty /> : null}
        </div>
      ) : null}
      {!data.canEdit ? <p className={s.feedback}>Só o diretor cria, muda ou apaga regras.</p> : null}

      {draft ? (
        <div className={s.block} aria-label={draft.id ? "Editar regra" : "Nova regra"} role="group">
          <p className={s.blockTitle}>{draft.id ? "Editar regra" : "Nova regra"}</p>
          <label className={s.field}>
            Operadora
            <select className={s.select} value={draft.carrierId} onChange={(event) => { const value = event.target.value; setDraft((current) => current && { ...current, carrierId: value, planId: "" }); }}>
              {data.catalog.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <label className={s.field}>
            Plano
            <select className={s.select} value={draft.planId} onChange={(event) => { const value = event.target.value; setDraft((current) => current && { ...current, planId: value }); }}>
              <option value="">Todos os planos da operadora</option>
              {(carrier?.plans ?? []).map((plan) => <option key={plan.id} value={plan.id}>{plan.name}</option>)}
            </select>
          </label>
          <CatalogHint canOpen={data.canOpenCatalog} />
          <div className={s.field}>
            Para quem
            <SegmentedIndicator
              label="Para quem vale a regra"
              options={RULE_AUDIENCES.map((value) => ({ value, label: value === "todos" ? "Todos" : value === "interno" ? "Internos" : "Externos" }))}
              active={draft.audience}
              onSelect={(value) => setDraft((current) => current && { ...current, audience: value as RuleAudience })}
            />
          </div>
          <div className={s.field}>
            Adiantamento
            <SegmentedIndicator
              label="Quanto pode ser adiantado"
              options={ADVANCE_EFFECTS.map((value) => ({ value, label: value === "nenhum" ? "Sem" : EFFECT_LABELS[value] }))}
              active={draft.effect}
              onSelect={(value) => setDraft((current) => current && { ...current, effect: value as AdvanceEffect })}
            />
            <span>{EFFECT_HINTS[draft.effect]}</span>
          </div>
          <div className={s.formActions}>
            <LiteActionButton busyLabel="Salvando…" doneLabel="Salva" onAction={save} errorFallback="Não deu para salvar a regra agora." keeps="As outras regras continuam como estavam.">
              Salvar regra
            </LiteActionButton>
            <button type="button" className={s.linkBtn} onClick={() => setDraft(null)}>Cancelar</button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
