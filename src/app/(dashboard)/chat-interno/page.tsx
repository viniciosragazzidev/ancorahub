import { InternalChatScreen } from "@/features/internal-chat/internal-chat-screen";
import { InternalChatUnavailable } from "@/features/internal-chat/internal-chat-unavailable";
import { getInternalChatHome, InternalChatError, type InternalChatUnavailableReason } from "@/features/internal-chat/server";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";

export const dynamic = "force-dynamic";
export default async function InternalChatPage() {
  const context = await getRequiredTenantContext();
  let reason: InternalChatUnavailableReason = "paused";
  const home = await getInternalChatHome().catch((error: unknown) => {
    if (error instanceof InternalChatError && error.status === 503) {
      reason = error.reason ?? "paused";
      return null;
    }
    throw error;
  });
  if (!home) return <InternalChatUnavailable reason={reason} />;
  return <InternalChatScreen key="inbox" currentUserId={context.userId} home={home} isDirector={context.role === "director"} />;
}
