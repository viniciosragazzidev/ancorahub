/**
 * Cargos do sistema (03/12/2026, docs/implementations/active/2026-12-03-cargos-enxutos.md).
 *
 * Diretor, Gestor, Marketing, Plantão, Financeiro e Adm são cargos de verdade, no mesmo nível do Diretor. O perfil
 * de acesso do banco (`role`) vira detalhe interno, definido pelo cargo. Plantão, Financeiro e Adm são "cargos
 * embutidos": o acesso efetivo é papel ∩ lista do cargo, pelo mesmo motor dos cargos personalizados, mas a lista
 * mora aqui no código (ninguém edita sem deploy) e vale só quando o papel da pessoa é o papel base do cargo.
 * Assim nada muda no deploy: a troca acontece quando o script de migração ajusta o papel e o cargo de cada pessoa.
 */
import { CARGO_MODELOS } from "@/features/custom-roles/presets";
import { routeCatalog, routePermissionKey } from "@/features/custom-roles/routes";
import { PERMISSIONS, type PermissionKey } from "@/shared/auth/permissions";
import type { TenantRole } from "@/shared/db/schema";

export type CargoKey = "director" | "manager" | "marketing" | "plantao" | "finance_manager" | "finance" | "admin_manager";

export type CargoDefinition = {
  key: CargoKey;
  label: string;
  /** Papel do banco que o cargo usa por dentro. */
  role: TenantRole;
  /** Cargo embutido: lista fechada de telas e permissões (papel ∩ lista). Sem lista, vale o papel inteiro. */
  permissions?: readonly string[];
  /** Menu do cargo (ids das áreas do nav-registry), na ordem. Sem menu, o de sempre do papel. */
  menu?: readonly string[];
};

const plantoes = CARGO_MODELOS.find((modelo) => modelo.id === "plantoes");
if (!plantoes) throw new Error("Modelo Plantões sumiu de CARGO_MODELOS.");

/**
 * Financeiro: o mesmo menu do diretor, só com Comercial e as abas do Financeiro que servem a ele (Lançamentos,
 * Comissões, Solicitações, Pagamentos e Adiantamentos). Sem início próprio: /dashboard leva às Solicitações.
 */
const FINANCE_PERMISSIONS = [
  ...["dashboard", "erp-financeiro", "erp-adiantamentos", "erp-comissoes", "notificacoes"].map(routePermissionKey),
  "acessar_dashboard", "acessar_notificacoes", "acessar_configuracoes_pessoais",
  "erp_view_finance", "erp_prepare_finance", "erp_approve_finance",
  "acessar_financeiro", "ver_comissao_propria", "ver_comissao_equipe", "ver_cronograma_repasses", "exportar_relatorios",
] as const;

/**
 * Gerente Financeiro (03/12/2026, fala do diretor): perfil diretor com tudo de gestão da empresa e sem a parte técnica.
 * Entra: Início e relatórios, Conversas e Chat interno, Leads, Plantões (só a escala), Comercial com o Financeiro
 * inteiro, Equipe (todas as unidades e pessoas, com edição) e as autorizações de pagamento. Sai o que é técnico:
 * filas e regras de distribuição, Marketing e campanhas, IA e agente, integrações, WhatsApp, extensão, bots,
 * importações, cargos e governança do ERP. Regra para tela nova: gestão da empresa entra, técnica sai.
 */
const FINANCE_MANAGER_TECHNICAL_ROUTES = new Set([
  "qualificacao", "atendimento", "whatsapp", "campanhas", "minha-fila", "mensagens", "fluxos-whatsapp",
  "integracoes", "marketing", "extensao", "assistente", "erp-importacoes",
]);
const FINANCE_MANAGER_TECHNICAL_CAPABILITIES = new Set<PermissionKey>([
  "erp_manage_modules", "erp_import_data", "acessar_qualificacao_ia", "usar_agente_ia", "acessar_roadmap", "configurar_white_label",
  "lead_queues_view", "lead_queues_manage", "distribution_settings_manage", "distribution_audit_view", "importar_planilhas",
  "importar_leads_meta", "ver_importacoes_meta", "acessar_campanhas_meta", "acessar_integracao_meta", "configurar_whatsapp_proprio",
  "gerenciar_materiais_divulgacao",
]);
const FINANCE_MANAGER_PERMISSIONS = [
  ...routeCatalog.map((route) => route.key as string).filter((key) => !FINANCE_MANAGER_TECHNICAL_ROUTES.has(key)).map(routePermissionKey),
  ...(Object.keys(PERMISSIONS) as PermissionKey[]).filter((key) => (PERMISSIONS[key] as readonly string[]).includes("director") && !FINANCE_MANAGER_TECHNICAL_CAPABILITIES.has(key)),
];

/** Adm: Início, Autorizações e Conferência do ERP (aprova o que o financeiro preparou). */
const ADMIN_MANAGER_PERMISSIONS = [
  ...["dashboard", "autorizacoes", "erp-financeiro", "notificacoes"].map(routePermissionKey),
  "acessar_dashboard", "acessar_notificacoes", "acessar_configuracoes_pessoais",
  "erp_view_finance", "erp_approve_finance", "acessar_financeiro",
] as const;

export const CARGOS: Record<CargoKey, CargoDefinition> = {
  director: { key: "director", label: "Diretor", role: "director" },
  manager: { key: "manager", label: "Gestor", role: "manager" },
  marketing: { key: "marketing", label: "Marketing", role: "manager" },
  // Igual ao "Plantões" do banco (03/12/2026): o modelo mais Início, relatórios, agente de IA e convidar corretor.
  plantao: { key: "plantao", label: "Plantão", role: "director", permissions: [...plantoes.permissions, "route:dashboard", "acessar_relatorios", "usar_agente_ia", "convidar_corretor"] },
  finance_manager: { key: "finance_manager", label: "Gerente Financeiro", role: "director", permissions: FINANCE_MANAGER_PERMISSIONS },
  finance: { key: "finance", label: "Financeiro", role: "manager", permissions: FINANCE_PERMISSIONS, menu: ["comercial", "financeiro"] },
  admin_manager: { key: "admin_manager", label: "Adm", role: "manager", permissions: ADMIN_MANAGER_PERMISSIONS, menu: ["inicio", "autorizacoes-adm", "conferencia-erp"] },
};

/** Todos os valores de job_title, na ordem de escolha (igual a teamJobTitleValues do schema; o teste confere). */
export const TEAM_JOB_TITLES = ["director", "manager", "supervisor", "broker", "marketing", "plantao", "finance_manager", "finance", "admin_manager", "operations", "support"] as const;

/** Rótulo de cada cargo (job_title), uma lista só para Equipe, convites, menu e perfil. */
export const TEAM_JOB_TITLE_LABELS: Record<string, string> = {
  director: "Diretor",
  manager: "Gestor",
  supervisor: "Supervisor",
  broker: "Corretor",
  marketing: "Marketing",
  plantao: "Plantão",
  finance_manager: "Gerente Financeiro",
  finance: "Financeiro",
  admin_manager: "Adm",
  operations: "Operações",
  support: "Suporte",
};

/** Cargo embutido manda no papel: escolher Plantão, Gerente Financeiro, Financeiro ou Adm define o perfil de acesso (o papel some da tela). */
export function roleForCargo(jobTitle: string | null | undefined): TenantRole | null {
  if (!jobTitle || !(jobTitle in CARGOS)) return null;
  const cargo = CARGOS[jobTitle as CargoKey];
  return cargo.permissions ? cargo.role : null;
}

/** Ordem em que os cargos aparecem para escolher em Equipe. */
export const CARGO_ORDER: readonly CargoKey[] = ["director", "manager", "marketing", "plantao", "finance_manager", "finance", "admin_manager"];

const BUILT_IN_PREFIX = "cargo:";

/** O cargo embutido que vale para esta pessoa, ou null (papel diferente do base, ou cargo sem lista). */
export function builtInCargoOf(role: string | null | undefined, jobTitle: string | null | undefined): CargoDefinition | null {
  if (!jobTitle || !(jobTitle in CARGOS)) return null;
  const cargo = CARGOS[jobTitle as CargoKey];
  return cargo.permissions && cargo.role === role ? cargo : null;
}

/** Id virtual do cargo embutido, no lugar do id de cargo personalizado (o motor de acesso trata igual). */
export function builtInCargoId(role: string | null | undefined, jobTitle: string | null | undefined): string | null {
  const cargo = builtInCargoOf(role, jobTitle);
  return cargo ? `${BUILT_IN_PREFIX}${cargo.key}` : null;
}

export function isBuiltInCargoId(id: string | null | undefined): id is string {
  return Boolean(id?.startsWith(BUILT_IN_PREFIX));
}

/** Permissões do cargo embutido pelo id virtual; null se o id não é de cargo embutido. */
export function builtInCargoPermissions(id: string): readonly string[] | null {
  if (!isBuiltInCargoId(id)) return null;
  const cargo = CARGOS[id.slice(BUILT_IN_PREFIX.length) as CargoKey];
  return cargo?.permissions ?? [];
}

/** Menu do cargo (áreas do nav-registry), quando o cargo embutido vale para a pessoa. */
export function cargoMenuOf(role: string | null | undefined, jobTitle: string | null | undefined): readonly string[] | null {
  return builtInCargoOf(role, jobTitle)?.menu ?? null;
}
