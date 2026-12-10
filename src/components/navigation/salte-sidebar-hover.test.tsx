// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NAV_AREAS, visibleNavAreas, type NavAccessUser } from "@/shared/navigation/nav-registry";

import { SalteSidebarBody, type SalteSidebarProps } from "./salte-sidebar";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => "/dashboard", useSearchParams: () => new URLSearchParams() }));

/** Gaveta no hover (10/12/2026): passar o mouse num item do rail mostra os itens dele. */
const permissions = [...new Set(NAV_AREAS.flatMap((area) => area.tabs.map((tab) => (tab as { permission?: string }).permission).filter((value): value is string => Boolean(value))))];
const user = { roleKey: "director", jobTitle: null, permissions } as NavAccessUser;

function props(patch: Partial<SalteSidebarProps> = {}): SalteSidebarProps {
  const areas = visibleNavAreas(user).map(({ area, href }) => ({ area, href }));
  return {
    areas, accessUser: user, location: null, counts: {}, tenantName: "Âncora", userName: "Teste", userRole: "Diretor", homeHref: "/dashboard",
    collapsed: false, isMobile: false, onNavigate: vi.fn(), onToggleCollapse: vi.fn(), onLogout: vi.fn(), profileHref: null, settingsHref: null,
    showDutyArea: false, dutyActive: false, showAgent: false, callAncoraEnabled: false, callAncoraActive: false, quickActions: [],
    ...patch,
  } as SalteSidebarProps;
}

const railItem = (label: string) => document.querySelector(`[data-guide-group="${label}"]`) as HTMLElement;
const panelLabel = () => screen.getByRole("complementary").getAttribute("aria-label");
const hover = (element: Element) => fireEvent.pointerEnter(element, { pointerType: "mouse" });

describe("menu lateral: gaveta no hover", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it("passar o mouse num grupo troca a gaveta para os itens dele, e sair do menu volta", () => {
    render(<SalteSidebarBody {...props()} />);
    const before = panelLabel();
    hover(railItem("leads"));
    act(() => { vi.advanceTimersByTime(200); });
    expect(panelLabel()).toBe("Menu de Leads");
    expect(before).not.toBe("Menu de Leads");
    fireEvent.pointerLeave(document.querySelector("[data-guide-nav]")!, { pointerType: "mouse" });
    act(() => { vi.advanceTimersByTime(300); });
    expect(panelLabel()).toBe(before);
  });

  it("com o menu recolhido, a gaveta abre flutuando", () => {
    render(<SalteSidebarBody {...props({ collapsed: true })} />);
    const wrap = document.querySelector("[data-guide-nav]")!;
    expect(wrap.hasAttribute("data-peek")).toBe(false);
    hover(railItem("comercial"));
    act(() => { vi.advanceTimersByTime(200); });
    expect(wrap.hasAttribute("data-peek")).toBe(true);
    expect(panelLabel()).toBe("Menu de Comercial");
  });

  it("toque no celular não abre por hover", () => {
    render(<SalteSidebarBody {...props({ collapsed: true })} />);
    fireEvent.pointerEnter(railItem("comercial"), { pointerType: "touch" });
    act(() => { vi.advanceTimersByTime(200); });
    expect(document.querySelector("[data-guide-nav]")!.hasAttribute("data-peek")).toBe(false);
  });
});
