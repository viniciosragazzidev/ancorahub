import { InternalChatScreen } from "@/features/internal-chat/internal-chat-screen";
import { InternalChatUnavailable } from "@/features/internal-chat/internal-chat-unavailable";
import { getInternalChatHome, InternalChatError, type InternalChatUnavailableReason } from "@/features/internal-chat/server";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";

export const dynamic = "force-dynamic";
export default async function InternalChatPage() {
  const context = await getRequiredTenantContext();
  // "Ver como" (1/12/2026): a checagem do chat recusa a visualização de outro acesso; aviso no lugar da tela de erro.
  if (context.viewAs) return <InternalChatUnavailable reason="view_as" />;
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
