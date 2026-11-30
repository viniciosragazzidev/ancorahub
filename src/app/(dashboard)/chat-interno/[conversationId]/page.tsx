import { notFound } from "next/navigation";
import { InternalChatScreen } from "@/features/internal-chat/internal-chat-screen";
import { InternalChatUnavailable } from "@/features/internal-chat/internal-chat-unavailable";
import { getInternalChatHome, InternalChatError, listConversationMessages } from "@/features/internal-chat/server";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";

export const dynamic = "force-dynamic";
export default async function InternalChatConversationPage({ params }: { params: Promise<{ conversationId: string }> }) {
  const { conversationId } = await params;
  const context = await getRequiredTenantContext();
  const data = await (async () => {
    try {
      const home = await getInternalChatHome();
      if (!home.conversations.some((conversation) => conversation.id === conversationId)) notFound();
      const messages = await listConversationMessages(conversationId);
      return { home, messages };
    } catch (error) {
      if (error instanceof InternalChatError && error.status === 503) return null;
      throw error;
    }
  })();
  if (!data) return <InternalChatUnavailable />;
  return <InternalChatScreen key={conversationId} currentUserId={context.userId} home={data.home} activeConversationId={conversationId} initialMessages={data.messages} isDirector={context.role === "director"} />;
}
