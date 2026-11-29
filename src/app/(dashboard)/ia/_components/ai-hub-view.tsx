/**
 * Corpo do hub Atendimento IA (/ia), 1:1 com o artifact "Crescimento: IA acompanhar" (29/11/2026): a faixa com os
 * quatro números (cada um abre a tela dele) e as três seções em cartões de linhas. Acompanhar fica à esquerda, maior,
 * porque é o que o dia a dia abre; Configurar e Ensinar empilhados à direita. Cada linha abre a tela que já existe.
 */
import Link from "next/link";
import {
  Activity,
  BellRing,
  BookOpen,
  FlaskConical,
  Lightbulb,
  ListChecks,
  MessageCircleQuestion,
  MessageSquareText,
  MessagesSquare,
  Repeat,
  RotateCcw,
  ShieldCheck,
  Users,
  Wifi,
  Workflow,
  Zap,
  type LucideIcon,
} from "lucide-react";

import { LiteHint } from "@/components/lite/page/lite-hint";
import cm from "@/features/comercial-lite/comercial-1a1.module.css";
import type { AiHubSection, AiHubSummaryItem } from "@/features/ai-qualification/ai-area-hub";
import { cn } from "@/lib/utils";

import ia from "./ia-1a1.module.css";
import { IaBadge, IaChevron, IaStrip } from "./ia-kit";

const ICONS: Record<string, LucideIcon> = {
  comportamento: MessageSquareText,
  permissoes: ShieldCheck,
  "follow-up": Repeat,
  perguntas: ListChecks,
  fluxos: Workflow,
  situacoes: Lightbulb,
  mensagens: MessagesSquare,
  base: BookOpen,
  "leads-qualificacao": Users,
  "perguntas-direcao": MessageCircleQuestion,
  recuperacao: RotateCcw,
  turbo: Zap,
  alertas: BellRing,
  execucoes: Activity,
  simulador: FlaskConical,
  conectividade: Wifi,
};

/** Rótulos mais curtos dos números no celular (meia largura). */
const SHORT_LABEL: Partial<Record<AiHubSummaryItem["id"], string>> = { qualifying: "Em qualificação" };

function HubSection({ section }: { section: AiHubSection }) {
  return (
    <section className={cm.card} aria-labelledby={`ia-${section.id}`}>
      <div className={ia.ch}>
        <h2 id={`ia-${section.id}`} className={ia.ct}>{section.title}</h2>
        <LiteHint text={section.description} />
      </div>
      {section.rows.map((row) => {
        const Icon = ICONS[row.id] ?? MessageSquareText;
        return (
          <Link key={row.id} href={row.href} className={ia.tool}>
            <span className={ia.ti}><Icon aria-hidden="true" /></span>
            <span style={{ minWidth: 0 }}>
              <span className={ia.tn}>{row.label}</span>
              <span className={ia.td}>{row.description}</span>
            </span>
            <span className={ia.te}>
              {row.count ? <span className={ia.hot}>{row.count}</span> : null}
              <IaChevron />
            </span>
          </Link>
        );
      })}
    </section>
  );
}

export function AiHubView({ summary, sections: list }: { summary: AiHubSummaryItem[]; sections: AiHubSection[] }) {
  const follow = list.find((section) => section.id === "acompanhar") ?? null;
  const others = list.filter((section) => section.id !== "acompanhar");
  return (
    <>
      <IaStrip
        label="Resumo agora"
        items={summary.map((item) => ({
          label: item.label,
          shortLabel: SHORT_LABEL[item.id],
          href: item.href,
          value: item.id === "status" ? <IaBadge tone={item.tone === "danger" ? "danger" : item.tone} big>{item.value}</IaBadge> : item.value,
          detail: item.detail ?? undefined,
        }))}
      />
      <div className={cn(follow && others.length ? ia.cols : ia.stack)}>
        {follow ? <HubSection section={follow} /> : null}
        {others.length ? (
          <div className={ia.stack}>
            {others.map((section) => <HubSection key={section.id} section={section} />)}
          </div>
        ) : null}
      </div>
    </>
  );
}
