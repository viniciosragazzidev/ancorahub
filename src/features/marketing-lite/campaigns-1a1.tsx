"use client";

/**
 * /marketing/campanhas no Lite (29/11/2026): cópia 1:1 do artifact "Crescimento: Marketing", pranchetas Campanhas,
 * Gaveta da campanha e Celular (https://claude.ai/artifact/EKhY447Af9EH6QLchWy7mv).
 *
 * Tudo o que a tela anterior mostrava continua aqui: os quatro números, a busca, as abas (Todas, Veiculando, Pausadas
 * na Meta, Sem captura), a mesma ordem (captura ativa primeiro, depois mais leads), agrupado por conta de anúncios.
 * A linha abre a gaveta da campanha (números, destino, captura, veiculação e os anúncios); o detalhe completo fica em
 * "Abrir a campanha". A situação da Meta vira uma linha embaixo do resumo e a segurança global da captura vai para a
 * gaveta "Captura" (botão do topo), com a mesma Server Action.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { LiteActionButton } from "@/components/lite/controls";
import { PlSelect, PlSheet } from "@/app/(dashboard)/leads/distribuicao/plantao/_components/plantoes-1a1-kit";
import { ComercialPage, FilterTabs, HeadLink, ListFoot, QuietLinks, SearchField, StatStrip, cm } from "@/features/comercial-lite/comercial-kit";
import { setMetaGlobalCaptureModeAction } from "@/features/meta-ads/actions";
import { campaignTab } from "@/features/meta-ads/components/lite/campaigns-lite";
import { campaignDelivery, campaignDetailHref, distributionDestination, type LiteTone, type MetaSyncInfo } from "@/features/meta-ads/components/lite/meta-lite-shared";
import type { MetaCampaignItem } from "@/features/meta-ads/types";
import { formatCurrency } from "@/features/quotes/utils";
import { cn } from "@/lib/utils";

import mk from "./marketing-1a1.module.css";

export type CampaignsTotals = { leads: number; conversations: number; sales: number; revenue: number; conversionRate: number };
type CaptureMode = "all" | "selective" | "disabled";
type Tab = "all" | "running" | "paused" | "noCapture";

const PAGE_SIZE = 20;
const COLUMNS = "minmax(240px, 2fr) 130px 130px 72px 104px 72px 104px 92px";
const count = new Intl.NumberFormat("pt-BR");
const money = (value: number) => formatCurrency(value, { maximumFractionDigits: 0 });

const MODE_OPTIONS: Array<{ value: CaptureMode; label: string }> = [
  { value: "selective", label: "Liberar campanhas configuradas" },
  { value: "all", label: "Liberar captura global" },
  { value: "disabled", label: "Pausar toda a captura" },
];

function dotClass(tone: LiteTone) {
  if (tone === "success") return mk.dotGood;
  if (tone === "warning") return mk.dotWarn;
  if (tone === "danger") return mk.dotBad;
  return undefined;
}

function CaptureBadge({ campaign }: { campaign: MetaCampaignItem }) {
  return campaign.isEligibleForCapture
    ? <span className={cn(cm.badge, cm.bGood)}>Captura ativa</span>
    : <span className={cm.badge}>Ignorar leads</span>;
}

function DeliveryState({ status }: { status: string }) {
  const delivery = campaignDelivery(status);
  return (
    <span className={mk.state} title={`Status de veiculação informado pela Meta: ${status}`}>
      <span className={cn(mk.dot, dotClass(delivery.tone))} aria-hidden="true" />{delivery.label}
    </span>
  );
}

type Group = { accountId: string; accountName: string; campaigns: MetaCampaignItem[]; leads: number; sales: number };

export function Campaigns1a1({ campaigns, totals, connected, sync, captureModeLabel, globalMode, canConfigure }: {
  campaigns: MetaCampaignItem[];
  totals: CampaignsTotals;
  connected: boolean;
  sync: MetaSyncInfo | null;
  captureModeLabel: string | null;
  globalMode: CaptureMode;
  canConfigure: boolean;
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState<Tab>("all");
  const [pageNumber, setPageNumber] = useState(1);
  const [open, setOpen] = useState<MetaCampaignItem | null>(null);
  const [captureOpen, setCaptureOpen] = useState(false);

  // Mesmo recorte da tela anterior: só campanhas ativas ou com atendimento.
  const relevant = useMemo(() => campaigns
    .filter((campaign) => campaign.status.trim().toUpperCase() === "ACTIVE" || (campaign.conversationsCount || 0) > 0), [campaigns]);
  const tabCounts = useMemo(() => {
    const next = { all: relevant.length, running: 0, paused: 0, noCapture: 0 };
    for (const campaign of relevant) next[campaignTab(campaign)] += 1;
    return next;
  }, [relevant]);

  const groups = useMemo<Group[]>(() => {
    const needle = search.toLocaleLowerCase("pt-BR").trim();
    const filtered = relevant
      .filter((campaign) => tab === "all" || campaignTab(campaign) === tab)
      .filter((campaign) => campaign.name.toLocaleLowerCase("pt-BR").includes(needle))
      .sort((a, b) => {
        const eligible = (b.isEligibleForCapture ? 1 : 0) - (a.isEligibleForCapture ? 1 : 0);
        return eligible || (b.leadsCount || 0) - (a.leadsCount || 0);
      });
    const map = new Map<string, Group>();
    for (const campaign of filtered) {
      const key = campaign.adAccountId || "default";
      const group = map.get(key) ?? { accountId: key, accountName: campaign.adAccountName || `Conta de anúncios ${key}`, campaigns: [], leads: 0, sales: 0 };
      group.campaigns.push(campaign);
      group.leads += campaign.leadsCount || 0;
      group.sales += campaign.salesCount || 0;
      map.set(key, group);
    }
    return [...map.values()];
  }, [relevant, search, tab]);

  const flat = useMemo(() => groups.flatMap((group) => group.campaigns.map((campaign) => ({ group, campaign }))), [groups]);
  const totalPages = Math.max(1, Math.ceil(flat.length / PAGE_SIZE));
  const current = Math.min(pageNumber, totalPages);
  const pageRows = flat.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);

  const activeCount = campaigns.filter((campaign) => campaign.status.trim().toUpperCase() === "ACTIVE").length;
  const summary = [
    `${count.format(campaigns.length)} ${campaigns.length === 1 ? "campanha" : "campanhas"}`,
    `${count.format(totals.leads)} ${totals.leads === 1 ? "lead" : "leads"}`,
    `${count.format(totals.sales)} ${totals.sales === 1 ? "venda" : "vendas"}`,
  ].join(" · ");

  const meta = connected && sync ? (
    <p className={mk.sync} title={sync.title}>
      <span className={cn(mk.dot, dotClass(sync.tone))} aria-hidden="true" />
      <span>Última sincronização: {sync.label}{sync.detail ? ` · ${sync.detail}` : ""}{captureModeLabel ? ` · ${captureModeLabel}` : ""}</span>
      {sync.errorDetails ? <button type="button" className={mk.linkBtn} onClick={() => setCaptureOpen(true)}>Ver motivo da falha</button> : null}
    </p>
  ) : (
    <p className={mk.sync}>
      <span className={mk.dot} aria-hidden="true" />
      <span>A Meta ainda não está conectada.</span>
      <Link href="/integrations/meta" className={mk.linkBtn}>Conectar</Link>
    </p>
  );

  const openCampaign = (campaign: MetaCampaignItem) => setOpen(campaign);
  const changeSearch = (value: string) => { setSearch(value); setPageNumber(1); };

  return (
    <ComercialPage
      title="Campanhas"
      summary={summary}
      meta={meta}
      actions={(
        <>
          <button type="button" className={cn(cm.pill, cm.quiet)} onClick={() => setCaptureOpen(true)} aria-haspopup="dialog">Captura</button>
          <HeadLink href="/integrations/meta" label={connected ? "Conexão Meta" : "Conectar a Meta"} />
        </>
      )}
    >
      <StatStrip vivo label="Resumo das campanhas" items={[
        { label: "Leads capturados", value: count.format(totals.leads), detail: `${count.format(totals.conversations)} em atendimento` },
        { label: "Vendas", value: count.format(totals.sales), detail: `${money(totals.revenue)} em receita` },
        { label: "Conversão", value: `${String(totals.conversionRate).replace(".", ",")}%`, detail: "de lead para venda" },
        { label: "Campanhas ativas", value: count.format(activeCount), detail: `${count.format(campaigns.length)} no total` },
      ]} />

      <section className={cm.card} aria-label="Campanhas">
        <div className={cm.bar}>
          <SearchField value={search} onChange={changeSearch} placeholder="Buscar campanha" label="Buscar campanha" />
        </div>
        <FilterTabs<Tab> label="Filtrar campanhas" value={tab} onChange={(value) => { setTab(value); setPageNumber(1); }} items={[
          { value: "all", label: "Todas", count: tabCounts.all },
          { value: "running", label: "Veiculando", count: tabCounts.running },
          { value: "paused", label: "Pausadas na Meta", count: tabCounts.paused },
          { value: "noCapture", label: "Sem captura", count: tabCounts.noCapture },
        ]} />
        {search.trim() ? (
          <p className={cm.resultLine} role="status">
            {flat.length} {flat.length === 1 ? "campanha" : "campanhas"} para “{search.trim()}” · <button type="button" onClick={() => changeSearch("")}>Limpar busca</button>
          </p>
        ) : null}

        {flat.length === 0 ? (
          <div className={cm.empty}>
            <h2 className={cm.emptyTitle}>{relevant.length === 0 ? "Nenhuma campanha ativa" : "Nenhuma campanha encontrada"}</h2>
            <p className={cm.emptyText}>{relevant.length === 0 ? "Quando a Meta sincronizar campanhas ativas ou com atendimento, elas aparecem aqui." : "Troque de aba, ajuste o termo pesquisado ou sincronize a Meta."}</p>
          </div>
        ) : (
          <>
            <div className={cm.desktopOnly} style={{ overflowX: "auto" }}>
              <div className={cm.tableMin} role="table" aria-label="Campanhas por conta de anúncios">
                <div className={cn(cm.row, cm.th)} role="row" style={{ gridTemplateColumns: COLUMNS }}>
                  <span role="columnheader">Campanha</span><span role="columnheader">Captura</span><span role="columnheader">Veiculação</span>
                  <span role="columnheader" className={cm.right}>Leads</span><span role="columnheader" className={cm.right}>Atendimento</span>
                  <span role="columnheader" className={cm.right}>Vendas</span><span role="columnheader" className={cm.right}>Receita</span>
                  <span role="columnheader" className={cm.right}>Conversão</span>
                </div>
                {pageRows.map(({ group, campaign }, index) => (
                  <div key={campaign.id} role="rowgroup">
                    {index === 0 || pageRows[index - 1]!.group !== group ? (
                      <div className={mk.ghead} role="row">
                        <b role="cell">{group.accountName}</b>
                        <span role="cell">ID {group.accountId} · {group.campaigns.length} {group.campaigns.length === 1 ? "campanha" : "campanhas"} · {count.format(group.leads)} {group.leads === 1 ? "lead" : "leads"} · {count.format(group.sales)} {group.sales === 1 ? "venda" : "vendas"}</span>
                      </div>
                    ) : null}
                    <div className={cm.row} role="row" tabIndex={0} style={{ gridTemplateColumns: COLUMNS }}
                      onClick={() => openCampaign(campaign)} onKeyDown={(event) => { if (event.key === "Enter") openCampaign(campaign); }}>
                      <span role="cell"><span className={cm.t1}>{campaign.name}</span><span className={cm.sub}>Destino: {distributionDestination(campaign)}</span></span>
                      <span role="cell"><CaptureBadge campaign={campaign} /></span>
                      <span role="cell"><DeliveryState status={campaign.status} /></span>
                      <span role="cell" className={cn(cm.right, cm.num)}>{count.format(campaign.leadsCount || 0)}</span>
                      <span role="cell" className={cn(cm.right, cm.num)}>{count.format(campaign.conversationsCount || 0)}</span>
                      <span role="cell" className={cn(cm.right, cm.num)}>{count.format(campaign.salesCount || 0)}</span>
                      <span role="cell" className={cn(cm.right, cm.num)}>{money(campaign.revenueTotal || 0)}</span>
                      <span role="cell" className={cn(cm.right, cm.num)}>{String(campaign.conversionRate || 0).replace(".", ",")}%</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className={cm.mobileOnly}>
              {pageRows.map(({ group, campaign }, index) => (
                <div key={campaign.id}>
                  {index === 0 || pageRows[index - 1]!.group !== group ? (
                    <div className={mk.ghead}><b>{group.accountName}</b><span>{group.campaigns.length} {group.campaigns.length === 1 ? "campanha" : "campanhas"} · {count.format(group.leads)} {group.leads === 1 ? "lead" : "leads"}</span></div>
                  ) : null}
                  <div className={cm.mRow} role="button" tabIndex={0} onClick={() => openCampaign(campaign)} onKeyDown={(event) => { if (event.key === "Enter") openCampaign(campaign); }}>
                    <span className={cm.mBody}><span className={cm.t1}>{campaign.name}</span><span className={cm.sub}>{distributionDestination(campaign)}</span></span>
                    <span className={cn(cm.mEnd, cm.num)}><span>{count.format(campaign.leadsCount || 0)} {(campaign.leadsCount || 0) === 1 ? "lead" : "leads"}</span><CaptureBadge campaign={campaign} /></span>
                  </div>
                </div>
              ))}
            </div>

            <ListFoot page={current} totalPages={totalPages} total={flat.length} pageSize={PAGE_SIZE} noun="campanhas" onPage={setPageNumber} label="Páginas de campanhas" />
          </>
        )}
      </section>

      <QuietLinks label="Atalhos de marketing" links={[
        { label: "Materiais de divulgação", href: "/materiais-divulgacao" },
        { label: "Webhooks e formulários", href: "/settings?tab=integracoes" },
        { label: "Como a IA atende os leads", href: "/qualificacao" },
      ]} />

      <PlSheet
        open={Boolean(open)}
        onOpenChange={(next) => { if (!next) setOpen(null); }}
        title={open?.name ?? "Campanha"}
        description={open ? `${open.adAccountName || `Conta ${open.adAccountId || "padrão"}`} · ID da campanha ${open.campaignId}` : undefined}
        badges={open ? <><CaptureBadge campaign={open} /><span className={cm.badge}><DeliveryState status={open.status} /></span></> : null}
        footer={open ? <Link href={campaignDetailHref(open)} className={cn(cm.pill, cm.primary)} style={{ flex: 1 }} onClick={() => router.prefetch(campaignDetailHref(open))}>Abrir a campanha</Link> : null}
      >
        {open ? <CampaignSheetBody campaign={open} /> : null}
      </PlSheet>

      <PlSheet
        open={captureOpen}
        onOpenChange={setCaptureOpen}
        title="Captura de leads da Meta"
        description="Situação da conexão e a segurança global da captura. A fila de cada campanha fica no detalhe dela."
        footer={<Link href="/integrations/meta" className={cn(cm.pill, cm.quiet)} style={{ flex: 1 }}>{connected ? "Conexão e sincronização" : "Conectar Marketing"}</Link>}
      >
        <CaptureSheetBody connected={connected} sync={sync} captureModeLabel={captureModeLabel} globalMode={globalMode} canConfigure={canConfigure} />
      </PlSheet>
    </ComercialPage>
  );
}

function CampaignSheetBody({ campaign }: { campaign: MetaCampaignItem }) {
  const ads = campaign.ads ?? [];
  return (
    <>
      <div className={mk.mini}>
        <div><span className={mk.ml}>Leads</span><span className={mk.mv}>{count.format(campaign.leadsCount || 0)}</span><span className={mk.md}>{count.format(campaign.conversationsCount || 0)} em atendimento</span></div>
        <div><span className={mk.ml}>Vendas</span><span className={mk.mv}>{count.format(campaign.salesCount || 0)}</span><span className={mk.md}>{money(campaign.revenueTotal || 0)}</span></div>
        <div><span className={mk.ml}>Conversão</span><span className={mk.mv}>{String(campaign.conversionRate || 0).replace(".", ",")}%</span><span className={mk.md}>lead para venda</span></div>
      </div>
      <dl className={cm.dl}>
        <dt>Destino</dt><dd>{distributionDestination(campaign)}</dd>
        <dt>Captura</dt><dd>{campaign.isEligibleForCapture ? "Leads entram no CRM" : "Leads ignorados pelo CRM"}</dd>
        <dt>Veiculação</dt><dd>{campaignDelivery(campaign.status).label}</dd>
        <dt>Conta</dt><dd>{campaign.adAccountName || "Conta de anúncios"} ({campaign.adAccountId || "padrão"})</dd>
      </dl>
      <section aria-label="Anúncios">
        <p className={mk.bt}>Anúncios</p>
        {ads.length ? ads.map((ad) => {
          const active = ad.status.trim().toUpperCase() === "ACTIVE";
          return (
            <div key={ad.id} className={mk.li}>
              <span className={mk.lt}><span className={cm.t1} title={ad.name}>{ad.name}</span><span className={cm.sub}>ID {ad.adId}</span></span>
              <span className={cn(cm.badge, active && cm.bGood)}>{active ? "Ativo" : "Pausado"}</span>
              <span className={mk.n}>{count.format(ad.leadsCount || 0)} {(ad.leadsCount || 0) === 1 ? "lead" : "leads"}</span>
            </div>
          );
        }) : <p className={mk.note}>A Meta ainda não mandou anúncios desta campanha.</p>}
      </section>
    </>
  );
}

function CaptureSheetBody({ connected, sync, captureModeLabel, globalMode, canConfigure }: {
  connected: boolean;
  sync: MetaSyncInfo | null;
  captureModeLabel: string | null;
  globalMode: CaptureMode;
  canConfigure: boolean;
}) {
  const router = useRouter();
  const [saved, setSaved] = useState<CaptureMode>(globalMode);
  const [mode, setMode] = useState<CaptureMode>(globalMode);

  async function apply(next: CaptureMode) {
    const result = await setMetaGlobalCaptureModeAction({ mode: next });
    if (!result.success) return { ok: false as const, message: result.error || "Não deu para mudar a captura." };
    setSaved(next);
    setMode(next);
    router.refresh();
    return { ok: true as const };
  }

  if (!connected) {
    return (
      <section aria-label="Situação">
        <p className={mk.note}>A Meta ainda não está conectada. Conecte o Marketing para ver campanhas e controlar a captura de leads.</p>
      </section>
    );
  }

  const paused = saved === "disabled";
  return (
    <>
      <dl className={cm.dl}>
        <dt>Sincronização</dt>
        <dd><span className={mk.state}><span className={cn(mk.dot, dotClass(sync?.tone))} aria-hidden="true" />{sync?.label ?? "Sem registro"}</span>{sync?.detail ? <span className={cm.sub}>{sync.detail}</span> : null}</dd>
        <dt>Modo</dt><dd>{captureModeLabel ?? MODE_OPTIONS.find((option) => option.value === saved)?.label}</dd>
        <dt>Captura</dt><dd><span className={cn(cm.badge, paused ? mk.bBad : cm.bGood)}>{paused ? "Captura pausada" : "Controle liberado"}</span></dd>
      </dl>
      {sync?.errorDetails ? (
        <section aria-label="Motivo da falha">
          <p className={mk.bt}>Motivo da última falha</p>
          <p className={mk.note}>{sync.errorDetails}</p>
        </section>
      ) : null}
      <section aria-label="Segurança global da captura">
        <p className={mk.bt}>Segurança global da captura</p>
        {canConfigure ? (
          <div className={mk.form}>
            <label className={mk.field}>
              <span className={mk.label}>Modo da empresa</span>
              <PlSelect value={mode} onChange={(value) => setMode(value as CaptureMode)} options={MODE_OPTIONS} aria-label="Modo da captura" />
            </label>
            <p className={mk.note}>{mode === "disabled" ? "Nenhuma campanha manda leads ao CRM até liberar de novo." : "Cada campanha ativa precisa ter uma fila no detalhe dela; anúncios e formulários seguem essa regra."}</p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <LiteActionButton busyLabel="Salvando…" doneLabel="Salvo" disabled={mode === saved} keeps="A captura continua como estava." errorFallback="Não deu para mudar a captura." onAction={() => apply(mode)}>
                Salvar modo
              </LiteActionButton>
              {paused ? (
                <LiteActionButton tone="secondary" busyLabel="Liberando…" doneLabel="Liberada" keeps="A captura continua pausada." errorFallback="Não deu para liberar a captura." onAction={() => apply("selective")}>
                  Liberar campanhas
                </LiteActionButton>
              ) : (
                <LiteActionButton tone="secondary" busyLabel="Pausando…" doneLabel="Pausada" keeps="A captura continua liberada." errorFallback="Não deu para pausar a captura." onAction={() => apply("disabled")}>
                  Pausar toda a captura
                </LiteActionButton>
              )}
            </div>
          </div>
        ) : (
          <p className={mk.note}>Modo atual: {MODE_OPTIONS.find((option) => option.value === saved)?.label}. Só quem configura o marketing altera este controle.</p>
        )}
      </section>
    </>
  );
}
