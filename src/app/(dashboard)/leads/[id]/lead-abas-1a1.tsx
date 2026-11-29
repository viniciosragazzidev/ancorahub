"use client";

/**
 * Abas do perfil do lead no Lite (28/11/2026, artifact "Perfil do lead"): Tarefas, Documentos, Cotações, Pessoas e
 * Conversa com marcação nova, na direção limpa. Mesmas ações e regras das peças antigas:
 * - Tarefas: createLeadTaskAction, toggleLeadTaskAction e updateLeadTaskAction (prioridade urgente aceita mais de um
 *   responsável, as outras só um).
 * - Documentos: o mesmo envio (/api/documents/upload + confirmDocumentUploadAction) e a remoção; não há aprovar ou
 *   reprovar nesta tela, como antes.
 * - Cotações: listLeadQuotesAction, o QuoteBuilder (nova cotação) e o QuoteCard (compartilhar, excluir) na gaveta.
 * - Pessoas: titular e dependentes em cartões; a edição é a seção de beneficiários de hoje, numa gaveta.
 * - Conversa: o histórico das últimas mensagens do WhatsApp, só leitura, com o atalho para a Conversas.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { LiteActionButton } from "@/components/lite/controls";
import { confirmDocumentUploadAction, deleteDocumentAction } from "@/features/documents/actions";
import { QuoteBuilder } from "@/features/leads/components/quote-builder";
import { QuoteCard } from "@/features/leads/components/quote-card";
import { LeadCommercialValuesEditor } from "@/features/leads/components/lead-commercial-values-editor";
import { createLeadTaskAction, toggleLeadTaskAction, updateLeadTaskAction } from "@/features/leads/task-actions";
import { applyTaskPreset, TASK_PRESETS, taskLocalInputToIso, toTaskLocalInput } from "@/features/leads/task-presets";
import { listLeadQuotesAction, type LeadQuoteListState } from "@/features/quotes/actions";
import { toast } from "@/components/ui/sonner";
import { cn } from "@/lib/utils";

import { PlConfirm, PlSegmented, PlSheet } from "../distribuicao/plantao/_components/plantoes-1a1-kit";
import styles from "./lead-abas-1a1.module.css";

const dayTime = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Sao_Paulo" });
const fmt = (value: string | Date) => dayTime.format(new Date(value)).replace(",", " às");
const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

const CheckIcon = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12 5 5 9-10" /></svg>;
const PlusIcon = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>;
const FileIcon = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 3h7l5 5v13H7zM14 3v5h5" /></svg>;
const TrashIcon = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>;

function Empty({ title, text, action }: { title: string; text?: string; action?: ReactNode }) {
  return (
    <div className={styles.empty}>
      <p className={styles.emptyTitle}>{title}</p>
      {text ? <p className={styles.muted}>{text}</p> : null}
      {action}
    </div>
  );
}

/* ================================================================= Tarefas */

export type LeadTaskItem = { id: string; title: string; description: string | null; dueAt: string | null; completedAt: string | null; priority: "low" | "normal" | "urgent"; assigneeName?: string | null };

export function LeadTasks1a1({ leadId, tasks, assignees, now }: { leadId: string; tasks: LeadTaskItem[]; assignees: Array<{ id: string; name: string }>; now: string }) {
  const router = useRouter();
  const [filter, setFilter] = useState<"open" | "done">("open");
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<LeadTaskItem | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const open = tasks.filter((task) => !task.completedAt);
  const done = tasks.filter((task) => task.completedAt);
  const list = filter === "open"
    ? [...open].sort((a, b) => (a.dueAt ? Date.parse(a.dueAt) : Infinity) - (b.dueAt ? Date.parse(b.dueAt) : Infinity))
    : [...done].sort((a, b) => Date.parse(b.completedAt!) - Date.parse(a.completedAt!));
  const nowMs = Date.parse(now);

  async function toggle(task: LeadTaskItem) {
    setPendingId(task.id);
    const result = await toggleLeadTaskAction(task.id);
    setPendingId(null);
    if (result.error) toast.error(result.error);
    else router.refresh();
  }

  return (
    <section className={styles.card} aria-label="Tarefas">
      <div className={styles.head}>
        <PlSegmented<"open" | "done">
          label="Tarefas"
          value={filter}
          onChange={setFilter}
          options={[{ value: "open", label: `Abertas ${open.length}` }, { value: "done", label: `Concluídas ${done.length}` }]}
        />
        <button type="button" className={cn(styles.pill, styles.pillPrimary)} onClick={() => setCreating(true)}><PlusIcon />Nova tarefa</button>
      </div>
      {list.length ? (
        <ul className={styles.rows}>
          {list.map((task) => {
            const overdue = !task.completedAt && task.dueAt && Date.parse(task.dueAt) < nowMs;
            return (
              <li key={task.id} className={styles.row}>
                <button
                  type="button"
                  className={styles.check}
                  data-on={task.completedAt ? "true" : undefined}
                  aria-label={task.completedAt ? `Reabrir ${task.title}` : `Concluir ${task.title}`}
                  disabled={pendingId === task.id}
                  onClick={() => { void toggle(task); }}
                >
                  {task.completedAt ? <CheckIcon /> : null}
                </button>
                <button type="button" className={styles.rowBody} onClick={() => setEditing(task)}>
                  <span className={styles.rowTitle} data-done={task.completedAt ? "true" : undefined}>{task.title}</span>
                  <span className={styles.rowMeta}>
                    {task.completedAt ? <span>Concluída {fmt(task.completedAt)}</span> : task.dueAt ? <span data-tone={overdue ? "warn" : undefined}>{overdue ? "Venceu " : "Prazo "}{fmt(task.dueAt)}</span> : <span>Sem prazo</span>}
                    {task.assigneeName ? <span>{task.assigneeName}</span> : null}
                  </span>
                </button>
                {task.priority === "urgent" && !task.completedAt ? <span className={styles.badge} data-tone="bad">Urgente</span> : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <Empty
          title={filter === "open" ? "Nenhuma tarefa aberta" : "Nenhuma tarefa concluída"}
          text={filter === "open" ? "Crie o próximo passo deste atendimento." : undefined}
        />
      )}
      <TaskSheet leadId={leadId} assignees={assignees} open={creating} onOpenChange={setCreating} />
      <EditTaskSheet task={editing} onClose={() => setEditing(null)} />
    </section>
  );
}

function TaskSheet({ leadId, assignees, open, onOpenChange }: { leadId: string; assignees: Array<{ id: string; name: string }>; open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [dueLocal, setDueLocal] = useState("");
  const [priority, setPriority] = useState<LeadTaskItem["priority"]>("normal");
  const [picked, setPicked] = useState<string[]>(assignees.slice(0, 1).map((assignee) => assignee.id));
  const [presetId, setPresetId] = useState<string | null>(null);

  function reset() {
    setTitle(""); setDescription(""); setDueLocal(""); setPriority("normal"); setPresetId(null);
    setPicked(assignees.slice(0, 1).map((assignee) => assignee.id));
  }

  function pickPreset(id: string) {
    const preset = TASK_PRESETS.find((item) => item.id === id);
    if (!preset) return;
    const filled = applyTaskPreset(preset, new Date());
    setTitle(filled.title);
    setDueLocal(filled.dueAt);
    setPresetId(id);
  }

  function toggleAssignee(id: string) {
    setPicked((current) => {
      if (current.includes(id)) return current.filter((item) => item !== id);
      return priority === "urgent" ? [...current, id] : [id];
    });
  }

  async function create() {
    const formData = new FormData();
    formData.set("leadId", leadId);
    formData.set("title", title.trim());
    formData.set("description", description.trim());
    formData.set("dueAt", taskLocalInputToIso(dueLocal) ?? "");
    formData.set("priority", priority);
    picked.forEach((id) => formData.append("assigneeIds", id));
    const result = await createLeadTaskAction({}, formData);
    if (result.error) return { ok: false as const, reason: result.error };
    return { ok: true as const };
  }

  return (
    <PlSheet
      open={open}
      onOpenChange={(next) => { onOpenChange(next); if (!next) reset(); }}
      title="Nova tarefa"
      footer={(
        <LiteActionButton
          className={styles.full}
          busyLabel="Criando…"
          doneLabel="Tarefa criada"
          keeps="O que você escreveu continua aqui."
          disabled={title.trim().length < 3 || !picked.length}
          onAction={create}
          onDone={() => { router.refresh(); window.setTimeout(() => { onOpenChange(false); reset(); }, 600); }}
        >
          Criar tarefa
        </LiteActionButton>
      )}
    >
      <section className={styles.form}>
        <div className={styles.chips} role="group" aria-label="Atalhos de tarefa">
          {TASK_PRESETS.map((preset) => (
            <button key={preset.id} type="button" className={styles.chip} aria-pressed={presetId === preset.id} onClick={() => pickPreset(preset.id)}>{preset.label}</button>
          ))}
        </div>
        <label className={styles.field}>Título<input className={styles.input} maxLength={160} value={title} placeholder="Ex.: retornar para confirmar interesse" onChange={(event) => { setTitle(event.target.value); setPresetId(null); }} /></label>
        <label className={styles.field}>Descrição<textarea className={styles.textarea} maxLength={1000} rows={3} value={description} placeholder="Opcional" onChange={(event) => setDescription(event.target.value)} /></label>
        <label className={styles.field}>Prazo<input className={styles.input} type="datetime-local" value={dueLocal} onChange={(event) => { setDueLocal(event.target.value); setPresetId(null); }} /></label>
        <div className={styles.field}>
          Prioridade
          <PlSegmented<LeadTaskItem["priority"]>
            label="Prioridade"
            value={priority}
            onChange={(next) => { setPriority(next); if (next !== "urgent") setPicked((current) => current.slice(0, 1)); }}
            options={[{ value: "low", label: "Baixa" }, { value: "normal", label: "Normal" }, { value: "urgent", label: "Urgente" }]}
          />
        </div>
      </section>
      <section className={styles.form} aria-label="Responsáveis">
        <p className={styles.sectionTitle}>Responsáveis</p>
        <p className={styles.muted}>{priority === "urgent" ? "Tarefa urgente aceita mais de um corretor." : "Tarefa comum tem um responsável."}</p>
        {assignees.length ? (
          <ul className={styles.rows}>
            {assignees.map((assignee) => (
              <li key={assignee.id}>
                <label className={styles.pickRow}>
                  <input type="checkbox" className={styles.checkbox} checked={picked.includes(assignee.id)} onChange={() => toggleAssignee(assignee.id)} />
                  <span className={styles.av} aria-hidden="true">{assignee.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}</span>
                  <span className={styles.rowTitle}>{assignee.name}</span>
                </label>
              </li>
            ))}
          </ul>
        ) : <p className={styles.muted}>Não há corretores ativos para este lead.</p>}
      </section>
    </PlSheet>
  );
}

function EditTaskSheet({ task, onClose }: { task: LeadTaskItem | null; onClose: () => void }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [dueLocal, setDueLocal] = useState("");
  useEffect(() => {
    if (!task) return;
    setTitle(task.title);
    setDueLocal(task.dueAt ? toTaskLocalInput(new Date(task.dueAt)) : "");
  }, [task]);
  return (
    <PlSheet
      open={Boolean(task)}
      onOpenChange={(next) => { if (!next) onClose(); }}
      title="Editar tarefa"
      description={task?.description ?? undefined}
      footer={(
        <LiteActionButton
          className={styles.full}
          busyLabel="Salvando…"
          doneLabel="Tarefa salva"
          keeps="A tarefa continua como estava."
          disabled={title.trim().length < 3}
          onAction={async () => {
            if (!task) return { ok: false as const, reason: "Tarefa não encontrada." };
            const result = await updateLeadTaskAction(task.id, { title, dueAt: taskLocalInputToIso(dueLocal) });
            return result.error ? { ok: false as const, reason: result.error } : { ok: true as const };
          }}
          onDone={() => { router.refresh(); window.setTimeout(onClose, 600); }}
        >
          Salvar
        </LiteActionButton>
      )}
    >
      <section className={styles.form}>
        <label className={styles.field}>Título<input className={styles.input} maxLength={160} value={title} onChange={(event) => setTitle(event.target.value)} /></label>
        <label className={styles.field}>Prazo<input className={styles.input} type="datetime-local" value={dueLocal} onChange={(event) => setDueLocal(event.target.value)} /></label>
      </section>
    </PlSheet>
  );
}

/* ============================================================== Documentos */

type Requirement = { id: string; name: string; description: string | null; required: boolean; appliesPerBeneficiary?: boolean };
type UserDoc = { id: string; filename: string; fileUrl: string; status: string; requirementId: string | null; beneficiaryId: string | null; description?: string | null };
type ChecklistItem = { id: string; requirementId: string; beneficiaryId: string | null; documentId: string | null; status: string };
type Beneficiary = { id: string; name: string; isHolder: boolean };

const DOC_STATUS: Record<string, { label: string; tone?: "good" | "warn" | "bad" }> = {
  approved: { label: "Aprovado", tone: "good" },
  pending: { label: "Em revisão", tone: "warn" },
  rejected: { label: "Recusado", tone: "bad" },
};
const docStatus = (status: string | null | undefined) => (status ? DOC_STATUS[status] ?? { label: status } : { label: "Falta enviar" });

export function LeadDocuments1a1({ leadId, requirements, documents, checklist = [], beneficiaries = [] }: {
  leadId: string;
  requirements: Requirement[];
  documents: UserDoc[];
  checklist?: ChecklistItem[];
  beneficiaries?: Beneficiary[];
}) {
  const router = useRouter();
  const [uploading, setUploading] = useState<string | null>(null);
  const [personByReq, setPersonByReq] = useState<Record<string, string>>({});
  const [extraPerson, setExtraPerson] = useState(beneficiaries[0]?.id ?? "");
  const [category, setCategory] = useState("outros");
  const [note, setNote] = useState("");
  const [removing, setRemoving] = useState<UserDoc | null>(null);
  const [removingBusy, setRemovingBusy] = useState(false);
  const extraInput = useRef<HTMLInputElement>(null);

  async function upload(file: File, requirementId: string | null, beneficiaryId: string | null) {
    if (file.size > 10 * 1024 * 1024) { toast.error("Arquivo muito grande. O limite é 10 MB."); return; }
    setUploading(requirementId ?? "extra");
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("leadId", leadId);
      const response = await fetch("/api/documents/upload", { method: "POST", body: formData });
      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error || "Não deu para enviar o arquivo.");
      }
      const data = await response.json();
      const result = await confirmDocumentUploadAction({
        leadId, requirementId, beneficiaryId, filename: data.filename, fileUrl: data.fileUrl, storageKey: data.storageKey,
        category, description: note, mimeType: data.mimeType, sizeBytes: data.sizeBytes, checksumSha256: data.checksumSha256,
      });
      if (result.error) throw new Error(result.error);
      toast.success(`${file.name} enviado.`);
      setNote("");
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não deu para enviar o arquivo.");
    } finally {
      setUploading(null);
    }
  }

  async function remove() {
    if (!removing) return;
    setRemovingBusy(true);
    const result = await deleteDocumentAction(removing.id);
    setRemovingBusy(false);
    if (result.error) { toast.error(result.error); return; }
    toast.success("Documento removido.");
    setRemoving(null);
    router.refresh();
  }

  const approved = (req: Requirement) => {
    const persisted = checklist.filter((item) => item.requirementId === req.id);
    if (persisted.length) {
      if (!req.appliesPerBeneficiary) return persisted.some((item) => item.status === "approved");
      return beneficiaries.length > 0 && beneficiaries.every((person) => persisted.some((item) => item.beneficiaryId === person.id && item.status === "approved"));
    }
    const docs = documents.filter((doc) => doc.requirementId === req.id && doc.status === "approved");
    if (!req.appliesPerBeneficiary) return docs.length > 0;
    return beneficiaries.length > 0 && beneficiaries.every((person) => docs.some((doc) => doc.beneficiaryId === person.id));
  };
  const required = requirements.filter((req) => req.required);
  const doneRequired = required.filter(approved).length;
  const progress = required.length ? Math.round((doneRequired / required.length) * 100) : 100;
  const extras = documents.filter((doc) => !doc.requirementId);
  const personName = (id: string | null) => beneficiaries.find((person) => person.id === id)?.name ?? "Atendimento";

  return (
    <div className={styles.stack}>
      <section className={styles.card} aria-label="Andamento dos documentos">
        <div className={styles.head}>
          <div>
            <p className={styles.sectionTitle}>{required.length ? `${doneRequired} de ${required.length} obrigatórios aprovados` : "Nenhum documento obrigatório"}</p>
            {required.length && doneRequired < required.length ? <p className={styles.muted}>{required.length - doneRequired === 1 ? "Falta 1" : `Faltam ${required.length - doneRequired}`} para avançar.</p> : null}
          </div>
          {required.length ? <span className={cn(styles.badge, styles.num)} data-tone={progress === 100 ? "good" : undefined}>{progress}%</span> : null}
        </div>
        {required.length ? <div className={styles.bar} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} aria-label="Documentos obrigatórios aprovados"><span style={{ width: `${progress}%` }} /></div> : null}
      </section>

      {requirements.length ? (
        <section className={styles.card} aria-label="Documentos pedidos">
          <ul className={styles.rows}>
            {requirements.map((req) => {
              const personId = req.appliesPerBeneficiary ? personByReq[req.id] ?? beneficiaries[0]?.id ?? null : null;
              const persisted = checklist.find((item) => item.requirementId === req.id && (req.appliesPerBeneficiary ? item.beneficiaryId === personId : true));
              const doc = persisted?.documentId
                ? documents.find((item) => item.id === persisted.documentId)
                : documents.find((item) => item.requirementId === req.id && (req.appliesPerBeneficiary ? item.beneficiaryId === personId : true));
              const status = docStatus(doc?.status ?? null);
              const needsPerson = Boolean(req.appliesPerBeneficiary && !beneficiaries.length);
              return (
                <li key={req.id} className={styles.docRow}>
                  <span className={styles.docIcon}><FileIcon /></span>
                  <span className={styles.docBody}>
                    <span className={styles.rowTitle}>{req.name}{req.required ? <span className={styles.req}> · obrigatório</span> : null}</span>
                    <span className={styles.rowMeta}>
                      {doc ? <a className={styles.link} href={doc.fileUrl} target="_blank" rel="noreferrer">{doc.filename}</a> : needsPerson ? <span>Cadastre o titular antes de enviar</span> : <span>{req.description ?? "Ainda não enviado"}</span>}
                    </span>
                    {req.appliesPerBeneficiary && beneficiaries.length ? (
                      <select className={styles.select} aria-label={`Pessoa do documento ${req.name}`} value={personId ?? ""} onChange={(event) => setPersonByReq((current) => ({ ...current, [req.id]: event.target.value }))}>
                        {beneficiaries.map((person) => <option key={person.id} value={person.id}>{person.name}{person.isHolder ? " (titular)" : ""}</option>)}
                      </select>
                    ) : null}
                  </span>
                  <span className={styles.docSide}>
                    <span className={styles.badge} data-tone={status.tone}>{status.label}</span>
                    {!needsPerson ? (
                      <label className={cn(styles.pill, styles.pillQuiet, styles.pillSm)} aria-disabled={uploading === req.id}>
                        {uploading === req.id ? "Enviando…" : doc ? "Trocar" : "Enviar"}
                        <input type="file" className="sr-only" accept=".pdf,.jpg,.jpeg,.png" disabled={uploading !== null} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void upload(file, req.id, personId); }} />
                      </label>
                    ) : null}
                    {doc ? <button type="button" className={styles.iconbtn} aria-label={`Remover ${doc.filename}`} onClick={() => setRemoving(doc)}><TrashIcon /></button> : null}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      <section className={styles.card} aria-label="Outros documentos">
        <div className={styles.head}>
          <p className={styles.sectionTitle}>Outros documentos</p>
          <span className={cn(styles.muted, styles.num)}>{extras.length}</span>
        </div>
        {extras.length ? (
          <ul className={styles.rows}>
            {extras.map((doc) => {
              const status = docStatus(doc.status);
              return (
                <li key={doc.id} className={styles.docRow}>
                  <span className={styles.docIcon}><FileIcon /></span>
                  <span className={styles.docBody}>
                    <a className={cn(styles.rowTitle, styles.link)} href={doc.fileUrl} target="_blank" rel="noreferrer">{doc.filename}</a>
                    <span className={styles.rowMeta}><span>{personName(doc.beneficiaryId)}</span>{doc.description ? <span>{doc.description}</span> : null}</span>
                  </span>
                  <span className={styles.docSide}>
                    <span className={styles.badge} data-tone={status.tone}>{status.label}</span>
                    <button type="button" className={styles.iconbtn} aria-label={`Remover ${doc.filename}`} onClick={() => setRemoving(doc)}><TrashIcon /></button>
                  </span>
                </li>
              );
            })}
          </ul>
        ) : null}
        <div className={styles.drop}>
          <div className={styles.dropFields}>
            <label className={styles.field}>Pessoa
              <select className={styles.select} value={extraPerson} disabled={!beneficiaries.length} onChange={(event) => setExtraPerson(event.target.value)}>
                {beneficiaries.length ? beneficiaries.map((person) => <option key={person.id} value={person.id}>{person.name}{person.isHolder ? " (titular)" : ""}</option>) : <option value="">Cadastre o titular primeiro</option>}
              </select>
            </label>
            <label className={styles.field}>Categoria
              <select className={styles.select} value={category} onChange={(event) => setCategory(event.target.value)}>
                <option value="outros">Outros</option>
                <option value="identificacao">Identificação</option>
                <option value="proposta">Proposta</option>
                <option value="contratacao">Contratação</option>
                <option value="pos_venda">Pós-venda</option>
              </select>
            </label>
          </div>
          <input className={styles.input} placeholder="Observação (opcional)" value={note} onChange={(event) => setNote(event.target.value)} aria-label="Observação do documento" />
          <button type="button" className={cn(styles.pill, styles.pillQuiet, styles.full)} disabled={!beneficiaries.length || uploading !== null} onClick={() => extraInput.current?.click()}>
            {uploading === "extra" ? "Enviando…" : "Escolher arquivos"}
          </button>
          <p className={styles.muted}>PDF ou imagem, até 10 MB cada.</p>
          <input
            ref={extraInput}
            type="file"
            multiple
            className="sr-only"
            onChange={async (event) => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = "";
              for (const file of files) await upload(file, null, extraPerson || null);
            }}
          />
        </div>
      </section>

      <PlConfirm
        open={Boolean(removing)}
        onOpenChange={(next) => { if (!next) setRemoving(null); }}
        title="Remover documento?"
        description={`${removing?.filename ?? "O arquivo"} sai do atendimento e fica indisponível para consulta.`}
        confirmLabel={removingBusy ? "Removendo…" : "Remover"}
        danger
        pending={removingBusy}
        onConfirm={() => { void remove(); }}
      />
    </div>
  );
}

/* ================================================================ Cotações */

const QUOTE_STATUS: Record<string, { label: string; tone?: "good" | "warn" | "bad" | "info" }> = {
  draft: { label: "Rascunho" },
  shared: { label: "Enviada", tone: "info" },
  sent: { label: "Enviada", tone: "info" },
  viewed: { label: "Vista pelo cliente", tone: "info" },
  accepted: { label: "Aceita", tone: "good" },
  rejected: { label: "Recusada", tone: "bad" },
  expired: { label: "Expirada", tone: "warn" },
};

export function LeadQuotes1a1(props: {
  leadId: string;
  leadName: string;
  leadPhone: string | null;
  beneficiaryCount: number | null;
  plans: Array<{ id: string; name: string; monthlyPrice?: number }>;
  monthlyValue: string | null;
  livesCount: number | null;
  commercialValueSource: "sale" | "proposal" | "lead" | null;
  canDeleteQuotes: boolean;
}) {
  const router = useRouter();
  const [list, setList] = useState<LeadQuoteListState>({ quotes: [] });
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId] = useState<string | null>(null);
  const loadRef = useRef(0);
  const load = useCallback(async () => {
    const id = ++loadRef.current;
    setLoading(true);
    const next = await listLeadQuotesAction(props.leadId);
    if (loadRef.current !== id) return;
    setList(next);
    setLoading(false);
  }, [props.leadId]);
  useEffect(() => { void load(); }, [load]);
  const changed = useCallback(() => { void load(); router.refresh(); }, [load, router]);
  const opened = list.quotes.find((quote) => quote.id === openId) ?? null;

  return (
    <div className={styles.stack}>
      <section className={styles.card} aria-label="Cotações">
        <div className={styles.head}>
          <p className={styles.sectionTitle}>Cotações <span className={cn(styles.muted, styles.num)}>{list.quotes.length || ""}</span></p>
          <span className={styles.builder}>
            <QuoteBuilder leadId={props.leadId} leadName={props.leadName} beneficiaryCount={props.beneficiaryCount} beneficiaries={[]} plans={props.plans} onCreated={changed} />
          </span>
        </div>
        {loading ? <p className={styles.muted} role="status">Carregando cotações…</p> : null}
        {!loading && list.error ? <p className={styles.error} role="alert">{list.error}</p> : null}
        {!loading && !list.error && !list.quotes.length ? <Empty title="Nenhuma cotação ainda" text="Monte a primeira pelo botão acima." /> : null}
        {!loading && list.quotes.length ? (
          <ul className={styles.rows}>
            {list.quotes.map((quote) => {
              const status = QUOTE_STATUS[quote.status] ?? { label: quote.status };
              return (
                <li key={quote.id}>
                  <button type="button" className={styles.quoteRow} onClick={() => setOpenId(quote.id)}>
                    <span className={styles.docBody}>
                      <span className={styles.rowTitle}>Cotação de {fmt(quote.createdAt)}</span>
                      <span className={styles.rowMeta}>
                        <span className={styles.num}>{quote.beneficiaryCount ? `${quote.beneficiaryCount} ${quote.beneficiaryCount === 1 ? "vida" : "vidas"}` : "Vidas não informadas"}</span>
                        {quote.sharedAt ? <span>Enviada {fmt(quote.sharedAt)}</span> : null}
                      </span>
                    </span>
                    <span className={cn(styles.value, styles.num)}>{quote.totalMonthly ? `${money.format(Number(quote.totalMonthly))}/mês` : "Sem valor"}</span>
                    <span className={styles.badge} data-tone={status.tone}>{status.label}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}
      </section>
      <section className={styles.card} aria-label="Valores comerciais">
        <p className={styles.sectionTitle}>Valores do lead</p>
        <LeadCommercialValuesEditor
          leadId={props.leadId}
          monthlyValue={props.monthlyValue}
          livesCount={props.livesCount}
          lockedSource={props.commercialValueSource === "sale" || props.commercialValueSource === "proposal" ? props.commercialValueSource : null}
          onSaved={() => router.refresh()}
        />
      </section>
      <PlSheet open={Boolean(opened)} onOpenChange={(next) => { if (!next) setOpenId(null); }} title={opened ? `Cotação de ${fmt(opened.createdAt)}` : "Cotação"}>
        {opened ? (
          <section>
            <QuoteCard quote={opened} leadName={props.leadName} leadPhone={props.leadPhone} canDelete={props.canDeleteQuotes} onChanged={() => { changed(); setOpenId(null); }} />
          </section>
        ) : null}
      </PlSheet>
    </div>
  );
}

/* ================================================================= Pessoas */

type Dependent = { id: string; name: string; birthDate: string | null; relationship: string; isHolder: boolean };
const RELATION: Record<string, string> = { titular: "Titular", conjuge: "Cônjuge", filho: "Filho ou filha", filha: "Filha", pai: "Pai", mae: "Mãe", pai_mae: "Pai ou mãe", neto: "Neto ou neta", outro: "Outra pessoa" };

function ageOf(birthDate: string | null, now: number) {
  if (!birthDate) return null;
  const birth = new Date(birthDate);
  if (Number.isNaN(birth.getTime())) return null;
  return Math.floor((now - birth.getTime()) / (365.25 * 24 * 3600 * 1000));
}

export function LeadPeople1a1({ people, consent, createdAt, documentCount, now, editor }: {
  people: Dependent[];
  consent: boolean;
  createdAt: string;
  documentCount: number;
  now: string;
  /** A edição de beneficiários de hoje, dentro da gaveta. */
  editor: ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const nowMs = Date.parse(now);
  const ordered = useMemo(() => [...people].sort((a, b) => Number(b.isHolder) - Number(a.isHolder)), [people]);
  return (
    <div className={styles.stack}>
      <section className={styles.card} aria-label="Pessoas no plano">
        <div className={styles.head}>
          <p className={styles.sectionTitle}>Pessoas no plano <span className={cn(styles.muted, styles.num)}>{people.length || ""}</span></p>
          <button type="button" className={cn(styles.pill, styles.pillQuiet, styles.pillSm)} onClick={() => setEditing(true)}>Editar pessoas</button>
        </div>
        {ordered.length ? (
          <ul className={styles.people}>
            {ordered.map((person) => {
              const age = ageOf(person.birthDate, nowMs);
              return (
                <li key={person.id} className={styles.person}>
                  <span className={styles.av} aria-hidden="true">{person.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}</span>
                  <span className={styles.docBody}>
                    <span className={styles.rowTitle}>{person.name}</span>
                    <span className={styles.rowMeta}>
                      <span>{person.isHolder ? "Titular" : RELATION[person.relationship] ?? person.relationship}</span>
                      <span className={styles.num}>{age === null ? "Idade não informada" : `${age} anos`}</span>
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        ) : <Empty title="Ninguém cadastrado ainda" text="Cadastre o titular e os dependentes para pedir os documentos." />}
      </section>
      <section className={styles.card} aria-label="Cadastro">
        <dl className={styles.kv}>
          <div><dt>Cadastro</dt><dd className={styles.num}>{fmt(createdAt)}</dd></div>
          <div><dt>Consentimento LGPD</dt><dd>{consent ? "Dado" : "Não registrado"}</dd></div>
          <div><dt>Documentos</dt><dd className={styles.num}>{documentCount}</dd></div>
        </dl>
      </section>
      <PlSheet open={editing} onOpenChange={setEditing} title="Pessoas no plano" description="Titular e dependentes deste atendimento." width={560}>
        <div>{editor}</div>
      </PlSheet>
    </div>
  );
}

/* ================================================================ Conversa */

export type LeadMessage = { id: string; text: string; at: string; dir: "in" | "out"; by: string | null };

export function LeadConversation1a1({ messages, conversasHref }: { messages: LeadMessage[]; conversasHref: string | null }) {
  const ordered = [...messages].sort((a, b) => a.at.localeCompare(b.at));
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }); }, []);
  return (
    <section className={cn(styles.card, styles.chat)} aria-label="Conversa no WhatsApp">
      <div className={styles.head}>
        <p className={styles.sectionTitle}>Conversa no WhatsApp <span className={cn(styles.muted, styles.num)}>{messages.length || ""}</span></p>
        {conversasHref ? <Link className={cn(styles.pill, styles.pillPrimary, styles.pillSm)} href={conversasHref}>Abrir na Conversas</Link> : null}
      </div>
      {ordered.length ? (
        <div className={styles.thread}>
          {ordered.map((message) => (
            <div key={message.id} className={styles.bubbleRow} data-dir={message.dir}>
              <div className={styles.bubble} data-dir={message.dir}>
                <span>{message.text}</span>
                <span className={cn(styles.bubbleTime, styles.num)}>{fmt(message.at)}{message.dir === "out" && message.by ? ` · ${message.by}` : ""}</span>
              </div>
            </div>
          ))}
          <div ref={endRef} />
        </div>
      ) : <Empty title="Nenhuma mensagem ainda" text="Quando o cliente ou a equipe escreverem no WhatsApp, a conversa aparece aqui." />}
      {ordered.length ? <p className={styles.muted}>Últimas mensagens. Para responder, abra na Conversas.</p> : null}
    </section>
  );
}
