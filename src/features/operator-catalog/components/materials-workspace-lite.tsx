"use client";

/**
 * Materiais das operadoras no visual Lite: moldura 1:1 com o artifact "Crescimento: ensinar a IA" (29/11/2026,
 * https://claude.ai/artifact/9pw91oyCcjn9V48jtktM8f). Faixa de números, um cartão com o segmentado Materiais, Revisão e
 * Catálogo, o menu ⋯ (áreas do catálogo, cotações enviadas aos leads, atualizar status) e o único CTA "Importar
 * materiais". As listas de cada visão são as mesmas de hoje (MaterialsPanel, ReviewPanel, CatalogPanel), dentro do
 * cartão; as gavetas ficam iguais à gaveta do lead.
 */
import { useRouter } from "next/navigation";
import { useState } from "react";

import { LiteMenu } from "@/components/lite/controls";
import { EnsinarPlus, EnsinarSeg, EnsinarStrip, ensinar as e, ensinarGaveta, ensinarGavetaWide } from "@/components/lite/ensinar/ensinar-1a1";
import compat from "@/components/lite/page/lite-compat.module.css";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";

import type { CarrierOverview, MaterialRow, ReviewQueue } from "../queries";
import { BrokerQuotesSheet } from "./broker-quotes-sheet";
import { AreasList, CatalogPanel } from "./catalog-panel";
import type { AreaInfo } from "./labels";
import { MaterialsPanel } from "./materials-panel";
import { UploadSheet } from "./materials-workspace";
import { ReviewPanel } from "./review-panel";

type Tab = "materials" | "review" | "catalog";

export function MaterialsWorkspaceLite({ materials, queue, carriers, areas, carrierOptions, semanticSearch, openImport = false }: {
  materials: MaterialRow[];
  queue: ReviewQueue;
  carriers: CarrierOverview[];
  areas: AreaInfo[];
  carrierOptions: Array<{ id: string; name: string }>;
  semanticSearch: boolean;
  /** `?importar=1` (link das Regras de adiantamento e de outros avisos): abre direto o Importar materiais. */
  openImport?: boolean;
}) {
  const router = useRouter();
  const reviewCount = queue.pendingFacts.length + queue.draftPlans.length + queue.missingFacts.length + queue.suggestions.length;
  const [tab, setTab] = useState<Tab>(reviewCount ? "review" : "materials");
  const [uploadOpen, setUploadOpen] = useState(openImport);
  const [areasOpen, setAreasOpen] = useState(false);
  const [quotesOpen, setQuotesOpen] = useState(false);
  const waiting = materials.filter((material) => material.status === "pending" || material.status === "processing").length;

  return (
    <div className={e.page}>
      <EnsinarStrip
        cells={[
          { label: "Materiais", value: materials.length.toLocaleString("pt-BR"), hint: "importados ou dos grupos" },
          { label: "Operadoras", value: carriers.length.toLocaleString("pt-BR"), hint: "no catálogo" },
          { label: "Para revisar", value: reviewCount.toLocaleString("pt-BR"), hint: reviewCount ? "informações e sugestões" : "nada pendente" },
          { label: "Na fila", value: waiting.toLocaleString("pt-BR"), hint: waiting ? "sendo lidos agora" : "nada na fila" },
        ]}
      />
      <section className={e.card} aria-labelledby="materials-title">
        <div className={e.head}>
          <div className={e.headText}>
            <h2 id="materials-title" className={e.title}>Materiais das operadoras</h2>
            <p className={e.desc}>
              Tudo o que chega vira catálogo: operadora, plano, área e cada informação com fonte e vigência. A Cotação Express responde daqui.
              {semanticSearch ? "" : " Busca por significado desligada: falta a chave da OpenAI."}
            </p>
          </div>
          <div className={e.end}>
            <LiteMenu triggerClassName={e.menuIcon}
              label="Configurações do catálogo"
              items={[
                { id: "areas", label: "Áreas e campos do catálogo", onSelect: () => setAreasOpen(true) },
                { id: "quotes", label: "Importar cotações enviadas aos leads", onSelect: () => setQuotesOpen(true) },
                { id: "refresh", label: "Atualizar status", onSelect: () => router.refresh() },
              ]}
            />
            <button type="button" className={`${e.btn} ${e.primary}`} aria-label="Importar materiais" onClick={() => setUploadOpen(true)}>
              <EnsinarPlus />
              <span className={e.btnLong}>Importar materiais</span>
              <span className={e.btnShort}>Importar</span>
            </button>
          </div>
        </div>
        <div className={e.tools}>
          <EnsinarSeg<Tab>
            label="Visão"
            value={tab}
            onChange={setTab}
            options={[
              { id: "materials", label: "Materiais", count: materials.length },
              { id: "review", label: "Revisão", count: reviewCount },
              { id: "catalog", label: "Catálogo", count: carriers.length },
            ]}
          />
        </div>
        <div className={compat.compat} style={{ padding: "0 20px 20px" }}>
          {tab === "materials" ? <MaterialsPanel materials={materials} areas={areas} carriers={carrierOptions} /> : null}
          {tab === "review" ? <ReviewPanel queue={queue} areas={areas} /> : null}
          {tab === "catalog" ? <CatalogPanel carriers={carriers} areas={areas} /> : null}
        </div>
      </section>

      <BrokerQuotesSheet className={ensinarGaveta} open={quotesOpen} onOpenChange={setQuotesOpen} />
      <UploadSheet className={ensinarGaveta} open={uploadOpen} onOpenChange={setUploadOpen} onFinished={() => router.refresh()} />
      <Sheet open={areasOpen} onOpenChange={setAreasOpen}>
        <SheetContent className={ensinarGavetaWide}>
          <SheetHeader>
            <SheetTitle>Áreas e campos do catálogo</SheetTitle>
            <SheetDescription>A mesma estrutura para todas as operadoras. Áreas e campos novos chegam como sugestão na Revisão.</SheetDescription>
          </SheetHeader>
          <SheetBody>
            <AreasList areas={areas} />
          </SheetBody>
        </SheetContent>
      </Sheet>
    </div>
  );
}
