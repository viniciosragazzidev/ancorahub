"use client";

/**
 * Alertas da IA (/ia/alertas), 1:1 com o artifact "Crescimento: IA acompanhar" (29/11/2026): faixa com abertos,
 * críticos e resolvidos, tabela com abas Abertos e Resolvidos e a gaveta com "O que aconteceu" e "O que fazer".
 * Resolver só vale para alerta gravado (o calculado some sozinho) e confirma depois do servidor (FEEDBACK.md, nível 1).
 */
import { useMemo, useState } from "react";
import Link from "next/link";

import { PlSheet } from "@/app/(dashboard)/leads/distribuicao/plantao/_components/plantoes-1a1-kit";
import { LiteActionButton, LiteMenu } from "@/components/lite/controls";
import { ActionNoticeLine, useActionNotice } from "@/components/lite/feedback/action-notice";
import { formatLiteDate } from "@/components/lite/format/date";
import { ScrollArea } from "@/components/ui/scroll-area";
import { FilterTabs } from "@/features/comercial-lite/comercial-kit";
import cm from "@/features/comercial-lite/comercial-1a1.module.css";
import { acknowledgeAlertAction } from "@/features/ai-qualification/actions";
import { alertLevelView, alertsForTab, alertTitle, alertWhatToDo, canResolveAlert, isOpenAlert, toAlertRow, type AlertRow, type AlertTab } from "@/features/ai-qualification/alerts-view";
import { cn } from "@/lib/utils";

import ia from "../../_components/ia-1a1.module.css";
import { IaBadge, IaStrip } from "../../_components/ia-kit";

export type AlertsServices = { resolve: (id: string) => Promise<AlertRow[]> };

const defaultServices: AlertsServices = {
  resolve: async (id) => (await acknowledgeAlertAction(id)).map(toAlertRow),
};

const COLUMNS = "120px minmax(0, 1fr) 140px 36px";

function since(value: string | null) {
  return formatLiteDate(value, { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }, "Sem data");
}

function LevelBadge({ level }: { level: string }) {
  const view = alertLevelView(level);
  return <IaBadge tone={view.tone}>{view.label}</IaBadge>;
}

export function AlertsWorkspace({ initialRows, services = defaultServices }: { initialRows: AlertRow[]; services?: AlertsServices }) {
  const [rows, setRows] = useState(initialRows);
  const [tab, setTab] = useState<AlertTab>("open");
  const [openId, setOpenId] = useState<string | null>(null);
  // Resolvido pela gaveta: o botão fica lá mostrando "Alerta resolvido" até a gaveta fechar.
  const [resolvedHere, setResolvedHere] = useState<string | null>(null);
  const notice = useActionNotice();

  const openRows = rows.filter(isOpenAlert);
  const openCount = openRows.length;
  const criticalCount = openRows.filter((row) => row.level === "critical").length;
  const visible = useMemo(() => alertsForTab(rows, tab), [rows, tab]);
  const open = openId ? rows.find((row) => row.id === openId) ?? null : null;

  const resolve = async (row: AlertRow) => {
    const updated = await services.resolve(row.id);
    setRows(updated);
  };

  const resolveFromMenu = async (row: AlertRow) => {
    notice.tap();
    try {
      await resolve(row);
      notice.succeed(`${alertTitle(row.alertType)}: resolvido.`);
    } catch (error) {
      notice.fail(error, { fallback: "Não deu para resolver o alerta agora.", keeps: "O alerta continua aberto.", retry: () => void resolveFromMenu(row) });
    }
  };

  const menu = (row: AlertRow) => (
    <LiteMenu
      label={`Ações do alerta ${alertTitle(row.alertType)}`}
      items={[
        row.href ? { id: "open", label: "Abrir", href: row.href } : { id: "open", label: "Abrir", onSelect: () => setOpenId(row.id) },
        ...(canResolveAlert(row) ? [{ id: "resolve", label: "Resolver", onSelect: () => void resolveFromMenu(row) }] : []),
      ]}
    />
  );

  const empty = (
    <div className={cm.empty}>
      <p className={cm.emptyTitle}>{tab === "open" ? "Nenhum alerta aberto" : "Nenhum alerta resolvido ainda"}</p>
      <p className={cm.emptyText}>{tab === "open" ? "A IA e a fila estão em dia." : "Quando um alerta for resolvido, ele aparece aqui."}</p>
    </div>
  );

  const canResolveOpen = open ? canResolveAlert(open) || resolvedHere === open.id : false;

  return (
    <>
      <IaStrip items={[
        { label: "Abertos", value: openCount, detail: "precisam de você" },
        { label: "Críticos", value: criticalCount, detail: "entre os abertos" },
        { label: "Resolvidos", value: rows.length - openCount, detail: "até agora" },
      ]} />

      <section className={cm.card} aria-label="Alertas da IA">
        <div className={ia.tabsTop}>
          <FilterTabs<AlertTab> label="Situação" value={tab} onChange={setTab} items={[
            { value: "open", label: "Abertos", count: openCount },
            { value: "resolved", label: "Resolvidos", count: rows.length - openCount },
          ]} />
        </div>
        <div className={ia.noteRow}><ActionNoticeLine notice={notice.notice} /></div>
        <div className={cm.desktopOnly}>
          <ScrollArea orientation="horizontal">
            <div role="table" aria-label="Alertas da IA">
              <div className={cn(cm.row, cm.th)} role="row" style={{ gridTemplateColumns: COLUMNS }}>
                <span role="columnheader">Gravidade</span><span role="columnheader">O que aconteceu</span><span role="columnheader" className={cm.right}>Desde</span><span role="columnheader"><span className="sr-only">Ações</span></span>
              </div>
              {visible.length ? visible.map((row) => (
                <div
                  key={row.id}
                  className={cn(cm.row, !isOpenAlert(row) && ia.dim)}
                  role="row"
                  tabIndex={0}
                  style={{ gridTemplateColumns: COLUMNS, paddingTop: 16, paddingBottom: 16 }}
                  onClick={() => setOpenId(row.id)}
                  onKeyDown={(event) => { if (event.key === "Enter" && event.target === event.currentTarget) setOpenId(row.id); }}
                >
                  <span role="cell"><LevelBadge level={row.level} /></span>
                  <span role="cell" style={{ minWidth: 0 }}>
                    <span className={cm.t1} style={{ whiteSpace: "normal" }}>{alertTitle(row.alertType)}</span>
                    <span className={cn(cm.sub, ia.clamp2)} style={{ marginTop: 2 }}>{row.message}</span>
                  </span>
                  <span role="cell" className={cn(cm.right, cm.num)}>{since(row.createdAt)}</span>
                  <span role="cell" onClick={(event) => event.stopPropagation()}>{menu(row)}</span>
                </div>
              )) : empty}
            </div>
          </ScrollArea>
        </div>
        <div className={cm.mobileOnly}>
          {visible.map((row) => (
            <button key={row.id} type="button" className={cn(cm.mRow, ia.mButton, ia.mStack, !isOpenAlert(row) && ia.dim)} onClick={() => setOpenId(row.id)}>
              <span className={ia.mCol}>
                <span className={ia.mTop}><LevelBadge level={row.level} />{since(row.createdAt)}</span>
                <span className={cm.t1} style={{ whiteSpace: "normal" }}>{alertTitle(row.alertType)}</span>
                <span className={ia.mText}>{row.message}</span>
              </span>
            </button>
          ))}
          {visible.length ? null : empty}
        </div>
        <p className={ia.footNote}>Os alertas calculados somem sozinhos quando o problema acaba.</p>
      </section>

      <PlSheet
        open={Boolean(open)}
        onOpenChange={(value) => { if (!value) { setOpenId(null); setResolvedHere(null); } }}
        title={open ? alertTitle(open.alertType) : "Alerta"}
        description={open ? `Desde ${since(open.createdAt)}` : undefined}
        badges={open ? <LevelBadge level={open.level} /> : null}
        footer={open && (open.href || canResolveOpen) ? (
          <>
            {open.href ? <Link href={open.href} className={cn(cm.pill, cm.primary, ia.footGrow)}>Abrir</Link> : null}
            {canResolveOpen ? (
              <LiteActionButton
                className={open.href ? undefined : ia.footGrow}
                tone={open.href ? "secondary" : "primary"}
                busyLabel="Resolvendo…"
                doneLabel="Alerta resolvido"
                keeps="O alerta continua aberto."
                errorFallback="Não deu para resolver o alerta agora."
                onAction={async () => { await resolve(open); setResolvedHere(open.id); }}
              >
                Resolver
              </LiteActionButton>
            ) : null}
          </>
        ) : undefined}
      >
        {open ? (
          <>
            <section className={ia.block}>
              <h3 className={ia.bt}>O que aconteceu</h3>
              <p className={ia.bx}>{open.message}</p>
              {open.live ? <p className={ia.bm}>Some sozinho quando o problema acabar.</p> : null}
              {!isOpenAlert(open) && open.resolvedAt ? <p className={ia.bm}>Resolvido em {since(open.resolvedAt)}.</p> : null}
            </section>
            <section className={ia.block}>
              <h3 className={ia.bt}>O que fazer</h3>
              <p className={ia.bx}>{alertWhatToDo(open)}</p>
            </section>
          </>
        ) : null}
      </PlSheet>
    </>
  );
}
