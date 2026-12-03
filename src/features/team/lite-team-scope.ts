import type { TenantContext } from "@/shared/auth/types";
import { isContextUnit } from "@/shared/auth/unit-scope";

export function canManageLiteBroker(
  context: TenantContext,
  target: { role: string; branchId: string | null; supervisorId: string | null; userId: string },
) {
  if (target.role !== "broker" || !context.branchId || !isContextUnit(context, target.branchId) || target.userId === context.userId) return false;
  if (context.role === "manager") return true;
  if (context.role === "supervisor") return Boolean(context.supervisorTeamScope && target.supervisorId === context.userId);
  return false;
}
