"use client";
/**
 * Vínculo do corretor (30/11/2026): interno ou externo decide quais regras de adiantamento valem para ele. Sem vínculo,
 * só valem as regras para todos os corretores. Muda na hora (sucesso só depois do servidor); sem a migração 0247 o
 * controle avisa e fica parado.
 */
import { useEffect, useState, useTransition } from "react";

import { SegmentedIndicator } from "@/components/lite/vivo";

import { BOND_LABELS, type BrokerBond } from "./advance-rules";
import { loadBrokerBondAction, setBrokerBondAction } from "./advance-rules-actions";
import s from "./rules.module.css";

const OPTIONS = [
  { value: "interno", label: "Interno" },
  { value: "externo", label: "Externo" },
  { value: "", label: "Não definido" },
];

export function BrokerBondControl({ userId, initial, ready, canEdit }: { userId: string; initial: BrokerBond | null; ready: boolean; canEdit: boolean }) {
  const [bond, setBond] = useState<BrokerBond | null>(initial);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  // Falhou: o segmentado volta para o vínculo salvo.
  const [resetKey, setResetKey] = useState(0);

  if (!ready) return <p className={s.note}>O vínculo interno ou externo ainda não está disponível: falta a atualização do banco. Até lá, valem só as regras para todos os corretores.</p>;
  if (!canEdit) return <p className={s.feedback}>{bond ? BOND_LABELS[bond] : "Não definido"}. Só a direção e a gestão mudam o vínculo.</p>;

  const pick = (value: string) => {
    const next = value === "interno" || value === "externo" ? value : null;
    if (next === bond || pending) return;
    startTransition(async () => {
      const result = await setBrokerBondAction({ userId, bond: next });
      if (result.ok) {
        setBond(result.bond);
        setMessage({ ok: true, text: result.message });
      } else {
        setMessage({ ok: false, text: result.message });
        setResetKey((value) => value + 1);
      }
    });
  };

  return (
    <div className={s.block}>
      <SegmentedIndicator key={resetKey} label="Vínculo do corretor" options={OPTIONS} active={bond ?? ""} onSelect={pick} />
      <p className={`${s.feedback} ${message && !message.ok ? s.feedbackError : ""}`} role="status" aria-live="polite">
        {pending ? "Salvando…" : message ? message.text : bond ? "Decide quais regras de adiantamento valem para ele." : "Sem vínculo, só valem as regras para todos os corretores."}
      </p>
    </div>
  );
}

/** Mesma peça para a gaveta do membro: busca o vínculo quando monta. */
export function BrokerBondLazy({ userId }: { userId: string }) {
  const [state, setState] = useState<{ value: BrokerBond | null; ready: boolean; canEdit: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void loadBrokerBondAction(userId).then((result) => {
      if (!alive) return;
      if (result.ok) setState({ value: result.value, ready: result.ready, canEdit: result.canEdit });
      else setError(result.message);
    });
    return () => { alive = false; };
  }, [userId]);
  if (error) return <p className={`${s.feedback} ${s.feedbackError}`}>{error}</p>;
  if (!state) return <p className={s.feedback} role="status">Carregando o vínculo…</p>;
  return <BrokerBondControl userId={userId} initial={state.value} ready={state.ready} canEdit={state.canEdit} />;
}
