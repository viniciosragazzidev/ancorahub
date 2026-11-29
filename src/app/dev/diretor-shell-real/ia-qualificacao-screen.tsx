"use client";

/** Leads na qualificação na moldura real (?tela=ia-qualificacao): os leads do laboratório e entradas por turno de exemplo. */
import { LAB_QUALIFICATION_SOURCES } from "@/app/dev/laboratorio/qualification-leads-lab";
import type { EntriesByTurn } from "@/features/dashboard/entries/entries-by-turn-core";
import { QualificationLeadsWorkspace } from "@/features/lead-journey/components/qualification-leads-workspace";
import { buildQualificationRow } from "@/features/lead-journey/rows";

const counts = (whatsapp: number, form: number) => ({ whatsapp, form, other: 0, total: whatsapp + form });

const ENTRIES: EntriesByTurn = {
  totals: counts(148, 66),
  shifts: { 1: counts(96, 39), 2: counts(52, 27) },
  days: [
    { start: new Date("2026-11-28T22:00:00.000Z"), shifts: { 1: counts(14, 6), 2: counts(8, 4) }, total: counts(22, 10) },
    { start: new Date("2026-11-27T22:00:00.000Z"), shifts: { 1: counts(15, 5), 2: counts(7, 3) }, total: counts(22, 8) },
  ],
};

export function IaQualificacaoPreview() {
  const now = new Date();
  const rows = LAB_QUALIFICATION_SOURCES.map((item) => buildQualificationRow(item, now));
  return <QualificationLeadsWorkspace rows={rows} entries={ENTRIES} periodText="Últimos 7 dias" nowIso={now.toISOString()} />;
}
