"use client";

import { useCallback } from "react";

import { NAV_GROUPS, type NavArea, type NavMatch, type NavTab } from "@/shared/navigation/nav-registry";

import { guidedRoleOf } from "./catalog";
import { pathOfHref } from "./engine";
import { GuidedTips, type GuideNavTarget } from "./guided-tips";

type VisibleArea = { area: NavArea; tabs: readonly NavTab[]; href: string };

const norm = (value: string) => value.trim().toLocaleLowerCase("pt-BR");

/** Dicas no menu da gestão (diretor, gestor e supervisor): a aba no painel, ou o grupo no trilho quando o painel é de outro. */
export function SidebarGuidedTips({ roleKey, visible, location }: { roleKey: string | null; visible: readonly VisibleArea[]; location: NavMatch | null }) {
  const role = guidedRoleOf(roleKey);

  const resolveNav = useCallback((label: string): GuideNavTarget | null => {
    const want = norm(label);
    for (const entry of visible) {
      const group = NAV_GROUPS.find((item) => item.areas.includes(entry.area.id));
      const groupSelector = group ? [`[data-guide-group="${group.id}"]`] : [];
      const tab = entry.tabs.find((item) => norm(item.label) === want);
      if (tab) return { selectors: [`[data-guide-tab="${entry.area.id}:${tab.id}"]`, ...groupSelector], href: tab.href };
      if (norm(entry.area.label) === want || norm(group?.label ?? "") === want) return { selectors: groupSelector, href: entry.href };
    }
    return null;
  }, [visible]);

  const canOpen = useCallback((href: string) => {
    const path = pathOfHref(href);
    return visible.some((entry) => entry.tabs.some((tab) => pathOfHref(tab.href) === path || (tab.paths ?? []).some((prefix) => path === prefix || path.startsWith(`${prefix}/`))));
  }, [visible]);

  if (!role || role === "broker") return null;
  const currentTab = location
    ? { id: `${location.area.id}:${location.tab.id}`, label: location.tab.label, description: location.tab.description, selector: `[data-guide-tab="${location.area.id}:${location.tab.id}"]` }
    : null;
  return <GuidedTips role={role} resolveNav={resolveNav} currentTab={currentTab} canOpen={canOpen} />;
}
