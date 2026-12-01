"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { SearchAddList } from "@/components/ui/search-add-list";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { toast } from "@/components/ui/sonner";
import { addBrokerToScheduleDayAction, getMonthlyDutyPlanAction, type MonthlyDutyPlanView } from "@/features/lead-distribution/monthly-duty-actions";

import { findPublishedOccurrence, type PlanOccurrence } from "./plantao-occurrence";
import { PlantaoOccurrenceSheet } from "./plantao-occurrence-sheet";

type Broker = { id: string; name: string; internalCode: string | null; branchId: string | null };

function previousMonth(monthKey: string) {
  const [year, month] = monthKey.split("-").map(Number);
  return new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 7);
}

/**
 * Escalar fora da escala do mês (diretor, 1/12/2026): o dia não está numa escala publicada e o corretor entra mesmo
 * assim, direto na escala do dia.
 */
function DaySheet({ scheduleId, scheduleName, date, brokers, onClose }: { scheduleId: string; scheduleName: string; date: string; brokers: Broker[]; onClose: () => void }) {
  const router = useRouter();
  const [added, setAdded] = useState<Set<string>>(new Set());
  const [addingId, setAddingId] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const day = `${date.slice(8, 10)}/${date.slice(5, 7)}`;
  const items = brokers
    .filter((broker) => !added.has(broker.id))
    .map((broker) => ({ id: broker.id, label: broker.name, hint: broker.internalCode ? `Código ${broker.internalCode}` : undefined, keywords: broker.internalCode ?? undefined }));
  function add(item: { id: string; label: string }) {
    setAddingId(item.id);
    startTransition(async () => {
      const result = await addBrokerToScheduleDayAction({ scheduleId, dutyDate: date, brokerId: item.id })
        .catch(() => ({ success: false as const, error: "Não deu para escalar agora. Tente de novo." }));
      setAddingId(null);
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      setAdded((current) => new Set([...current, item.id]));
      toast.success(`${item.label} escalado no ${scheduleName}, ${day}.`);
      router.refresh();
    });
  }
  return (
    <Sheet open onOpenChange={(value) => { if (!value) onClose(); }}>
      <SheetContent className="data-[side=right]:w-[min(100vw-1rem,32rem)]">
        <SheetHeader>
          <SheetTitle>Escalar no {scheduleName} · {day}</SheetTitle>
          <SheetDescription>Este dia não está numa escala do mês publicada. O corretor entra direto neste plantão e já pode receber leads.</SheetDescription>
        </SheetHeader>
        <SheetBody>
          <SearchAddList
            items={items}
            placeholder="Buscar corretor por nome ou código"
            emptyLabel="Nenhum corretor encontrado."
            addingId={addingId}
            disabled={pending}
            onAdd={add}
          />
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}

/**
 * "Escalar corretor" inside the plantão page: the same sheet and actions as the escala (published
 * escala only) for the day of this plantão (the running turn, or the next one), without leaving the
 * page. No day field (29/10): it showed today even on a plantão days ahead.
 */
export function ScheduleEscalarButton({ scheduleId, scheduleName, date, brokers, buttonClassName, icon, wide, wrapperStyle }: {
  scheduleId: string;
  scheduleName: string;
  date: string;
  brokers: Broker[];
  /** Página do plantão no Lite (27/11/2026): o botão vira a ação primária do topo, no desenho do artifact. */
  buttonClassName?: string;
  icon?: React.ReactNode;
  wide?: boolean;
  wrapperStyle?: React.CSSProperties;
}) {
  const router = useRouter();
  const [found, setFound] = useState<{ occurrence: PlanOccurrence } | null>(null);
  const [outsidePlan, setOutsidePlan] = useState(false);
  const [pending, startTransition] = useTransition();

  function open() {
    startTransition(async () => {
      const monthKey = date.slice(0, 7);
      const [current, previous] = await Promise.all([
        getMonthlyDutyPlanAction(monthKey).catch(() => null),
        getMonthlyDutyPlanAction(previousMonth(monthKey)).catch(() => null),
      ]);
      const plans: Record<string, MonthlyDutyPlanView | null> = { [monthKey]: current, [previousMonth(monthKey)]: previous };
      const result = findPublishedOccurrence(plans, scheduleId, date);
      if (!result) {
        // Fora da escala do mês publicada: escala direto no dia, sem bloquear (diretor, 1/12/2026).
        setOutsidePlan(true);
        return;
      }
      setFound({ occurrence: result.occurrence });
    });
  }

  return (
    <div className={buttonClassName ? undefined : "flex flex-wrap items-end gap-2"} style={wrapperStyle}>
      {buttonClassName ? (
        <button type="button" className={buttonClassName} style={wide ? { flex: 1 } : undefined} onClick={open} disabled={pending}>{icon}{pending ? "Abrindo…" : "Escalar corretor"}</button>
      ) : (
        <Button type="button" size="sm" onClick={open} disabled={pending}>{pending ? "Abrindo..." : "Escalar corretor"}</Button>
      )}
      {outsidePlan ? <DaySheet scheduleId={scheduleId} scheduleName={scheduleName} date={date} brokers={brokers} onClose={() => setOutsidePlan(false)} /> : null}
      {found ? (
        <PlantaoOccurrenceSheet
          open
          onOpenChange={(value) => { if (!value) setFound(null); }}
          occurrence={found.occurrence}
          scheduleName={scheduleName}
          brokers={brokers}
          onChanged={(view) => {
            const next = view.occurrences.find((item) => item.id === found.occurrence.id);
            if (next) setFound({ occurrence: next });
            router.refresh();
          }}
        />
      ) : null}
    </div>
  );
}
