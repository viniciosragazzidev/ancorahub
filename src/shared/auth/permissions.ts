import type { TenantRole } from "@/shared/db/schema";

/**
 * Gestor na versão antiga (10/11): sem configuração do sistema, distribuição, atendimento IA, marketing e
 * integrações (docs/implementations/active/2026-11-10-gestor-versao-antiga-escopo-unidade.md).
 */
export const PERMISSIONS = {
  erp_manage_modules: ["director"],
  erp_view_operations: ["broker", "supervisor", "manager", "director"],
  erp_manage_operations: ["director"],
  erp_view_finance: ["broker", "supervisor", "manager", "director"],
  erp_prepare_finance: ["director"],
  erp_approve_finance: ["director"],
  erp_import_data: ["director"],
  erp_view_analytics: ["broker", "supervisor", "manager", "director"],
  erp_manage_incentives: ["director"],
  erp_manage_referrals: ["broker", "supervisor", "manager", "director"],
  acessar_conversas: ["broker", "supervisor", "manager", "director"],
  acessar_chat_interno: ["supervisor", "manager", "director"],
  acessar_leads: ["broker", "supervisor", "manager", "director"],
  acessar_tarefas: ["broker", "supervisor", "manager", "director"],
  acessar_cotacoes: ["broker", "supervisor", "manager", "director"],
  acessar_documentos: ["broker", "supervisor", "manager", "director"],
  acessar_clientes: ["broker", "supervisor", "manager", "director"],
  acessar_vendas: ["broker", "supervisor", "manager", "director"],
  acessar_dashboard: ["broker", "supervisor", "manager", "director"],
  acessar_relatorios: ["supervisor", "manager", "director"],
  acessar_qualificacao_ia: ["supervisor", "director"],
  // Agente IA do diretor (24/11): no cargo, liga e desliga a gaveta do agente; sem cargo, todo diretor usa.
  usar_agente_ia: ["director"],
  acessar_catalogo: ["broker", "supervisor", "manager", "director"],
  acessar_configuracoes: ["broker", "supervisor", "manager", "director"],
  acessar_configuracoes_pessoais: ["broker", "supervisor", "manager", "director"],
  configurar_whatsapp_proprio: ["broker", "supervisor", "manager", "director"],
  acessar_configuracoes_unidade: ["supervisor", "manager", "director"],
  gerenciar_configuracoes_unidade: ["manager", "director"],
  acessar_roadmap: ["director"],
  acessar_guia: ["broker", "supervisor", "manager", "director"],
  acessar_notificacoes: ["broker", "supervisor", "manager", "director"],
  acessar_financeiro: ["broker", "supervisor", "manager", "director"],
  ver_fluxo_caixa: ["manager", "director"],
  ver_resultado_corretor: ["supervisor", "manager", "director"],
  ver_comissionamento: ["manager", "director"],
  ver_taxas_custos: ["manager", "director"],
  ver_relatorios_financeiros: ["manager", "director"],
  ver_cronograma_repasses: ["manager", "director"],
  gerenciar_financeiro: ["manager", "director"],
  criar_lead_manual: ["broker", "supervisor", "manager", "director"],
  ver_dashboard_equipe: ["supervisor", "manager", "director"],
  ver_dashboard_pessoal: ["broker"],
  convidar_gestor: ["director"],
  convidar_corretor: ["director", "manager", "supervisor"],
  gerenciar_filiais: ["director"],
  ver_painel_integridade: ["supervisor", "manager", "director"],
  ver_comissao_propria: ["broker", "supervisor", "manager", "director"],
  ver_comissao_equipe: ["supervisor", "manager", "director"],
  gerenciar_comissoes: ["manager", "director"],
  gerenciar_metas: ["director", "manager"],
  ver_meta_propria: ["broker"],
  ver_meta_equipe: ["manager", "director"],
  exportar_relatorios: ["manager", "director"],
  exportar_relatorios_operacionais: ["supervisor", "manager", "director"],
  aprovar_documentos: ["manager", "director"],
  configurar_white_label: ["director"],
  alterar_status_lead: ["broker", "manager", "director"],
  reabrir_lead_perdido: ["manager", "director"],
  leads_view_all: ["director"],
  leads_route_to_unit: ["director"],
  leads_assign: ["director", "manager"],
  leads_reassign: ["director", "manager"],
  leads_bulk_assign: ["director"],
  lead_queues_view: ["director"],
  lead_queues_manage: ["director"],
  distribution_settings_manage: ["director"],
  duty_schedules_manage: ["director"],
  distribution_audit_view: ["director"],
  ver_perfil_unidade: ["director", "manager", "broker"],
  acessar_materiais_divulgacao: ["broker", "manager", "director"],
  gerenciar_materiais_divulgacao: ["director"],
  importar_planilhas: ["director"],
  importar_leads_meta: ["director"],
  ver_importacoes_meta: ["director"],
  acessar_campanhas_meta: ["director"],
  acessar_integracao_meta: ["director"],
  acessar_ferramentas_vendas: ["broker", "manager", "director"],
  acessar_ferramentas: ["manager", "director"],
} as const satisfies Record<string, readonly TenantRole[]>;

export type PermissionKey = keyof typeof PERMISSIONS;

export type JobTitleCapability = "marketing" | "finance" | "admin_manager" | "operations" | "support";

export const JOB_TITLE_CAPABILITIES: Record<JobTitleCapability, readonly PermissionKey[]> = {
  operations: ["erp_view_operations", "erp_manage_operations", "erp_import_data", "acessar_chat_interno"],
  marketing: [
    "importar_planilhas",
    "importar_leads_meta",
    "ver_importacoes_meta",
    "acessar_campanhas_meta",
    "acessar_integracao_meta",
    "acessar_qualificacao_ia",
    "acessar_leads",
    "acessar_configuracoes",
    "acessar_configuracoes_pessoais",
    "acessar_chat_interno",
  ],
  finance: [
    "erp_view_finance", "erp_prepare_finance", "erp_approve_finance", "erp_import_data",
    "acessar_financeiro",
    "ver_fluxo_caixa",
    "ver_resultado_corretor",
    "ver_taxas_custos",
    "ver_relatorios_financeiros",
    "ver_cronograma_repasses",
    "exportar_relatorios",
    "ver_comissao_propria",
    "ver_comissao_equipe",
    "acessar_chat_interno",
  ],
  // Adm (Keila, 03/12/2026): autoriza pedidos e confere no ERP o que o financeiro preparou.
  admin_manager: ["erp_view_finance", "erp_approve_finance", "acessar_financeiro", "acessar_chat_interno"],
  support: ["acessar_chat_interno"],
};

export function hasPermission(role: TenantRole | string | null | undefined, permission: PermissionKey) {
  if (role == null) return false;
  return (PERMISSIONS[permission] as readonly string[]).includes(role);
}

export function hasCapability(
  role: TenantRole | string | null | undefined,
  permission: PermissionKey,
  jobTitle?: string | null,
): boolean {
  if (hasPermission(role, permission)) return true;
  if (jobTitle && jobTitle in JOB_TITLE_CAPABILITIES) {
    const extras = JOB_TITLE_CAPABILITIES[jobTitle as JobTitleCapability];
    return extras.includes(permission);
  }
  return false;
}
