import type { AuthorizerRole } from "./contracts";

export type RequestViewer = {
  userId: string;
  role: string;
  jobTitle?: string | null;
  branchId?: string | null;
  branchIds?: readonly string[];
};

/** Função "Gerente administrativa" (03/12/2026): novo valor de `tenant_memberships.job_title`. */
export const ADMIN_MANAGER_JOB_TITLE = "admin_manager";
/** Cargo "Gerente Financeiro" (03/12/2026): perfil diretor, autoriza na etapa de gerente financeiro. */
export const FINANCE_MANAGER_JOB_TITLE = "finance_manager";

/** Diretor de verdade: o cargo Plantão usa o papel de diretor por dentro, mas não decide pagamentos (03/12/2026). */
function isDirector(viewer: RequestViewer) {
  return viewer.role === "director" && viewer.jobTitle !== "plantao";
}

export function isFinance(viewer: RequestViewer) {
  return isDirector(viewer) || viewer.jobTitle === "finance";
}

/** Gestor responde como gerente comercial (decisão de 03/12/2026); o diretor também pode autorizar. */
export function isCommercialManager(viewer: RequestViewer) {
  if (isDirector(viewer)) return true;
  return viewer.role === "manager" && viewer.jobTitle !== "finance" && viewer.jobTitle !== ADMIN_MANAGER_JOB_TITLE && viewer.jobTitle !== "marketing";
}

export function isAdminManager(viewer: RequestViewer) {
  return isDirector(viewer) || viewer.jobTitle === ADMIN_MANAGER_JOB_TITLE;
}

export function isFinanceManager(viewer: RequestViewer) {
  return isDirector(viewer) || viewer.jobTitle === FINANCE_MANAGER_JOB_TITLE;
}

export function authorizerRolesOf(viewer: RequestViewer): AuthorizerRole[] {
  const roles: AuthorizerRole[] = [];
  if (isFinanceManager(viewer)) roles.push("finance_manager");
  if (isCommercialManager(viewer)) roles.push("commercial_manager");
  if (isAdminManager(viewer)) roles.push("admin_manager");
  return roles;
}

export function isSupervisor(viewer: RequestViewer) {
  return viewer.role === "supervisor";
}

/** Quem pede: corretor e supervisor que também vende. */
export function canCreateRequests(viewer: RequestViewer) {
  return viewer.role === "broker" || viewer.role === "supervisor";
}

export type RequestScopeRow = { brokerId: string; supervisorId: string | null; branchId: string | null; status: string; authorizerRole: string | null };

function inUnit(viewer: RequestViewer, branchId: string | null) {
  if (!branchId) return true;
  if (viewer.branchIds && viewer.branchIds.length > 1) return viewer.branchIds.includes(branchId);
  return !viewer.branchId || viewer.branchId === branchId;
}

/** Quem pode ver a solicitação (detalhe e arquivos). */
export function canViewRequest(viewer: RequestViewer, row: RequestScopeRow) {
  if (row.brokerId === viewer.userId) return true;
  if (isFinance(viewer)) return true;
  if (isSupervisor(viewer) && row.supervisorId === viewer.userId) return true;
  if (row.authorizerRole === "commercial_manager" && isCommercialManager(viewer) && (viewer.role === "director" || inUnit(viewer, row.branchId))) return true;
  if (row.authorizerRole === "admin_manager" && isAdminManager(viewer)) return true;
  if (row.authorizerRole === "finance_manager" && isFinanceManager(viewer)) return true;
  return false;
}

/** Pode decidir a etapa atual desta solicitação. */
export function canDecide(viewer: RequestViewer, row: RequestScopeRow) {
  if (row.brokerId === viewer.userId) return false;
  if (row.status === "supervisor_review") return isSupervisor(viewer) && row.supervisorId === viewer.userId;
  if (row.status === "finance_review") return isFinance(viewer);
  if (row.status === "manager_review") {
    if (row.authorizerRole === "admin_manager") return isAdminManager(viewer);
    if (row.authorizerRole === "finance_manager") return isFinanceManager(viewer);
    return isCommercialManager(viewer) && (viewer.role === "director" || inUnit(viewer, row.branchId));
  }
  return false;
}
