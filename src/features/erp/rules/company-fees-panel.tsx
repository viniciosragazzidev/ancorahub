"use client";
/**
 * Gaveta "Taxas e impostos" (03/12/2026, pedido do diretor): no mesmo padrão das Regras de adiantamento. Lista das
 * taxas da empresa (ISS, PIS, COFINS, IR, taxa administrativa…) e o editor (diretor e Gerente Financeiro). Cada taxa
 * diz sobre o que incide; o painel da solicitação mostra quanto fica com a empresa.
 */
import { useEffect, useMemo, useState } from "react";

import { LiteActionButton } from "@/components/lite/controls/action-button";
import { HoldConfirmButton, SegmentedIndicator } from "@/components/lite/vivo";

import { FEE_BASES, FEE_BASE_HINTS, FEE_BASE_LABELS, FEE_KINDS, FEE_KIND_LABELS, feeValueLabel, orderCompanyFees, type CompanyFee, type FeeBase, type FeeKind } from "./company-fees";
import { deleteCompanyFeeAction, loadCompanyFeesAction, saveCompanyFeeAction, type CompanyFeesData } from "./company-fees-actions";
import { ErpRulesButton, RuleRow } from "./rules-drawer";
import s from "./rules.module.css";

type Draft = { id: string | null; name: string; kind: FeeKind; value: string; base: FeeBase; carrierId: string; active: boolean };
const EMPTY_DRAFT: Draft = { id: null, name: "", kind: "percent", value: "", base: "comissao_operadora", carrierId: "", active: true };
const BASE_SHORT: Record<FeeBase, string> = { comissao_operadora: "Comissão", valor_venda: "Venda", pagamento_corretor: "Corretor" };

/** "5,5" vira 5.5 (percentual) ou 550 centavos (valor fixo). */
function parseValue(kind: FeeKind, text: string): number | null {
  const clean = text.replace(/[^\d,.-]/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".");
  const value = Number(clean);
  if (!clean || !Number.isFinite(value) || value <= 0) return null;
  return kind === "fixed" ? Math.round(value * 100) : value;
}

function valueText(fee: CompanyFee) {
  const value = fee.kind === "fixed" ? fee.value / 100 : fee.value;
  return value.toLocaleString("pt-BR", { maximumFractionDigits: 2, minimumFractionDigits: fee.kind === "fixed" ? 2 : 0 });
}

export function CompanyFeesButton({ initialCount = 0 }: { initialCount?: number }) {
  const [count, setCount] = useState(initialCount);
  return (
    <ErpRulesButton label="Taxas e impostos" title="Taxas e impostos" description="Quanto do valor fica com a empresa depois das taxas." count={count} countNoun={["taxa", "taxas"]}>
      <CompanyFeesContent onCount={setCount} />
    </ErpRulesButton>
  );
}

function CompanyFeesContent({ onCount }: { onCount: (count: number) => void }) {
  const [data, setData] = useState<CompanyFeesData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let alive = true;
    void loadCompanyFeesAction().then((result) => {
      if (!alive) return;
      if (result.ok) {
        setData(result.data);
        onCount(result.data.fees.filter((fee) => fee.active).length);
      } else setError(result.message);
    });
    return () => { alive = false; };
  }, [onCount]);

  const fees = useMemo(() => orderCompanyFees(data?.fees ?? []), [data]);

  if (error) return <p className={`${s.feedback} ${s.feedbackError}`} role="alert">{error}</p>;
  if (!data) return <p className={s.feedback} role="status">Carregando as taxas…</p>;

  const apply = (next: CompanyFee[], message: string) => {
    setData({ ...data, fees: next });
    onCount(next.filter((fee) => fee.active).length);
    setNotice({ ok: true, text: message });
  };

  const save = async () => {
    if (!draft) return { ok: false as const, message: "Abra uma taxa para salvar." };
    const value = parseValue(draft.kind, draft.value);
    if (value == null) return { ok: false as const, message: "Informe o valor da taxa." };
    const result = await saveCompanyFeeAction({ id: draft.id, name: draft.name, kind: draft.kind, value, base: draft.base, carrierId: draft.carrierId || null, active: draft.active });
    if (!result.ok) return { ok: false as const, message: result.message };
    apply(result.fees, result.message);
    setDraft(null);
    return { ok: true as const };
  };

  const remove = async (fee: CompanyFee) => {
    const result = await deleteCompanyFeeAction(fee.id);
    if (result.ok) apply(result.fees, result.message);
    else setNotice({ ok: false, text: result.message });
  };

  const edit = (fee: CompanyFee) => { setNotice(null); setDraft({ id: fee.id, name: fee.name, kind: fee.kind, value: valueText(fee), base: fee.base, carrierId: fee.carrierId ?? "", active: fee.active }); };

  return (
    <div className={s.block}>
      <p className={s.intro}>
        Cada taxa sai de uma base: a comissão que a operadora paga à empresa, o valor da venda ou o pagamento ao corretor. Fica com a empresa a comissão da operadora menos as taxas e o pagamento ao corretor.
      </p>

      {fees.length ? (
        <ul className={s.list} aria-label="Taxas e impostos">
          {fees.map((fee) => (
            <RuleRow
              key={fee.id}
              initial={(fee.name || "?").slice(0, 1).toLocaleUpperCase("pt-BR")}
              tone={fee.active ? "blue" : "neutral"}
              title={fee.name}
              sub={`Sobre ${FEE_BASE_LABELS[fee.base].toLowerCase()} · ${fee.carrierName ?? "empresa toda"}${fee.active ? "" : " · desligada"}`}
              effect={feeValueLabel(fee)}
              actions={data.canEdit ? (
                <>
                  <button type="button" className={s.linkBtn} onClick={() => edit(fee)} aria-label={`Editar ${fee.name}`}>Editar</button>
                  <HoldConfirmButton className={s.holdDanger} onConfirm={() => void remove(fee)} holdingLabel="Segure para apagar…" tone="danger">Segure para apagar</HoldConfirmButton>
                </>
              ) : null}
            />
          ))}
        </ul>
      ) : (
        <p className={s.empty}>Nenhuma taxa ainda. Tudo o que a operadora paga, menos o corretor, conta como da empresa.</p>
      )}

      {notice ? <p className={`${s.feedback} ${notice.ok ? "" : s.feedbackError}`} role="status">{notice.text}</p> : null}

      {data.canEdit && !draft ? (
        <div className={s.formActions}>
          <button type="button" className={s.linkBtn} onClick={() => { setNotice(null); setDraft(EMPTY_DRAFT); }}>+ Nova taxa</button>
        </div>
      ) : null}
      {!data.canEdit ? <p className={s.feedback}>Só o diretor e o Gerente Financeiro criam, mudam ou apagam taxas.</p> : null}

      {draft ? (
        <div className={s.block} aria-label={draft.id ? "Editar taxa" : "Nova taxa"} role="group">
          <p className={s.blockTitle}>{draft.id ? "Editar taxa" : "Nova taxa"}</p>
          <label className={s.field}>
            Nome
            <input className={s.select} value={draft.name} maxLength={60} placeholder="ISS, PIS, COFINS, IR, taxa administrativa" onChange={(event) => { const value = event.target.value; setDraft((current) => current && { ...current, name: value }); }} />
          </label>
          <div className={s.field}>
            Tipo
            <SegmentedIndicator
              label="Tipo da taxa"
              options={FEE_KINDS.map((value) => ({ value, label: FEE_KIND_LABELS[value] }))}
              active={draft.kind}
              onSelect={(value) => setDraft((current) => current && { ...current, kind: value as FeeKind })}
            />
          </div>
          <label className={s.field}>
            {draft.kind === "percent" ? "Percentual (%)" : "Valor (R$)"}
            <input className={`${s.select} tabular-nums`} inputMode="decimal" value={draft.value} placeholder={draft.kind === "percent" ? "5" : "12,00"} onChange={(event) => { const value = event.target.value; setDraft((current) => current && { ...current, value }); }} />
          </label>
          <div className={s.field}>
            Sobre o que incide
            <SegmentedIndicator
              label="Base da taxa"
              options={FEE_BASES.map((value) => ({ value, label: BASE_SHORT[value] }))}
              active={draft.base}
              onSelect={(value) => setDraft((current) => current && { ...current, base: value as FeeBase })}
            />
            <span>{FEE_BASE_HINTS[draft.base]}</span>
          </div>
          <label className={s.field}>
            Operadora
            <select className={s.select} value={draft.carrierId} onChange={(event) => { const value = event.target.value; setDraft((current) => current && { ...current, carrierId: value }); }}>
              <option value="">Empresa toda</option>
              {data.carriers.map((carrier) => <option key={carrier.id} value={carrier.id}>{carrier.name}</option>)}
            </select>
          </label>
          <div className={s.field}>
            Situação
            <SegmentedIndicator
              label="Taxa ligada ou desligada"
              options={[{ value: "on", label: "Ligada" }, { value: "off", label: "Desligada" }]}
              active={draft.active ? "on" : "off"}
              onSelect={(value) => setDraft((current) => current && { ...current, active: value === "on" })}
            />
          </div>
          <div className={s.formActions}>
            <LiteActionButton busyLabel="Salvando…" doneLabel="Salva" onAction={save} errorFallback="Não deu para salvar a taxa agora." keeps="As outras taxas continuam como estavam.">
              Salvar taxa
            </LiteActionButton>
            <button type="button" className={s.linkBtn} onClick={() => setDraft(null)}>Cancelar</button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
