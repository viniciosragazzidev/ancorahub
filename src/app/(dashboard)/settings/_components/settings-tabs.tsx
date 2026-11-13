"use client";

import { useEffect, useState, useMemo, type ReactNode } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { HugeiconsIcon } from "@hugeicons/react";
import { Building06Icon, LinkSquare01Icon, SecurityCheckIcon, UserIcon, Store01Icon, Message01Icon, PuzzleIcon } from "@hugeicons/core-free-icons";
import { ArrowLeft, ChevronRightIcon } from "@/components/huge-icons";
import { cn } from "@/lib/utils";

export type TabId = "conta" | "empresa" | "unidade" | "whatsapp" | "integracoes" | "seguranca" | "atendimento" | "passkey" | "extensao";
type Tab = { id: TabId; label: string; description: string; icon: typeof UserIcon };
type Group = { title: string; tabIds: TabId[] };

const ALL_TABS: Tab[] = [
  { id: "conta", label: "Minha conta", description: "Perfil, sessões e atividade", icon: UserIcon },
  { id: "empresa", label: "Empresa", description: "Nome, CNPJ, logo e cor da marca", icon: Building06Icon },
  { id: "unidade", label: "Unidade", description: "Recebimento e distribuição de leads", icon: Store01Icon },
  { id: "atendimento", label: "Atendimento", description: "Lembretes de feedback e limites", icon: Message01Icon },
  { id: "whatsapp", label: "WhatsApp", description: "Seu número pessoal de atendimento", icon: LinkSquare01Icon },
  { id: "integracoes", label: "Integrações", description: "Fontes de captura de leads", icon: LinkSquare01Icon },
  { id: "seguranca", label: "Segurança", description: "Duas etapas e chaves de acesso", icon: SecurityCheckIcon },
  { id: "extensao", label: "Extensão", description: "Atendimento no WhatsApp Web", icon: PuzzleIcon },
];

const GROUPS: Group[] = [
  { title: "Conta", tabIds: ["conta", "seguranca"] },
  { title: "Atendimento", tabIds: ["whatsapp", "atendimento", "unidade"] },
  { title: "Corretora", tabIds: ["empresa", "integracoes"] },
  { title: "Ferramentas", tabIds: ["extensao"] },
];

function SettingsRow({ tab, active, onSelect }: { tab: Tab; active: boolean; onSelect: () => void }) {
  return (
    <li className="relative after:absolute after:bottom-0 after:left-16 after:right-0 after:h-px after:bg-border last:after:hidden">
      <button
        type="button"
        onClick={onSelect}
        aria-current={active ? "page" : undefined}
        className={cn(
          "flex w-full items-center gap-3 px-3 py-3.5 text-left outline-none transition-colors motion-reduce:transition-none",
          "hover:bg-muted/40 focus-visible:bg-muted/60",
          active && "lg:bg-muted/60",
        )}
      >
        <span className="grid size-10 shrink-0 place-items-center rounded-[var(--radius-control)] bg-primary/10 text-primary">
          <HugeiconsIcon icon={tab.icon} size={18} />
        </span>
        <span className="min-w-0 flex-1">
          <span className={cn("block truncate text-sm text-foreground", active ? "font-semibold" : "font-medium")}>{tab.label}</span>
          <span className="block truncate text-xs text-muted-foreground">{tab.description}</span>
        </span>
        <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
      </button>
    </li>
  );
}

export function SettingsTabs({ account, company, unit, whatsapp, integrations, security, atendimento, extension, tabIds }: { account: ReactNode; company?: ReactNode; unit?: ReactNode; whatsapp: ReactNode; integrations?: ReactNode; security: ReactNode; atendimento?: ReactNode; extension?: ReactNode; tabIds: TabId[] }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tabs = useMemo(() => ALL_TABS.filter((tab) => tabIds.includes(tab.id)), [tabIds]);
  const groups = useMemo(
    () =>
      GROUPS.map((group) => ({
        title: group.title,
        tabs: group.tabIds.map((id) => tabs.find((tab) => tab.id === id)).filter((tab): tab is Tab => Boolean(tab)),
      })).filter((group) => group.tabs.length > 0),
    [tabs],
  );

  const requested = searchParams.get("tab") as string | null;
  const isPasskeyRequested = requested === "passkey";
  const effectiveRequested = isPasskeyRequested ? "seguranca" : (requested as TabId | null);
  const hasRequestedTab = Boolean(effectiveRequested && tabs.some((tab) => tab.id === effectiveRequested));
  const defaultTab = hasRequestedTab ? effectiveRequested! : tabs[0]?.id ?? "conta";

  const [active, setActive] = useState<TabId>(defaultTab);
  // No celular a lista agrupada é a tela inicial; ao escolher um item, o conteúdo ocupa a tela.
  const [mobileView, setMobileView] = useState<"list" | "detail">(hasRequestedTab ? "detail" : "list");

  useEffect(() => {
    if (effectiveRequested && tabs.some((tab) => tab.id === effectiveRequested)) {
      setActive(effectiveRequested);
      setMobileView("detail");
    }
  }, [effectiveRequested]);

  useEffect(() => {
    if (isPasskeyRequested || (typeof window !== "undefined" && window.location.hash === "#passkey-section")) {
      const el = document.getElementById("passkey-section");
      if (el) {
        setTimeout(() => el.scrollIntoView({ behavior: "smooth" }), 100);
      }
    }
  }, [isPasskeyRequested]);

  function replaceTabParam(tabId: TabId | null) {
    try {
      const params = new URLSearchParams(searchParams.toString());
      if (tabId) params.set("tab", tabId);
      else params.delete("tab");
      const query = params.toString();
      window.history.replaceState(null, "", query ? `${pathname}?${query}` : pathname);
    } catch {
      // Sem histórico disponível: mantém apenas o estado local.
    }
  }

  function selectTab(tabId: TabId) {
    setActive(tabId);
    setMobileView("detail");
    replaceTabParam(tabId);
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 1023px)").matches) {
      window.scrollTo({ top: 0 });
    }
  }

  function backToList() {
    setMobileView("list");
    replaceTabParam(null);
  }

  const activeTab = tabs.find((tab) => tab.id === active);

  return (
    <div className="grid gap-6 lg:grid-cols-[18rem_1fr] lg:items-start">
      <nav aria-label="Seções de configuração" className={cn("grid gap-5 lg:sticky lg:top-4", mobileView === "detail" && "max-lg:hidden")}>
        {groups.map((group) => (
          <section key={group.title} aria-labelledby={`settings-group-${group.title}`} className="grid gap-2">
            <h2 id={`settings-group-${group.title}`} className="px-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              {group.title}
            </h2>
            <ul className="overflow-hidden rounded-[var(--radius-card)] border border-border bg-card">
              {group.tabs.map((tab) => (
                <SettingsRow key={tab.id} tab={tab} active={active === tab.id} onSelect={() => selectTab(tab.id)} />
              ))}
            </ul>
          </section>
        ))}
      </nav>

      <div className={cn("min-w-0", mobileView === "list" && "max-lg:hidden")}>
        <div className="mb-4 flex items-center gap-2 lg:hidden">
          <button
            type="button"
            onClick={backToList}
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-control)] px-1 py-1.5 text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <ArrowLeft className="size-4" />
            Configurações
          </button>
          {activeTab ? (
            <>
              <span aria-hidden="true" className="text-muted-foreground">/</span>
              <span className="truncate text-sm font-semibold text-foreground">{activeTab.label}</span>
            </>
          ) : null}
        </div>
        {active === "conta" ? account : null}
        {active === "empresa" ? company : null}
        {active === "unidade" ? unit : null}
        {active === "whatsapp" ? whatsapp : null}
        {active === "integracoes" ? integrations : null}
        {active === "atendimento" ? atendimento : null}
        {active === "seguranca" ? security : null}
        {active === "extensao" ? extension : null}
      </div>
    </div>
  );
}
