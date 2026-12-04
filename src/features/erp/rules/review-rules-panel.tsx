"use client";
/**
 * Gaveta "Conferência obrigatória" (03/12/2026, pedido do diretor): no mesmo padrão das Regras de adiantamento e das
 * Taxas e impostos. O Financeiro cria e aprova sozinho; quando uma destas regras bate, ele só envia para a conferência
 * da Adm e o servidor bloqueia a aprovação direta. Edita o diretor e o Gerente Financeiro.
 */
import { useEffect, useState } from "react";

import { LiteActionButton } from "@/components/lite/controls/action-button";
import { HoldConfirmButton, SegmentedIndicator } from "@/components/lite/vivo";

import { describeReviewConditions, type ReviewKind, type ReviewRule } from "./review-rules";
import { deleteReviewRuleAction, loadReviewRulesAction, saveReviewRuleAction, type ReviewRulesData } from "./review-rules-actions";
import { ErpRulesButton, RuleRow } from "./rules-drawer";
import s from "./rules.module.css";

type KindChoice = "todos" | ReviewKind;
type Draft = { id: string | null; name: string; amount: string; kind: KindChoice; carrierId: string; branchId: string; advanceException: boolean; active: boolean };
const EMPTY_DRAFT: Draft = { id: null, name: "", amount: "", kind: "todos", carrierId: "", branchId: "", advanceException: false, active: true };
const KIND_OPTIONS: Array<{ value: KindChoice; label: string }> = [{ value: "todos", label: "Todos" }, { value: "advance", label: "Adiantamento" }, { value: "broker_commission", label: "Comissão" }];

/** "5.000,00" vira 500000 centavos; vazio vira null (sem limite de valor). */
function parseAmount(text: string): number | null | "invalid" {
  const clean = text.replace(/[^\d,.-]/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".");
  if (!clean) return null;
  const value = Number(clean);
  return Number.isFinite(value) && value > 0 ? Math.round(value * 100) : "invalid";
}

function amountText(cents: number | null) {
  return cents == null ? "" : (cents / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function ReviewRulesButton({ initialCount = 0 }: { initialCount?: number }) {
  const [count, setCount] = useState(initialCount);
  return (
    <ErpRulesButton label="Conferência obrigatória" title="Conferência obrigatória" description="Quando a Adm precisa conferir antes do pagamento." count={count} countNoun={["regra", "regras"]}>
      <ReviewRulesContent onCount={setCount} />
    </ErpRulesButton>
  );
}

function ReviewRulesContent({ onCount }: { onCount: (count: number) => void }) {
  const [data, setData] = useState<ReviewRulesData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let alive = true;
    void loadReviewRulesAction().then((result) => {
      if (!alive) return;
      if (result.ok) {
        setData(result.data);
        onCount(result.data.rules.filter((rule) => rule.active).length);
      } else setError(result.message);
    });
    return () => { alive = false; };
  }, [onCount]);

  if (error) return <p className={`${s.feedback} ${s.feedbackError}`} role="alert">{error}</p>;
  if (!data) return <p className={s.feedback} role="status">Carregando as regras…</p>;

  const apply = (next: ReviewRule[], message: string) => {
    setData({ ...data, rules: next });
    onCount(next.filter((rule) => rule.active).length);
    setNotice({ ok: true, text: message });
  };

  const save = async () => {
    if (!draft) return { ok: false as const, message: "Abra uma regra para salvar." };
    const amount = parseAmount(draft.amount);
    if (amount === "invalid") return { ok: false as const, message: "Confira o valor: use só números, como 5.000,00." };
    const result = await saveReviewRuleAction({
      id: draft.id,
      name: draft.name,
      active: draft.active,
      minAmountCents: amount,
      kinds: draft.kind === "todos" ? [] : [draft.kind],
      carrierId: draft.carrierId || null,
      branchId: draft.branchId || null,
      advanceException: draft.advanceException,
    });
    if (!result.ok) return { ok: false as const, message: result.message };
    apply(result.rules, result.message);
    setDraft(null);
    return { ok: true as const };
  };

  const remove = async (rule: ReviewRule) => {
    const result = await deleteReviewRuleAction(rule.id);
    if (result.ok) apply(result.rules, result.message);
    else setNotice({ ok: false, text: result.message });
  };

  const edit = (rule: ReviewRule) => {
    const c = rule.conditions;
    setNotice(null);
    setDraft({ id: rule.id, name: rule.name, amount: amountText(c.minAmountCents), kind: c.kinds.length === 1 ? c.kinds[0]! : "todos", carrierId: c.carrierId ?? "", branchId: c.branchId ?? "", advanceException: c.advanceException, active: rule.active });
  };

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((current) => current && { ...current, [key]: value });

  return (
    <div className={s.block}>
      <p className={s.intro}>
        O Financeiro cria e aprova o lançamento sozinho. Quando uma regra daqui bate, ele só envia para a conferência da Adm, e a aprovação fica com a Adm ou o diretor. Numa regra, todas as condições escolhidas precisam bater.
      </p>

      {data.rules.length ? (
        <ul className={s.list} aria-label="Regras de conferência obrigatória">
          {data.rules.map((rule) => (
            <RuleRow
              key={rule.id}
              initial={(rule.name || "?").slice(0, 1).toLocaleUpperCase("pt-BR")}
              tone={rule.active ? "blue" : "neutral"}
              title={rule.name}
              sub={`${describeReviewConditions(rule.conditions) || "Sem condição"}${rule.active ? "" : " · desligada"}`}
              effect="Adm confere"
              actions={data.canEdit ? (
                <>
                  <button type="button" className={s.linkBtn} onClick={() => edit(rule)} aria-label={`Editar ${rule.name}`}>Editar</button>
                  <HoldConfirmButton className={s.holdDanger} onConfirm={() => void remove(rule)} holdingLabel="Segure para apagar…" tone="danger">Segure para apagar</HoldConfirmButton>
                </>
              ) : null}
            />
          ))}
        </ul>
      ) : (
        <p className={s.empty}>Nenhuma regra ainda. O Financeiro aprova todos os lançamentos das solicitações.</p>
      )}

      {notice ? <p className={`${s.feedback} ${notice.ok ? "" : s.feedbackError}`} role="status">{notice.text}</p> : null}

      {data.canEdit && !draft ? (
        <div className={s.formActions}>
          <button type="button" className={s.linkBtn} onClick={() => { setNotice(null); setDraft(EMPTY_DRAFT); }}>+ Nova regra</button>
        </div>
      ) : null}
      {!data.canEdit ? <p className={s.feedback}>Só o diretor e o Gerente Financeiro criam, mudam ou apagam estas regras.</p> : null}

      {draft ? (
        <div className={s.block} aria-label={draft.id ? "Editar regra" : "Nova regra"} role="group">
          <p className={s.blockTitle}>{draft.id ? "Editar regra" : "Nova regra"}</p>
          <label className={s.field}>
            Nome
            <input className={s.select} value={draft.name} maxLength={60} placeholder="Adiantamento acima de 5 mil" onChange={(event) => set("name", event.target.value)} />
          </label>
          <label className={s.field}>
            Valor acima de (R$)
            <input className={`${s.select} tabular-nums`} inputMode="decimal" value={draft.amount} placeholder="Vazio: qualquer valor" onChange={(event) => set("amount", event.target.value)} />
          </label>
          <div className={s.field}>
            Tipo
            <SegmentedIndicator label="Tipo do lançamento" options={KIND_OPTIONS} active={draft.kind} onSelect={(value) => set("kind", value as KindChoice)} />
          </div>
          <label className={s.field}>
            Operadora
            <select className={s.select} value={draft.carrierId} onChange={(event) => set("carrierId", event.target.value)}>
              <option value="">Qualquer operadora</option>
              {data.carriers.map((carrier) => <option key={carrier.id} value={carrier.id}>{carrier.name}</option>)}
            </select>
          </label>
          <label className={s.field}>
            Unidade
            <select className={s.select} value={draft.branchId} onChange={(event) => set("branchId", event.target.value)}>
              <option value="">Qualquer unidade</option>
              {data.branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
            </select>
          </label>
          <div className={s.field}>
            Adiantamento fora da regra ou com exceção
            <SegmentedIndicator
              label="Adiantamento fora da regra ou com exceção"
              options={[{ value: "no", label: "Não importa" }, { value: "yes", label: "Só esses" }]}
              active={draft.advanceException ? "yes" : "no"}
              onSelect={(value) => set("advanceException", value === "yes")}
            />
            <span>Fora da regra de adiantamento ou autorizado por exceção do gerente.</span>
          </div>
          <div className={s.field}>
            Situação
            <SegmentedIndicator
              label="Regra ligada ou desligada"
              options={[{ value: "on", label: "Ligada" }, { value: "off", label: "Desligada" }]}
              active={draft.active ? "on" : "off"}
              onSelect={(value) => set("active", value === "on")}
            />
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
