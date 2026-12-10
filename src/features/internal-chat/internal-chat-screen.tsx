"use client";

/**
 * Chat interno (Lite, 30/11/2026), cópia 1:1 do artifact "Chat interno da equipe"
 * (https://claude.ai/artifact/NyZaNdaLeg3sBZBw27b24S): lista com busca e abas Todas / Não lidas / Grupos, conversa no
 * desenho da Conversas (balões de 16px, anexos, áudio), nova conversa, novo grupo e detalhes em gaveta
 * (LiteSidePanel, a gaveta do lead). Mesmas rotas e ações de antes; nada do que o chat fazia saiu.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, FileText, Info, Menu, Mic, Paperclip, Plus, Search, Users } from "@/components/icons";

import { AreaIconChat } from "@/components/nav-area-icons";
import { LiteSidePanel } from "@/components/lite/data/side-panel";
import { ResizeHandle } from "@/components/lite/vivo";
import { useOptionalSidebar } from "@/components/ui/sidebar";
import { REALTIME_SYNC_BROWSER_EVENT, type RealtimeSyncBrowserDetail } from "@/components/providers/realtime-events";
import { toast } from "@/components/ui/sonner";
import { cn } from "@/lib/utils";

import s from "./internal-chat.module.css";

type Contact = {
  userId: string;
  name: string;
  email: string;
  image: string | null;
  role: string;
  jobTitle: string;
  availabilityStatus: string;
};
type Conversation = {
  id: string;
  type: string;
  name: string | null;
  image: string | null;
  role: string | null;
  jobTitle: string | null;
  participants: Array<{ userId: string; name: string; image: string | null; role: string; jobTitle: string }>;
  lastMessage: string;
  lastMessageAt: Date | string;
  unreadCount: number;
};
type ChatMessage = {
  id: string;
  conversationId: string;
  senderUserId: string;
  senderName: string;
  senderImage: string | null;
  kind: string;
  body: string | null;
  createdAt: Date | string;
  attachmentId: string | null;
  filename: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
};
type Home = { contacts: Contact[]; conversations: Conversation[] };
type ChatFile = { id: string; filename: string; mimeType: string; sizeBytes: number; createdAt: Date | string; kind: string; uploadedByName: string };
type ListTab = "all" | "unread" | "groups";
type Drawer = null | "new" | "group" | "details";

const EMPTY_MESSAGES: ChatMessage[] = [];
const TONES = ["blue", "violet", "teal", "amber"] as const;

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "?";
}
/** Cor do avatar estável por pessoa ou grupo (uma das quatro cores de categoria). */
function toneOf(key: string) {
  let hash = 0;
  for (const char of key) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return TONES[hash % TONES.length];
}
function roleName(role: string, jobTitle?: string | null) {
  if (jobTitle && jobTitle !== "broker") {
    const names: Record<string, string> = { finance: "Financeiro", marketing: "Marketing", operations: "Operações", support: "Suporte", manager: "Gestão", supervisor: "Supervisão", director: "Direção" };
    if (names[jobTitle]) return names[jobTitle];
  }
  const names: Record<string, string> = { director: "Direção", manager: "Gestão", supervisor: "Supervisão" };
  return names[role] ?? role;
}
function availabilityLabel(status: string) {
  return status === "available" ? "Disponível" : status === "paused" ? "Pausado" : "Fora";
}
function formatTime(value: Date | string) {
  return new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}
function dayKey(value: Date | string) {
  return new Date(value).toDateString();
}
function formatDay(value: Date | string) {
  const date = new Date(value);
  const today = new Date();
  const yesterday = new Date(today.getTime() - 86_400_000);
  if (date.toDateString() === today.toDateString()) return "Hoje";
  if (date.toDateString() === yesterday.toDateString()) return "Ontem";
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit" }).format(date);
}
function formatListDate(value: Date | string) {
  const label = formatDay(value);
  return label === "Hoje" ? formatTime(value) : label;
}
function formatSize(value: number | null) {
  if (!value) return "";
  return value < 1024 * 1024 ? Math.max(1, Math.round(value / 1024)) + " KB" : (value / 1024 / 1024).toFixed(1) + " MB";
}
function fileHref(fileId: string | null) {
  return fileId ? "/api/internal-chat/files/" + fileId : "#";
}

function ChatAvatar({ name, image, toneKey, group = false, size, online = false }: { name: string; image?: string | null; toneKey: string; group?: boolean; size?: "sm" | "xs"; online?: boolean }) {
  return (
    <span className={cn(s.av, size === "sm" && s.avSm, size === "xs" && s.avXs, group && s.avGroup)} data-tone={toneOf(toneKey)} aria-hidden="true">
      {group ? <Users /> : image ? <img src={image} alt="" /> : initials(name)}
      {online ? <span className={s.on} /> : null}
    </span>
  );
}

const LIST_WIDTH_DEFAULT = 360;
const LIST_WIDTH_MIN = 300;
const LIST_WIDTH_MAX = 480;
const LIST_WIDTH_KEY = "ancorahub:chat-interno:list-width";

/** Abre o menu principal no celular (como na /conversas): o data-mobile-nav tira a barra de cima. */
function ChatMenuButton() {
  const sidebar = useOptionalSidebar();
  if (!sidebar) return null;
  return (
    <button type="button" data-mobile-nav className={cn(s.ib, s.narrowOnly)} aria-label="Abrir menu principal" onClick={() => sidebar.setOpenMobile(true)}>
      <Menu aria-hidden="true" />
    </button>
  );
}

export function InternalChatScreen({
  currentUserId,
  home,
  activeConversationId = null,
  initialMessages = EMPTY_MESSAGES,
  isDirector,
}: {
  currentUserId: string;
  home: Home;
  activeConversationId?: string | null;
  initialMessages?: ChatMessage[];
  isDirector: boolean;
}) {
  const router = useRouter();

  const [tab, setTab] = useState<ListTab>("all");
  const [listWidth, setListWidth] = useState(LIST_WIDTH_DEFAULT);
  useEffect(() => {
    try {
      const saved = Number(window.localStorage.getItem(LIST_WIDTH_KEY));
      if (Number.isFinite(saved) && saved >= LIST_WIDTH_MIN && saved <= LIST_WIDTH_MAX) setListWidth(saved);
    } catch { /* sem armazenamento: fica o padrão */ }
  }, []);
  const saveListWidth = (width: number) => {
    try { window.localStorage.setItem(LIST_WIDTH_KEY, String(width)); } catch { /* fica só nesta visita */ }
  };
  const [search, setSearch] = useState("");
  const [peopleSearch, setPeopleSearch] = useState("");
  const [messages, setMessages] = useState(initialMessages);
  const [conversationFiles, setConversationFiles] = useState<ChatFile[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [drawer, setDrawer] = useState<Drawer>(null);
  const [groupMode, setGroupMode] = useState<"create" | "manage">("create");
  const [recording, setRecording] = useState(false);
  const [creating, setCreating] = useState(false);
  const [savingGroup, setSavingGroup] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const selected = home.conversations.find((item) => item.id === activeConversationId) ?? null;
  const contactsById = useMemo(() => new Map(home.contacts.map((contact) => [contact.userId, contact])), [home.contacts]);
  const directContact = selected?.type === "direct" ? selected.participants.find((person) => person.userId !== currentUserId) : undefined;
  const directAvailability = directContact ? contactsById.get(directContact.userId)?.availabilityStatus : undefined;

  const reloadFiles = useCallback(async () => {
    if (!activeConversationId) return null;
    const response = await fetch("/api/internal-chat/" + activeConversationId + "/files", { cache: "no-store" });
    return response.ok ? (await response.json() as { files: ChatFile[] }).files : null;
  }, [activeConversationId]);

  useEffect(() => {
    if (drawer !== "details") return;
    let active = true;
    void reloadFiles().then((files) => { if (active && files) setConversationFiles(files); }).catch(() => undefined);
    return () => { active = false; };
  }, [reloadFiles, drawer]);
  useEffect(() => {
    if (!activeConversationId) return;
    void fetch("/api/internal-chat/" + activeConversationId + "/read", { method: "POST" }).then(() => router.refresh()).catch(() => undefined);
  }, [activeConversationId, router]);
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "auto", block: "end" });
  }, [messages.length]);
  useEffect(() => {
    const onRealtime = (event: Event) => {
      const detail = (event as CustomEvent<RealtimeSyncBrowserDetail>).detail;
      if (detail?.kind !== "domain.invalidated" || detail.domain !== "internal_chat") return;
      if (!activeConversationId) {
        router.refresh();
        return;
      }
      void fetch("/api/internal-chat/" + activeConversationId + "/messages", { cache: "no-store" })
        .then(async (response) => response.ok ? response.json() as Promise<{ messages: ChatMessage[] }> : null)
        .then((payload) => {
          if (payload) setMessages(payload.messages);
          if (drawer === "details") void reloadFiles().then((files) => { if (files) setConversationFiles(files); }).catch(() => undefined);
        })
        .catch(() => undefined);
    };
    window.addEventListener(REALTIME_SYNC_BROWSER_EVENT, onRealtime);
    return () => window.removeEventListener(REALTIME_SYNC_BROWSER_EVENT, onRealtime);
  }, [activeConversationId, reloadFiles, router, drawer]);
  useEffect(() => () => {
    recorderRef.current?.stream.getTracks().forEach((track) => track.stop());
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  const unreadTotal = home.conversations.filter((item) => item.unreadCount > 0).length;
  const filteredConversations = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("pt-BR");
    return home.conversations.filter((item) => {
      if (tab === "unread" && item.unreadCount === 0) return false;
      if (tab === "groups" && item.type !== "group") return false;
      return !query || item.name?.toLocaleLowerCase("pt-BR").includes(query) || item.lastMessage.toLocaleLowerCase("pt-BR").includes(query);
    });
  }, [home.conversations, search, tab]);
  const filteredContacts = useMemo(() => {
    const query = peopleSearch.trim().toLocaleLowerCase("pt-BR");
    return home.contacts.filter((item) => !query || item.name.toLocaleLowerCase("pt-BR").includes(query) || item.email.toLocaleLowerCase("pt-BR").includes(query) || roleName(item.role, item.jobTitle).toLocaleLowerCase("pt-BR").includes(query));
  }, [home.contacts, peopleSearch]);

  const openDirect = useCallback(async (userId: string) => {
    try {
      setCreating(true);
      const response = await fetch("/api/internal-chat/direct", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Não foi possível abrir a conversa.");
      setDrawer(null);
      router.push("/chat-interno/" + payload.conversationId);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível abrir a conversa.");
    } finally { setCreating(false); }
  }, [router]);

  const sendTextRef = useRef<(() => Promise<void>) | null>(null);
  // Enviar é ação frequente (FEEDBACK.md nível 0): sem som nem celebração; o texto só sai do campo depois do servidor.
  const sendText = useCallback(async () => {
    const body = draft.trim();
    if (!body || !activeConversationId || sending) return;
    setSending(true);
    try {
      const response = await fetch("/api/internal-chat/" + activeConversationId + "/messages", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Não foi possível enviar a mensagem.");
      setDraft("");
      const refreshed = await fetch("/api/internal-chat/" + activeConversationId + "/messages", { cache: "no-store" });
      if (refreshed.ok) setMessages((await refreshed.json()).messages);
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível enviar a mensagem.", {
        description: "O texto continua no campo.",
        action: { label: "Tentar de novo", onClick: () => { void sendTextRef.current?.(); } },
      });
    } finally { setSending(false); }
  }, [activeConversationId, draft, router, sending]);
  useEffect(() => { sendTextRef.current = sendText; }, [sendText]);

  const sendFile = useCallback(async (file: File) => {
    if (!activeConversationId) return;
    const form = new FormData();
    form.set("conversationId", activeConversationId);
    form.set("file", file);
    try {
      const response = await fetch("/api/internal-chat/files", { method: "POST", body: form });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Não foi possível enviar o arquivo.");
      const refreshed = await fetch("/api/internal-chat/" + activeConversationId + "/messages", { cache: "no-store" });
      if (refreshed.ok) setMessages((await refreshed.json()).messages);
      if (drawer === "details") {
        const files = await reloadFiles();
        if (files) setConversationFiles(files);
      }
      router.refresh();
      toast.success(file.type.startsWith("audio/") ? "Áudio enviado" : "Arquivo enviado");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível enviar o arquivo.");
    }
  }, [activeConversationId, reloadFiles, router, drawer]);

  const toggleRecorder = useCallback(async () => {
    if (recording) {
      recorderRef.current?.stop();
      setRecording(false);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      toast.error("Este navegador não permite gravar áudio.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"].find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorderRef.current = recorder;
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
        if (blob.size) void sendFile(new File([blob], "audio-" + Date.now() + ".webm", { type: blob.type }));
      };
      recorder.start();
      setRecording(true);
    } catch {
      toast.error("Não foi possível acessar o microfone.");
    }
  }, [recording, sendFile]);

  const createGroup = useCallback(async (name: string, memberIds: string[]) => {
    const response = await fetch("/api/internal-chat/groups", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, memberIds }),
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error ?? "Não foi possível criar o grupo.");
    setDrawer(null);
    router.push("/chat-interno/" + payload.conversationId);
    router.refresh();
    toast.success("Grupo criado");
  }, [router]);

  const updateGroup = useCallback(async (name: string, memberIds: string[]) => {
    if (!selected) return;
    const existingIds = selected.participants.map((person) => person.userId).filter((userId) => userId !== currentUserId);
    const addUserIds = memberIds.filter((id) => !existingIds.includes(id));
    const removeUserIds = existingIds.filter((id) => !memberIds.includes(id));
    const response = await fetch("/api/internal-chat/" + selected.id, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, addUserIds, removeUserIds }),
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error ?? "Não foi possível atualizar o grupo.");
    setDrawer(null);
    router.refresh();
    toast.success("Grupo atualizado");
  }, [currentUserId, router, selected]);

  // O modo da gaveta decide (antes o envio olhava o grupo aberto e "Criar grupo" editava o grupo selecionado).
  const submitGroup = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    const memberIds = form.getAll("members").map(String);
    setSavingGroup(true);
    try {
      if (groupMode === "manage" && selected?.type === "group") await updateGroup(name, memberIds);
      else await createGroup(name, memberIds);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar o grupo.");
    } finally { setSavingGroup(false); }
  };
  const openCreateGroup = () => { setGroupMode("create"); setDrawer("group"); };
  const openManageGroup = () => { setGroupMode("manage"); setDrawer("group"); };

  const tabs: Array<{ id: ListTab; label: string; count?: number }> = [
    { id: "all", label: "Todas" },
    { id: "unread", label: "Não lidas", count: unreadTotal },
    { id: "groups", label: "Grupos" },
  ];
  const tabIndex = tabs.findIndex((item) => item.id === tab);
  const managing = groupMode === "manage" && selected?.type === "group";

  return (
    <main className={cn("arc-venancor", s.page)} data-skin="diretor" data-open={activeConversationId ? "true" : "false"}>
      <div className={s.work} data-open={activeConversationId ? "true" : "false"} style={{ "--ic-list-w": `${listWidth}px` } as CSSProperties}>
        <aside className={s.list} aria-label="Conversas">
          <ResizeHandle
            className={s.resizeWide}
            label="Largura da lista de conversas"
            value={listWidth}
            min={LIST_WIDTH_MIN}
            max={LIST_WIDTH_MAX}
            onChange={setListWidth}
            onCommit={saveListWidth}
          />
          <div className={s.listTop}>
            <ChatMenuButton />
            <h1 className={s.title}>Chat</h1>
            {isDirector ? (
              <button type="button" className={s.ib} aria-label="Novo grupo" title="Novo grupo" onClick={openCreateGroup}><Users aria-hidden="true" /></button>
            ) : null}
            <button type="button" className={cn(s.ib, s.ibAction)} aria-label="Nova conversa" title="Nova conversa" onClick={() => setDrawer("new")}><Plus aria-hidden="true" /></button>
          </div>
          <p className={s.pulse}>Conversas privadas entre direção, gestão e supervisão{unreadTotal ? ` · ${unreadTotal} ${unreadTotal === 1 ? "conversa não lida" : "conversas não lidas"}` : ""}</p>
          <div className={s.listHead}>
            <label className={s.search}>
              <Search aria-hidden="true" />
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar conversa" aria-label="Buscar conversa" />
            </label>
            <div className={s.seg} role="group" aria-label="Filtrar conversas">
              <span className={s.segThumb} aria-hidden="true" style={{ transform: `translateX(${tabIndex * 100}%)` }} />
              {tabs.map((item) => (
                <button key={item.id} type="button" aria-pressed={tab === item.id} onClick={() => setTab(item.id)}>
                  {item.label}{item.count ? <b>{item.count}</b> : null}
                </button>
              ))}
            </div>
          </div>
          <div className={s.rows}>
            {filteredConversations.map((conversation) => {
              const other = conversation.type === "direct" ? conversation.participants.find((person) => person.userId !== currentUserId) : undefined;
              const online = other ? contactsById.get(other.userId)?.availabilityStatus === "available" : false;
              return (
                <button
                  key={conversation.id}
                  type="button"
                  className={cn(s.row, conversation.unreadCount > 0 && s.unread)}
                  aria-current={conversation.id === activeConversationId ? "page" : undefined}
                  onClick={() => router.push("/chat-interno/" + conversation.id)}
                >
                  <ChatAvatar name={conversation.name ?? "Chat"} image={conversation.image} toneKey={conversation.id} group={conversation.type === "group"} online={online} />
                  <span className={s.rowText}>
                    <span className={s.rowName}>{conversation.name}</span>
                    <span className={s.rowPreview}>{conversation.lastMessage || (conversation.type === "group" ? "Grupo da equipe" : "Comece a conversa")}</span>
                  </span>
                  <span className={s.rowSide}>
                    <span className={s.time}>{formatListDate(conversation.lastMessageAt)}</span>
                    {conversation.unreadCount > 0 ? <span className={s.badge} aria-label={`${conversation.unreadCount} não lidas`}>{conversation.unreadCount > 9 ? "9+" : conversation.unreadCount}</span> : null}
                  </span>
                </button>
              );
            })}
            {filteredConversations.length === 0 ? (
              <div className={s.listEmpty}>
                {home.conversations.length === 0 ? (
                  <>
                    <div className={s.emptyIcon}><AreaIconChat /></div>
                    <p className={s.muted}>Nenhuma conversa ainda. Fale em particular com alguém da direção, gestão ou supervisão.</p>
                    <p><button type="button" className={cn(s.pill, s.pillAction)} onClick={() => setDrawer("new")}><Plus aria-hidden="true" />Nova conversa</button></p>
                  </>
                ) : tab === "unread" ? "Tudo lido por aqui." : tab === "groups" ? "Nenhum grupo ainda." : "Nada encontrado com essa busca."}
              </div>
            ) : null}
          </div>
        </aside>

        <section className={s.thread} aria-label="Conversa">
          {selected ? (
            <>
              <div className={s.threadHead}>
                <button type="button" className={cn(s.ib, s.ibBack)} aria-label="Voltar às conversas" onClick={() => router.push("/chat-interno")}><ArrowLeft aria-hidden="true" /></button>
                <ChatAvatar name={selected.name ?? "Chat"} image={selected.image} toneKey={selected.id} group={selected.type === "group"} size="sm" online={directAvailability === "available"} />
                <div className={s.who}>
                  <b>{selected.name}</b>
                  <span>{selected.type === "group" ? `${selected.participants.length} pessoas` : `${roleName(selected.role ?? "", selected.jobTitle)}${directAvailability ? ` · ${availabilityLabel(directAvailability)}` : ""}`}</span>
                </div>
                <button type="button" className={s.ib} aria-label="Arquivos da conversa" title="Arquivos" onClick={() => setDrawer("details")}><FileText aria-hidden="true" /></button>
                <button type="button" className={s.ib} aria-label="Detalhes da conversa" title="Detalhes" aria-pressed={drawer === "details"} onClick={() => setDrawer("details")}><Info aria-hidden="true" /></button>
              </div>
              <div role="log" aria-label="Mensagens da conversa" aria-live="polite" className={s.msgs}>
                {messages.length === 0 ? (
                  <div className={s.threadEmpty}>
                    <div className={s.emptyIcon}><AreaIconChat /></div>
                    <b>Conversa iniciada</b>
                    Envie a primeira mensagem.
                  </div>
                ) : messages.map((message, index) => {
                  const own = message.senderUserId === currentUserId;
                  const newDay = index === 0 || dayKey(messages[index - 1]!.createdAt) !== dayKey(message.createdAt);
                  return (
                    <div key={message.id} style={{ display: "contents" }}>
                      {newDay ? <span className={s.day}>{formatDay(message.createdAt)}</span> : null}
                      <div className={cn(s.msg, own && s.own)}>
                        {!own ? <ChatAvatar name={message.senderName} image={message.senderImage} toneKey={message.senderUserId} size="xs" /> : null}
                        <div className={s.bubble}>
                          {!own && selected.type === "group" ? <span className={s.from}>{message.senderName}</span> : null}
                          {message.kind === "audio" && message.attachmentId ? (
                            <audio controls preload="none" src={fileHref(message.attachmentId)} className={s.audio} aria-label={"Áudio enviado por " + message.senderName} />
                          ) : null}
                          {message.attachmentId && message.kind !== "audio" ? (
                            <a href={fileHref(message.attachmentId)} target="_blank" rel="noreferrer" className={s.att}>
                              <span className={s.fileIcon}><FileText aria-hidden="true" /></span>
                              <span><span className={s.attName}>{message.filename}</span><span className={s.attMeta}>{formatSize(message.sizeBytes)}</span></span>
                            </a>
                          ) : null}
                          {message.body ? <p>{message.body}</p> : null}
                          <span className={s.meta}>{formatTime(message.createdAt)}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
                <div ref={bottomRef} />
              </div>
              {recording ? (
                <div aria-live="polite" className={s.recording}>
                  <span><span className={s.recDot} aria-hidden="true" />Gravando áudio…</span>
                  <button type="button" onClick={() => void toggleRecorder()}>Finalizar e enviar</button>
                </div>
              ) : null}
              <div className={s.composer}>
                <input ref={fileInputRef} type="file" className="sr-only" onChange={(event) => { const file = event.target.files?.[0]; if (file) void sendFile(file); event.currentTarget.value = ""; }} />
                <div className={s.field}>
                  <input
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void sendText(); } }}
                    placeholder="Escreva uma mensagem…"
                    aria-label="Mensagem"
                  />
                  <button type="button" className={s.ib} aria-label="Anexar arquivo" title="Anexar arquivo" onClick={() => fileInputRef.current?.click()}><Paperclip aria-hidden="true" /></button>
                  <button type="button" className={s.ib} aria-pressed={recording} aria-label={recording ? "Finalizar áudio" : "Gravar áudio"} title={recording ? "Finalizar áudio" : "Gravar áudio"} onClick={() => void toggleRecorder()}><Mic aria-hidden="true" /></button>
                </div>
                <button type="button" className={cn(s.send, sending && s.sending)} disabled={!draft.trim() || sending} aria-label={sending ? "Enviando mensagem" : "Enviar mensagem"} aria-busy={sending || undefined} onClick={() => void sendText()}><ArrowRight aria-hidden="true" /></button>
              </div>
              <p className={s.hint}>Enter envia · arquivos só para quem está na conversa</p>
            </>
          ) : (
            <div className={s.threadEmpty}>
              <div className={s.emptyIcon}><AreaIconChat /></div>
              <b>Seu espaço de conversa</b>
              Escolha uma conversa ou fale com alguém da equipe.
              <p><button type="button" className={cn(s.pill, s.pillAction)} onClick={() => setDrawer("new")}><Plus aria-hidden="true" />Nova conversa</button></p>
            </div>
          )}
        </section>
      </div>

      <button type="button" className={cn(s.pill, s.pillAction, s.fab)} onClick={() => setDrawer("new")}><Plus aria-hidden="true" />Nova conversa</button>

      <LiteSidePanel open={drawer === "new"} onOpenChange={(open) => setDrawer(open ? "new" : null)} title="Nova conversa" description="Escolha alguém da equipe administrativa">
        <div className={s.stack}>
          <label className={s.search}>
            <Search aria-hidden="true" />
            <input value={peopleSearch} onChange={(event) => setPeopleSearch(event.target.value)} placeholder="Buscar por nome, e-mail ou função" aria-label="Buscar pessoa" />
          </label>
          <div className={s.people}>
            {filteredContacts.map((contact) => (
              <button key={contact.userId} type="button" className={s.person} disabled={creating} onClick={() => void openDirect(contact.userId)}>
                <ChatAvatar name={contact.name} image={contact.image} toneKey={contact.userId} size="sm" />
                <span>
                  <span className={s.personName}>{contact.name}</span>
                  <span className={s.personMeta}><i className={s.sd} data-off={contact.availabilityStatus !== "available"} aria-hidden="true" />{roleName(contact.role, contact.jobTitle)} · {availabilityLabel(contact.availabilityStatus)}</span>
                </span>
                <span className={s.link}>Conversar</span>
              </button>
            ))}
            {filteredContacts.length === 0 ? <p className={s.muted}>Ninguém encontrado com essa busca.</p> : null}
          </div>
        </div>
      </LiteSidePanel>

      {isDirector ? (
        <LiteSidePanel open={drawer === "group"} onOpenChange={(open) => setDrawer(open ? "group" : null)} title={managing ? "Editar grupo" : "Novo grupo"} description={managing ? "Atualize o nome e os participantes" : "Grupos são espaços privados da equipe"}>
          <form key={managing ? "manage-" + selected?.id : "create"} onSubmit={(event) => void submitGroup(event)} className={s.stack}>
            <label className={s.stack} style={{ gap: 6 }}>
              <span className={s.label}>Nome do grupo</span>
              <input name="name" required maxLength={80} defaultValue={managing ? selected?.name ?? "" : ""} placeholder="Ex.: Gestão comercial" className={s.input} />
            </label>
            <div className={s.stack} style={{ gap: 4 }}>
              <p className={s.cardHead}>Participantes <span>de 2 a 39 pessoas, além de você</span></p>
              <div className={s.people}>
                {home.contacts.map((contact) => {
                  const checked = managing && Boolean(selected?.participants.some((person) => person.userId === contact.userId));
                  return (
                    <label key={contact.userId} className={s.person}>
                      <ChatAvatar name={contact.name} image={contact.image} toneKey={contact.userId} size="sm" />
                      <span><span className={s.personName}>{contact.name}</span><span className={s.personMeta}>{roleName(contact.role, contact.jobTitle)}</span></span>
                      <input type="checkbox" name="members" value={contact.userId} defaultChecked={checked} className={s.check} />
                    </label>
                  );
                })}
              </div>
            </div>
            <div className={s.formActions}>
              <button type="button" className={s.pill} onClick={() => setDrawer(null)}>Cancelar</button>
              <button type="submit" className={cn(s.pill, s.pillAction)} disabled={savingGroup}>{savingGroup ? "Salvando…" : managing ? "Salvar alterações" : "Criar grupo"}</button>
            </div>
          </form>
        </LiteSidePanel>
      ) : null}

      {selected ? (
        <LiteSidePanel open={drawer === "details"} onOpenChange={(open) => setDrawer(open ? "details" : null)} title={selected.name ?? "Conversa"} description={selected.type === "group" ? `Grupo · ${selected.participants.length} pessoas` : roleName(selected.role ?? "", selected.jobTitle)}>
          {selected.type === "group" ? (
            <div className={s.stack}>
              <p className={s.cardHead}>Membros <span>{selected.participants.length}</span></p>
              <div className={s.people}>
                {selected.participants.map((person) => {
                  const status = contactsById.get(person.userId)?.availabilityStatus;
                  return (
                    <div key={person.userId} className={s.person}>
                      <ChatAvatar name={person.name} image={person.image} toneKey={person.userId} size="sm" />
                      <span>
                        <span className={s.personName}>{person.userId === currentUserId ? "Você" : person.name}</span>
                        <span className={s.personMeta}>{status ? <i className={s.sd} data-off={status !== "available"} aria-hidden="true" /> : null}{roleName(person.role, person.jobTitle)}{status ? ` · ${availabilityLabel(status)}` : ""}</span>
                      </span>
                      <span />
                    </div>
                  );
                })}
              </div>
              {isDirector ? <div className={s.formActions}><button type="button" className={s.pill} onClick={openManageGroup}><Users aria-hidden="true" />Editar grupo</button></div> : null}
            </div>
          ) : null}
          <div className={s.stack}>
            <p className={s.cardHead}>Arquivos <span>{conversationFiles.length}</span></p>
            {conversationFiles.length ? (
              <div className={s.files}>
                {conversationFiles.map((file) => (
                  <a key={file.id} href={fileHref(file.id)} target="_blank" rel="noreferrer" className={s.file}>
                    <span className={s.fileIcon} data-kind={file.kind === "audio" ? "audio" : undefined}>{file.kind === "audio" ? <Mic aria-hidden="true" /> : <FileText aria-hidden="true" />}</span>
                    <span><span className={s.attName}>{file.filename}</span><span className={s.attMeta}>{formatSize(file.sizeBytes)} · {formatListDate(file.createdAt)} · {file.uploadedByName}</span></span>
                  </a>
                ))}
              </div>
            ) : <p className={s.muted}>Os arquivos e áudios enviados nesta conversa aparecem aqui. Só quem está na conversa consegue abrir.</p>}
          </div>
        </LiteSidePanel>
      ) : null}
    </main>
  );
}
