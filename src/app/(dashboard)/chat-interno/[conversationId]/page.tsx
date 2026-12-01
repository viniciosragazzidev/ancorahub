import { notFound } from "next/navigation";
import { InternalChatScreen } from "@/features/internal-chat/internal-chat-screen";
import { InternalChatUnavailable } from "@/features/internal-chat/internal-chat-unavailable";
import { getInternalChatHome, InternalChatError, listConversationMessages, type InternalChatUnavailableReason } from "@/features/internal-chat/server";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";

export const dynamic = "force-dynamic";
export default async function InternalChatConversationPage({ params }: { params: Promise<{ conversationId: string }> }) {
  const { conversationId } = await params;
  const context = await getRequiredTenantContext();
  if (context.viewAs) return <InternalChatUnavailable reason="view_as" />;
  let reason: InternalChatUnavailableReason = "paused";
  const data = await (async () => {
    try {
      const home = await getInternalChatHome();
      if (!home.conversations.some((conversation) => conversation.id === conversationId)) notFound();
      const messages = await listConversationMessages(conversationId);
      return { home, messages };
    } catch (error) {
      if (error instanceof InternalChatError && error.status === 503) {
        reason = error.reason ?? "paused";
        return null;
      }
      throw error;
    }
  })();
  if (!data) return <InternalChatUnavailable reason={reason} />;
  return <InternalChatScreen key={conversationId} currentUserId={context.userId} home={data.home} activeConversationId={conversationId} initialMessages={data.messages} isDirector={context.role === "director"} />;
}
