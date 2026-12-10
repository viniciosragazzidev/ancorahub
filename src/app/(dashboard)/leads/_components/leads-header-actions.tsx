"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { FileText, Lightning, MoreHorizontalIcon, Plus } from "@/components/huge-icons";
import { Archive, ChevronDown as CaretDownIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { PeriodSelect } from "@/components/period-select";
import { DEFAULT_PERIOD, PERIOD_OPTIONS, type PeriodValue } from "@/shared/period";
import type { TenantRole } from "@/shared/db/schema";

import { useDirectorLitePage } from "@/components/arc/use-director-lite-page";
import { Leads1a1Menu, type Leads1a1MenuItem as LiteMenuItem } from "./leads-1a1-menu";
import { NewLeadDrawer1a1 } from "./new-lead-drawer-1a1";
import a1 from "../leads-1a1.module.css";
import { Plus as LitePlus, Zap } from "@/components/icons";

import { BulkLeadImportDialog } from "./bulk-lead-import-dialog";
import { ManualLeadSheet } from "./manual-lead-sheet";

type PlanOption = { id: string; name: string; carrierName: string };
type Branch = { id: string; name: string };
type LeadQueue = { id: string; name: string; branchId: string | null };
type UrgentLead = { id: string; nome: string; status: string; urgentReason: string } | null;

/**
 * Ações do cabeçalho de /leads com layout responsivo:
 * - ≥ lg: Período, próximo lead e "Novo lead" em linha; arquivados e importar no "Mais ▾" (um CTA por tela).
 * - < lg: botão primário "Novo lead" + menu "Mais ações" com Período, Importar e
 *   Próximo lead — evita overflow horizontal do header em telas estreitas.
 */
export function LeadsHeaderActions({
  period,
  plans,
  branches,
  queues,
  role,
  jobTitle,
  branchId,
  urgentLead,
  initiallyOpen = false,
  children,
}: {
  period: PeriodValue;
  plans: PlanOption[];
  branches: Branch[];
  queues: LeadQueue[];
  role: TenantRole;
  jobTitle: string;
  branchId: string | null;
  urgentLead: UrgentLead;
  initiallyOpen?: boolean;
  children?: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [leadSheetOpen, setLeadSheetOpen] = useState(initiallyOpen);
  const [importOpen, setImportOpen] = useState(false);

  const isCentralMarketing = jobTitle === "marketing" && branchId === null;
  const canImport = role === "director" || role === "manager" || role === "supervisor" || isCentralMarketing;

  const litePage = useDirectorLitePage();

  function selectPeriod(days: PeriodValue) {
    const params = new URLSearchParams(searchParams.toString());
    if (days === DEFAULT_PERIOD) params.delete("period");
    else params.set("period", String(days));
    if (pathname) router.push(`${pathname}${params.toString() ? `?${params.toString()}` : ""}`);
  }

  const dialogs = (
    <>
      <BulkLeadImportDialog
        branches={branches}
        queues={queues}
        role={role}
        jobTitle={jobTitle}
        branchId={branchId}
        open={importOpen}
        onOpenChange={setImportOpen}
      />
      <ManualLeadSheet plans={plans} open={leadSheetOpen} onOpenChange={setLeadSheetOpen} />
    </>
  );

  if (litePage) {
    // Chave do diretor: só a ação principal à vista ("Novo lead") e "Próximo lead" como secundária neutra; arquivados
    // e importação no menu "Mais ações". Abaixo de 1024px, "Próximo lead" também vai para o menu. O período mora na
    // barra de filtros da página. Mesmas ações, mesmas permissões e os mesmos diálogos de hoje.
    const moreItems: LiteMenuItem[] = [];
    if (role === "director") moreItems.push({ id: "archived", label: "Leads arquivados", href: "/leads/arquivados" });
    if (canImport) moreItems.push({ id: "import", label: "Importar leads", onSelect: () => setImportOpen(true) });
    const compactItems: LiteMenuItem[] = urgentLead
      ? [{ id: "next", label: "Próximo lead", href: `/leads/${urgentLead.id}` }, ...moreItems]
      : moreItems;
    // Desenho 1:1 do artifact "Leads da gestão" (27/11/2026): "Próximo lead" em pílula clara, "Novo lead" em azul,
    // que abre a gaveta lateral de cadastro, e "⋯" com arquivados e importar; no celular, "⋯" (com o Próximo lead)
    // e o "+" redondo.
    return (
      <>
        <div className={a1.actions}>
          {urgentLead ? (
            <Link className={`${a1.pill} ${a1.pillQuiet} ${a1.wideOnly}`} href={`/leads/${urgentLead.id}`} title={`${urgentLead.nome}: ${urgentLead.urgentReason}`}>
              <Zap aria-hidden="true" />
              Próximo lead
            </Link>
          ) : null}
          <button type="button" className={`${a1.pill} ${a1.pillPrimary} ${a1.wideOnly}`} aria-haspopup="dialog" onClick={() => setLeadSheetOpen(true)}>
            <LitePlus aria-hidden="true" />
            Novo lead
          </button>
          <span className={a1.wideOnly}><Leads1a1Menu label="Mais ações" items={moreItems} /></span>
          <span className={a1.narrowOnly}><Leads1a1Menu label="Mais ações (Próximo lead, arquivados, importar)" items={compactItems} /></span>
          <button type="button" className={`${a1.roundPrimary} ${a1.narrowOnly}`} aria-label="Novo lead" aria-haspopup="dialog" onClick={() => setLeadSheetOpen(true)}>
            <LitePlus aria-hidden="true" />
          </button>
        </div>
        <BulkLeadImportDialog
          branches={branches}
          queues={queues}
          role={role}
          jobTitle={jobTitle}
          branchId={branchId}
          open={importOpen}
          onOpenChange={setImportOpen}
        />
        <NewLeadDrawer1a1 plans={plans} open={leadSheetOpen} onOpenChange={setLeadSheetOpen} />
      </>
    );
  }

  return (
    <>
      {/* ≥ lg: todas as ações em linha */}
      <div className="hidden items-center gap-2 lg:flex">
        <PeriodSelect value={period} />
        {children}
        {role === "director" || canImport ? (
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button size="sm" variant="outline" aria-label="Mais ações" />}>
              Mais
              <CaretDownIcon className="size-3.5" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              {role === "director" ? (
                <DropdownMenuItem render={<Link href="/leads/arquivados" />}>
                  <Archive className="size-4" />
                  Leads arquivados
                </DropdownMenuItem>
              ) : null}
              {canImport ? (
                <DropdownMenuItem onClick={() => setImportOpen(true)}>
                  <FileText className="size-4" />
                  Importar leads
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
        <Button size="sm" onClick={() => setLeadSheetOpen(true)}>
          <Plus weight="bold" /> Novo lead
        </Button>
      </div>

      {/* < lg: ações compactas em menu */}
      <div className="flex items-center gap-1.5 lg:hidden">
        <Button size="sm" className="shrink-0" onClick={() => setLeadSheetOpen(true)}>
          <Plus weight="bold" /> Novo lead
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button size="icon-sm" variant="outline" aria-label="Mais ações" className="shrink-0" />}>
            <MoreHorizontalIcon className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64 p-1.5">
            <DropdownMenuLabel className="px-2 py-1 text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
              Período
            </DropdownMenuLabel>
            <div className="grid grid-cols-4 gap-1 px-2 pb-1">
              {PERIOD_OPTIONS.map((days) => (
                <Button
                  key={days}
                  size="sm"
                  type="button"
                  variant="ghost"
                  onClick={() => selectPeriod(days)}
                  aria-pressed={period === days}
                  className={`h-8 text-xs ${
                    period === days
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted/40 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {days}
                </Button>
              ))}
            </div>
            <DropdownMenuSeparator className="my-1" />
            {role === "director" ? (
              <DropdownMenuItem render={<Link href="/leads/arquivados" />} className="gap-2.5 px-2.5 py-2">
                <Archive className="size-4 text-amber-600 dark:text-amber-400" />
                Leads arquivados
              </DropdownMenuItem>
            ) : null}
            {canImport ? (
              <DropdownMenuItem onClick={() => setImportOpen(true)} className="gap-2.5 px-2.5 py-2">
                <FileText className="size-4 text-muted-foreground" />
                Importar leads
              </DropdownMenuItem>
            ) : null}
            {urgentLead ? (
              <DropdownMenuItem render={<Link href={`/leads/${urgentLead.id}`} />} className="gap-2.5 px-2.5 py-2">
                <Lightning className="size-4 text-amber-500" />
                Próximo lead
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Instâncias únicas dos diálogos, controladas por estado local */}
      {dialogs}
    </>
  );
}
