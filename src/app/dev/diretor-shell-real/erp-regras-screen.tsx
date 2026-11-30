"use client";

/**
 * Prévia das regras de adiantamento (30/11/2026): Adiantamentos com o botão "Regras" (gaveta com regras de exemplo,
 * salvar e apagar só mudam a tela), a prévia do limite no formulário e o vínculo do corretor.
 * `/dev/diretor-shell-real?tela=adiantamentos-regras`. Nomes fictícios.
 */
import { ComercialPage } from "@/features/comercial-lite/comercial-kit";
import { ErpHeaderActions, ErpHelp, ErpPrimaryAction, ErpSection, ErpStat, ErpStats } from "@/features/erp/ui/erp-kit";
import { ErpSkinProvider } from "@/features/erp/ui/skin-context";
import { AdvanceRulesButton } from "@/features/erp/rules/advance-rules-panel";
import { AdvanceRulePreview } from "@/features/erp/rules/advance-rule-preview";
import { BrokerBondControl } from "@/features/erp/rules/broker-bond-control";
import type { AdvanceRulesData } from "@/features/erp/rules/advance-rules-actions";
import type { AdvanceRule } from "@/features/erp/rules/advance-rules";

const rule = (partial: Partial<AdvanceRule> & Pick<AdvanceRule, "id">): AdvanceRule => ({
  carrierId: "op-a", carrierName: "Operadora A", planId: null, planName: null, audience: "todos", effect: "total",
  updatedAt: "2026-11-30T10:00:00.000Z", updatedBy: null, ...partial,
});

const fixture: AdvanceRulesData = {
  canEdit: true,
  bondReady: false,
  catalog: [
    { id: "op-a", name: "Operadora A", plans: [{ id: "pl-1", name: "Plano Essencial" }, { id: "pl-2", name: "Plano Executivo" }] },
    { id: "op-b", name: "Operadora B", plans: [{ id: "pl-3", name: "Plano Família" }] },
  ],
  rules: [
    rule({ id: "00000000-0000-4000-8000-000000000001", planId: "pl-1", planName: "Plano Essencial", audience: "externo", effect: "primeira" }),
    rule({ id: "00000000-0000-4000-8000-000000000002", planId: "pl-1", planName: "Plano Essencial", audience: "interno", effect: "total" }),
    rule({ id: "00000000-0000-4000-8000-000000000003", carrierId: "op-b", carrierName: "Operadora B", effect: "nenhum" }),
  ],
};

export function ErpRegrasShellScreen() {
  const actions = <ErpHeaderActions>
    <ErpHelp title="Como funciona: Adiantamentos"><p>Com a venda ligada, o valor respeita a regra da operadora ou do plano.</p></ErpHelp>
    <AdvanceRulesButton initialCount={fixture.rules.length} fixture={fixture} />
    <ErpPrimaryAction label="Novo adiantamento" />
  </ErpHeaderActions>;
  return (
    <ErpSkinProvider skin="lite">
      <ComercialPage title="Adiantamentos" summary="3 regras · 12 adiantamentos no mês" actions={actions}>
        <ErpStats>
          <ErpStat label="Concedido" value="R$ 8.420,00" sublabel="adiantamentos aprovados" />
          <ErpStat label="Pago" value="R$ 6.100,00" sublabel="liquidações confirmadas" />
          <ErpStat label="Compensado" value="R$ 3.250,00" sublabel="descontado de comissões" />
          <ErpStat label="A conferir" value="3" sublabel="adiantamentos e compensações" />
        </ErpStats>
        <ErpSection title="Prévia do formulário: acima do limite">
          <AdvanceRulePreview saleId="venda-1" beneficiaryId="corretor-1" amountText="1.200,00" fixture={{
            description: "Até R$ 480,00 · 1ª parcela · regra Operadora A · Plano Essencial · externos",
            status: "bloqueado", blockedReason: "Acima do limite da regra (R$ 480,00).", limitCents: 48_000, canException: true, bondLabel: "externo",
          }} />
        </ErpSection>
        <ErpSection title="Prévia do formulário: sem venda ligada">
          <AdvanceRulePreview saleId={null} beneficiaryId={null} amountText="" />
        </ErpSection>
        <ErpSection title="Perfil do corretor: vínculo">
          <BrokerBondControl userId="corretor-1" initial="externo" ready canEdit />
        </ErpSection>
      </ComercialPage>
    </ErpSkinProvider>
  );
}
