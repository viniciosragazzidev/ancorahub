/**
 * Prévia do chat interno na moldura real (?tela=chat-interno, 30/11/2026). Só desenvolvimento, nomes fictícios.
 * As ações (enviar, anexar, grupos) chamam a API de verdade e falham aqui sem sessão: a prévia é para conferir o visual.
 */
import { InternalChatScreen } from "@/features/internal-chat/internal-chat-screen";

const ME = "dev-diretor";
const now = Date.now();
const at = (minutes: number) => new Date(now - minutes * 60_000).toISOString();

const contacts = [
  { userId: "u-ana", name: "Ana Exemplo", email: "ana@exemplo.com", image: null, role: "manager", jobTitle: "manager", availabilityStatus: "available" },
  { userId: "u-bruno", name: "Bruno Exemplo", email: "bruno@exemplo.com", image: null, role: "supervisor", jobTitle: "supervisor", availabilityStatus: "offline" },
  { userId: "u-carla", name: "Carla Exemplo", email: "carla@exemplo.com", image: null, role: "director", jobTitle: "finance", availabilityStatus: "available" },
];

const conversations = [
  {
    id: "c-ana", type: "direct", name: "Ana Exemplo", image: null, role: "manager", jobTitle: "manager",
    participants: [{ userId: "u-ana", name: "Ana Exemplo", image: null, role: "manager", jobTitle: "manager" }],
    lastMessage: "Fechei a escala de amanhã, pode conferir?", lastMessageAt: at(4), unreadCount: 2,
  },
  {
    id: "c-gestao", type: "group", name: "Gestão das unidades", image: null, role: null, jobTitle: null,
    participants: contacts.map(({ userId, name, image, role, jobTitle }) => ({ userId, name, image, role, jobTitle })),
    lastMessage: "Reunião às 17h na sala 2.", lastMessageAt: at(55), unreadCount: 0,
  },
];

const messages = [
  { id: "m1", conversationId: "c-ana", senderUserId: "u-ana", senderName: "Ana Exemplo", senderImage: null, kind: "text", body: "Bom dia! Fechei a escala de amanhã.", createdAt: at(12), attachmentId: null, filename: null, mimeType: null, sizeBytes: null },
  { id: "m2", conversationId: "c-ana", senderUserId: ME, senderName: "Você", senderImage: null, kind: "text", body: "Ótimo, já olho. Algum plantão com falta?", createdAt: at(9), attachmentId: null, filename: null, mimeType: null, sizeBytes: null },
  { id: "m3", conversationId: "c-ana", senderUserId: "u-ana", senderName: "Ana Exemplo", senderImage: null, kind: "file", body: "Segue a planilha.", createdAt: at(5), attachmentId: "f1", filename: "escala-01-12.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", sizeBytes: 48_200 },
  { id: "m4", conversationId: "c-ana", senderUserId: "u-ana", senderName: "Ana Exemplo", senderImage: null, kind: "text", body: "Fechei a escala de amanhã, pode conferir?", createdAt: at(4), attachmentId: null, filename: null, mimeType: null, sizeBytes: null },
];

export function ChatInternoShellScreen() {
  return <InternalChatScreen currentUserId={ME} home={{ contacts, conversations }} activeConversationId="c-ana" initialMessages={messages} isDirector />;
}
