"use client";

/**
 * Partes interativas do perfil do lead 1:1 (28/11/2026, artifact "Perfil do lead"): abas do celular, ações do topo
 * (primária, ⋯ e gaveta de atribuir), copiar telefone, abas da coluna principal e a linha do tempo única com filtro
 * e nota rápida. A moldura e os dados vêm prontos do servidor (lead-perfil-1a1.tsx).
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { LiteActionButton } from "@/components/lite/controls";
import { addLeadNoteAction } from "@/features/leads/actions";
import { cn } from "@/lib/utils";

import styles from "./lead-perfil-1a1.module.css";

type MobileTab = "resumo" | "linha" | "dados";

/** Raiz da página: no celular, as abas Resumo, Linha do tempo e Dados escondem as outras regiões. */
export function PerfilShell({ header, children }: { header: ReactNode; children: ReactNode }) {
  const [tab, setTab] = useState<MobileTab>("resumo");
  const tabs: Array<[MobileTab, string]> = [["resumo", "Resumo"], ["linha", "Linha do tempo"], ["dados", "Dados"]];
  return (
    <div className={`arc-venancor ${styles.root}`} data-skin="diretor" data-mtab={tab}>
      {header}
      <div className={styles.mtabs} role="tablist" aria-label="Seções do lead">
        {tabs.map(([id, label]) => (
          <button key={id} type="button" role="tab" className={styles.mtab} aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      {children}
    </div>
  );
}

function useDismiss(open: boolean, close: () => void, ref: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") close(); };
    const onDown = (event: PointerEvent) => { if (ref.current && !ref.current.contains(event.target as Node)) close(); };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => { document.removeEventListener("keydown", onKey); document.removeEventListener("pointerdown", onDown); };
  }, [open, close, ref]);
}

const DotsIcon = () => <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>;
const ChatIcon = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.7 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" /></svg>;
const UserIcon = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M16 19v-1a4 4 0 0 0-8 0v1M12 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6" /></svg>;
const CloseIcon = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>;

/** Um grupo do ⋯ (28/11/2026): título curto e as ações de hoje, cada uma com o seu diálogo. */
export type MenuGroup = { id: string; label: string; danger?: boolean; content: ReactNode };

export type PrimaryAction =
  | { kind: "link"; label: string; href: string }
  | { kind: "sheet"; label: string }
  | null;

/**
 * Ações do topo: a primária (abrir conversa ou atribuir), o ⋯ com as ações de hoje e a gaveta com a supervisão
 * (atribuir, redistribuir e prazo do 1º contato).
 */
export function HeaderActions({ primary, menu, groups = [], sheet, sheetItemLabel, quick }: {
  primary: PrimaryAction;
  /** Lista solta (prévias antigas). No perfil, as ações chegam em `groups`. */
  menu?: ReactNode;
  groups?: MenuGroup[];
  /** Conteúdo da gaveta de atribuir (a supervisão). Sem ele, nada de gaveta. */
  sheet: { title: string; description?: string; content: ReactNode } | null;
  /** Item do ⋯ que abre a gaveta quando ela não é a ação primária. */
  sheetItemLabel?: string | null;
  quick: ReactNode;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useDismiss(menuOpen, () => setMenuOpen(false), menuRef);
  useEffect(() => {
    if (!sheetOpen) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setSheetOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [sheetOpen]);
  const hasMenu = Boolean(menu) || groups.length > 0 || Boolean(sheet && sheetItemLabel);
  return (
    <div className={styles.actions} id="lead-actions">
      <div className={styles.quick}>{quick}</div>
      {primary?.kind === "link" ? <Link className={cn(styles.pill, styles.pillPrimary)} href={primary.href}><ChatIcon />{primary.label}</Link> : null}
      {primary?.kind === "sheet" && sheet ? <button type="button" className={cn(styles.pill, styles.pillPrimary)} onClick={() => setSheetOpen(true)}><UserIcon />{primary.label}</button> : null}
      {hasMenu ? (
        <div ref={menuRef} style={{ position: "relative" }}>
          <button type="button" className={styles.iconbtn} aria-label="Mais ações" aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)}><DotsIcon /></button>
          {/* Fica montado e só some: os diálogos das ações (excluir, status, venda) continuam abertos ao fechar o menu. */}
          <div className={styles.menu} role="menu" hidden={!menuOpen}>
            {sheet && sheetItemLabel ? (
              <div className={styles.menuGroup}>
                <p className={styles.menuGroupTitle}>Atribuição</p>
                <button type="button" className={styles.menuItem} role="menuitem" onClick={() => { setMenuOpen(false); setSheetOpen(true); }}>{sheetItemLabel}</button>
              </div>
            ) : null}
            {groups.map((group) => (
              <div key={group.id} className={styles.menuGroup} data-danger={group.danger ? "true" : undefined}>
                <p className={styles.menuGroupTitle}>{group.label}</p>
                <div className={styles.menuGroupItems}>{group.content}</div>
              </div>
            ))}
            {menu ? <div className={styles.menuBody}>{menu}</div> : null}
          </div>
        </div>
      ) : null}
      {sheet && sheetOpen && typeof document !== "undefined" ? createPortal(
        <div className={`arc-venancor ${styles.root}`} data-skin="diretor" style={{ display: "contents" }}>
          <button type="button" className={styles.scrim} aria-label="Fechar" onClick={() => setSheetOpen(false)} />
          <aside className={styles.sheet} role="dialog" aria-modal="true" aria-labelledby="lead-sheet-title" tabIndex={-1} ref={(node) => node?.focus()}>
            <div className={styles.sheetHead}>
              <div>
                <h2 id="lead-sheet-title" className={styles.sheetTitle}>{sheet.title}</h2>
                {sheet.description ? <p className={styles.small}>{sheet.description}</p> : null}
              </div>
              <button type="button" className={styles.iconbtn} style={{ border: 0, background: "transparent" }} aria-label="Fechar" onClick={() => setSheetOpen(false)}><CloseIcon /></button>
            </div>
            <div className={styles.slot}>{sheet.content}</div>
          </aside>
        </div>,
        document.body,
      ) : null}
    </div>
  );
}

/** Copia o telefone e confirma no próprio botão (nível 1, sem som). */
export function CopyPhoneButton({ phone }: { phone: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={styles.iconbtn}
      aria-label={copied ? "Telefone copiado" : "Copiar telefone"}
      title={copied ? "Copiado" : "Copiar telefone"}
      onClick={() => {
        void navigator.clipboard?.writeText(phone).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1600); }).catch(() => undefined);
      }}
    >
      {copied
        ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12 5 5 9-10" /></svg>
        : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="3" /><path d="M5 15V6a2 2 0 0 1 2-2h9" /></svg>}
    </button>
  );
}

/** Abas da coluna principal: cada aba mostra uma peça; as outras ficam montadas e escondidas (mantêm o estado). */
export function MainTabs({ tabs, initial }: { tabs: Array<{ id: string; label: string; count?: number | null; disabled?: boolean; hint?: string; content: ReactNode }>; initial: string }) {
  const [active, setActive] = useState(tabs.some((tab) => tab.id === initial && !tab.disabled) ? initial : tabs[0]?.id);
  return (
    <>
      <div className={styles.tabs} role="tablist" aria-label="Atendimento" data-region="timeline">
        {tabs.map((tab) => (
          <button key={tab.id} type="button" role="tab" className={styles.tab} aria-selected={active === tab.id} aria-controls={`lead-tab-${tab.id}`} disabled={tab.disabled} title={tab.hint} onClick={() => setActive(tab.id)}>
            {tab.label}
            {tab.count ? <span className={styles.tabCount}>{tab.count}</span> : null}
          </button>
        ))}
      </div>
      {tabs.map((tab) => (
        <div key={tab.id} id={`lead-tab-${tab.id}`} role="tabpanel" data-region="timeline" hidden={active !== tab.id} className={styles.slot}>
          {tab.content}
        </div>
      ))}
    </>
  );
}

export type TimelineEvent = {
  id: string;
  type: "msg" | "stage" | "assign" | "note" | "task" | "doc" | "quote" | "system";
  label: string;
  text: string;
  at: string;
  by: string | null;
  dir?: "in" | "out";
};

const ICON: Record<TimelineEvent["type"], string> = {
  msg: "M21 12a8 8 0 0 1-11.7 7.1L4 20l1-4.6A8 8 0 1 1 21 12z",
  stage: "M4 12h12M12 6l6 6-6 6",
  assign: "M16 19v-1a4 4 0 0 0-8 0v1M12 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6",
  note: "M5 4h10l4 4v12H5zM14 4v5h5",
  task: "M9 12l2 2 4-4M5 4h14v16H5z",
  doc: "M7 3h7l5 5v13H7zM14 3v5h5",
  quote: "M4 7h16M4 12h10M4 17h7",
  system: "M12 8v5M12 16h.01M10.3 3.9 2.6 17a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z",
};

const FILTERS: Array<{ id: "tudo" | "msg" | "stage" | "note" | "task" | "doc" | "system"; label: string; types: Array<TimelineEvent["type"]> }> = [
  { id: "tudo", label: "Tudo", types: [] },
  { id: "msg", label: "Mensagens", types: ["msg"] },
  { id: "stage", label: "Etapas", types: ["stage", "assign"] },
  { id: "note", label: "Notas", types: ["note"] },
  { id: "task", label: "Tarefas", types: ["task"] },
  { id: "doc", label: "Documentos", types: ["doc", "quote"] },
  { id: "system", label: "Sistema", types: ["system"] },
];

const PAGE = 20;
const timeFormat = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Sao_Paulo" });

/** Linha do tempo única: mensagens, etapas, atribuições, notas, tarefas, documentos e avisos, com filtro e nota rápida. */
export function LeadTimeline1a1({ leadId, events, canWriteNote }: { leadId: string; events: TimelineEvent[]; canWriteNote: boolean }) {
  const router = useRouter();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["id"]>("tudo");
  const [limit, setLimit] = useState(PAGE);
  const [note, setNote] = useState("");
  const [localNotes, setLocalNotes] = useState<TimelineEvent[]>([]);
  const all = [...localNotes, ...events];
  const types = FILTERS.find((item) => item.id === filter)?.types ?? [];
  const visible = types.length ? all.filter((event) => types.includes(event.type)) : all;
  const counts = Object.fromEntries(FILTERS.map((item) => [item.id, item.types.length ? all.filter((event) => item.types.includes(event.type)).length : all.length]));

  async function saveNote() {
    const content = note.trim();
    if (!content) return { ok: false as const, reason: "Escreva a nota antes de salvar." };
    const formData = new FormData();
    formData.set("leadId", leadId);
    formData.set("content", content);
    const result = await addLeadNoteAction({}, formData);
    if (result.error) return { ok: false as const, reason: result.error };
    setLocalNotes((current) => [{ id: `local-${Date.now()}`, type: "note", label: "Nota", text: content, at: new Date().toISOString(), by: "Você" }, ...current]);
    setNote("");
    router.refresh();
    return { ok: true as const };
  }

  return (
    <section className={cn(styles.card, styles.cardPad)} aria-label="Linha do tempo">
      {canWriteNote ? (
        <div className={styles.note}>
          <label className="sr-only" htmlFor="lead-nota">Nota rápida</label>
          <textarea
            id="lead-nota"
            className={styles.noteInput}
            placeholder="Escreva uma nota para a equipe"
            maxLength={2000}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                event.preventDefault();
                document.getElementById("lead-nota-salvar")?.querySelector("button")?.click();
              }
            }}
          />
          <div className={styles.noteFoot}>
            <span className={styles.small}>Ctrl + Enter salva</span>
            <span id="lead-nota-salvar">
              <LiteActionButton size="sm" tone="secondary" busyLabel="Salvando…" doneLabel="Nota salva" keeps="O texto continua no campo." onAction={saveNote} disabled={!note.trim()}>Salvar nota</LiteActionButton>
            </span>
          </div>
        </div>
      ) : null}
      <div className={styles.filters} role="group" aria-label="Filtrar a linha do tempo">
        {FILTERS.filter((item) => item.id === "tudo" || counts[item.id] > 0).map((item) => (
          <button key={item.id} type="button" className={styles.chip} aria-pressed={filter === item.id} onClick={() => { setFilter(item.id); setLimit(PAGE); }}>
            {item.label} <span className={styles.tabCount}>{counts[item.id]}</span>
          </button>
        ))}
      </div>
      {visible.length ? (
        <ol className={styles.tl}>
          {visible.slice(0, limit).map((event) => (
            <li key={event.id} className={styles.tlItem}>
              <span className={styles.tlIcon} data-kind={event.type === "msg" ? `message-${event.dir ?? "in"}` : event.type} aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={ICON[event.type]} /></svg>
              </span>
              <div style={{ minWidth: 0 }}>
                <div className={styles.tlHead}>
                  <span className={styles.tlLabel}>{event.label}</span>
                  <time className={styles.tlTime} dateTime={event.at}>{timeFormat.format(new Date(event.at)).replace(",", "")}</time>
                </div>
                {event.type === "msg"
                  ? <span className={styles.tlBubble} data-dir={event.dir ?? "in"}>{event.text}</span>
                  : event.text ? <p className={styles.tlText}>{event.text}</p> : null}
                {event.by ? <p className={styles.tlBy}>por {event.by}</p> : null}
              </div>
            </li>
          ))}
        </ol>
      ) : <p className={styles.empty}>{all.length ? "Nada aqui com esse filtro." : "Nenhum registro ainda."}</p>}
      {visible.length > limit ? (
        <button type="button" className={cn(styles.pill, styles.pillQuiet, styles.pillSm, styles.more)} onClick={() => setLimit((current) => current + PAGE)}>Ver mais antigas</button>
      ) : null}
    </section>
  );
}
