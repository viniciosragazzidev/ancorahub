"use client";
/**
 * "Regras" no Comercial (30/11/2026): botão do topo da tela e gaveta no padrão da gaveta do lead (ErpPanel). Genérico:
 * cada área (Adiantamentos agora; Comissões, Metas, Incentivos e Repasses depois) passa a lista e o editor como filhos.
 */
import { useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { IconTile, type VivoTone } from "@/components/lite/vivo";
import page from "@/components/lite/page/lite-page.module.css";

import { ErpPanel } from "../ui/erp-kit";
import { useErpSkin } from "../ui/skin-context";
import s from "./rules.module.css";

export function ErpRulesButton({ label: text = "Regras", countNoun = ["regra", "regras"], title, description, count, children, onOpen }: {
  /** Texto do botão (padrão "Regras"; "Taxas e impostos" desde 03/12/2026). */
  label?: string;
  countNoun?: [string, string];
  title: string;
  description?: string;
  /** Quantas regras ativas a área tem (aparece no botão). */
  count?: number;
  /** O conteúdo só monta com a gaveta aberta: carregue dados nele, não na tela. */
  children: ReactNode;
  onOpen?: () => void;
}) {
  const skin = useErpSkin();
  const [open, setOpen] = useState(false);
  const show = () => { setOpen(true); onOpen?.(); };
  const label = <span className={s.trigger}>{text}{count ? <span className={s.count} aria-label={`${count} ${count === 1 ? countNoun[0] : countNoun[1]}`}>{count}</span> : null}</span>;
  const trigger = skin === "lite"
    ? <button type="button" className={page.button} onClick={show}>{label}</button>
    : <Button type="button" variant="outline" onClick={show}>{label}</Button>;
  return <>{trigger}<ErpPanel open={open} onOpenChange={setOpen} title={title} description={description}>{open ? children : null}</ErpPanel></>;
}

/** Uma linha de regra: ícone com a inicial, o alvo, quem vale e o efeito em pílula; ações à direita. */
export function RuleRow({ initial, tone = "blue", title, sub, effect, actions }: {
  initial: string;
  tone?: VivoTone;
  title: ReactNode;
  sub: ReactNode;
  effect: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <li className={s.row}>
      <IconTile tone={tone}><span style={{ fontSize: 13 }}>{initial}</span></IconTile>
      <span className={s.rowText}>
        <span className={s.rowTitle}>{title}</span>
        <span className={s.rowMeta}><span className={s.rowSub}>{sub}</span><span className={s.pill}>{effect}</span></span>
      </span>
      {actions ? <span className={s.rowActions}>{actions}</span> : null}
    </li>
  );
}
