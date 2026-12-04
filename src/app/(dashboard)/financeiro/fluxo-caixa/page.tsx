import { getCashMovements } from "@/features/erp/closing";
import { formatCents } from "@/features/erp/contracts";
import { currentPeriod, periodSchema } from "@/features/erp/shared";
import { CashKindsList } from "@/features/erp/components/finance-controls";
import { ErpPage } from "@/features/erp/ui/erp-page";
import { ErpHeaderActions, ErpHelp, ErpMonthFilter, ErpStat, ErpStats, ErpToolbar } from "@/features/erp/ui/erp-kit";
import { formatCompetence } from "@/features/erp/ui/format";
import { ProofList } from "@/features/erp/components/proof-list";
import { listPaymentProofs } from "@/features/erp/proofs";

export default async function CashPage({ searchParams }: { searchParams: Promise<{ competence?: string }> }) {
  const params = await searchParams;
  const requested = periodSchema.safeParse(params.competence);
  const month = requested.success ? requested.data : currentPeriod();
  const [data, proofs] = await Promise.all([getCashMovements(month), listPaymentProofs(month).catch(() => [])]);
  const actions = <ErpHeaderActions><ErpHelp title="Como funciona: Caixa">
    <p>Entram só os pagamentos e recebimentos confirmados (marcados como pagos ou conferidos), pela data do pagamento, com os estornos já descontados.</p>
    <p>Mensalidades pagas pelo cliente à operadora e compensações internas não são movimento de caixa da corretora.</p>
    <p>O saldo inicial não é informado: a variação do mês não representa o saldo bancário.</p>
  </ErpHelp></ErpHeaderActions>;
  return <ErpPage pathname="/financeiro/fluxo-caixa" breadcrumb="Financeiro" title="Caixa" actions={actions}>
    <ErpStats>
      <ErpStat label="Entradas" value={formatCents(data.incoming)} sublabel="recebíveis liquidados" tone="teal" />
      <ErpStat label="Saídas" value={formatCents(data.outgoing)} sublabel="comissões, despesas e adiantamentos" tone="orange" />
      <ErpStat label="Variação no mês" value={formatCents(data.net)} sublabel="entradas menos saídas" tone="violet" />
      <ErpStat label="Movimentos" value={data.movementCount.toLocaleString("pt-BR")} unit="liquidações" sublabel="confirmadas" tone="blue" />
    </ErpStats>
    <ErpToolbar><ErpMonthFilter label="Mês dos movimentos" value={data.competence} allLabel={null} /></ErpToolbar>
    <CashKindsList rows={data.byKind} monthLabel={formatCompetence(data.competence, "long")} />
    <ProofList rows={proofs} title="Comprovantes do mês" emptyText="Cada pagamento ou recebimento confirmado no mês aparece aqui, com o comprovante." />
  </ErpPage>;
}
