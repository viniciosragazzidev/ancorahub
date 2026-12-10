/**
 * Corpo do hub Atendimento IA (/ia), 1:1 com o artifact "Crescimento: IA acompanhar" (29/11/2026): a faixa com os
 * quatro números (cada um abre a tela dele) e as três seções em cartões de linhas. Acompanhar fica à esquerda, maior,
 * porque é o que o dia a dia abre; Configurar e Ensinar empilhados à direita. Cada linha abre a tela que já existe.
 */
import Link from "next/link";
import type { ReactNode } from "react";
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
  Sparkles,
  Users,
  Wifi,
  Workflow,
  Zap,
  type LucideIcon,
  GraduationCap,
} from "@/components/icons";

import { IconTile, LivePill, ProgressRing, type VivoTone } from "@/components/lite/vivo";
import { LiteHint } from "@/components/lite/page/lite-hint";
import cm from "@/features/comercial-lite/comercial-1a1.module.css";
import type { AiHubSection, AiHubSummaryItem } from "@/features/ai-qualification/ai-area-hub";
import { cn } from "@/lib/utils";

import ia from "./ia-1a1.module.css";
import vivo from "./ia-vivo.module.css";
import { IaChevron, IaStrip } from "./ia-kit";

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
  "treinar-ia": GraduationCap,
  recuperacao: RotateCcw,
  turbo: Zap,
  alertas: BellRing,
  execucoes: Activity,
  simulador: FlaskConical,
  conectividade: Wifi,
};

const SECTION_TONE: Record<string, VivoTone> = { acompanhar: "blue", configurar: "violet", ensinar: "teal" };
const ROW_TONE: Record<string, VivoTone> = { alertas: "amber", execucoes: "orange", "perguntas-direcao": "pink" };

export type AiPulse = {
  enabled: boolean | null;
  runs24h: number | null;
  failures24h: number | null;
  activeQualifications: number | null;
  activeAlerts: number | null;
  openQuestions: number | null;
};

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("pt-BR")} ${n === 1 ? one : many}`;

/** O que a IA fez nas últimas 24 h, em frase e em anel, só com o que o sistema mede; nenhum número é inventado. */
function PulseCard({ pulse }: { pulse: AiPulse }) {
  const { enabled, runs24h, failures24h, activeQualifications, activeAlerts, openQuestions } = pulse;
  const known = runs24h !== null && failures24h !== null;
  const ok = known ? Math.max(0, runs24h - failures24h) : 0;
  const sentences: ReactNode[] = [];
  if (known) {
    sentences.push(runs24h === 0
      ? "A IA ainda não foi chamada nas últimas 24 h."
      : <>A IA fez <strong>{plural(runs24h, "chamada", "chamadas")}</strong> nas últimas 24 h{failures24h ? <> e <strong>{plural(failures24h, "falhou", "falharam")}</strong></> : <>, todas sem falha</>}.</>);
  }
  if (activeQualifications !== null) sentences.push(<>{plural(activeQualifications, "lead está", "leads estão")} em qualificação agora.</>);
  if (activeAlerts) sentences.push(<>{plural(activeAlerts, "alerta pede", "alertas pedem")} você.</>);
  if (openQuestions) sentences.push(<>{plural(openQuestions, "pergunta espera", "perguntas esperam")} a sua resposta.</>);
  return (
    <section className={vivo.pulse} aria-labelledby="ia-pulse">
      <div className={vivo.pulseHead}>
        <IconTile tone="violet"><Sparkles aria-hidden="true" /></IconTile>
        <h2 id="ia-pulse" className={vivo.pulseTitle}>A IA nas últimas 24 h</h2>
        {enabled ? <LivePill /> : null}
      </div>
      <div className={vivo.pulseBody}>
        {known && runs24h > 0 ? (
          <ProgressRing done={ok} total={runs24h} danger={failures24h > 0 && failures24h / runs24h >= 0.1} size="lg" label={`${ok} de ${runs24h} chamadas sem falha`} />
        ) : null}
        <p className={vivo.pulseText}>{sentences.length ? sentences.map((sentence, index) => <span key={index}>{index ? " " : ""}{sentence}</span>) : "Os números da IA estão indisponíveis agora."}</p>
      </div>
      <div className={vivo.chips}>
        <Link href="/qualificacao?tab=simulator" className={vivo.chip}><IconTile tone="violet"><FlaskConical aria-hidden="true" /></IconTile>Testar no simulador</Link>
        {activeAlerts ? <Link href="/ia/alertas" className={vivo.chip}><IconTile tone="amber"><BellRing aria-hidden="true" /></IconTile>Ver alertas</Link> : null}
        {openQuestions ? <Link href="/ia/perguntas" className={vivo.chip}><IconTile tone="pink"><MessageCircleQuestion aria-hidden="true" /></IconTile>Responder perguntas</Link> : null}
        <Link href={failures24h ? "/ia/execucoes?falhas=1" : "/ia/execucoes"} className={vivo.chip}><IconTile tone="orange"><Activity aria-hidden="true" /></IconTile>{failures24h ? "Ver as falhas" : "Ver execuções"}</Link>
      </div>
    </section>
  );
}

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
            <IconTile tone={ROW_TONE[row.id] ?? SECTION_TONE[section.id] ?? "blue"}><Icon aria-hidden="true" /></IconTile>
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

export function AiHubView({ summary, sections: list, pulse }: { summary: AiHubSummaryItem[]; sections: AiHubSection[]; pulse?: AiPulse }) {
  const follow = list.find((section) => section.id === "acompanhar") ?? null;
  const others = list.filter((section) => section.id !== "acompanhar");
  return (
    <>
      <IaStrip
        label="Resumo agora"
        items={summary.map((item) => ({
          label: item.label,
          href: item.href,
          value: item.value,
          valueTone: item.tone,
          text: item.id === "status" || item.value === "Indisponível",
          detail: item.detail ?? undefined,
        }))}
      />
      {pulse ? <PulseCard pulse={pulse} /> : null}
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
