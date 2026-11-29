"use client";

/**
 * /marketing/importacoes no Lite (29/11/2026): cópia 1:1 do artifact "Crescimento: Marketing", pranchetas Importações,
 * Nova importação e Celular (https://claude.ai/artifact/EKhY447Af9EH6QLchWy7mv).
 *
 * O mesmo envio (mesma Server Action, mesmos avisos), a mesma regra de quem escolhe a unidade, a última importação (agora
 * na faixa de números) e o histórico em tabela com busca, abas por situação e páginas. A linha abre a gaveta
 * "Resultado da importação" (linha a linha). As planilhas modelo ficam no menu do topo e dentro da gaveta.
 *
 * Feedback (FEEDBACK.md, nível 1): "Importar leads" mostra o envio no botão; o bloco "Importação concluída" é a
 * confirmação, e a falha fica na gaveta com a causa e "Tentar de novo".
 */
import { useMemo, useRef, useState, type DragEvent } from "react";

import { formatLiteDate } from "@/components/lite/format/date";
import { PlMenu, PlSelect, PlSheet } from "@/app/(dashboard)/leads/distribuicao/plantao/_components/plantoes-1a1-kit";
import { ImportResultPanel, type ImportResultTarget } from "@/app/(dashboard)/marketing/importacoes/_components/import-result-panel";
import { ComercialPage, FilterTabs, ListFoot, SearchField, StatStrip, cm } from "@/features/comercial-lite/comercial-kit";
import { uploadMetaLeadsAction, type ImportHistoryItem } from "@/features/marketing-import/actions";
import { downloadMarketingImportTemplate, type MarketingImportType } from "@/features/marketing-import/columns";
import { actionErrorMessage, normalizeActionError } from "@/lib/feedback/action-error";
import { useFeedback } from "@/lib/feedback/use-feedback";
import { cn } from "@/lib/utils";

import mk from "./marketing-1a1.module.css";

type Branch = { id: string; name: string };
type ImportResult = { importId: string; imported: number; duplicates: number; invalid: number; durationMs: number; errors: Array<{ row: number; message: string }> };
type Tab = "all" | "completed" | "failed" | "processing";

const PAGE_SIZE = 20;
const COLUMNS = "170px minmax(260px, 2fr) 90px 90px 100px 120px";
const count = new Intl.NumberFormat("pt-BR");
const dateTime = { dateStyle: "short", timeStyle: "short" } as const;

function statusLabel(status: string) {
  if (status === "completed") return "Concluída";
  if (status === "failed") return "Falhou";
  if (status === "processing") return "Processando";
  return status;
}

function StatusBadge({ status }: { status: string }) {
  if (status === "completed") return null;
  return <span className={cn(cm.badge, status === "failed" ? mk.bBad : cm.bWarn)}>{statusLabel(status)}</span>;
}

function tabOf(status: string): Exclude<Tab, "all"> {
  if (status === "completed") return "completed";
  if (status === "failed") return "failed";
  return "processing";
}

export function Imports1a1({ branches, history, lastImport, canChooseBranch, userBranchId }: {
  branches: Branch[];
  history: ImportHistoryItem[];
  lastImport: ImportHistoryItem | null;
  /** Mesma regra da tela anterior (calculada no servidor a partir do papel e do cargo). */
  canChooseBranch: boolean;
  userBranchId: string | null;
}) {
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<Tab>("all");
  const [pageNumber, setPageNumber] = useState(1);
  const [panelOpen, setPanelOpen] = useState(false);
  const [resultTarget, setResultTarget] = useState<ImportResultTarget | null>(null);
  const [templateBusy, setTemplateBusy] = useState<MarketingImportType | null>(null);
  const [templateError, setTemplateError] = useState(false);
  const fire = useFeedback();

  async function downloadTemplate(type: MarketingImportType) {
    if (templateBusy) return;
    setTemplateBusy(type);
    setTemplateError(false);
    try {
      await downloadMarketingImportTemplate(type);
    } catch {
      fire("error");
      setTemplateError(true);
    } finally {
      setTemplateBusy(null);
    }
  }

  const tabCounts = useMemo(() => {
    const next = { all: history.length, completed: 0, failed: 0, processing: 0 };
    for (const item of history) next[tabOf(item.status)] += 1;
    return next;
  }, [history]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("pt-BR");
    return history
      .filter((item) => tab === "all" || tabOf(item.status) === tab)
      .filter((item) => !needle || [item.fileName, item.userName ?? ""].some((value) => value.toLocaleLowerCase("pt-BR").includes(needle)));
  }, [history, query, tab]);
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(pageNumber, totalPages);
  const pageRows = filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const changeQuery = (value: string) => { setQuery(value); setPageNumber(1); };

  const summary = history.length >= 50
    ? "50 importações mais recentes"
    : `${count.format(history.length)} ${history.length === 1 ? "importação" : "importações"} no histórico`;
  const open = (item: ImportHistoryItem) => setResultTarget({ id: item.id, fileName: item.fileName });

  return (
    <ComercialPage
      title="Importações"
      summary={summary}
      actions={(
        <>
          <PlMenu
            trigger={<>Planilha modelo <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg></>}
            triggerClassName={cn(cm.pill, cm.quiet)}
            items={[
              { label: templateBusy === "pf" ? "Gerando modelo PF…" : "Baixar modelo PF", onSelect: () => void downloadTemplate("pf"), disabled: templateBusy !== null },
              { label: templateBusy === "pme" ? "Gerando modelo PME…" : "Baixar modelo PME", onSelect: () => void downloadTemplate("pme"), disabled: templateBusy !== null },
            ]}
          />
          <button type="button" className={cn(cm.pill, cm.primary)} onClick={() => setPanelOpen(true)} aria-haspopup="dialog">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
            Nova importação
          </button>
        </>
      )}
    >
      {templateError ? <p className={mk.err} role="alert">Não deu para gerar a planilha modelo agora. Tente de novo pelo menu “Planilha modelo”.</p> : null}

      <StatStrip vivo label="Última importação" items={lastImport ? [
        { label: "Última importação", value: formatLiteDate(lastImport.createdAt, { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", ""), detail: [lastImport.fileName, lastImport.userName].filter(Boolean).join(" · ") },
        { label: "Entraram", value: count.format(lastImport.importedCount), detail: `de ${count.format(lastImport.totalRows)} ${lastImport.totalRows === 1 ? "linha" : "linhas"}` },
        { label: "Duplicados", value: count.format(lastImport.duplicateCount), detail: "já estavam no CRM" },
        { label: "Com problema", value: count.format(lastImport.invalidCount), detail: lastImport.status === "completed" ? "veja linha a linha" : statusLabel(lastImport.status) },
      ] : [
        { label: "Última importação", value: "-", detail: "nenhuma ainda" },
        { label: "Entraram", value: "-" },
        { label: "Duplicados", value: "-" },
        { label: "Com problema", value: "-" },
      ]} />

      <section className={cm.card} aria-label="Histórico de importações">
        {history.length === 0 ? (
          <div className={cm.empty}>
            <h2 className={cm.emptyTitle}>Nenhuma importação ainda</h2>
            <p className={cm.emptyText}>Envie a planilha exportada do Meta Ads em “Nova importação”. O resultado aparece aqui, linha a linha.</p>
            <button type="button" className={cn(cm.pill, cm.primary)} onClick={() => setPanelOpen(true)}>Nova importação</button>
          </div>
        ) : (
          <>
            <div className={cm.bar}>
              <SearchField value={query} onChange={changeQuery} placeholder="Buscar arquivo ou responsável" label="Buscar importação" />
            </div>
            <FilterTabs<Tab> label="Filtrar importações" value={tab} onChange={(value) => { setTab(value); setPageNumber(1); }} items={[
              { value: "all", label: "Todas", count: tabCounts.all },
              { value: "completed", label: "Concluídas", count: tabCounts.completed },
              { value: "failed", label: "Com falha", count: tabCounts.failed },
              { value: "processing", label: "Processando", count: tabCounts.processing },
            ]} />
            {query.trim() ? (
              <p className={cm.resultLine} role="status">
                {filtered.length} {filtered.length === 1 ? "importação" : "importações"} para “{query.trim()}” · <button type="button" onClick={() => changeQuery("")}>Limpar busca</button>
              </p>
            ) : null}

            <div className={cm.desktopOnly} style={{ overflowX: "auto" }}>
              <div className={cm.tableMin} role="table" aria-label="Histórico de importações" style={{ minWidth: 860 }}>
                <div className={cn(cm.row, cm.th)} role="row" style={{ gridTemplateColumns: COLUMNS }}>
                  <span role="columnheader">Quando</span><span role="columnheader">Arquivo</span>
                  <span role="columnheader" className={cm.right}>Total</span><span role="columnheader" className={cm.right}>Entraram</span>
                  <span role="columnheader" className={cm.right}>Duplicados</span><span role="columnheader" className={cm.right}>Com problema</span>
                </div>
                {pageRows.length ? pageRows.map((item) => (
                  <div key={item.id} className={cm.row} role="row" tabIndex={0} style={{ gridTemplateColumns: COLUMNS }}
                    onClick={() => open(item)} onKeyDown={(event) => { if (event.key === "Enter") open(item); }}>
                    <span role="cell"><span className={cn(cm.cell, cm.num)} style={{ display: "block" }}>{formatLiteDate(item.createdAt, dateTime)}</span>{item.userName ? <span className={cm.sub}>{item.userName}</span> : null}</span>
                    <span role="cell" className={mk.fl}><span className={cm.t1} title={item.fileName}>{item.fileName}</span><StatusBadge status={item.status} /></span>
                    <span role="cell" className={cn(cm.right, cm.num)}>{count.format(item.totalRows)}</span>
                    <span role="cell" className={cn(cm.right, cm.num)}>{count.format(item.importedCount)}</span>
                    <span role="cell" className={cn(cm.right, cm.num)}>{count.format(item.duplicateCount)}</span>
                    <span role="cell" className={cn(cm.right, cm.num)}>{count.format(item.invalidCount)}</span>
                  </div>
                )) : (
                  <div className={cm.empty}><p className={cm.emptyTitle}>Nenhuma importação encontrada</p><p className={cm.emptyText}>Troque de aba ou ajuste a busca.</p></div>
                )}
              </div>
            </div>

            <div className={cm.mobileOnly}>
              {pageRows.map((item) => (
                <div key={item.id} className={cm.mRow} role="button" tabIndex={0} onClick={() => open(item)} onKeyDown={(event) => { if (event.key === "Enter") open(item); }}>
                  <span className={cm.mBody}><span className={cm.t1}>{item.fileName}</span><span className={cn(cm.sub, cm.num)}>{formatLiteDate(item.createdAt, dateTime)}{item.userName ? ` · ${item.userName}` : ""}</span></span>
                  <span className={cn(cm.mEnd, cm.num)}>{item.status === "completed" ? `${count.format(item.importedCount)} entraram` : <StatusBadge status={item.status} />}</span>
                </div>
              ))}
            </div>

            <ListFoot page={current} totalPages={totalPages} total={filtered.length} pageSize={PAGE_SIZE} noun="importações" onPage={setPageNumber} label="Páginas de importações" />
          </>
        )}
      </section>

      <NewImportSheet
        open={panelOpen}
        onOpenChange={setPanelOpen}
        branches={branches}
        canChooseBranch={canChooseBranch}
        userBranchId={userBranchId}
        templateBusy={templateBusy}
        onTemplate={(type) => void downloadTemplate(type)}
        onOpenResult={(target) => { setPanelOpen(false); setResultTarget(target); }}
      />

      <ImportResultPanel target={resultTarget} onClose={() => setResultTarget(null)} />
    </ComercialPage>
  );
}

function NewImportSheet({ open, onOpenChange, branches, canChooseBranch, userBranchId, templateBusy, onTemplate, onOpenResult }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  branches: Branch[];
  canChooseBranch: boolean;
  userBranchId: string | null;
  templateBusy: MarketingImportType | null;
  onTemplate: (type: MarketingImportType) => void;
  onOpenResult: (target: ImportResultTarget) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [branchId, setBranchId] = useState(userBranchId ?? "");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [lastFileName, setLastFileName] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState<{ message: string; retryable: boolean } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fire = useFeedback();

  function clearFile() {
    setFile(null);
    if (inputRef.current) inputRef.current.value = "";
  }

  function handleDrop(event: DragEvent) {
    event.preventDefault();
    setDragOver(false);
    const dropped = event.dataTransfer.files[0];
    if (dropped) setFile(dropped);
  }

  async function handleSubmit() {
    if (busy) return;
    if (!file) {
      fire("error");
      setError({ message: "Selecione um arquivo.", retryable: false });
      return;
    }
    setBusy(true);
    setResult(null);
    setError(null);
    fire("tap");
    const formData = new FormData();
    formData.set("file", file);
    formData.set("branchId", branchId);
    const fail = (cause: unknown) => {
      fire("error");
      const info = normalizeActionError(cause, "Não deu para importar a planilha agora.");
      setError({ message: actionErrorMessage(info, "Nenhum lead foi criado. O arquivo continua selecionado."), retryable: info.retryable });
    };
    let response: Awaited<ReturnType<typeof uploadMetaLeadsAction>>;
    try {
      response = await uploadMetaLeadsAction(formData);
    } catch (cause) {
      setBusy(false);
      fail(cause);
      return;
    }
    setBusy(false);
    if (!("importId" in response) || !response.success) {
      fail("error" in response ? response.error : null);
      return;
    }
    const r = response as ImportResult;
    setResult({ importId: r.importId, imported: r.imported, duplicates: r.duplicates, invalid: r.invalid, durationMs: r.durationMs, errors: r.errors });
    fire("confirm");
    setLastFileName(file.name);
    clearFile();
  }

  const disabled = busy || !file || (canChooseBranch && !branchId);
  return (
    <PlSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Nova importação"
      description="Planilha exportada do Meta Ads, nos formatos PF ou PME. Arquivos .xlsx, .xls ou .csv, até 10 MB."
      footer={(
        <button type="button" className={cn(cm.pill, cm.primary)} style={{ flex: 1 }} onClick={() => void handleSubmit()} disabled={disabled} aria-busy={busy || undefined}>
          {busy ? "Importando…" : error?.retryable ? "Tentar de novo" : "Importar leads"}
        </button>
      )}
    >
      <div>
        <div
          className={mk.drop}
          data-active={dragOver ? "true" : undefined}
          onDragOver={(event) => { event.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={handleDrop}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 15V4m0 0-4 4m4-4 4 4" /><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" /></svg>
          {file ? (
            <>
              <p className={mk.dropTitle}>{file.name}</p>
              <p className={mk.dropSub}>{(file.size / 1024 / 1024).toFixed(2).replace(".", ",")} MB</p>
              <span style={{ display: "flex", gap: 8 }}>
                <button type="button" className={cn(cm.pill, cm.quiet)} onClick={() => inputRef.current?.click()}>Trocar arquivo</button>
                <button type="button" className={cn(cm.pill, mk.danger)} onClick={clearFile}>Remover</button>
              </span>
            </>
          ) : (
            <>
              <p className={mk.dropTitle}>Arraste a planilha aqui</p>
              <p className={mk.dropSub}>ou</p>
              <button type="button" className={cn(cm.pill, cm.quiet)} onClick={() => inputRef.current?.click()}>Selecionar arquivo</button>
            </>
          )}
          <input ref={inputRef} type="file" accept=".xlsx,.xls,.csv" hidden onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
        </div>
      </div>

      <div className={mk.field}>
        {canChooseBranch ? (
          <label className={mk.field}>
            <span className={mk.label}>Unidade de destino</span>
            <PlSelect value={branchId} onChange={setBranchId} options={[{ value: "", label: "Selecione uma unidade" }, ...branches.map((branch) => ({ value: branch.id, label: branch.name }))]} aria-label="Unidade de destino" />
          </label>
        ) : (
          <p className={mk.note}>Os leads entram na sua unidade.</p>
        )}
      </div>

      <div>
        <details className={mk.details}>
          <summary>Colunas esperadas <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg></summary>
          <p className={mk.note}>
            <code>ID</code>, <code>Data</code>, <code>Nome</code>, <code>Email</code>, <code>Telefone</code>, <code>Operadora</code>, <code>Nome da campanha</code>, <code>Nome do conjunto de anúncio</code>, <code>Nome do anúncio</code> e <code>Tipo de Plano</code> (PF) ou <code>Tipo de CNPJ</code> (PME). A coluna <code>Nome do formulário</code> é opcional; sem ela, os leads entram como “Formulário Direct”.
          </p>
        </details>
        <div className={mk.links} role="group" aria-label="Baixar planilha modelo">
          <button type="button" onClick={() => onTemplate("pf")} disabled={templateBusy !== null}>{templateBusy === "pf" ? "Gerando…" : "Modelo PF"}</button>
          <button type="button" onClick={() => onTemplate("pme")} disabled={templateBusy !== null}>{templateBusy === "pme" ? "Gerando…" : "Modelo PME"}</button>
        </div>
      </div>

      {error ? (
        <section aria-label="Falha na importação">
          <p className={mk.err} role="alert">{error.message}</p>
        </section>
      ) : null}

      {result ? (
        <section role="status" aria-label="Importação concluída">
          <p className={mk.rh}>Importação concluída {(result.durationMs ?? 0) > 0 ? <span className={mk.ok}>em {(result.durationMs / 1000).toFixed(1).replace(".", ",")} segundos</span> : null}</p>
          <div className={mk.mini}>
            <div><span className={mk.ml}>Entraram</span><span className={mk.mv}>{count.format(result.imported)}</span></div>
            <div><span className={mk.ml}>Duplicados</span><span className={mk.mv}>{count.format(result.duplicates)}</span></div>
            <div><span className={mk.ml}>Com problema</span><span className={mk.mv}>{count.format(result.invalid)}</span></div>
          </div>
          <button type="button" className={mk.lnk} onClick={() => onOpenResult({ id: result.importId, fileName: lastFileName || "Resultado da importação" })}>
            {result.errors.length > 0 || result.duplicates > 0 ? "Ver problemas linha a linha" : "Ver resultado linha a linha"}
          </button>
        </section>
      ) : null}
    </PlSheet>
  );
}
