import { InternalChatScreen } from "@/features/internal-chat/internal-chat-screen";
import { InternalChatUnavailable } from "@/features/internal-chat/internal-chat-unavailable";
import { getInternalChatHome, InternalChatError } from "@/features/internal-chat/server";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";

export const dynamic = "force-dynamic";
export default async function InternalChatPage() {
  const context = await getRequiredTenantContext();
  const home = await getInternalChatHome().catch((error: unknown) => {
    if (error instanceof InternalChatError && error.status === 503) return null;
    throw error;
  });
  if (!home) return <InternalChatUnavailable />;
  return <InternalChatScreen key="inbox" currentUserId={context.userId} home={home} isDirector={context.role === "director"} />;
}
