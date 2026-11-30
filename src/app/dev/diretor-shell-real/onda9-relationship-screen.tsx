"use client";

/**
 * Dev-only: /relacionamento Lite na moldura real, com dados de exemplo. As ações da jornada aqui só respondem "ok"
 * no navegador (nada vai ao servidor); a página real passa as Server Actions de verdade.
 */
import { ComercialPage } from "@/features/comercial-lite/comercial-kit";
import type { DirectorJourneyActions } from "@/features/journey/components/director/director-journey-panel";
import { journeyDataFixture, relationshipHistoryFixture, relationshipOptionsFixture } from "@/features/relationship/components/director-lite/fixtures";
import { RelationshipJourneyLite } from "@/features/relationship/components/director-lite/relationship-journey-lite";

const fixtureActions: DirectorJourneyActions = {
  createCampaign: async () => ({ ok: false, message: "Só na tela real." }),
  pauseCampaign: async () => ({ ok: true }),
  updateRule: async () => ({ ok: true }),
  restoreRules: async () => ({ ok: true }),
  reverseEvent: async () => ({ ok: true }),
};

export function RelacionamentoShellScreen() {
  return (
    <>
      <ComercialPage title="Central de relacionamento" summary="12 mensagens enviadas">
        <RelationshipJourneyLite
          relationshipEnabled
          journeyEnabled
          options={relationshipOptionsFixture}
          history={relationshipHistoryFixture}
          data={journeyDataFixture}
          actions={fixtureActions}
          today="2026-10-24"
        />
      </ComercialPage>
    </>
  );
}
