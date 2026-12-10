"use client";

/**
 * Financeiro › Produção (02/12/2026): tabela da produção do mês por corretor, painel da linha (vincular ao corretor)
 * e o painel "Importar planilha" (arquivo, prévia com o corretor de cada código, confirmação). Nada é gravado na
 * prévia; a importação só confirma depois do servidor.
 */
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Search } from "@/components/icons";

import { LiteActionButton, LiteFilterChips, LiteSelect } from "@/components/lite/controls";
import { LitePagination, useLitePages } from "@/components/lite/data/pagination";
import form from "@/components/lite/page/lite-form.module.css";
import page from "@/components/lite/page/lite-page.module.css";
import { formatCents } from "../contracts";
import type { ProductionData, ProductionEntryView } from "../production";
import { applyProductionImportAction, linkProductionByCodeAction, linkProductionEntryAction, previewProductionImportAction } from "../production-actions";
import { groupProductionBySupervisor, mergeProductionWithDuty, PRODUCTION_MATCH_LABELS, previousCompetence, type ProductionMatchKind } from "../production-import";
import { ProductionDuty } from "./production-duty";
import { ProductionSupervisors } from "./production-supervisors";
import styles from "./production-duty.module.css";
import { ErpCell, ErpList, ErpMonthFilter, ErpNote, ErpPanel, ErpStatus, ErpToolbar, useUrlPanel, type ErpColumn } from "../ui/erp-kit";
import { competenceOptions, formatCompetence, formatInstant, plural } from "../ui/format";

type Ready = Extract<ProductionData, { ready: true }>;
type Person = Ready["people"][number];
type Preview = Extract<Awaited<ReturnType<typeof previewProductionImportAction>>, { ok: true }>["data"];

const NO_LINK = "__none__";

function personOptions(people: Person[]) {
  return [
    { value: NO_LINK, label: "Sem vínculo" },
    ...people.map((person) => ({ value: person.id, label: person.active ? person.name : `${person.name} (inativo)` })),
  ];
}

export function ProductionWorkspace({ data }: { data: Ready }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [onlyUnlinked, setOnlyUnlinked] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [view, setView] = useState<"corretores" | "supervisores" | "plantoes">("corretores");
  const importPanel = useUrlPanel("importar");

  const unlinked = data.entries.filter((entry) => !entry.brokerId).length;
  const rows = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("pt-BR");
    return data.entries.filter((entry) => (!onlyUnlinked || !entry.brokerId)
      && (!needle || [entry.brokerName, entry.fileName, entry.code, entry.supervisorName].some((value) => value?.toLocaleLowerCase("pt-BR").includes(needle))));
  }, [data.entries, onlyUnlinked, query]);
  const open = data.entries.find((entry) => entry.id === openId) ?? null;
  const { pageRows, pagination, reset } = useLitePages(rows, 15);
  const dutyRows = useMemo(() => mergeProductionWithDuty(data.entries, data.duty), [data.entries, data.duty]);
  const supervisorGroups = useMemo(() => groupProductionBySupervisor(data.entries, data.duty), [data.entries, data.duty]);
  const totalMonthly = useMemo(() => data.entries.reduce((sum, entry) => sum + entry.monthlyCents, 0), [data.entries]);

  const columns: ErpColumn<ProductionEntryView>[] = [
    {
      id: "broker", label: "Corretor", primary: true,
      render: (entry) => <ErpCell title={entry.brokerName ?? entry.fileName} sub={entry.brokerName ? `Código ${entry.code}` : <>Código {entry.code} · <ErpStatus tone="warning">Sem vínculo</ErpStatus></>} />,
    },
    { id: "supervisor", label: "Supervisor", nowrap: true, phonePriority: "low", render: (entry) => entry.supervisorName ?? <span className={page.muted}>Sem supervisor</span> },
    { id: "monthly", label: "Mensalidades", numeric: true, render: (entry) => formatCents(entry.monthlyCents) },
    { id: "contracts", label: "Contratos", numeric: true, render: (entry) => entry.contracts.toLocaleString("pt-BR") },
    { id: "lives", label: "Vidas", numeric: true, render: (entry) => entry.lives.toLocaleString("pt-BR") },
  ];

  return <>
    <ErpToolbar>
      <ErpMonthFilter label="Mês" value={data.competence} current={previousCompetence()} allLabel={null} />
      <label className={page.search}>
        <Search aria-hidden="true" size={18} className={page.searchIcon} />
        <input type="search" className={page.searchInput} aria-label="Buscar corretor, código ou supervisor" placeholder="Buscar corretor, código ou supervisor" value={query} onChange={(event) => { setQuery(event.target.value); reset(); }} />
      </label>
    </ErpToolbar>
    <div className={styles.views}>
      <div role="group" aria-label="Visão" className={page.countTabs}>
        <button type="button" className={page.countTab} data-active={view === "corretores" ? "true" : undefined} aria-pressed={view === "corretores"} onClick={() => setView("corretores")}>Por corretor <span className={styles.viewCount}>{data.entries.length}</span></button>
        <button type="button" className={page.countTab} data-active={view === "supervisores" ? "true" : undefined} aria-pressed={view === "supervisores"} onClick={() => setView("supervisores")}>Por supervisor <span className={styles.viewCount}>{supervisorGroups.length}</span></button>
        <button type="button" className={page.countTab} data-active={view === "plantoes" ? "true" : undefined} aria-pressed={view === "plantoes"} onClick={() => setView("plantoes")}>Produção x plantões <span className={styles.viewCount}>{dutyRows.length}</span></button>
      </div>
    </div>
    {view === "supervisores" ? <ProductionSupervisors groups={supervisorGroups} competence={data.competence} query={query} /> : view === "plantoes" ? <ProductionDuty rows={dutyRows} totalMonthlyCents={totalMonthly} competence={data.competence} query={query} error={data.dutyError} /> : <>
    {unlinked ? <div className={styles.controls}>
      <LiteFilterChips label="Vínculo" active={[onlyUnlinked ? "sem" : "todos"]} onToggle={(id) => { setOnlyUnlinked(id === "sem"); reset(); }} chips={[{ id: "todos", label: "Todos", count: data.entries.length }, { id: "sem", label: "Sem vínculo", count: unlinked }]} />
      {data.canImport && data.linkableByCode ? <LiteActionButton
        size="sm"
        tone="secondary"
        busyLabel="Vinculando…"
        doneLabel="Vinculados pelo código"
        keeps="Os vínculos que já existiam continuam iguais."
        aria-label={`Vincular pelo código ${data.linkableByCode} ${data.linkableByCode === 1 ? "linha sem vínculo" : "linhas sem vínculo"}`}
        onAction={async () => {
          const result = await linkProductionByCodeAction(data.competence);
          if (!result.ok) return { ok: false, error: result.message };
          router.refresh();
          return { ok: true };
        }}
      >
        Vincular pelo código ({data.linkableByCode})
      </LiteActionButton> : null}
    </div> : null}
    <ErpList
      title="Produção por corretor"
      description={data.lastImport ? `Planilha ${data.lastImport.fileName}, enviada em ${formatInstant(data.lastImport.createdAt)}${data.lastImport.createdByName ? ` por ${data.lastImport.createdByName}` : ""}.` : undefined}
      columns={columns}
      rows={pageRows}
      rowKey={(entry) => entry.id}
      onRowOpen={(entry) => setOpenId(entry.id)}
      count={rows.length}
      countLabel={["corretor", "corretores"]}
      emptyTitle={data.entries.length ? "Ninguém com esse filtro" : `Sem produção em ${formatCompetence(data.competence, "long")}`}
      emptyText={data.entries.length ? "Limpe a busca ou o filtro de vínculo." : data.canImport ? "Use Importar planilha para trazer a produção do mês." : "A produção aparece aqui depois que o financeiro importar a planilha."}
      footer={<LitePagination label="Páginas da produção por corretor" itemNoun="corretores" {...pagination} />}
    />
    </>}

    <ErpPanel open={open !== null} onOpenChange={(next) => { if (!next) setOpenId(null); }} title={open?.brokerName ?? open?.fileName ?? "Produção"} description={open ? `${formatCompetence(data.competence, "long")} · código ${open.code}` : undefined}>
      {open ? <EntryDetails key={open.id} entry={open} people={data.people} canLink={data.canImport} onDone={() => setOpenId(null)} /> : null}
    </ErpPanel>

    {data.canImport ? <ErpPanel open={importPanel.open} onOpenChange={(next) => { if (!next) importPanel.close(); }} title="Importar planilha de produção" description="CSV com código, nome, mensalidades, contratos e vidas de cada corretor">
      {importPanel.open ? <ImportFlow defaultCompetence={data.competence} /> : null}
    </ErpPanel> : null}
  </>;
}

function EntryDetails({ entry, people, canLink, onDone }: { entry: ProductionEntryView; people: Person[]; canLink: boolean; onDone: () => void }) {
  const router = useRouter();
  const [brokerId, setBrokerId] = useState(entry.brokerId ?? NO_LINK);
  const changed = (brokerId === NO_LINK ? null : brokerId) !== entry.brokerId;
  return <>
    <dl className={form.summary}>
      <dt>Nome na planilha</dt><dd>{entry.fileName}</dd>
      <dt>Código</dt><dd>{entry.code}</dd>
      <dt>Supervisor</dt><dd>{entry.supervisorName ? `${entry.supervisorName}${entry.supervisorCode ? ` (${entry.supervisorCode})` : ""}` : "Sem supervisor"}</dd>
      <dt>Mensalidades</dt><dd>{formatCents(entry.monthlyCents)}</dd>
      <dt>Taxas</dt><dd>{formatCents(entry.taxesCents)}</dd>
      <dt>Contratos</dt><dd>{entry.contracts.toLocaleString("pt-BR")}</dd>
      <dt>Vidas</dt><dd>{entry.lives.toLocaleString("pt-BR")}</dd>
    </dl>
    {canLink ? <>
      <LiteSelect label="Corretor no sistema" value={brokerId} onChange={setBrokerId} options={personOptions(people)} searchPlaceholder="Buscar corretor" />
      <ErpNote>O código {entry.code} fica ligado a este corretor e os próximos meses já chegam vinculados.</ErpNote>
      <LiteActionButton
        busyLabel="Salvando…"
        doneLabel="Vínculo salvo"
        keeps="O vínculo anterior continua valendo."
        disabled={!changed}
        onAction={async () => {
          const result = await linkProductionEntryAction(entry.id, brokerId === NO_LINK ? null : brokerId);
          if (!result.ok) return { ok: false, error: result.message };
          router.refresh();
          return { ok: true };
        }}
        onDone={() => window.setTimeout(onDone, 700)}
      >
        Salvar vínculo
      </LiteActionButton>
    </> : <ErpNote>{entry.brokerName ? `Produção de ${entry.brokerName}.` : "Linha ainda sem corretor do sistema."}</ErpNote>}
  </>;
}

function matchLabel(kind: ProductionMatchKind) {
  return kind ? PRODUCTION_MATCH_LABELS[kind] : null;
}

function ImportFlow({ defaultCompetence }: { defaultCompetence: string }) {
  const router = useRouter();
  const [competence, setCompetence] = useState(defaultCompetence);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [links, setLinks] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function loadPreview() {
    if (!file) { setError("Escolha o arquivo CSV."); return; }
    setLoading(true);
    setError("");
    const body = new FormData();
    body.set("file", file);
    body.set("competence", competence);
    const result = await previewProductionImportAction(body);
    setLoading(false);
    if (!result.ok) { setError(`${result.message} Nada foi gravado.`); setPreview(null); return; }
    setPreview(result.data);
    setLinks(Object.fromEntries(result.data.rows.map((row) => [row.code, row.brokerId ?? NO_LINK])));
  }

  if (!preview) {
    return <>
      <LiteSelect label="Mês da produção" value={competence} onChange={setCompetence} options={competenceOptions(previousCompetence(), 12, 1).map((option) => ({ value: option.value, label: option.label }))} />
      <label className={form.field}>
        <span className={form.label}>Arquivo CSV</span>
        <input className={form.input} type="file" accept=".csv,text/csv,.txt" onChange={(event) => { setFile(event.target.files?.[0] ?? null); setError(""); }} />
        <span className={form.hint}>No Excel ou no Google Planilhas: Arquivo › Fazer download › CSV.</span>
      </label>
      {error ? <p className={page.muted} role="alert">{error}</p> : null}
      <button type="button" className={page.primaryButton} onClick={() => void loadPreview()} disabled={loading || !file}>{loading ? "Lendo a planilha…" : "Ver prévia"}</button>
    </>;
  }

  const linkedCount = preview.rows.filter((row) => links[row.code] && links[row.code] !== NO_LINK).length;
  const total = preview.rows.reduce((sum, row) => sum + row.monthlyCents, 0);
  const options = personOptions(preview.people);

  return <>
    <p className={page.cellTitle}>{plural(preview.rows.length, "corretor", "corretores")} em {formatCompetence(preview.competence, "long")} · {formatCents(total)}</p>
    <ErpNote>{linkedCount} {linkedCount === 1 ? "vinculado" : "vinculados"} a um corretor do sistema, {preview.rows.length - linkedCount} sem vínculo. Confira e escolha o corretor dos que ficaram sem; dá para vincular depois também.</ErpNote>
    {preview.replaces ? <p className={page.muted} role="status">Este mês já tem uma planilha ({preview.replaces.fileName}, {plural(preview.replaces.rowCount, "linha", "linhas")}). Importar substitui a produção de {formatCompetence(preview.competence, "long")}.</p> : null}
    <ul className={form.form} style={{ listStyle: "none", margin: 0, padding: 0 }}>
      {preview.rows.map((row) => {
        const current = links[row.code] ?? NO_LINK;
        const label = current !== NO_LINK && current === row.brokerId ? matchLabel(row.matchKind) : null;
        return <li key={row.code} className={page.group}>
          <span>
            <span className={page.cellTitle}>{row.name}</span>
            <span className={page.cellSub}>Código {row.code} · {formatCents(row.monthlyCents)} · {plural(row.contracts, "contrato", "contratos")} · {plural(row.lives, "vida", "vidas")}{label ? ` · ${label}` : ""}</span>
          </span>
          <LiteSelect label={`Corretor de ${row.name}`} hideLabel value={current} onChange={(value) => setLinks((existing) => ({ ...existing, [row.code]: value }))} options={options} searchPlaceholder="Buscar corretor" />
        </li>;
      })}
    </ul>
    {error ? <p className={page.muted} role="alert">{error}</p> : null}
    <div className={form.actions}>
      <button type="button" className={page.button} onClick={() => { setPreview(null); setError(""); }}>Trocar arquivo</button>
      <LiteActionButton
        busyLabel="Importando…"
        doneLabel="Produção importada"
        keeps="A produção que já estava no mês continua como era."
        confirmSound
        onAction={async () => {
          if (!file) return { ok: false, error: "Escolha o arquivo de novo." };
          const body = new FormData();
          body.set("file", file);
          body.set("competence", preview.competence);
          body.set("links", JSON.stringify(Object.fromEntries(Object.entries(links).map(([code, value]) => [code, value === NO_LINK ? null : value]))));
          const result = await applyProductionImportAction(body);
          if (!result.ok) return { ok: false, error: result.message };
          return { ok: true };
        }}
        // Abre o mês importado (sem o painel), já com os números novos.
        onDone={() => window.setTimeout(() => router.replace(`/financeiro/producao?competence=${preview.competence}`, { scroll: false }), 900)}
      >
        Importar {plural(preview.rows.length, "linha", "linhas")}
      </LiteActionButton>
    </div>
  </>;
}
