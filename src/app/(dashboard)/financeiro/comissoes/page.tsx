import { getCommissionOverview } from "@/features/erp/commissions";
import { formatCents } from "@/features/erp/contracts";
import { CommissionsList } from "@/features/erp/components/commission-list";
import { ErpPage } from "@/features/erp/ui/erp-page";
import { AUTHORIZATION_TAB, AuthorizationTabs, authorizationTabState } from "@/features/erp/requests/ui/authorization-tab";
import { QueuePage } from "@/features/erp/requests/ui/queue-page";
import { ErpHeaderActions, ErpHelp, ErpMonthFilter, ErpSearch, ErpStat, ErpStats, ErpToolbar } from "@/features/erp/ui/erp-kit";

export default async function CommissionsPage({ searchParams }: { searchParams: Promise<{ competence?: string; q?: string; page?: string; secao?: string; id?: string }> }) {
  const raw = await searchParams;
  const authorization = await authorizationTabState("commission");
  // Aba "Autorização" (04/12/2026): os pedidos de autorização de comissão moram aqui, não numa rota à parte.
  if (authorization.show && raw.secao === AUTHORIZATION_TAB) return <ErpPage pathname="/financeiro/comissoes" breadcrumb="Financeiro" title="Comissões">
    <AuthorizationTabs base="/financeiro/comissoes" mainLabel="Parcelas" active={AUTHORIZATION_TAB} count={authorization.count} />
    <QueuePage scope="manager" kind="commission" selectedId={raw.id ?? null} embedded />
  </ErpPage>;
  const data = await getCommissionOverview({ competence: raw.competence || undefined, q: raw.q, page: raw.page });
  const { summary } = data;
  const actions = <ErpHeaderActions>
    <ErpHelp title="Como funciona: Comissões">
      <p>Previsto vem do cronograma da venda. Conferido é o valor aprovado com evidência no ERP. Pago ao corretor é a soma das liquidações e compensações confirmadas.</p>
      <p>São três fatos diferentes: um não comprova o outro. Uma parcela sem conferência não tem valor pago registrado.</p>
      <p>Para trazer as parcelas pendentes de uma venda ao ERP, abra a parcela e use “Conferir no ERP”.</p>
    </ErpHelp>
  </ErpHeaderActions>;
  return <ErpPage pathname="/financeiro/comissoes" breadcrumb="Financeiro" title={data.agency ? "Comissões" : "Minhas comissões"} actions={actions}>
    {authorization.show ? <AuthorizationTabs base="/financeiro/comissoes" mainLabel="Parcelas" active="main" count={authorization.count} /> : null}
    <ErpStats>
      <ErpStat label="Parcelas" value={summary.installments.toLocaleString("pt-BR")} sublabel="no filtro" />
      <ErpStat label="Previsto" value={formatCents(summary.expectedCents)} sublabel="pelo cronograma das vendas" />
      <ErpStat label="Conferidas no ERP" value={summary.conferred.toLocaleString("pt-BR")} sublabel="com lançamento" />
      {data.agency ? <ErpStat label="Sem conferência" value={summary.pendingLegacy.toLocaleString("pt-BR")} sublabel="pendentes de venda ativa" /> : null}
    </ErpStats>
    <ErpToolbar>
      <ErpSearch label="Buscar parcela" placeholder={data.agency ? "Buscar cliente ou corretor" : "Buscar cliente"} value={data.filters.q} />
      <ErpMonthFilter value={data.filters.competence ?? ""} />
    </ErpToolbar>
    <CommissionsList data={data} />
  </ErpPage>;
}
