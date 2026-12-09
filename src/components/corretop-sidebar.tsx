"use client";

import { isOutsideManagerScope } from "@/features/manager-scope/manager-routes";
import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";

import { NavPending } from "@/components/nav-pending";
import { usePathname, useSearchParams } from "next/navigation";
import { motion } from "motion/react";
import { toast } from "@/components/ui/sonner";

import {
  CaretDown,
  SignOut,
  Chats,
  SlidersHorizontal,
  UserCircle,
  ShieldCheck,
} from "@phosphor-icons/react";
// Ícones de marcador (25/11/2026): só o celular segue daqui; as áreas usam os ícones do artifact (27/11/2026).
import { SmartphoneIcon, SparkleIcon } from "@/components/icons/marker-icons";
import { AreaIconInicio, AreaIconConversas, AreaIconLeads, AreaIconDistribuicao, AreaIconComercial, AreaIconEquipe, AreaIconIa, AreaIconMarketing, AreaIconConfig, AreaIconFinanceiro, AreaIconErp, AreaIconAutorizacoes, AreaIconConferencia } from "@/components/nav-area-icons";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  useSidebar,
} from "@/components/ui/sidebar";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/ui/user-avatar";
import { Avatar as ArcAvatar } from "@/components/arc/avatar/avatar";
import { Badge as ArcBadge } from "@/components/arc/badge/badge";
import { useArcScopeEnabled } from "@/components/arc/arc-scope-context";
import { useDirectorChrome } from "@/components/light/director-chrome-context";
import { signOut } from "@/shared/auth/client";
import type { UserDisplayInfo } from "@/shared/auth/actions";
import { type PermissionKey } from "@/shared/auth/permissions";
import { isCurrentUserOnDuty } from "@/features/lead-distribution/on-duty-check";
import { SuperAdminRoleSwitcher } from "@/components/super-admin-role-switcher";
import { ViewAsButton } from "@/features/super-admin/components/view-as";
import { cn } from "@/lib/utils";
import { groupNavItems, resolveNavLocation, visibleNavAreas, type NavAreaId } from "@/shared/navigation/nav-registry";
import { useNavUser } from "@/components/navigation/nav-access";
import { useNavCounts } from "@/components/navigation/use-nav-counts";
import { areaNavCount, describeAreaNavCount, formatNavCount, sumNavCounts } from "@/shared/navigation/nav-counters";
import { SalteSidebarBody, salteSidebarRootClass } from "@/components/navigation/salte-sidebar";
import { SupervisorVersionSwitch } from "@/features/supervisor-scope/supervisor-version-switch";
import { SidebarGuidedTips } from "@/features/guided-tips/sidebar-guided-tips";

type NavItemConfig = {
  id: NavAreaId;
  label: string;
  fullLabel: string;
  url: string;
  section: string;
  icon: React.ComponentType<{ className?: string; weight?: "fill" | "regular" }>;
  iconTone: string;
  isWhatsApp?: boolean;
  beta?: boolean;
  statusDot?: boolean;
};

/** Ícone e cor de cada área; quais áreas e abas existem vem de nav-registry. */
const areaPresentation: Record<NavAreaId, Pick<NavItemConfig, "icon" | "iconTone">> = {
  inicio: { icon: AreaIconInicio, iconTone: "text-sky-600 dark:text-sky-300" },
  conversas: { icon: AreaIconConversas, iconTone: "text-violet-600 dark:text-violet-300" },
  leads: { icon: AreaIconLeads, iconTone: "text-amber-600 dark:text-amber-300" },
  distribuicao: { icon: AreaIconDistribuicao, iconTone: "text-emerald-600 dark:text-emerald-300" },
  comercial: { icon: AreaIconComercial, iconTone: "text-orange-600 dark:text-orange-300" },
  equipe: { icon: AreaIconEquipe, iconTone: "text-cyan-600 dark:text-cyan-300" },
  "chat-interno": { icon: Chats, iconTone: "text-blue-600 dark:text-blue-300" },
  "atendimento-ia": { icon: AreaIconIa, iconTone: "text-fuchsia-600 dark:text-fuchsia-300" },
  marketing: { icon: AreaIconMarketing, iconTone: "text-blue-600 dark:text-blue-300" },
  configuracoes: { icon: AreaIconConfig, iconTone: "text-slate-600 dark:text-slate-300" },
  financeiro: { icon: AreaIconFinanceiro, iconTone: "text-teal-600 dark:text-teal-300" },
  erp: { icon: AreaIconErp, iconTone: "text-primary" },
  "autorizacoes-adm": { icon: AreaIconAutorizacoes, iconTone: "text-teal-600 dark:text-teal-300" },
  "conferencia-erp": { icon: AreaIconConferencia, iconTone: "text-teal-600 dark:text-teal-300" },
};

export function CorreTopSidebar({ logoUrl, tenantName, initialUser, initialPathname, initialOnDuty, negotiationsEnabled = false, postSaleAuditEnabled = false, internalChatEnabled = false, callAncoraEnabled = false, erpPaths = [], unitSwitch }: { unitSwitch?: ReactNode; logoUrl?: string | null; tenantName?: string | null; initialUser?: UserDisplayInfo | null; initialPathname?: string; initialOnDuty?: boolean; negotiationsEnabled?: boolean; postSaleAuditEnabled?: boolean; internalChatEnabled?: boolean; callAncoraEnabled?: boolean; erpPaths?: readonly string[] }) {
  const currentPathname = usePathname();
  const pathname = initialPathname ?? currentPathname;
  const { isMobile, setOpenMobile, state: sidebarState, toggleSidebar } = useSidebar();
  const directorLite = useArcScopeEnabled();
  const chrome = useDirectorChrome();
  const user = useNavUser(initialUser);
  const [onDuty, setOnDuty] = useState(initialOnDuty ?? false);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!initialUser) isCurrentUserOnDuty().then(setOnDuty);
  }, [initialUser]);

  useEffect(() => {
    if (directorLite && user) chrome?.setProfile(user);
  }, [chrome, directorLite, user]);

  const userName = user?.name ?? "Usuário";
  const userRole = user?.role ?? "";
  const roleKey = user?.roleKey ?? null;
  // Diretor vê a Área de Plantão sempre (23/11: a Taina, diretora com cargo "Plantões", ficou sem o botão). Antes dependia
  // de isCurrentUserOnDuty no navegador; se a chamada falhava (aba de antes de um deploy, rede), o botão sumia calado.
  const showDutyArea = roleKey === "director" || (onDuty && roleKey !== "manager");
  // A query decide a aba (Comissões mora em /settings?tab=comissoes, Plantões em /distribuicao?view=plantao):
  // sem ela o menu acendia Configurações em Comissões e nunca acendia a Área de Plantão.
  const searchParams = useSearchParams();
  const activeLocation = resolveNavLocation(pathname, searchParams, user?.jobTitle ?? null);
  const isPlantaoActive = activeLocation?.area.id === "distribuicao" && activeLocation.tab.id === "plantoes";
  const activeAreaId = activeLocation?.area.id ?? null;
  // O corretor também tem número desde 27/11: os clientes dele esperando resposta.
  const navCounts = useNavCounts(Boolean(user));
  const visibleItems: NavItemConfig[] = visibleNavAreas(user ? { ...user, negotiationsEnabled, postSaleAuditEnabled, internalChatEnabled, erpPaths } : null).map(({ area, href }) => ({
    id: area.id,
    label: area.label,
    fullLabel: area.fullLabel,
    url: href,
    section: area.section,
    ...areaPresentation[area.id],
  }));

  const renderNavLink = (item: NavItemConfig, isActive: boolean, hideMarker = false, count?: { value: number; label: string | null }) => {
    const Icon = item.icon;
    const shownCount = formatNavCount(count?.value);
    const itemTargetUrl = item.url;
    return (
                  <Tooltip>
                  <TooltipTrigger
                    render={
                      <Link
                        data-slot="sidebar-nav-link"
                        href={itemTargetUrl}
                        aria-current={isActive ? "page" : undefined}
                        onClick={() => isMobile && setOpenMobile(false)}
                        className={cn(
                          "group/navitem relative flex min-h-10 w-full items-center gap-3 rounded-full px-3 py-2 outline-none select-none transition-[background-color,color,border-color,transform] duration-[var(--duration-quick)] ease-[var(--ease-smooth-out)] hover:bg-primary/8 focus-visible:ring-2 focus-visible:ring-sidebar-ring/50 active:scale-[0.98] motion-reduce:transition-none",
                          isMobile && "min-h-(--mobile-touch-target)",
                          isActive && "text-primary shadow-none",
                          !isMobile && "group-data-[collapsible=icon]:mx-auto group-data-[collapsible=icon]:size-11 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:gap-0 group-data-[collapsible=icon]:px-0"
                        )}
                      />
                    }
                  >
                    <NavPending className="text-primary" />
                    {isActive && !directorLite ? (
                      <motion.span
                        layoutId="corretop-sidebar-active"
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 rounded-full border border-primary/20 bg-primary/8"
                        transition={{ duration: 0.25, ease: [0.25, 1, 0.5, 1] }}
                      />
                    ) : null}
                    {/* Contextual icon */}
                    <div
                      data-slot="sidebar-nav-icon"
                      className={cn(
                        "relative flex size-8 shrink-0 items-center justify-center rounded-full transition-[background-color,color,transform] duration-[var(--duration-quick)] ease-[var(--ease-smooth-out)] group-hover/navitem:scale-[1.04] motion-reduce:transition-none",
                        directorLite ? "director-nav-icon" : !isActive && !item.isWhatsApp && `${item.iconTone} bg-sidebar-accent/55`,
                        isActive && "bg-primary/8 text-primary",
                        item.isWhatsApp && "bg-emerald-500/12 text-emerald-600 dark:text-emerald-300",
                      )}
                    >
                      <Icon
                        className={cn(
                          // Ícones de marcador só nos tamanhos desenhados (16 e 20 px); o círculo e o alvo do menu não mudam.
                          directorLite ? "size-4 text-(--text-secondary)" : "size-5",
                          "shrink-0 transition-[color,transform] duration-[var(--duration-quick)] ease-[var(--ease-smooth-out)] motion-reduce:transition-none",
                          directorLite ? undefined : isActive ? "text-sidebar-primary" : item.isWhatsApp ? "text-emerald-600 dark:text-emerald-300" : item.iconTone,
                        )}
                      />

                      {/* Green Status Dot (like WhatsApp) */}
                      {item.statusDot && (
                        <span className="absolute top-0.5 right-0.5 flex size-2.5">
                          <span className="relative inline-flex size-2.5 rounded-full bg-emerald-500 ring-2 ring-sidebar" />
                        </span>
                      )}
                    </div>

                    {/* Label */}
                    <span
                      data-slot="sidebar-nav-label"
                      className={cn(
                        "min-w-0 flex-1 truncate text-sm leading-tight tracking-tight transition-[max-width,opacity,transform,color] duration-[var(--duration-quick)] ease-[var(--ease-smooth-out)] motion-reduce:transition-none",
                        isActive ? "font-semibold text-primary" : "font-medium text-sidebar-foreground/72 group-hover/navitem:text-primary",
                        !isMobile && "group-data-[collapsible=icon]:pointer-events-none group-data-[collapsible=icon]:max-w-0 group-data-[collapsible=icon]:-translate-x-2 group-data-[collapsible=icon]:opacity-0",
                      )}
                    >
                      {item.label}
                    </span>

                    {shownCount ? (
                      <span data-slot="sidebar-nav-count" className={cn("director-nav-count shrink-0 rounded-full bg-sidebar-accent px-1.5 text-xs tabular-nums group-data-[collapsible=icon]:hidden", hideMarker && "mr-7")} aria-label={count?.label ?? undefined}>
                        {shownCount}
                      </span>
                    ) : null}

                    {item.beta && directorLite ? <ArcBadge data-slot="director-nav-beta" tone="info" size="sm">Beta</ArcBadge> : null}
                    {item.beta && !directorLite ? (
                      <span className="rounded-full bg-primary/12 px-1.5 py-0.5 text-[9px] font-semibold tracking-[0.08em] text-primary uppercase group-data-[collapsible=icon]:hidden">
                        Beta
                      </span>
                    ) : null}

                    {/* Active marker */}
                    {isActive && !isMobile && !hideMarker && (
                      <CaretDown className="size-3 shrink-0 -rotate-90 text-sidebar-primary transition-transform duration-[var(--duration-quick)] group-data-[collapsible=icon]:hidden motion-reduce:transition-none" />
                    )}
                  </TooltipTrigger>
                  <TooltipContent side="right" className="border-sidebar-border bg-popover text-xs font-medium text-popover-foreground shadow-none">
                    {count?.label ? `${item.fullLabel || item.label} · ${count.label}` : item.fullLabel || item.label}
                  </TooltipContent>
                  </Tooltip>
    );
  };

  async function handleLogout() {
    toast.info("Encerrando sua sessão...");
    try {
      await signOut({
        fetchOptions: {
          onSuccess: () => {
            window.location.href = "/login";
          },
        },
      });
    } catch {
      // signOut fallback
    } finally {
      window.location.href = "/login";
    }
  }

  // Gestão no Lite (28/11/2026): menu no formato da Salte, rail de áreas e painel com as seções do grupo.
  if (directorLite) {
    const accessUser = user ? { ...user, negotiationsEnabled, postSaleAuditEnabled, internalChatEnabled, erpPaths } : null;
    const visible = visibleNavAreas(accessUser);
    const canSee = (areaId: NavAreaId, tabId: string) => visible.some((entry) => entry.area.id === areaId && entry.tabs.some((tab) => tab.id === tabId));
    const quickActions = [
      ...(canSee("leads", "leads") ? [{ id: "novo-lead", label: "Novo lead", href: "/leads?new=1" }] : []),
      ...(canSee("financeiro", "lancamentos") ? [{ id: "novo-lancamento", label: "Novo lançamento", href: "/financeiro?novo=1" }] : []),
    ];
    const canOpenSettings = Boolean(roleKey && (user?.permissions?.includes("acessar_configuracoes") || user?.permissions?.includes("acessar_configuracoes_pessoais") || roleKey === "broker"));
    return (
      <Sidebar
        data-slot="navigation-rail"
        variant="sidebar"
        collapsible="icon"
        className={cn("sticky top-0 h-app max-h-app overflow-hidden select-none", salteSidebarRootClass)}
      >
        <SalteSidebarBody
          areas={visible.map(({ area, href }) => ({ area, href }))}
          accessUser={accessUser}
          location={activeLocation}
          counts={navCounts}
          logoUrl={logoUrl}
          tenantName={tenantName || "Âncora CRM"}
          userName={userName}
          userRole={userRole}
          homeHref={user?.jobTitle === "marketing" ? "/marketing/campanhas" : "/dashboard"}
          collapsed={sidebarState === "collapsed"}
          isMobile={isMobile}
          onNavigate={() => { if (isMobile) setOpenMobile(false); }}
          onToggleCollapse={toggleSidebar}
          onLogout={() => { void handleLogout(); }}
          profileHref={user?.userProfileEnabled ? "/settings?tab=conta" : null}
          settingsHref={canOpenSettings ? "/settings" : null}
          showDutyArea={showDutyArea}
          dutyActive={isPlantaoActive}
          showAgent={!isOutsideManagerScope(roleKey ?? "", user?.jobTitle) && Boolean(user?.permissions?.includes("usar_agente_ia"))}
          callAncoraEnabled={callAncoraEnabled}
          unitSwitch={unitSwitch}
          callAncoraActive={pathname === "/call-ancora"}
          quickActions={quickActions}
          supervisorSwitch={roleKey === "supervisor"}
          alertToggles={roleKey === "director" || roleKey === "manager" || roleKey === "supervisor"}
          superAdmin={user?.isPlatformAdmin ? (
            <>
              <SuperAdminRoleSwitcher activeOverride={user.activeRoleOverride} compact />
              <ViewAsButton state={{ canViewAs: true, viewingAs: null }} variant="sidebar" directorLite />
            </>
          ) : undefined}
        />
        {/* Dicas guiadas (08/12/2026): o item pisca e um balão explica, sem travar a tela. */}
        <SidebarGuidedTips roleKey={roleKey} visible={visible} location={activeLocation} />
      </Sidebar>
    );
  }

  return (
    <Sidebar
      data-slot="navigation-rail"
      variant="floating"
      collapsible="icon"
      className={cn("sticky top-0 h-app max-h-app overflow-hidden select-none", directorLite && "director-sidebar")}
    >
      {/* Header: Logo & SuperAdmin Switcher */}
      <SidebarHeader className={cn("gap-3 border-b border-sidebar-border/70 p-3", isMobile && "px-3 pt-[calc(0.75rem+var(--mobile-safe-top))] pb-3")}>
        <div className={cn("flex min-w-0 items-center gap-3 group-data-[collapsible=icon]:justify-center", isMobile && "min-h-11 w-full pr-10")}>
          <Link
            href={user?.jobTitle === "marketing" ? "/marketing/campanhas" : "/dashboard"}
            onClick={() => isMobile && setOpenMobile(false)}
            className={cn(
              "flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-[var(--radius-control)] border border-sidebar-border bg-sidebar-accent shadow-none transition-[background-color,border-color,transform] duration-[var(--duration-quick)] ease-[var(--ease-smooth-out)] hover:border-sidebar-ring/50 hover:bg-sidebar-accent/80 active:scale-[0.96] motion-reduce:transition-none",
              logoUrl ? "p-1.5" : "p-0",
            )}
            title="Âncora CRM"
          >
            {/* Logo da empresa, se houver; senão o rosto do Capitão Âncora (identidade de 18/11), preenchendo o círculo. */}
            {logoUrl ? (
              <img src={logoUrl} alt="Âncora CRM" className="size-7 object-contain" />
            ) : (
              <img src="/mascote/2026-11-18/sasa-logo-azul.webp" alt="Âncora CRM" className="size-full rounded-full object-cover" />
            )}
          </Link>
          <div className="min-w-0 transition-[opacity,transform,max-width] duration-[var(--duration-quick)] ease-[var(--ease-smooth-out)] group-data-[collapsible=icon]:pointer-events-none group-data-[collapsible=icon]:max-w-0 group-data-[collapsible=icon]:-translate-x-2 group-data-[collapsible=icon]:opacity-0 motion-reduce:transition-none">
            <p className="truncate text-sm font-semibold tracking-tight text-sidebar-foreground">Âncora CRM</p>
            <p className="truncate text-xs text-sidebar-foreground/55">{isMobile ? userName : "Menu principal"}</p>
          </div>
        </div>

        {/* Atalhos (Visão, Ver como, Área de Plantão): no diretor ficam num bloco próprio, separados do menu. */}
        <div data-slot="sidebar-shortcuts" className={directorLite ? "director-shortcuts" : "contents"}>
        {user?.isPlatformAdmin && (
          <div className={cn(
            "flex w-full min-w-0 justify-center",
            directorLite && "flex-col items-stretch gap-2 px-2 director-super-admin-actions",
          )}>
            <SuperAdminRoleSwitcher activeOverride={user.activeRoleOverride} compact={isMobile || directorLite} />
            {(!isMobile || directorLite) ? (
              <div className={cn("mt-2 w-full px-2 group-data-[collapsible=icon]:hidden", directorLite && "mt-0 px-0")}>
                <ViewAsButton state={{ canViewAs: true, viewingAs: null }} variant="sidebar" directorLite={directorLite} />
              </div>
            ) : null}
          </div>
        )}

        {/* Live Duty Pulse Indicator */}
        {showDutyArea && (
          <TooltipProvider delay={150}>
            <Tooltip>
              <TooltipTrigger
                render={
                  <Link
                    href="/distribuicao?view=plantao"
                    onClick={() => isMobile && setOpenMobile(false)}
                    className={cn(
                      directorLite ? "director-duty-link" : "",
                      "relative flex w-full items-center gap-2.5 rounded-[var(--radius-card)] border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-emerald-700 transition-colors hover:bg-emerald-500/25 dark:text-emerald-300 group-data-[collapsible=icon]:mx-auto group-data-[collapsible=icon]:size-9 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:gap-0 group-data-[collapsible=icon]:px-0",
                      isPlantaoActive && "border-emerald-400 bg-emerald-500/30 ring-2 ring-emerald-400/50"
                    )}
                  />
                }
              >
                <span className="relative flex size-2.5 shrink-0">
                  <span className="relative inline-flex size-2.5 rounded-full bg-emerald-400" />
                </span>
                <span className="min-w-0 flex-1 truncate text-sm font-medium transition-[max-width,opacity,transform] duration-[var(--duration-quick)] ease-[var(--ease-smooth-out)] group-data-[collapsible=icon]:pointer-events-none group-data-[collapsible=icon]:max-w-0 group-data-[collapsible=icon]:-translate-x-2 group-data-[collapsible=icon]:opacity-0 motion-reduce:transition-none">
                  Área de Plantão
                </span>
              </TooltipTrigger>
              <TooltipContent side="right" className="border-sidebar-border bg-sidebar text-xs font-semibold text-sidebar-foreground">
                Plantão ao vivo ativo
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        )}
        </div>
      </SidebarHeader>

      {/* Navigation */}
      <SidebarContent className="min-h-0 min-w-0 flex-1 overflow-x-hidden px-2 py-2">
        <TooltipProvider delay={150}>
          <nav aria-label="Menu principal" className="flex w-full flex-col gap-1 pb-4">
            {groupNavItems(visibleItems).map(({ group, items }) => {
              const groupActive = items.some((entry) => entry.id === activeAreaId);
              const hasChildren = items.length > 1;
              const open = hasChildren && (openGroups[group.id] ?? groupActive);
              const head = { ...items[0]!, label: hasChildren && group.label ? group.label : items[0]!.label };
              // Grupo aberto: cada subitem mostra o seu número; fechado (ou de uma área só), a cabeça mostra a soma.
              const headCount = open ? undefined : {
                value: sumNavCounts(navCounts, items.map((entry) => entry.id)),
                label: items.map((entry) => describeAreaNavCount(navCounts, entry.id)).filter(Boolean).join(", ") || null,
              };
              return (
                <div key={group.id} className="flex flex-col">
                  <div className="relative">
                    {renderNavLink(head, groupActive, hasChildren, headCount)}
                    {hasChildren ? (
                      <button
                        type="button"
                        data-slot="sidebar-nav-group-toggle"
                        aria-expanded={open}
                        aria-label={open ? `Recolher ${group.label}` : `Mostrar ${group.label}`}
                        onClick={() => setOpenGroups((current) => ({ ...current, [group.id]: !open }))}
                        className="absolute top-1/2 right-1.5 flex size-7 -translate-y-1/2 items-center justify-center rounded-full text-sidebar-foreground/55 transition-colors hover:bg-primary/8 hover:text-primary focus-visible:ring-2 focus-visible:ring-sidebar-ring/50 focus-visible:outline-none group-data-[collapsible=icon]:hidden"
                      >
                        <CaretDown className={cn("size-3 transition-transform duration-[var(--duration-quick)] motion-reduce:transition-none", !open && "-rotate-90")} />
                      </button>
                    ) : null}
                  </div>
                  {open ? (
                    <ul data-slot="sidebar-nav-sub" className="mt-0.5 mb-1 flex flex-col gap-0.5 group-data-[collapsible=icon]:hidden">
                      {items.map((child) => {
                        const childActive = child.id === activeAreaId;
                        const childCount = formatNavCount(areaNavCount(navCounts, child.id));
                        return (
                          <li key={child.id}>
                            <Link
                              data-slot="sidebar-nav-sublink"
                              href={child.url}
                              aria-current={childActive ? "page" : undefined}
                              onClick={() => isMobile && setOpenMobile(false)}
                              className={cn(
                                "flex min-h-8 items-center rounded-full py-1.5 pr-3 pl-14 text-[13px] leading-tight outline-none transition-colors hover:bg-primary/8 hover:text-primary focus-visible:ring-2 focus-visible:ring-sidebar-ring/50",
                                isMobile && "min-h-(--mobile-touch-target)",
                                childActive ? "bg-primary/8 font-semibold text-primary" : "font-medium text-sidebar-foreground/65",
                              )}
                            >
                              <span className="min-w-0 flex-1 truncate">{child.label}</span>
                              {childCount ? (
                                <span data-slot="sidebar-nav-count" className="director-nav-count shrink-0 rounded-full bg-sidebar-accent px-1.5 text-xs tabular-nums" aria-label={describeAreaNavCount(navCounts, child.id) ?? undefined}>
                                  {childCount}
                                </span>
                              ) : null}
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  ) : null}
                </div>
              );
            })}
            {callAncoraEnabled ? (
              <div className="mt-3 flex flex-col">
                <p className="mb-1 px-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-sidebar-foreground/45 transition-[margin,opacity,transform] duration-[var(--duration-quick)] ease-[var(--ease-smooth-out)] group-data-[collapsible=icon]:pointer-events-none group-data-[collapsible=icon]:mt-0 group-data-[collapsible=icon]:mb-0 group-data-[collapsible=icon]:-translate-x-2 group-data-[collapsible=icon]:opacity-0 motion-reduce:transition-none">Demonstração</p>
                <Tooltip>
                  <TooltipTrigger render={
                    <Link
                      data-slot="sidebar-nav-link"
                      href="/call-ancora"
                      aria-current={pathname === "/call-ancora" ? "page" : undefined}
                      onClick={() => isMobile && setOpenMobile(false)}
                      className={cn(
                        "group/navitem relative flex min-h-10 w-full items-center gap-3 rounded-full px-3 py-2 outline-none select-none transition-[background-color,color,border-color,transform] duration-[var(--duration-quick)] ease-[var(--ease-smooth-out)] hover:bg-primary/8 focus-visible:ring-2 focus-visible:ring-sidebar-ring/50 active:scale-[0.98] motion-reduce:transition-none",
                        isMobile && "min-h-(--mobile-touch-target)",
                        pathname === "/call-ancora" && "text-primary shadow-none",
                        !isMobile && "group-data-[collapsible=icon]:mx-auto group-data-[collapsible=icon]:size-11 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:gap-0 group-data-[collapsible=icon]:px-0",
                      )}
                    />
                  }>
                    <NavPending className="text-primary" />
                    <div data-slot="sidebar-nav-icon" className={cn("relative flex size-8 shrink-0 items-center justify-center rounded-full", directorLite ? "director-nav-icon" : "bg-sidebar-accent/55 text-sky-600 dark:text-sky-300", pathname === "/call-ancora" && "bg-primary/8 text-primary")}>
                      <SmartphoneIcon className={cn(directorLite ? "size-4" : "size-5", "shrink-0")} />
                    </div>
                    <span data-slot="sidebar-nav-label" className={cn("min-w-0 flex-1 truncate text-sm leading-tight tracking-tight", pathname === "/call-ancora" ? "font-semibold text-primary" : "font-medium text-sidebar-foreground/72", !isMobile && "group-data-[collapsible=icon]:pointer-events-none group-data-[collapsible=icon]:max-w-0 group-data-[collapsible=icon]:-translate-x-2 group-data-[collapsible=icon]:opacity-0")}>Call Âncora</span>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="border-sidebar-border bg-popover text-xs font-medium text-popover-foreground shadow-none">Call Âncora</TooltipContent>
                </Tooltip>
              </div>
            ) : null}
          </nav>
        </TooltipProvider>
      </SidebarContent>

      {/* Footer: AI Agent & User Profile */}
      <SidebarFooter className={cn("gap-1 border-t border-sidebar-border/70 p-2 pb-3", isMobile && "gap-2 px-3 pb-[max(0.75rem,var(--mobile-safe-bottom))]")}>
        <TooltipProvider delay={150}>
          {/* Recolher e abrir a barra (27/11/2026): a faixa de topo, que tinha o botão, saiu do painel e da Conversas. */}
          {!isMobile ? (
            <button
              type="button"
              data-slot="sidebar-collapse-toggle"
              onClick={toggleSidebar}
              aria-label={sidebarState === "collapsed" ? "Abrir o menu completo" : "Recolher o menu"}
              title={sidebarState === "collapsed" ? "Abrir o menu completo (Ctrl+B)" : "Recolher o menu (Ctrl+B)"}
              className="flex h-10 w-full items-center gap-3 rounded-full px-3 text-sm font-medium text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground group-data-[collapsible=icon]:mx-auto group-data-[collapsible=icon]:w-10 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden="true" className="shrink-0"><rect x="3" y="4" width="18" height="16" rx="3" /><path d="M9 4v16" /></svg>
              <span className="truncate group-data-[collapsible=icon]:hidden">Recolher o menu</span>
            </button>
          ) : null}
          {/* Supervisor na versão completa (1/12/2026): volta para a versão simples (o app de hoje). */}
          {roleKey === "supervisor" ? (
            <SupervisorVersionSwitch
              target="simple"
              className="flex min-h-10 w-full items-center gap-3 rounded-full px-3 text-left text-sm font-medium text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground group-data-[collapsible=icon]:hidden"
            />
          ) : null}
          {/* AI Agent Trigger (o gestor ficou sem o Agente IA em 10/11, versão antiga só com a gestão da unidade) */}
          {/* 24/11: só quem pode usar o agente (diretor, cargo com "Agente IA" e ligado na ficha) vê o atalho. */}
          {!isOutsideManagerScope(roleKey ?? "", user?.jobTitle) && user?.permissions?.includes("usar_agente_ia") ? <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  size="default"
                  variant="ghost"
                  aria-label="Abrir Agente IA"
                  onClick={() => {
                    if (isMobile) setOpenMobile(false);
                    const event = new CustomEvent("open-agent-drawer");
                    window.dispatchEvent(event);
                  }}
                  className={cn("h-10 w-full justify-start gap-3 rounded-[var(--radius-control)] border border-emerald-500/25 bg-emerald-500/10 px-3 text-emerald-700 shadow-none transition-[background-color,border-color,transform] duration-[var(--duration-quick)] ease-[var(--ease-smooth-out)] hover:border-emerald-500/45 hover:bg-emerald-500/15 active:scale-[0.98] dark:text-emerald-300 group-data-[collapsible=icon]:mx-auto group-data-[collapsible=icon]:size-10 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:gap-0 group-data-[collapsible=icon]:px-0 motion-reduce:transition-none", isMobile && "min-h-(--mobile-touch-target)", directorLite && "director-agent-link")}
                />
              }
            >
              <SparkleIcon className={cn(directorLite ? "size-4" : "size-5", "shrink-0")} />
              <span className="truncate text-sm font-medium transition-[max-width,opacity,transform] duration-[var(--duration-quick)] ease-[var(--ease-smooth-out)] group-data-[collapsible=icon]:pointer-events-none group-data-[collapsible=icon]:max-w-0 group-data-[collapsible=icon]:-translate-x-2 group-data-[collapsible=icon]:opacity-0 motion-reduce:transition-none">Agente IA</span>
            </TooltipTrigger>
            <TooltipContent side="right" className="border-sidebar-border bg-popover text-xs font-semibold text-popover-foreground shadow-none">
              Agente IA (Ctrl+J)
            </TooltipContent>
          </Tooltip> : null}

          {/* User Profile Avatar */}
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  type="button"
                  size="default"
                  variant="ghost"
                  aria-label="Abrir menu do perfil"
                  className={cn("h-10 w-full justify-start gap-3 rounded-[var(--radius-control)] px-2 text-sidebar-foreground transition-[background-color,transform] duration-[var(--duration-quick)] ease-[var(--ease-smooth-out)] hover:bg-sidebar-accent active:scale-[0.98] group-data-[collapsible=icon]:mx-auto group-data-[collapsible=icon]:size-10 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:gap-0 group-data-[collapsible=icon]:px-0 motion-reduce:transition-none", isMobile && "min-h-(--mobile-touch-target)")}
                />
              }
            >
              {directorLite ? <ArcAvatar name={userName} size="md" className="shrink-0" /> : <UserAvatar
                seed={userName}
                name={userName}
                size="sm"
                className="size-9 rounded-[var(--radius-control)] ring-1 ring-emerald-500/40"
              />}
              <span className="min-w-0 flex-1 text-left transition-[max-width,opacity,transform] duration-[var(--duration-quick)] ease-[var(--ease-smooth-out)] group-data-[collapsible=icon]:pointer-events-none group-data-[collapsible=icon]:max-w-0 group-data-[collapsible=icon]:-translate-x-2 group-data-[collapsible=icon]:opacity-0 motion-reduce:transition-none">
                <span className="block truncate text-sm font-medium">{userName}</span>
                <span className="block truncate text-[11px] text-sidebar-foreground/55">{userRole || "Conta"}</span>
              </span>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              side={isMobile ? "top" : "right"}
              align={isMobile ? "start" : "end"}
              sideOffset={12}
              className="w-64 rounded-[var(--radius-card)] border border-border bg-popover p-2.5 text-popover-foreground shadow-[var(--shadow-dialog)]"
            >
              <DropdownMenuGroup>
                <DropdownMenuLabel className="p-2">
                  <div className="flex items-center gap-3">
                    <UserAvatar
                      seed={userName}
                      name={userName}
                      size="sm"
                      className="size-10 shrink-0 rounded-[var(--radius-card)] ring-2 ring-emerald-500/40 shadow-none"
                    />
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="truncate text-sm font-semibold tracking-tight text-popover-foreground">
                        {userName}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Badge
                          variant="secondary"
                          className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30"
                        >
                          <ShieldCheck className="size-3 text-emerald-400" />
                          {userRole}
                        </Badge>
                      </div>
                    </div>
                  </div>
                </DropdownMenuLabel>
              </DropdownMenuGroup>
              <DropdownMenuSeparator className="bg-border" />
              {user?.userProfileEnabled ? (
                <DropdownMenuItem
                  render={<Link href="/settings?tab=conta" onClick={() => isMobile && setOpenMobile(false)} />}
                  className="text-popover-foreground focus:bg-accent focus:text-accent-foreground"
                >
                  <UserCircle className="size-4 text-emerald-400" />
                  Meu perfil
                </DropdownMenuItem>
              ) : null}
              {roleKey &&
              (user?.permissions?.includes("acessar_configuracoes") ||
                user?.permissions?.includes("acessar_configuracoes_pessoais") ||
                roleKey === "broker") ? (
                <DropdownMenuItem
                  render={<Link href="/settings" onClick={() => isMobile && setOpenMobile(false)} />}
                  className="text-popover-foreground focus:bg-accent focus:text-accent-foreground"
                >
                  <SlidersHorizontal className="size-4 text-emerald-400" />
                  Configurações
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuSeparator className="bg-border" />
              <DropdownMenuItem
                variant="destructive"
                onClick={handleLogout}
                className="text-red-400 focus:bg-red-500/15 focus:text-red-300"
              >
                <SignOut className="size-4" />
                Sair
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </TooltipProvider>
      </SidebarFooter>
    </Sidebar>
  );
}
