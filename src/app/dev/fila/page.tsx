"use client";

import "@/components/arc/venancor-scope.css";

import { notFound } from "next/navigation";
import { Suspense } from "react";

import { LightLeadsList, type LightLeadItem } from "@/features/broker-workspace/components/light-leads-list";

/** Dev-only: the broker's Fila (Lite) grouped by the day and time the leads arrived. */
const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000);
const LEADS: LightLeadItem[] = [
  { id: "1", name: "Carla Mendes", phone: null, status: "distributed", isAwaitingAcceptance: true, createdAt: hoursAgo(0.2), arrivedAt: hoursAgo(0.1) },
  { id: "2", name: "Paulo Henrique", phone: "21999990000", status: "in_service", productName: "Amil PME", city: "Nova Iguaçu", createdAt: hoursAgo(3), arrivedAt: hoursAgo(2.5) },
  { id: "3", name: "Júlia Prado", phone: "21999990001", status: "quote_sent", createdAt: hoursAgo(5), arrivedAt: hoursAgo(4) },
  { id: "4", name: "Marcos Vinícius", phone: "21999990002", status: "in_service", isAwaitingResponse: true, createdAt: hoursAgo(26), arrivedAt: hoursAgo(25) },
  { id: "5", name: "Ana Beatriz", phone: "21999990003", status: "negotiation", createdAt: hoursAgo(30), arrivedAt: hoursAgo(29) },
  { id: "6", name: "Roberto Lima", phone: "21999990004", status: "in_service", productName: "SulAmérica", createdAt: hoursAgo(75), arrivedAt: hoursAgo(74) },
  // Uma de cada etapa, plantões e a lista da supervisão: para conferir cores, abas e filtros da carteira.
  { id: "7", name: "Nathan Souza", phone: "21964156751", status: "in_contact", dutyName: "PME", createdAt: hoursAgo(140), arrivedAt: hoursAgo(140) },
  { id: "8", name: "Ana Carolina", phone: "21964176002", status: "contacted", dutyName: "PRESENCIAL TARDE", createdAt: hoursAgo(141), arrivedAt: hoursAgo(141) },
  { id: "9", name: "Millena Correa Pires", phone: "21964167330", status: "documentation_pending", dutyName: "PME", createdAt: hoursAgo(142), arrivedAt: hoursAgo(142) },
  { id: "10", name: "Rebeca Alves", phone: "21964182308", status: "negotiation", isTeamList: true, createdAt: hoursAgo(143), arrivedAt: hoursAgo(143) },
  { id: "11", name: "Thayna Rocha", phone: "21964186800", status: "converted", dutyName: "PME", createdAt: hoursAgo(200), arrivedAt: hoursAgo(200) },
  { id: "12", name: "Agnes Martins", phone: "21964156079", status: "lost", isLost: true, lostReason: "Sem interesse", createdAt: hoursAgo(144), arrivedAt: hoursAgo(144) },
];

export default function FilaShowcasePage() {
  if (process.env.NODE_ENV !== "development") notFound();
  return (
    <main className="arc-venancor min-h-dvh bg-[var(--surface-muted)] py-4">
      <Suspense fallback={null}>
        <LightLeadsList leads={LEADS} availabilityStatus="available" />
      </Suspense>
    </main>
  );
}
