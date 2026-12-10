"use client";

/**
 * "Recursos" no visual Lite (25/11): tudo o que liga e desliga para a corretora, só leitura, agrupado em Da
 * plataforma, Da empresa e Por unidade. Cada linha diz o que o recurso faz, quem decide e a situação em texto.
 * "Ajustar" só aparece no que o diretor já pode mudar, levando à seção certa. Nunca mostra valor salvo nem chave.
 */
import Link from "next/link";
import { Ban, Radio, Wrench } from "@/components/icons";

import { LiteResponsiveData, type LiteColumn } from "@/components/lite/data/data";
import page from "@/components/lite/page/lite-page.module.css";
import styles from "@/components/lite/page/lite-sections.module.css";
import { StatusDot } from "@/components/lite/vivo";
import { StatStrip } from "@/features/comercial-lite/comercial-kit";
import { resourceStateLabel, resourceSupportHint, type ResourceEntry, type ResourceGroup } from "@/features/system-settings/resource-catalog";

function columnsFor(group: ResourceGroup): LiteColumn<ResourceEntry>[] {
  const adjustable = group.items.some((item) => item.adjustHref);
  return [
    {
      id: "title",
      label: "Recurso",
      primary: true,
      render: (item) => (
        <span>
          <span className={page.cellTitle}>{item.title}</span>
          <span className={page.cellSub}>{item.detail}</span>
        </span>
      ),
    },
    ...(group.id === "unidade" ? [{ id: "unit", label: "Unidade", secondary: true, nowrap: true, render: (item: ResourceEntry) => item.unitName ?? "" }] : []),
    { id: "decidedBy", label: "Quem decide", nowrap: true, render: (item) => <span className={page.muted}>{item.decidedBy}</span> },
    {
      id: "state",
      label: "Situação",
      nowrap: true,
      phonePriority: "high",
      render: (item) => {
        const hint = resourceSupportHint(item);
        return (
          <span>
            <StatusDot tone={item.enabled ? "success" : "neutral"}>{resourceStateLabel(item.enabled)}</StatusDot>
            {hint ? <span className={page.cellSub}>{hint}</span> : null}
          </span>
        );
      },
    },
    ...(adjustable ? [{
      id: "actions",
      label: "Ajuste",
      nowrap: true,
      render: (item: ResourceEntry) => (item.adjustHref ? <Link href={item.adjustHref} className={page.button} aria-label={`Ajustar ${item.title}`}>Ajustar</Link> : null),
    }] : []),
  ];
}

export function ResourcesLite({ groups }: { groups: ResourceGroup[] }) {
  if (!groups.length) {
    return (
      <div className={styles.empty}>
        <p className={styles.emptyTitle}>Nenhum recurso para mostrar</p>
      </div>
    );
  }
  const items = groups.flatMap((group) => group.items);
  const ligados = items.filter((item) => item.enabled).length;
  return (
    <>
      <StatStrip vivo label="Resumo dos recursos" items={[
        { label: "Ligados", value: ligados, unit: `de ${items.length}`, detail: "recursos em uso na corretora", tone: "blue", icon: <Radio aria-hidden="true" /> },
        { label: "Desligados", value: items.length - ligados, detail: "esperando alguém ligar", tone: "violet", icon: <Ban aria-hidden="true" /> },
        { label: "Você ajusta", value: items.filter((item) => item.adjustHref).length, detail: "com o botão Ajustar", tone: "teal", icon: <Wrench aria-hidden="true" /> },
      ]} />
      {groups.map((group) => {
        const on = group.items.filter((item) => item.enabled).length;
        return (
          <section key={group.id} className={styles.group} aria-labelledby={`resources-${group.id}-title`}>
            <div className={styles.row}>
              <div className={styles.rowText}>
                <h3 id={`resources-${group.id}-title`} className={styles.rowTitle}>{group.title}</h3>
                <p className={styles.rowDescription}><span className="tabular-nums">{on}</span> de <span className="tabular-nums">{group.items.length}</span> ligados</p>
              </div>
            </div>
            <LiteResponsiveData
              caption={`Recursos ${group.title.toLowerCase()}`}
              columns={columnsFor(group)}
              rows={group.items}
              rowKey={(item) => item.id}
              empty={<p className={page.emptyText}>Nenhum recurso neste grupo.</p>}
            />
          </section>
        );
      })}
    </>
  );
}
