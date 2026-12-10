"use client";

import Link from "next/link";
import type { RefObject } from "react";

import { startLiteTour } from "@/components/chat/tour/lite-tour";
import { ChevronRight, LogOut } from "@/components/icons";

import { Avatar } from "@/components/arc/avatar/avatar";
import { BottomSheet } from "@/components/arc/bottom-sheet/bottom-sheet";
import { Button } from "@/components/arc/button/button";
import SegmentedControl from "@/components/arc/segmented-control/segmented-control";
import type { LightAvailability } from "@/components/light-top-nav";
import { signOutAndGoToLogin } from "@/shared/auth/sign-out";
import { ViewAsButton, type ViewAsState } from "@/features/super-admin/components/view-as";

import { SupervisorVersionSwitch } from "@/features/supervisor-scope/supervisor-version-switch";

import { getLightMoreDestinations } from "./light-routes";

/**
 * "Mais" bottom sheet: profile, secondary destinations, availability and sign
 * out. Opened from the bottom bar, the rail and the internal header.
 */
export function LightMoreSheet({
  open,
  onOpenChange,
  user,
  showQuoteSimulator,
  showDutyCalendar,
  showRelationship = false,
  showNegotiations = false,
  journeyEnabled = false,
  homeV2Enabled = false,
  callAncoraEnabled = false,
  viewAs = { canViewAs: false, viewingAs: null },
  teamRankingEnabled = false,
  teamManagementEnabled = false,
  audience = "broker",
  homeRedesign = false,
  returnFocusRef,
  availability,
  availabilityPending,
  onChangeAvailability,
  erpLinks = [],
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  user?: { name: string | null; email: string | null };
  showQuoteSimulator: boolean;
  showDutyCalendar: boolean;
  showRelationship?: boolean;
  showNegotiations?: boolean;
  journeyEnabled?: boolean;
  homeV2Enabled?: boolean;
  callAncoraEnabled?: boolean;
  viewAs?: ViewAsState;
  teamRankingEnabled?: boolean;
  teamManagementEnabled?: boolean;
  audience?: "broker" | "supervisor" | "manager";
  homeRedesign?: boolean;
  returnFocusRef?: RefObject<HTMLElement | null>;
  availability: LightAvailability;
  availabilityPending: boolean;
  onChangeAvailability: (next: "available" | "paused") => void;
  erpLinks?: readonly { href: string; label: string }[];
}) {
  const destinations = getLightMoreDestinations({ quoteSimulator: showQuoteSimulator, dutyCalendar: showDutyCalendar, relationshipCenter: showRelationship, negotiations: showNegotiations, journey: journeyEnabled, teamRanking: teamRankingEnabled, teamManagement: teamManagementEnabled, callAncora: callAncoraEnabled, homeV2: homeV2Enabled }, audience);
  // The supervisor does not receive leads: no availability, and the tour is the broker's.
  const isSupervisor = audience === "supervisor";
  const isManager = audience === "manager";
  const workPaths = ["/clientes", "/cotacao", "/plantoes"];
  const groups = homeRedesign && audience === "broker" ? [
    { label: "Meu trabalho", items: destinations.filter((item) => workPaths.includes(item.href)) },
    { label: "Acompanhamento", items: destinations.filter((item) => !workPaths.includes(item.href) && item.href !== "/settings") },
    { label: "Preferências", items: destinations.filter((item) => item.href === "/settings") },
  ] : [{ label: null, items: [...destinations, ...erpLinks] }];

  return (
    <BottomSheet
      open={open}
      returnFocusRef={returnFocusRef}
      onOpenChange={onOpenChange}
      title={homeRedesign ? "Seu espaço de trabalho" : "Mais"}
      detents={[0.62, 0.92]}
      closeLabel="Fechar"
      className="arc-venancor"
    >
      <div className="flex flex-col gap-5 pb-2">
        <div className="flex items-center gap-3">
          <Avatar name={user?.name || "Corretor"} size="lg" className="light-avatar" />
          <div className="min-w-0">
            <p className="truncate text-base font-medium text-(--foreground)">{user?.name || "Corretor"}</p>
            <p className="truncate text-sm text-(--text-secondary)">{user?.email || ""}</p>
          </div>
        </div>

        <nav aria-label="Mais destinos" className="grid gap-5">
          {groups.filter((group) => group.items.length).map((group) => <section key={group.label ?? "destinations"}>
          {group.label ? <h3 className="mb-2 text-sm font-medium text-(--text-secondary)">{group.label}</h3> : null}
          <ul className="overflow-hidden rounded-3xl bg-(--surface-muted)">
            {group.items.map((item) => (
              <li key={item.href} className="border-b border-(--border) last:border-b-0">
                <Link
                  href={item.href}
                  onClick={() => onOpenChange(false)}
                  className="flex min-h-14 items-center justify-between gap-3 px-4 text-sm font-medium text-(--foreground) active:bg-(--surface)"
                >
                  <span>{item.label}</span>
                  <ChevronRight className="size-4 text-(--text-muted)" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
          </section>)}
        </nav>

        {/* Supervisor (1/12/2026): a versão completa, no visual de gestão e só com a equipe dele. */}
        {isSupervisor ? <SupervisorVersionSwitch
          target="full"
          onDone={() => onOpenChange(false)}
          className="flex min-h-14 items-center justify-between gap-3 rounded-3xl bg-(--surface-muted) px-4 text-left text-sm font-medium text-(--foreground) active:bg-(--surface)"
        /> : null}

        {/* The tour of the audience (broker or supervisor steps) runs on the Início. */}
        {isManager ? null : <button
          type="button"
          onClick={() => {
            onOpenChange(false);
            // The tour runs on the Início; from another screen, go there and start it.
            if (window.location.pathname === "/dashboard") window.setTimeout(startLiteTour, 280);
            else window.location.assign("/dashboard?tour=1");
          }}
          className="flex min-h-14 items-center justify-between gap-3 rounded-3xl bg-(--surface-muted) px-4 text-left text-sm font-medium text-(--foreground) active:bg-(--surface)"
        >
          <span>
            Ver o tour do app
            <span className="block text-xs font-normal text-(--text-muted)">{isSupervisor ? "uns 2 minutos, passo a passo" : "uns 3 minutos, passo a passo"}</span>
          </span>
          <ChevronRight className="size-4 text-(--text-muted)" aria-hidden="true" />
        </button>}

        {isSupervisor || isManager ? null : <div className="flex flex-col gap-2">
          <p className="text-sm font-medium text-(--foreground)">Disponibilidade</p>
          <div aria-busy={availabilityPending}>
            <SegmentedControl
              label="Disponibilidade para receber leads"
              options={[
                { value: "available", label: "Disponível" },
                { value: "paused", label: "Pausado" },
              ]}
              value={availability === "available" ? "available" : "paused"}
              onValueChange={(value) => onChangeAvailability(value === "available" ? "available" : "paused")}
            />
          </div>
          <p className="text-xs text-(--text-secondary)">
            {availability === "available"
              ? "Você recebe novos leads normalmente."
              : "Pausado: você não recebe novos leads até voltar a ficar disponível."}
          </p>
        </div>}

        <Button
          variant="secondary"
          size="lg"
          onClick={() => {
            onOpenChange(false);
            void signOutAndGoToLogin();
          }}
        >
          <LogOut className="size-4" aria-hidden="true" />
          Sair da conta
        </Button>

        <ViewAsButton state={viewAs} onNavigate={() => onOpenChange(false)} />
      </div>
    </BottomSheet>
  );
}
