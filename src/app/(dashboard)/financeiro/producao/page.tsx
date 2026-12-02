import { formatCents } from "@/features/erp/contracts";
import { ProductionWorkspace } from "@/features/erp/components/production-workspace";
import { getProductionData } from "@/features/erp/production";
import { ErpPage } from "@/features/erp/ui/erp-page";
import { ErpHeaderActions, ErpHelp, ErpNote, ErpPrimaryAction, ErpStat, ErpStats } from "@/features/erp/ui/erp-kit";
import { formatCompetence, plural } from "@/features/erp/ui/format";

/**
 * Financeiro › Produção (02/12/2026): a produção do mês por corretor, importada da planilha (CSV), sem lead.
 * Números do mês, tabela por corretor e "Importar planilha" com prévia e vínculo de cada código ao corretor.
 */
export default async function ProductionImportPage({ searchParams }: { searchParams: Promise<{ competence?: string }> }) {
  const data = await getProductionData(await searchParams);
  const help = <ErpHelp title="Como funciona: Produção">
    <p>Envie a planilha de produção do mês em CSV, com as colunas Corretor, Nome, Supervisor, Nome, Total Mensalidade, Taxas, Qtd.Contratos e Qtd.Vidas.</p>
    <p>Cada código da planilha é ligado a um corretor do sistema: pelo código já usado antes ou pelo nome. O que não casar você escolhe na prévia ou depois, na linha.</p>
    <p>Enviar de novo o mesmo mês substitui a produção daquele mês. O envio anterior fica no histórico.</p>
  </ErpHelp>;
  if (!data.ready) {
    return <ErpPage pathname="/financeiro/producao" breadcrumb="Financeiro" title="Produção" actions={<ErpHeaderActions>{help}</ErpHeaderActions>}>
      <ErpNote>{data.message}</ErpNote>
    </ErpPage>;
  }
  const monthly = data.entries.reduce((sum, entry) => sum + entry.monthlyCents, 0);
  const contracts = data.entries.reduce((sum, entry) => sum + entry.contracts, 0);
  const lives = data.entries.reduce((sum, entry) => sum + entry.lives, 0);
  const linked = data.entries.filter((entry) => entry.brokerId).length;
  const summary = data.entries.length
    ? `${formatCompetence(data.competence, "long")} · ${plural(data.entries.length, "corretor", "corretores")}`
    : `${formatCompetence(data.competence, "long")} sem produção importada`;
  const actions = <ErpHeaderActions>
    {help}
    {data.canImport ? <ErpPrimaryAction label="Importar planilha" param="importar" /> : null}
  </ErpHeaderActions>;
  return <ErpPage pathname="/financeiro/producao" breadcrumb="Financeiro" title="Produção" summary={summary} actions={actions}>
    <ErpStats>
      <ErpStat label="Total de mensalidades" value={formatCents(monthly)} sublabel={formatCompetence(data.competence, "long")} />
      <ErpStat label="Contratos" value={contracts.toLocaleString("pt-BR")} sublabel="no mês" />
      <ErpStat label="Vidas" value={lives.toLocaleString("pt-BR")} sublabel="no mês" />
      <ErpStat label="Corretores vinculados" value={`${linked.toLocaleString("pt-BR")} de ${data.entries.length.toLocaleString("pt-BR")}`} sublabel={data.entries.length - linked ? `${data.entries.length - linked} sem vínculo` : "todos no sistema"} />
    </ErpStats>
    <ProductionWorkspace data={data} />
  </ErpPage>;
}
