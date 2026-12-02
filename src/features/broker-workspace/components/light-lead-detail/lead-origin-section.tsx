"use client";

import { useEffect, useState } from "react";

import { getLeadAdOriginAction, type LeadAdOrigin } from "@/features/leads/lead-ad-origin-action";

import { AdOriginCard } from "./ad-origin-card";

/**
 * "De onde veio" da gestão (02/12/2026): diretor, gestor e supervisor veem no fim dos dados do lead a fila, a
 * campanha e o anúncio com a foto, como o corretor vê. Carrega à parte para não atrasar a gaveta; sem dado, some.
 */
export function LeadOriginSection({ leadId, className, hide = [] }: { leadId: string; className?: string; /** O que a tela já mostra em outro cartão (sem repetir). */ hide?: Array<"queue" | "campaign"> }) {
  const [origin, setOrigin] = useState<{ leadId: string; data: LeadAdOrigin | null } | null>(null);
  useEffect(() => {
    let current = true;
    void getLeadAdOriginAction(leadId)
      .then((data) => { if (current) setOrigin({ leadId, data }); })
      .catch(() => { if (current) setOrigin({ leadId, data: null }); });
    return () => { current = false; };
  }, [leadId]);
  const data = origin?.leadId === leadId ? origin.data : null;
  const queueName = hide.includes("queue") ? null : data?.queueName ?? null;
  const campaignName = hide.includes("campaign") ? null : data?.campaignName ?? null;
  if (!data || (!data.ad && !queueName && !campaignName)) return null;
  return (
    <div className={className}>
      <AdOriginCard ad={data.ad} origin={{ queueName, campaignName }} />
    </div>
  );
}
