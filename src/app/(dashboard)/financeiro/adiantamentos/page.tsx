import { getOffsets } from "@/features/erp/offsets";
import { getFinancialEntries, getFinanceSelectors } from "@/features/erp/finance";
import { formatCents } from "@/features/erp/contracts";
import { FinanceLedger } from "@/features/erp/components/finance-workspace";
import { OffsetPreparePanel, OffsetsList } from "@/features/erp/components/finance-controls";
import { ErpPage } from "@/features/erp/ui/erp-page";
import { AUTHORIZATION_TAB, AuthorizationTabs, authorizationTabState } from "@/features/erp/requests/ui/authorization-tab";
import { QueuePage } from "@/features/erp/requests/ui/queue-page";
import { AdvanceRulesButton } from "@/features/erp/rules/advance-rules-panel";
import { CompanyFeesButton } from "@/features/erp/rules/company-fees-panel";
import { ReviewRulesButton } from "@/features/erp/rules/review-rules-panel";
import { countActiveReviewRulesForViewer } from "@/features/erp/rules/review-rules-server";
import { countActiveCompanyFeesForViewer } from "@/features/erp/rules/company-fees-server";
import { countAdvanceRulesForViewer } from "@/features/erp/rules/advance-rules-server";
import { ErpHeaderActions, ErpHelp, ErpPrimaryAction, ErpSearch, ErpStat, ErpStats, ErpToolbar, ErpUrlFilter } from "@/features/erp/ui/erp-kit";

const VIEW_OPTIONS = [
  { value: "advances", label: "Adiantamentos" },
  { value: "offsets", label: "Compensações" },
];

type Search = { view?: string; q?: string; page?: string; secao?: string; id?: string };

/** One list per view (advances or offsets), each paginated by URL; one primary CTA per view in the header. */
export default async function AdvancesPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await searchParams;
  const authorization = await authorizationTabState("advance");
  // Aba "Autorização" (04/12/2026): os pedidos de autorização de adiantamento moram aqui, não numa rota à parte.
  if (authorization.show && raw.secao === AUTHORIZATION_TAB) return <ErpPage pathname="/financeiro/adiantamentos" breadcrumb="Financeiro" title="Adiantamentos">
    <AuthorizationTabs base="/financeiro/adiantamentos" mainLabel="Adiantamentos" active={AUTHORIZATION_TAB} count={authorization.count} />
    <QueuePage scope="manager" kind="advance" selectedId={raw.id ?? null} embedded />
  </ErpPage>;
  const view = raw.view === "offsets" ? "offsets" : "advances";
  const [offsets, entries, rulesCount] = await Promise.all([
    getOffsets({ page: view === "offsets" ? raw.page : undefined }),
    getFinancialEntries({ kind: "advance", q: view === "advances" ? raw.q : undefined, page: view === "advances" ? raw.page : undefined }),
    countAdvanceRulesForViewer(),
  ]);
  const [feesCount, reviewCount] = await Promise.all([countActiveCompanyFeesForViewer(), countActiveReviewRulesForViewer()]);
  const selectors = entries.canPrepare ? await getFinanceSelectors() : null;
  const primary = view === "advances"
    ? (entries.canPrepare && selectors ? <ErpPrimaryAction label="Novo adiantamento" /> : null)
    : (offsets.canPrepare ? <ErpPrimaryAction label="Preparar compensação" param="compensar" /> : null);
  const actions = <ErpHeaderActions>
    <ErpHelp title="Como funciona: Adiantamentos">
      <p>A concessão do adiantamento altera o caixa quando liquidada, como qualquer saída conferida.</p>
      <p>A compensação usa o saldo comprovado do adiantamento e reduz o valor a repassar ao corretor, sem uma segunda saída de caixa.</p>
      <p>Toda compensação é conferida por outra pessoa autorizada e pode ser estornada com motivo; nada é apagado.</p>
      <p>Regras: com a venda ligada, o valor respeita a regra da operadora ou do plano e do vínculo do corretor (total, só a 1ª parcela ou sem adiantamento). Acima do limite, só o diretor libera, escrevendo o motivo.</p>
    </ErpHelp>
    <AdvanceRulesButton initialCount={rulesCount} />
    {/* Taxas e impostos da empresa (03/12/2026): ao lado das regras, no mesmo padrão de gaveta. */}
    <CompanyFeesButton initialCount={feesCount} />
    {/* Conferência obrigatória da Adm (03/12/2026): quando o Financeiro não aprova sozinho. */}
    <ReviewRulesButton initialCount={reviewCount} />
    {primary}
  </ErpHeaderActions>;
  return <ErpPage pathname="/financeiro/adiantamentos" breadcrumb="Financeiro" title="Adiantamentos" actions={actions}>
    {authorization.show ? <AuthorizationTabs base="/financeiro/adiantamentos" mainLabel="Adiantamentos" active="main" count={authorization.count} /> : null}
    <ErpStats>
      <ErpStat label="Concedido" value={formatCents(entries.summary.approvedCents)} sublabel="adiantamentos aprovados" />
      <ErpStat label="Pago" value={formatCents(entries.summary.settledCents)} sublabel="liquidações confirmadas" />
      <ErpStat label="Compensado" value={formatCents(offsets.summary.confirmedCents)} sublabel="descontado de comissões" />
      <ErpStat label="A conferir" value={(entries.summary.toReview + offsets.summary.pending).toLocaleString("pt-BR")} sublabel="adiantamentos e compensações" />
    </ErpStats>
    <ErpToolbar>
      {view === "advances" ? <ErpSearch label="Buscar adiantamento" placeholder="Buscar descrição, referência ou pessoa" value={entries.filters.q} /> : null}
      <ErpUrlFilter label="Lista" param="view" value={view} defaultValue="advances" options={VIEW_OPTIONS} />
    </ErpToolbar>
    {view === "advances"
      ? <FinanceLedger data={entries} branches={selectors?.branches ?? null} title="Adiantamentos" defaultKind="advance"
        emptyTitle="Nenhum adiantamento" emptyText="Nenhum adiantamento foi preparado no seu escopo." />
      : <OffsetsList data={offsets} />}
    <OffsetPreparePanel data={offsets} />
  </ErpPage>;
}
