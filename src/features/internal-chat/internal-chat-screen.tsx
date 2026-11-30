"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/components/ui/sonner";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogPopup, DialogTitle } from "@/components/ui/dialog";
import { ArrowLeft, Check, File as FileIcon, FileText, MagnifyingGlass, Microphone, Paperclip, PaperPlaneTilt, UserList, UsersThree, X } from "@/components/huge-icons";
import { REALTIME_SYNC_BROWSER_EVENT, type RealtimeSyncBrowserDetail } from "@/components/providers/realtime-events";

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
const EMPTY_MESSAGES: ChatMessage[] = [];

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "?";
}
function roleName(role: string, jobTitle?: string | null) {
  if (jobTitle && jobTitle !== "broker") {
    const names: Record<string, string> = { finance: "Financeiro", marketing: "Marketing", operations: "Operações", support: "Suporte" };
    return names[jobTitle] ?? jobTitle;
  }
  const names: Record<string, string> = { director: "Direção", manager: "Gestor", supervisor: "Supervisor" };
  return names[role] ?? role;
}
function formatTime(value: Date | string) {
  const date = new Date(value);
  return new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" }).format(date);
}
function formatDate(value: Date | string) {
  const date = new Date(value);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return formatTime(date);
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit" }).format(date);
}
function formatSize(value: number | null) {
  if (!value) return "";
  return value < 1024 * 1024 ? Math.max(1, Math.round(value / 1024)) + " KB" : (value / 1024 / 1024).toFixed(1) + " MB";
}
function fileHref(fileId: string | null) {
  return fileId ? "/api/internal-chat/files/" + fileId : "#";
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

  const [tab, setTab] = useState<"chats" | "people">("chats");
  const [search, setSearch] = useState("");
  const [messages, setMessages] = useState(initialMessages);
  const [conversationFiles, setConversationFiles] = useState<ChatFile[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [showFiles, setShowFiles] = useState(false);
  const [showGroup, setShowGroup] = useState(false);
  const [groupMode, setGroupMode] = useState<"create" | "manage">("create");
  const [recording, setRecording] = useState(false);
  const [creating, setCreating] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const selected = home.conversations.find((item) => item.id === activeConversationId) ?? null;
  const reloadFiles = useCallback(async () => {
    if (!activeConversationId) return null;
    const response = await fetch("/api/internal-chat/" + activeConversationId + "/files", { cache: "no-store" });
    return response.ok ? (await response.json() as { files: ChatFile[] }).files : null;
  }, [activeConversationId]);

  useEffect(() => {
    if (!showFiles) return;
    let active = true;
    void reloadFiles().then((files) => { if (active && files) setConversationFiles(files); }).catch(() => undefined);
    return () => { active = false; };
  }, [reloadFiles, showFiles]);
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
          if (showFiles) void reloadFiles().then((files) => { if (files) setConversationFiles(files); }).catch(() => undefined);
        })
        .catch(() => undefined);
    };
    window.addEventListener(REALTIME_SYNC_BROWSER_EVENT, onRealtime);
    return () => window.removeEventListener(REALTIME_SYNC_BROWSER_EVENT, onRealtime);
  }, [activeConversationId, reloadFiles, router, showFiles]);
  useEffect(() => () => {
    recorderRef.current?.stream.getTracks().forEach((track) => track.stop());
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  const filteredConversations = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("pt-BR");
    return home.conversations.filter((item) => !query || item.name?.toLocaleLowerCase("pt-BR").includes(query) || item.lastMessage.toLocaleLowerCase("pt-BR").includes(query));
  }, [home.conversations, search]);
  const filteredContacts = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("pt-BR");
    return home.contacts.filter((item) => !query || item.name.toLocaleLowerCase("pt-BR").includes(query) || item.email.toLocaleLowerCase("pt-BR").includes(query) || roleName(item.role, item.jobTitle).toLocaleLowerCase("pt-BR").includes(query));
  }, [home.contacts, search]);

  const openDirect = useCallback(async (userId: string) => {
    try {
      setCreating(true);
      const response = await fetch("/api/internal-chat/direct", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Não foi possível abrir a conversa.");
      router.push("/chat-interno/" + payload.conversationId);
      setTab("chats");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível abrir a conversa.");
    } finally { setCreating(false); }
  }, [router]);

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
      toast.error(error instanceof Error ? error.message : "Não foi possível enviar a mensagem.");
    } finally { setSending(false); }
  }, [activeConversationId, draft, router, sending]);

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
      if (showFiles) {
        const files = await reloadFiles();
        if (files) setConversationFiles(files);
      }
      router.refresh();
      toast.success(file.type.startsWith("audio/") ? "Áudio enviado" : "Arquivo enviado");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível enviar o arquivo.");
    }
  }, [activeConversationId, reloadFiles, router, showFiles]);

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
    try {
      const response = await fetch("/api/internal-chat/groups", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, memberIds }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Não foi possível criar o grupo.");
      setShowGroup(false);
      router.push("/chat-interno/" + payload.conversationId);
      router.refresh();
      toast.success("Grupo criado");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível criar o grupo.");
    }
  }, [router]);

  const updateGroup = useCallback(async (name: string, memberIds: string[]) => {
    if (!selected) return;
    const existingIds = selected.participants.map((person) => person.userId).filter((userId) => userId !== currentUserId);
    const addUserIds = memberIds.filter((id) => !existingIds.includes(id));
    const removeUserIds = existingIds.filter((id) => !memberIds.includes(id));
    try {
      const response = await fetch("/api/internal-chat/" + selected.id, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, addUserIds, removeUserIds }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Não foi possível atualizar o grupo.");
      setShowGroup(false);
      router.refresh();
      toast.success("Grupo atualizado");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível atualizar o grupo.");
    }
  }, [currentUserId, router, selected]);

  const submitGroup = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    const memberIds = form.getAll("members").map(String);
    if (selected?.type === "group") await updateGroup(name, memberIds);
    else await createGroup(name, memberIds);
  };

  return (
    <main className="mx-auto flex w-full max-w-[1500px] flex-col gap-5 px-4 py-5 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-medium tracking-tight text-foreground sm:text-[28px]">Chat interno</h1>
          <p className="mt-1 text-sm text-muted-foreground">Conversas privadas entre supervisores, gestores e direção.</p>
        </div>
        {isDirector && (
          <Button variant="outline" className="rounded-full" onClick={() => setShowGroup(true)}>
            <UsersThree className="size-4" />
            Criar grupo
          </Button>
        )}
      </header>

      <section className={"grid h-[min(74dvh,780px)] min-h-[560px] grid-cols-1 overflow-hidden rounded-2xl border border-border bg-card lg:grid-cols-[300px_minmax(0,1fr)] " + (showFiles ? "xl:grid-cols-[300px_minmax(0,1fr)_280px]" : "xl:grid-cols-[300px_minmax(0,1fr)]")}>
        <aside className={activeConversationId ? "hidden min-h-0 flex-col border-r border-border lg:flex" : "flex min-h-0 flex-col border-r border-border"}>
          <div className="border-b border-border px-4 pb-3 pt-4">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-sm font-medium text-foreground">Mensagens</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">{home.contacts.length} pessoas da equipe</p>
              </div>
              <div role="tablist" aria-label="Exibir conversas ou pessoas" className="flex rounded-full border border-border p-0.5">
                <button type="button" role="tab" aria-selected={tab === "chats"} onClick={() => setTab("chats")} className={"rounded-full px-2.5 py-1 text-xs " + (tab === "chats" ? "bg-muted font-medium text-foreground" : "text-muted-foreground")}>Conversas</button>
                <button type="button" role="tab" aria-selected={tab === "people"} onClick={() => setTab("people")} className={"rounded-full px-2.5 py-1 text-xs " + (tab === "people" ? "bg-muted font-medium text-foreground" : "text-muted-foreground")}>Pessoas</button>
              </div>
            </div>
            <div className="relative mt-3">
              <MagnifyingGlass className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={tab === "chats" ? "Buscar conversa" : "Buscar pessoa"} className="h-10 rounded-xl pl-9" />
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            {tab === "chats" ? filteredConversations.map((conversation) => (
              <button key={conversation.id} type="button" onClick={() => router.push("/chat-interno/" + conversation.id)}
                className={"flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left hover:bg-muted/60 " + (conversation.id === activeConversationId ? "bg-muted" : "")}>
                <Avatar className="size-10 shrink-0">
                  <AvatarImage src={conversation.image ?? undefined} alt="" />
                  <AvatarFallback className="bg-[color-mix(in_oklab,var(--chat-action)_10%,transparent)] text-xs font-medium text-[var(--chat-action)]">{initials(conversation.name ?? "Chat")}</AvatarFallback>
                </Avatar>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-medium text-foreground">{conversation.name}</span>
                    <span className="shrink-0 text-[10px] text-muted-foreground">{formatDate(conversation.lastMessageAt)}</span>
                  </span>
                  <span className="mt-1 flex items-center justify-between gap-2">
                    <span className="truncate text-xs text-muted-foreground">{conversation.lastMessage || (conversation.type === "group" ? "Grupo da equipe" : "Inicie uma conversa")}</span>
                    {conversation.unreadCount > 0 && <span className="grid size-5 shrink-0 place-items-center rounded-full bg-[var(--chat-action)] text-[10px] font-medium text-white">{conversation.unreadCount > 9 ? "9+" : conversation.unreadCount}</span>}
                  </span>
                </span>
              </button>
            )) : filteredContacts.map((contact) => (
              <button key={contact.userId} type="button" disabled={creating} onClick={() => void openDirect(contact.userId)}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left hover:bg-muted/60 disabled:opacity-60">
                <Avatar className="size-10 shrink-0">
                  <AvatarImage src={contact.image ?? undefined} alt="" />
                  <AvatarFallback className="bg-[color-mix(in_oklab,var(--chat-action)_10%,transparent)] text-xs font-medium text-[var(--chat-action)]">{initials(contact.name)}</AvatarFallback>
                </Avatar>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-foreground">{contact.name}</span>
                  <span className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span className={"size-1.5 rounded-full " + (contact.availabilityStatus === "offline" ? "bg-muted-foreground/40" : "bg-[var(--chat-action)]")} />
                    {roleName(contact.role, contact.jobTitle)}
                  </span>
                </span>
              </button>
            ))}
            {(tab === "chats" ? filteredConversations.length : filteredContacts.length) === 0 && (
              <p className="px-4 py-10 text-center text-sm text-muted-foreground">{tab === "chats" ? "Nenhuma conversa por aqui ainda." : "Nenhuma pessoa encontrada."}</p>
            )}
          </div>
        </aside>

        <section className={activeConversationId ? "flex min-h-0 min-w-0 flex-col" : "hidden min-h-0 min-w-0 flex-col lg:flex"}>
          {selected ? (
            <>
              <header className="flex min-h-[68px] items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-5">
                <div className="flex min-w-0 items-center gap-3">
                  <Button variant="ghost" size="icon" className="shrink-0 lg:hidden" aria-label="Voltar às conversas" onClick={() => router.push("/chat-interno")}><ArrowLeft className="size-4" /></Button>
                  <Avatar className="size-10 shrink-0">
                    <AvatarImage src={selected.image ?? undefined} alt="" />
                    <AvatarFallback className="bg-[color-mix(in_oklab,var(--chat-action)_10%,transparent)] text-xs font-medium text-[var(--chat-action)]">{initials(selected.name ?? "Chat")}</AvatarFallback>
                  </Avatar>
                  <div className="min-w-0">
                    <h2 className="truncate text-sm font-medium text-foreground">{selected.name}</h2>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">{selected.type === "group" ? selected.participants.length + " pessoas" : roleName(selected.role ?? "", selected.jobTitle)}</p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {isDirector && selected.type === "group" && <Button variant="ghost" size="sm" className="hidden rounded-full sm:inline-flex" onClick={() => { setGroupMode("manage"); setShowGroup(true); }}><UserList className="size-4" />Gerenciar grupo</Button>}
                  <Button variant="ghost" size="icon" aria-label="Arquivos da conversa" title="Arquivos" onClick={() => setShowFiles((value) => !value)}><FileText className="size-4" /></Button>
                </div>
              </header>
              <div role="log" aria-label="Mensagens da conversa" aria-live="polite" className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-5 sm:px-6">
                {messages.length === 0 ? (
                  <div className="grid h-full min-h-48 place-items-center">
                    <div className="text-center">
                      <div className="mx-auto mb-3 grid size-12 place-items-center rounded-2xl bg-[color-mix(in_oklab,var(--chat-action)_10%,transparent)] text-[var(--chat-action)]"><UsersThree className="size-5" /></div>
                      <p className="text-sm font-medium text-foreground">Conversa iniciada</p>
                      <p className="mt-1 text-xs text-muted-foreground">Envie uma mensagem para começar.</p>
                    </div>
                  </div>
                ) : messages.map((message) => {
                  const own = message.senderUserId === currentUserId;
                  return (
                    <div key={message.id} className={"flex items-end gap-2 " + (own ? "justify-end" : "justify-start")}>
                      {!own && <Avatar className="size-7 shrink-0"><AvatarImage src={message.senderImage ?? undefined} alt="" /><AvatarFallback className="bg-muted text-[9px]">{initials(message.senderName)}</AvatarFallback></Avatar>}
                      <div className={"max-w-[min(78%,560px)] rounded-2xl px-3.5 py-2.5 " + (own ? "rounded-br-md bg-[var(--chat-action)] text-white" : "rounded-bl-md bg-muted text-foreground")}>
                        {!own && selected.type === "group" && <p className="mb-1 text-[11px] font-medium text-[var(--chat-action)]">{message.senderName}</p>}
                        {message.kind === "audio" && message.attachmentId && (
                          <audio controls preload="none" src={fileHref(message.attachmentId)} className="mb-2 max-w-full" aria-label={"Áudio enviado por " + message.senderName} />
                        )}
                        {message.attachmentId && (
                          <a href={fileHref(message.attachmentId)} target="_blank" rel="noreferrer" className={"flex items-center gap-2.5 rounded-xl border p-2.5 " + (own ? "border-white/20 bg-white/10" : "border-border bg-card")}>
                            <span className={"grid size-9 shrink-0 place-items-center rounded-lg " + (own ? "bg-white/15" : "bg-[color-mix(in_oklab,var(--chat-action)_10%,transparent)] text-[var(--chat-action)]")}>{message.kind === "audio" ? <Microphone className="size-4" /> : <FileIcon className="size-4" />}</span>
                            <span className="min-w-0 flex-1">
                              <span className="block max-w-56 truncate text-xs font-medium">{message.filename}</span>
                              <span className={"mt-0.5 block text-[10px] " + (own ? "text-white/70" : "text-muted-foreground")}>{message.kind === "audio" ? "Áudio" : formatSize(message.sizeBytes)}</span>
                            </span>
                          </a>
                        )}
                        {message.body && <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{message.body}</p>}
                        <p className={"mt-1 text-right text-[10px] " + (own ? "text-white/65" : "text-muted-foreground")}>{formatTime(message.createdAt)}</p>
                      </div>
                    </div>
                  );
                })}
                <div ref={bottomRef} />
              </div>
              <div className="border-t border-border p-3 sm:p-4">
                {recording && <div aria-live="polite" className="mb-2 flex items-center justify-between rounded-xl bg-destructive/10 px-3 py-2 text-xs text-destructive"><span className="flex items-center gap-2"><span className="size-2 rounded-full bg-destructive" />Gravando áudio…</span><button type="button" onClick={() => void toggleRecorder()} className="font-medium">Finalizar</button></div>}
                <div className="flex items-center gap-2">
                  <input ref={fileInputRef} type="file" className="sr-only" onChange={(event) => { const file = event.target.files?.[0]; if (file) void sendFile(file); event.currentTarget.value = ""; }} />
                  <Button variant="ghost" size="icon" aria-label="Anexar arquivo" title="Anexar arquivo" onClick={() => fileInputRef.current?.click()}><Paperclip className="size-4" /></Button>
                  <Button variant={recording ? "secondary" : "ghost"} size="icon" aria-label={recording ? "Finalizar áudio" : "Gravar áudio"} title={recording ? "Finalizar áudio" : "Gravar áudio"} onClick={() => void toggleRecorder()}><Microphone className="size-4" /></Button>
                  <Input value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void sendText(); } }} placeholder="Escreva uma mensagem…" className="h-11 min-w-0 flex-1 rounded-full bg-muted/40 px-4" aria-label="Mensagem" />
                  <Button size="icon" className="size-11 shrink-0 rounded-full" disabled={!draft.trim() || sending} aria-label="Enviar mensagem" onClick={() => void sendText()}><PaperPlaneTilt className="size-4" /></Button>
                </div>
                <p className="mt-2 pl-1 text-[10px] text-muted-foreground">Enter para enviar · Arquivos privados da equipe</p>
              </div>
            </>
          ) : (
            <div className="grid min-h-[560px] place-items-center">
              <div className="max-w-xs px-6 text-center">
                <div className="mx-auto mb-4 grid size-14 place-items-center rounded-2xl bg-[color-mix(in_oklab,var(--chat-action)_10%,transparent)] text-[var(--chat-action)]"><UserList className="size-6" /></div>
                <p className="text-base font-medium text-foreground">Seu espaço de conversa</p>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Escolha alguém da equipe ou abra uma conversa existente para falar em particular.</p>
                <Button variant="outline" className="mt-5 rounded-full lg:hidden" onClick={() => setTab("people")}>Ver equipe</Button>
              </div>
            </div>
          )}
        </section>

        {selected && showFiles && (
          <aside className="fixed inset-0 z-40 flex flex-col bg-card xl:static xl:z-auto xl:border-l xl:border-border">
            <div className="flex h-[68px] items-center justify-between border-b border-border px-4">
              <div><h3 className="text-sm font-medium">Arquivos</h3><p className="mt-0.5 text-xs text-muted-foreground">{conversationFiles.length} itens nesta conversa</p></div>
              <Button variant="ghost" size="icon" aria-label="Fechar arquivos" onClick={() => setShowFiles(false)}><X className="size-4" /></Button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-3">
              {conversationFiles.length ? conversationFiles.map((file) => (
                <a key={file.id} href={fileHref(file.id)} target="_blank" rel="noreferrer" className="mb-2 flex items-center gap-3 rounded-xl p-3 hover:bg-muted/60">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[color-mix(in_oklab,var(--chat-action)_10%,transparent)] text-[var(--chat-action)]">{file.kind === "audio" ? <Microphone className="size-4" /> : <FileIcon className="size-4" />}</span>
                  <span className="min-w-0 flex-1"><span className="block truncate text-xs font-medium">{file.filename}</span><span className="mt-1 block text-[10px] text-muted-foreground">{formatSize(file.sizeBytes)} · {formatDate(file.createdAt)}</span></span>
                </a>
              )) : <p className="px-3 py-10 text-center text-sm text-muted-foreground">Os arquivos enviados aqui aparecem nesta lista.</p>}
            </div>
            <div className="border-t border-border p-3 text-xs text-muted-foreground">Somente participantes desta conversa podem abrir os arquivos.</div>
          </aside>
        )}
      </section>

      {isDirector && (
        <Dialog open={showGroup} onOpenChange={setShowGroup}>
          <DialogPopup className="max-w-lg">
            <form onSubmit={(event) => void submitGroup(event)} className="min-h-0 overflow-y-auto">
              <DialogHeader>
                <DialogTitle className="text-base">{groupMode === "manage" ? "Gerenciar grupo" : "Criar grupo"}</DialogTitle>
                <DialogDescription>{groupMode === "manage" ? "Atualize o nome e os participantes." : "Grupos são espaços privados da equipe."}</DialogDescription>
              </DialogHeader>
              <div className="space-y-4 py-2">
                <div>
                  <label className="mb-2 block text-xs font-medium text-foreground">Nome do grupo</label>
                  <Input name="name" required maxLength={80} defaultValue={groupMode === "manage" && selected?.type === "group" ? selected.name ?? "" : ""} placeholder="Ex.: Gestão comercial" className="h-11 rounded-xl" />
                </div>
                <div>
                  <div className="mb-2 flex items-center justify-between"><p className="text-xs font-medium">Participantes</p><span className="text-[10px] text-muted-foreground">Membros administrativos ativos</span></div>
                  <div className="max-h-64 overflow-y-auto rounded-xl border border-border p-1">
                    {home.contacts.map((contact) => {
                      const checked = groupMode === "manage" && selected?.type === "group" && selected.participants.some((person) => person.userId === contact.userId);
                      return (
                        <label key={contact.userId} className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 hover:bg-muted/60">
                          <input type="checkbox" name="members" value={contact.userId} defaultChecked={checked} className="size-4 accent-[var(--accent)]" />
                          <Avatar className="size-8"><AvatarImage src={contact.image ?? undefined} alt="" /><AvatarFallback className="bg-muted text-[9px]">{initials(contact.name)}</AvatarFallback></Avatar>
                          <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{contact.name}</span><span className="text-xs text-muted-foreground">{roleName(contact.role, contact.jobTitle)}</span></span>
                          {checked && <Check className="size-4 text-[var(--chat-action)]" />}
                        </label>
                      );
                    })}
                  </div>
                </div>
              </div>
              <DialogFooter className="gap-2">
                <Button type="button" variant="outline" className="rounded-full" onClick={() => setShowGroup(false)}>Cancelar</Button>
                <Button type="submit" className="rounded-full">{groupMode === "manage" ? "Salvar alterações" : "Criar grupo"}</Button>
              </DialogFooter>
            </form>
          </DialogPopup>
        </Dialog>
      )}    </main>
  );
}
