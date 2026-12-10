"use client";

/** Gaveta "Nova prospecção" (quadro NovaProspeccao e Estados › "não dá para gastar mais"). */
import { useRouter } from "next/navigation";
import { useId, useMemo, useState } from "react";

import { LiteActionButton } from "@/components/lite/controls";

import { createCampaignAction } from "../actions";
import { BAIRROS, CREDIT_LIMIT_OPTIONS, estimateCampaign, parseProspectingPrompt, RAMOS, SIZE_LABEL, type CompanySize } from "../core";
import { ChevronDown, CloseIcon } from "./icons";
import { ProspectSheet } from "./sheet";
import s from "./prospeccao.module.css";

const nf = new Intl.NumberFormat("pt-BR");

function Chips({ label, values, options, onChange, addLabel }: { label: string; values: string[]; options: readonly string[]; onChange: (next: string[]) => void; addLabel: string }) {
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const listId = useId();
  const free = options.filter((option) => !values.includes(option));
  function commit(value: string) {
    const match = free.find((option) => option.toLocaleLowerCase("pt-BR") === value.trim().toLocaleLowerCase("pt-BR"));
    if (match) onChange([...values, match]);
    setDraft("");
    setAdding(false);
  }
  return (
    <section className={s.section}>
      <h3 className={s.h3}>{label}</h3>
      <div className={s.chips}>
        {values.map((value) => (
          <span key={value} className={s.chip}>
            {value}
            <button type="button" className={s.chipX} aria-label={`Tirar ${value}`} onClick={() => onChange(values.filter((v) => v !== value))}><CloseIcon size={14} /></button>
          </span>
        ))}
        {adding ? (
          <>
            <input
              autoFocus
              className={`${s.input} ${s.addSelect}`}
              style={{ height: 36, width: 220 }}
              list={listId}
              aria-label={addLabel}
              placeholder="Digite e escolha"
              value={draft}
              onChange={(event) => {
                const next = event.target.value;
                if (free.some((option) => option === next)) commit(next);
                else setDraft(next);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") { event.preventDefault(); commit(draft); }
                if (event.key === "Escape") { event.stopPropagation(); setAdding(false); }
              }}
              onBlur={() => commit(draft)}
            />
            <datalist id={listId}>{free.map((option) => <option key={option} value={option} />)}</datalist>
          </>
        ) : free.length ? (
          <button type="button" className={s.chipAdd} onClick={() => setAdding(true)}>{addLabel}</button>
        ) : null}
      </div>
    </section>
  );
}

export function NovaProspeccaoSheet({ open, onOpenChange, monthLeft }: { open: boolean; onOpenChange: (open: boolean) => void; monthLeft: number }) {
  const router = useRouter();
  const [prompt, setPrompt] = useState("");
  const [parsedOnce, setParsedOnce] = useState(false);
  const [ramos, setRamos] = useState<string[]>([]);
  const [bairros, setBairros] = useState<string[]>([]);
  const [size, setSize] = useState<CompanySize>("5_to_49");
  const [onlyEligible, setOnlyEligible] = useState(true);
  const [creditLimit, setCreditLimit] = useState(200);

  const estimate = useMemo(() => estimateCampaign({ ramos, bairros, size, onlyEligible }, creditLimit), [ramos, bairros, size, onlyEligible, creditLimit]);
  const ready = ramos.length > 0 && bairros.length > 0;
  const tooMuch = ready && estimate.credits > monthLeft;

  function fill() {
    if (!prompt.trim()) return;
    const parsed = parseProspectingPrompt(prompt);
    setRamos(parsed.ramos);
    setBairros(parsed.bairros);
    setSize(parsed.size);
    setParsedOnce(true);
  }

  async function submit() {
    const result = await createCampaignAction({ prompt, ramos, bairros, size, onlyEligible, creditLimit });
    if (!result.ok) return result;
    window.setTimeout(() => {
      onOpenChange(false);
      router.push(`/marketing/prospeccao/${result.id}`);
    }, 700);
    return result;
  }

  return (
    <ProspectSheet open={open} onOpenChange={onOpenChange} label="Nova prospecção" title="Nova prospecção" subtitle="Diga quem você quer encontrar. A Sasá preenche os filtros.">
      <div className={s.body}>
        <label className={s.field}>
          Quem você procura
          <textarea
            className={s.textarea}
            value={prompt}
            placeholder="Clínicas odontológicas e de fisioterapia na Barra e no Recreio, com 5 a 30 funcionários"
            onChange={(event) => setPrompt(event.target.value)}
            onBlur={fill}
            onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); fill(); } }}
          />
        </label>
        <p className={s.hint}>{parsedOnce ? "A Sasá entendeu e preencheu abaixo. Mude o que quiser." : "Escreva e aperte Enter. A Sasá preenche abaixo."}</p>

        <Chips label="Ramos" values={ramos} options={RAMOS.map((r) => r.label)} onChange={setRamos} addLabel="Adicionar ramo" />
        <Chips label="Bairros" values={bairros} options={BAIRROS} onChange={setBairros} addLabel="Adicionar bairro" />

        <section className={s.section}>
          <h3 className={s.h3}>Tamanho da empresa</h3>
          <div role="radiogroup" aria-label="Tamanho da empresa" className={s.segmented}>
            {(Object.keys(SIZE_LABEL) as CompanySize[]).map((key) => (
              <button key={key} type="button" role="radio" aria-checked={size === key} className={s.segment} onClick={() => setSize(key)}>{SIZE_LABEL[key]}</button>
            ))}
          </div>
        </section>

        <button type="button" role="switch" aria-checked={onlyEligible} className={s.switchRow} onClick={() => setOnlyEligible((v) => !v)}>
          <span className={s.switch} aria-hidden="true" />
          <span className={s.switchText}>Só quem pode contratar plano PME<span className={s.small}>CNPJ ativo há 6 meses ou mais, fora MEI sozinho</span></span>
        </button>

        <label className={s.field}>
          Gastar no máximo
          <span className={s.selectWrap}>
            <select className={`${s.input} ${s.select} ${s.num}`} value={creditLimit} onChange={(event) => setCreditLimit(Number(event.target.value))}>
              {CREDIT_LIMIT_OPTIONS.map((n) => <option key={n} value={n}>{n} créditos</option>)}
            </select>
            <ChevronDown />
          </span>
        </label>

        {ready ? (
          <div className={`${s.preview} ${s.num}`}>
            <p className={s.previewBig}>Cerca de {nf.format(estimate.companies)} empresas</p>
            {tooMuch
              ? <p className={`${s.text} ${s.bad}`}>Custa {nf.format(estimate.credits)} créditos e sobram {nf.format(Math.max(0, monthLeft))} no mês.</p>
              : <p className={s.text}>Custo previsto: {nf.format(estimate.credits)} créditos. Sobram {nf.format(monthLeft - estimate.credits)} no mês.</p>}
            <p className={s.small}>{tooMuch ? "Diminua os bairros ou o limite. Buscar empresas fica desligado." : "Ninguém recebe mensagem agora. Você aprova cada empresa antes."}</p>
          </div>
        ) : null}
      </div>
      <div className={s.footer}>
        <button type="button" className={`${s.ghost} ${s.push}`} onClick={() => onOpenChange(false)}>Cancelar</button>
        <LiteActionButton
          buttonClassName={s.w168}
          busyLabel="Criando"
          doneLabel="Criada"
          keeps="Os filtros continuam aqui."
          errorFallback="Não consegui criar a prospecção agora."
          disabled={!ready || tooMuch}
          onAction={submit}
        >
          Buscar empresas
        </LiteActionButton>
      </div>
    </ProspectSheet>
  );
}
