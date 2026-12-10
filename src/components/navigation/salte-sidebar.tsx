"use client";

/**
 * Menu lateral da gestão no formato da Salte (28/11/2026), cópia 1:1 do artifact "Menu lateral"
 * (https://claude.ai/artifact/XkE1Q8EkVPxpMvhasnt66S).
 *
 * Rail: um item por grupo do nav-registry (NAV_GROUPS). Painel: as áreas do grupo viram seções e as abas viram itens.
 * Quem vê o quê continua todo no nav-registry (papéis, permissões, cargos, chaves); este componente só desenha.
 */
import { SupervisorVersionSwitch } from "@/features/supervisor-scope/supervisor-version-switch";
import { useEffect, useRef, useState, type ComponentType, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import Link from "next/link";
import {
  Activity, Archive, ArrowLeftRight, BadgeDollarSign, BellRing, Bot, CalendarClock, CheckCheck, ClipboardCheck, FileText, Files,
  Gift, HandCoins, Handshake, HeartHandshake, HeartPulse, Hourglass, Inbox, KeyRound, LayoutGrid, LifeBuoy, LineChart, Link2, ListChecks,
  ChartColumn, ListOrdered, Lock, Megaphone, MessageCircle, MessageCircleQuestion, MessageSquare, Percent, Phone, PhoneCall, Plug, Plus, Radio,
  Receipt, ReceiptText, Repeat, Route, Settings, ShieldCheck, Sparkles, Target, ToggleRight, Trophy, Tv, Upload, UserCheck,
  UserRound, Users, Wallet, Wrench, Circle, LogOut, SlidersHorizontal, Bell,
} from "@/components/icons";
import { NotificationAlertToggles } from "@/components/notifications/notification-alert-toggles";

import { AreaIconAutorizacoes, AreaIconConferencia, AreaIconChat, AreaIconMarketing, AreaIconComercial, AreaIconConfig, AreaIconConversas, AreaIconEquipe, AreaIconIa, AreaIconInicio, AreaIconLeads } from "@/components/nav-area-icons";
import { Avatar as ArcAvatar } from "@/components/arc/avatar/avatar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { NavPending } from "@/components/nav-pending";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { NAV_GROUPS, navRowTabs, type NavArea, type NavAreaId, type NavMatch, type NavAccessUser } from "@/shared/navigation/nav-registry";
import { describeNavCount, formatNavCount, NAV_TAB_COUNTERS, sumNavCounts, type NavCounts } from "@/shared/navigation/nav-counters";

import s from "./salte-sidebar.module.css";

/** Classe da raiz: a moldura (18rem aberto, 4rem recolhido) reconhece o menu por ela. */
export const salteSidebarRootClass = s.root;

type IconType = ComponentType<{ className?: string; "aria-hidden"?: boolean }>;

/** Ícone de linha de cada aba (área:aba). Sem entrada, um círculo pequeno. */
const TAB_ICONS: Record<string, IconType> = {
  "inicio:painel": LayoutGrid,
  "autorizacoes-adm:autorizacoes": ShieldCheck, "conferencia-erp:conferencia": ClipboardCheck, "financeiro:aprovacao-pagamentos": ShieldCheck, "inicio:ao-vivo": Radio,
  "conversas:conversas": MessageCircle,
  "leads:leads": Users, "leads:leads-empresa": Users, "leads:leads-listagens": ListChecks, "leads:sem-resposta": Hourglass, "leads:leads-qualificacao": UserCheck, "leads:recuperacao": Repeat, "leads:pos-venda": ShieldCheck, "leads:importacoes": Upload, "leads:arquivados": Archive, "leads:tarefas": ListChecks, "leads:ligacoes": Phone,
  "distribuicao:hoje": LayoutGrid, "distribuicao:regras": Route, "distribuicao:filas": ListOrdered, "distribuicao:plantoes": CalendarClock, "distribuicao:saude": HeartPulse,
  "comercial:vendas": BadgeDollarSign, "comercial:propostas": FileText, "comercial:negociacoes": Handshake, "comercial:venda-automatizada": Bot,
  "comercial:clientes": UserRound, "comercial:documentos": Files, "comercial:comissoes": Percent, "comercial:ferramentas": Wrench, "comercial:solicitacoes-equipe": Inbox,
  "financeiro:lancamentos": ArrowLeftRight, "financeiro:conciliacao": CheckCheck, "financeiro:recebiveis": Inbox, "financeiro:despesas": Receipt,
  "financeiro:comissoes": Percent, "financeiro:repasses": Repeat, "financeiro:recibos": ReceiptText, "financeiro:adiantamentos": HandCoins,
  "financeiro:caixa": Wallet, "financeiro:fechamentos": Lock, "financeiro:solicitacoes": ListChecks, "financeiro:pagamentos": CalendarClock,
  "erp:implantacao": ClipboardCheck, "erp:indicacoes": Gift, "erp:metas": Target, "erp:inteligencia": LineChart, "erp:incentivos": Trophy,
  "erp:tv": Tv, "erp:importacoes": Upload, "erp:governanca": ToggleRight,
  "equipe:pessoas": Users, "equipe:plantoes-unidade": CalendarClock, "equipe:relacionamento": HeartHandshake, "equipe:whatsapp": MessageSquare, "equipe:cargos": KeyRound, "equipe:recuperacoes": LifeBuoy,
  "atendimento-ia:inicio": Sparkles, "atendimento-ia:alertas": BellRing,
  "atendimento-ia:execucoes": Activity, "atendimento-ia:perguntas-direcao": MessageCircleQuestion,
  "marketing:campanhas": Megaphone, "marketing:desempenho": ChartColumn, "marketing:links": Link2,
  "configuracoes:ajustes": Settings, "configuracoes:whatsapp": MessageSquare, "configuracoes:integracoes": Plug,
};

/** Rótulo curto e ícone de cada grupo no rail. */
const GROUP_RAIL: Record<string, { label: string; icon: ComponentType<{ className?: string; weight?: "fill" | "regular" }> }> = {
  inicio: { label: "Início", icon: AreaIconInicio },
  "autorizacoes-adm": { label: "Autorizações", icon: AreaIconAutorizacoes },
  "conferencia-erp": { label: "Conferência do ERP", icon: AreaIconConferencia },
  conversas: { label: "Conversas", icon: AreaIconConversas },
  chat: { label: "Chat", icon: AreaIconChat },
  leads: { label: "Leads", icon: AreaIconLeads },
  comercial: { label: "Comercial", icon: AreaIconComercial },
  equipe: { label: "Equipe", icon: AreaIconEquipe },
  ia: { label: "IA", icon: AreaIconIa },
  marketing: { label: "Marketing", icon: AreaIconMarketing },
  configuracoes: { label: "Ajustes", icon: AreaIconConfig },
};

type VisibleArea = { area: NavArea; href: string };
type RailGroup = { id: string; label: string; areas: VisibleArea[] };

export type SalteSidebarProps = {
  areas: VisibleArea[];
  accessUser: NavAccessUser | null;
  location: NavMatch | null;
  counts: NavCounts;
  logoUrl?: string | null;
  tenantName: string;
  userName: string;
  userRole: string;
  homeHref: string;
  collapsed: boolean;
  isMobile: boolean;
  onNavigate: () => void;
  onToggleCollapse: () => void;
  onLogout: () => void;
  profileHref: string | null;
  settingsHref: string | null;
  showDutyArea: boolean;
  dutyActive: boolean;
  showAgent: boolean;
  callAncoraEnabled: boolean;
  callAncoraActive: boolean;
  /** Ações rápidas do "+": só as que já existem (abrem pela URL). */
  quickActions: Array<{ id: string; label: string; href: string }>;
  /** Visão do super-admin e "ver como", no rodapé do painel. */
  superAdmin?: ReactNode;
  /** Supervisor na versão completa (1/12/2026): voltar para a versão simples (o app), no rail e no rodapé do painel. */
  supervisorSwitch?: boolean;
  /** Supervisor, gestor e diretor (03/12): sino no rail com o som e o aviso na tela das notificações, cada um com seu botão. */
  alertToggles?: boolean;
  /** Gestor com mais de uma unidade: seletor de unidade logo abaixo do nome da empresa. */
  unitSwitch?: ReactNode;
};

function PanelIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3" /><path d="M9 4v16" /></svg>;
}

export function SalteSidebarBody(props: SalteSidebarProps) {
  const { areas, accessUser, location, counts } = props;
  // Grupo escolhido no rail antes de a navegação terminar (o painel troca na hora); volta a seguir a rota depois.
  const [picked, setPicked] = useState<{ group: string; from: string | null } | null>(null);
  const activeAreaId: NavAreaId | null = location?.area.id ?? null;

  const groups: RailGroup[] = NAV_GROUPS.map((group) => ({
    id: group.id,
    label: GROUP_RAIL[group.id]?.label ?? group.label,
    areas: group.areas.flatMap((id) => areas.filter((entry) => entry.area.id === id)),
  })).filter((group) => group.areas.length > 0);

  const routeGroup = groups.find((group) => group.areas.some((entry) => entry.area.id === activeAreaId)) ?? null;
  const locationKey = location ? `${location.area.id}:${location.tab.id}` : null;
  const baseGroupId = picked && picked.from === locationKey ? picked.group : routeGroup?.id ?? groups[0]?.id ?? null;
  const tabCountOf = (group: RailGroup | null) => group
    ? group.areas.reduce((total, { area }) => total + navRowTabs(area, accessUser, location?.area.id === area.id ? location.tab.id : null).length, 0)
    : 0;

  // Gaveta no hover (10/12/2026): passar o mouse num item do rail já mostra os itens dele. Com o menu recolhido ou numa
  // área sem painel, a gaveta abre flutuando ao lado do rail; sair do menu volta ao grupo da rota.
  const [hovered, setHovered] = useState<string | null>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearHoverTimer = () => { if (hoverTimer.current) clearTimeout(hoverTimer.current); hoverTimer.current = null; };
  useEffect(() => clearHoverTimer, []);
  useEffect(() => { setHovered(null); }, [locationKey]);
  const hoverGroup = (groupId: string) => (event: ReactPointerEvent) => {
    if (props.isMobile || event.pointerType !== "mouse") return;
    clearHoverTimer();
    // Atraso curto de intenção: atravessar o rail com o mouse não fica trocando a gaveta.
    hoverTimer.current = setTimeout(() => setHovered(groupId), hovered ? 60 : 120);
  };
  const leaveMenu = (event: ReactPointerEvent) => {
    if (event.pointerType !== "mouse") return;
    clearHoverTimer();
    hoverTimer.current = setTimeout(() => setHovered(null), 220);
  };
  const keepMenu = () => clearHoverTimer();

  const hoveredGroup = hovered ? groups.find((group) => group.id === hovered) ?? null : null;
  const peekGroup = hoveredGroup && tabCountOf(hoveredGroup) > 1 ? hoveredGroup : null;
  const shownGroupId = peekGroup?.id ?? baseGroupId;
  const shownGroup = groups.find((group) => group.id === shownGroupId) ?? null;
  // Painel aberto por padrão nas áreas com mais de uma página (1/12/2026). Início (Painel) e Conversas têm uma página só:
  // sem painel, o rail basta (pedido do diretor em 2/12/2026, como em 29/11). No celular a gaveta segue igual.
  const baseGroup = groups.find((group) => group.id === baseGroupId) ?? null;
  const solo = !props.isMobile && baseGroup !== null && tabCountOf(baseGroup) <= 1;
  // A gaveta flutua quando o painel fixo não aparece (área sem painel ou menu recolhido).
  const peek = !props.isMobile && peekGroup !== null && (solo || props.collapsed);
  const railExtras = !props.isMobile && (solo || props.collapsed);

  const navigate = (groupId: string) => {
    setPicked({ group: groupId, from: locationKey });
    props.onNavigate();
  };
  const navigateTab = () => {
    clearHoverTimer();
    setHovered(null);
    props.onNavigate();
  };

  return (
    <div className={s.wrap} data-solo={solo ? "" : undefined} data-peek={peek ? "" : undefined} data-guide-nav="" onPointerLeave={leaveMenu} onPointerEnter={keepMenu}>
      <nav className={s.rail} aria-label="Áreas">
        <Link href={props.homeHref} className={s.logo} title={props.tenantName} onClick={props.onNavigate}>
          {props.logoUrl
            ? <img src={props.logoUrl} alt={props.tenantName} data-fit="mark" />
            : <img src="/mascote/2026-11-18/sasa-logo-azul.webp" alt={props.tenantName} />}
        </Link>
        {props.quickActions.length ? (
          <div className={s.plusWrap}>
            <DropdownMenu>
              <DropdownMenuTrigger render={<button type="button" className={s.plus} aria-label="Ação rápida" />}>
                <Plus aria-hidden="true" />
              </DropdownMenuTrigger>
              <DropdownMenuContent side="right" align="start" sideOffset={10} className="arc-venancor w-56 rounded-[1.5rem] p-1.5">
                {props.quickActions.map((action) => (
                  <DropdownMenuItem key={action.id} render={<Link href={action.href} onClick={props.onNavigate} />} className="min-h-10 rounded-full px-3 text-sm">
                    <Plus className="size-4 text-(--text-secondary)" aria-hidden="true" />
                    {action.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        ) : null}

        {groups.map((group) => {
          const rail = GROUP_RAIL[group.id];
          const Icon = rail?.icon ?? AreaIconInicio;
          const current = group.id === (routeGroup?.id ?? null);
          const total = sumNavCounts(counts, group.areas.map((entry) => entry.area.id));
          const shown = formatNavCount(total);
          const label = group.areas.map((entry) => describeNavCount(entry.area.id, counts[entry.area.id])).filter(Boolean).join(", ");
          return (
            <Link
              key={group.id}
              href={group.areas[0]!.href}
              className={s.ri}
              data-guide-group={group.id}
              aria-current={current ? "page" : undefined}
              aria-label={label ? `${group.label}, ${label}` : group.label}
              title={group.label}
              onClick={() => navigate(group.id)}
              onPointerEnter={hoverGroup(group.id)}
            >
              <NavPending className="text-primary" />
              <span className={s.ic}>
                <Icon weight={current ? "fill" : "regular"} />
                {shown ? <span className={s.dot}>{shown}</span> : null}
              </span>
              <span className={s.lb}>{group.label}</span>
            </Link>
          );
        })}

        <div className={s.railFoot}>
          {props.showDutyArea ? (
            <Link href="/distribuicao?view=plantao" className={`${s.ib} ${s.ibDuty}`} aria-label="Área de Plantão" title="Área de Plantão" aria-current={props.dutyActive ? "page" : undefined} onClick={props.onNavigate}>
              <i aria-hidden="true" />
            </Link>
          ) : null}
          {props.showAgent ? (
            <button
              type="button"
              className={s.ib}
              aria-label="Abrir Agente IA"
              title="Agente IA (Ctrl+J)"
              onClick={() => { props.onNavigate(); window.dispatchEvent(new CustomEvent("open-agent-drawer")); }}
            >
              <Sparkles aria-hidden="true" />
            </button>
          ) : null}
          {props.alertToggles ? (
            <Popover>
              <PopoverTrigger render={<button type="button" className={s.ib} aria-label="Som e aviso das notificações" title="Som e aviso das notificações" />}>
                <Bell aria-hidden="true" />
              </PopoverTrigger>
              <PopoverContent side={props.isMobile ? "top" : "right"} align="end" sideOffset={10} className={`arc-venancor ${s.superPop}`}>
                <NotificationAlertToggles />
                <Link href="/notificacoes" onClick={props.onNavigate} className="flex min-h-11 items-center px-4 text-sm text-(--text-secondary) hover:text-foreground">
                  Ver notificações
                </Link>
              </PopoverContent>
            </Popover>
          ) : null}
          {railExtras && props.callAncoraEnabled ? (
            <Link href="/call-ancora" className={s.ib} aria-label="Call Âncora" title="Call Âncora" aria-current={props.callAncoraActive ? "page" : undefined} onClick={props.onNavigate}>
              <PhoneCall aria-hidden="true" />
            </Link>
          ) : null}
          {railExtras && props.superAdmin ? (
            <Popover>
              <PopoverTrigger render={<button type="button" className={s.ib} aria-label="Super-admin" title="Super-admin" />}>
                <ShieldCheck aria-hidden="true" />
              </PopoverTrigger>
              <PopoverContent side="right" align="end" sideOffset={10} className={`arc-venancor ${s.superPop}`}>
                {props.superAdmin}
              </PopoverContent>
            </Popover>
          ) : null}
          {railExtras && props.supervisorSwitch ? <SupervisorVersionSwitch target="simple" variant="icon" className={s.ib} /> : null}
          {props.collapsed && !props.isMobile && !solo ? (
            <button type="button" className={s.ib} aria-label="Abrir o menu completo" title="Abrir o menu completo (Ctrl+B)" onClick={props.onToggleCollapse}>
              <PanelIcon />
            </button>
          ) : null}
          <DropdownMenu>
            <DropdownMenuTrigger render={<button type="button" className={s.avBtn} aria-label="Abrir menu do perfil" />}>
              <ArcAvatar name={props.userName} size="sm" aria-hidden="true" />
            </DropdownMenuTrigger>
            <DropdownMenuContent side={props.isMobile ? "top" : "right"} align="end" sideOffset={10} className="arc-venancor w-60 rounded-[1.5rem] p-1.5">
              <div className="px-3 py-2">
                <p className="truncate text-sm font-medium">{props.userName}</p>
                <p className="truncate text-xs text-(--text-muted)">{props.userRole || "Conta"}</p>
              </div>
              <DropdownMenuSeparator />
              {props.profileHref ? (
                <DropdownMenuItem render={<Link href={props.profileHref} onClick={props.onNavigate} />} className="min-h-10 rounded-full px-3 text-sm">
                  <UserRound className="size-4 text-(--text-secondary)" aria-hidden="true" />
                  Meu perfil
                </DropdownMenuItem>
              ) : null}
              {props.settingsHref ? (
                <DropdownMenuItem render={<Link href={props.settingsHref} onClick={props.onNavigate} />} className="min-h-10 rounded-full px-3 text-sm">
                  <SlidersHorizontal className="size-4 text-(--text-secondary)" aria-hidden="true" />
                  Configurações
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onClick={props.onLogout} className="min-h-10 rounded-full px-3 text-sm">
                <LogOut className="size-4" aria-hidden="true" />
                Sair
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </nav>

      <aside className={s.panel} aria-label={shownGroup ? `Menu de ${shownGroup.label}` : "Menu da área"}>
        <div className={s.ph}>
          <span className={s.tenant}><span className={s.tav} aria-hidden="true">{props.tenantName.slice(0, 1).toUpperCase()}</span><span>{props.tenantName}</span></span>
          {!props.isMobile ? (
            <button type="button" className={s.ib} aria-label="Recolher o menu" title="Recolher o menu (Ctrl+B)" onClick={props.onToggleCollapse}>
              <PanelIcon />
            </button>
          ) : null}
        </div>
        {props.unitSwitch ? <div className={s.unit}>{props.unitSwitch}</div> : null}
        <ScrollArea className={s.scroll} type="hover">
          <div className={s.scrollInner}>
          {shownGroup?.areas.map(({ area }) => {
            const tabs = navRowTabs(area, accessUser, location?.area.id === area.id ? location.tab.id : null);
            const count = formatNavCount(counts[area.id]);
            return (
              <div key={area.id} className={s.group}>
                <p className={s.sec}>
                  <span>{area.label}</span>
                  {count ? <span className={s.ct} aria-label={describeNavCount(area.id, counts[area.id]) ?? undefined}>{count}</span> : null}
                </p>
                {tabs.map((tab) => {
                  const Icon = TAB_ICONS[`${area.id}:${tab.id}`] ?? Circle;
                  const current = location?.area.id === area.id && location.tab.id === tab.id;
                  const tabCounter = NAV_TAB_COUNTERS[`${area.id}:${tab.id}`];
                  const tabCount = tabCounter ? formatNavCount(counts[tabCounter]) : null;
                  return (
                    <Link key={tab.id} href={tab.href} className={s.it} data-guide-tab={`${area.id}:${tab.id}`} aria-current={current ? "page" : undefined} title={tab.description} onClick={navigateTab}>
                      <Icon aria-hidden={true} />
                      <span>{tab.label}</span>
                      {tabCount && tabCounter ? <span className={s.ct} aria-label={describeNavCount(tabCounter, counts[tabCounter]) ?? undefined}>{tabCount}</span> : null}
                    </Link>
                  );
                })}
              </div>
            );
          })}
          </div>
        </ScrollArea>
        {props.showDutyArea || props.callAncoraEnabled || props.superAdmin || props.supervisorSwitch ? (
          <div className={s.pf}>
            {props.supervisorSwitch ? <SupervisorVersionSwitch target="simple" variant="inline" className={s.it} onDone={props.onNavigate} /> : null}
            {props.superAdmin ? <div className={s.pfSuper}>{props.superAdmin}</div> : null}
            {props.showDutyArea ? (
              <Link href="/distribuicao?view=plantao" className={`${s.it} ${s.duty}`} aria-current={props.dutyActive ? "page" : undefined} onClick={props.onNavigate}>
                <i aria-hidden="true" />
                <span>Área de Plantão</span>
              </Link>
            ) : null}
            {props.callAncoraEnabled ? (
              <Link href="/call-ancora" className={s.it} aria-current={props.callAncoraActive ? "page" : undefined} onClick={props.onNavigate}>
                <PhoneCall aria-hidden="true" />
                <span>Call Âncora</span>
              </Link>
            ) : null}
          </div>
        ) : null}
      </aside>
    </div>
  );
}
