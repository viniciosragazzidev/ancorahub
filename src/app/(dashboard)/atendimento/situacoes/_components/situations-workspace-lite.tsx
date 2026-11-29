"use client";

/**
 * Atendimento, Situações, no visual Lite: 1:1 com o artifact "Crescimento: ensinar a IA" (29/11/2026,
 * https://claude.ai/artifact/9pw91oyCcjn9V48jtktM8f). Faixa de números, teste de frase, e a tabela das situações e das
 * sugestões da IA no padrão de /equipe. A linha abre as mesmas gavetas de hoje (SituationDrawer e SuggestionDrawer),
 * agora iguais à gaveta do lead. "Ativar sugestões automaticamente" foi para o menu ⋯ da tabela (só o Diretor altera).
 * "Reconhece por" saiu da tabela e continua na gaveta de cada situação.
 */
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { Switch } from "@/components/arc/switch/switch";
import { LiteMenu } from "@/components/lite/controls";
import { LiteSidePanel } from "@/components/lite/data/side-panel";
import { formatLiteDate } from "@/components/lite/format/date";
import {
  EnsinarBadge, EnsinarPager, EnsinarPlus, EnsinarSearch, EnsinarSeg, EnsinarStrip, EnsinarTable, ensinar as e, ensinarGaveta, useEnsinarPages,
  type EnsinarColumn,
} from "@/components/lite/ensinar/ensinar-1a1";
import { toast } from "@/components/ui/sonner";
import { testPhraseAction } from "@/features/attendance-situations/actions";
import { SITUATION_ACTION_LABEL, type SituationAction } from "@/features/attendance-situations/catalog";
import type { PhraseExplanation } from "@/features/attendance-situations/explain";
import type { SituationRow } from "@/features/attendance-situations/service";
import { setAutoActivateAction } from "@/features/situation-learning/actions";
import { AUTO_ACTIVATE_MIN_OCCURRENCES } from "@/features/situation-learning/learning";
import type { SuggestionRow } from "@/features/situation-learning/service";

import { SituationDrawer, type SituationTarget } from "./situation-drawer";
import { SuggestionDrawer } from "./suggestion-drawer";
import type { LearningOverview } from "./situations-workspace";

type KindFilter = "all" | SituationRow["kind"] | "suggestions";
type Row = SituationRow & { aiActivated?: boolean };

const KIND_LABEL: Record<SituationRow["kind"], string> = { builtin: "Do sistema", custom: "Da empresa", guided: "Orientação para a IA" };
const RESULT_TITLE: Record<PhraseExplanation["kind"], string> = { builtin: "Situação do sistema", custom: "Situação da empresa", ai: "Gerada pela IA", none: "Sem situação" };

function actionLabel(row: SituationRow) {
  return row.action === "guide" ? "IA responde com base no roteiro" : SITUATION_ACTION_LABEL[row.action as SituationAction];
}

function statusOf(row: SituationRow) {
  return row.critical ? "Sempre ligada" : row.enabled ? "Ligada" : "Desligada";
}

function normalize(text: string) {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

function PhraseTester() {
  const [text, setText] = useState("");
  const [result, setResult] = useState<PhraseExplanation | null>(null);
  const [pending, startTransition] = useTransition();
  const run = () => startTransition(async () => {
    const response = await testPhraseAction(text);
    if (!response.success) { toast.error(response.error); return; }
    setResult(response.result);
  });
  return (
    <section className={e.card} aria-labelledby="phrase-tester-title">
      <div className={e.head}>
        <div className={e.headText}>
          <h2 id="phrase-tester-title" className={e.title}>Teste uma frase</h2>
          <p className={e.desc}>Escreva o que um cliente diria e veja qual situação dispara. Nada é enviado.</p>
        </div>
      </div>
      <div className={e.tester}>
        <input className={e.field} aria-label="Frase do cliente" value={text} onChange={(event) => setText(event.target.value)} placeholder="Ex.: vocês atendem em Niterói?" onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); if (text.trim()) run(); } }} />
        <button type="button" className={`${e.btn} ${e.testerButton}`} disabled={pending || !text.trim()} onClick={run}>{pending ? "Testando…" : "Testar frase"}</button>
      </div>
      {result ? (
        <div className={e.result} aria-live="polite">
          <div className={e.badges}>
            <EnsinarBadge tone={result.kind === "none" ? undefined : "info"}>{RESULT_TITLE[result.kind]}</EnsinarBadge>
            <span className={e.t}>{result.label}</span>
          </div>
          {result.response ? <p className={e.resultText}>{result.response}</p> : null}
          <p className={e.note}>{result.action}</p>
        </div>
      ) : null}
    </section>
  );
}

export function SituationsWorkspaceLite({ situations, learning, autoActivatedKeys, initialView, canConfigure }: { situations: SituationRow[]; learning: LearningOverview; autoActivatedKeys: string[]; initialView?: string; canConfigure: boolean }) {
  const router = useRouter();
  const [filter, setFilter] = useState<KindFilter>(initialView === "sugestoes" ? "suggestions" : "all");
  const [query, setQuery] = useState("");
  const [target, setTarget] = useState<SituationTarget>(null);
  const [suggestionId, setSuggestionId] = useState<string | null>(null);
  const [autoOpen, setAutoOpen] = useState(false);
  const [savingAuto, startAuto] = useTransition();
  const rowsAll = useMemo<Row[]>(() => situations.map((row) => ({ ...row, aiActivated: autoActivatedKeys.includes(row.key) })), [situations, autoActivatedKeys]);
  const counts = useMemo(() => ({
    all: rowsAll.length,
    builtin: rowsAll.filter((row) => row.kind === "builtin").length,
    custom: rowsAll.filter((row) => row.kind === "custom").length,
    guided: rowsAll.filter((row) => row.kind === "guided").length,
    active: rowsAll.filter((row) => row.enabled || row.critical).length,
  }), [rowsAll]);
  const needle = normalize(query.trim());
  const rows = (filter === "all" || filter === "suggestions" ? rowsAll : rowsAll.filter((row) => row.kind === filter)).filter((row) => !needle || normalize(row.title).includes(needle));
  const suggestions = learning.suggestions.filter((row) => !needle || normalize(row.title).includes(needle));
  const situationPages = useEnsinarPages(rows, 15);
  const suggestionPages = useEnsinarPages(suggestions, 15);
  const current = target?.mode === "view" ? rowsAll.find((row) => row.id === target.situation.id) : null;
  const drawerTarget: SituationTarget = target?.mode === "view" ? (current ? { mode: "view", situation: current } : null) : target;
  const suggestion = learning.suggestions.find((item) => item.id === suggestionId) ?? null;
  const toggleAuto = (enabled: boolean) => startAuto(async () => {
    const result = await setAutoActivateAction(enabled);
    if (!result.success) { toast.error(result.error); return; }
    toast.success(enabled ? "Ativação automática ligada." : "Ativação automática desligada: toda sugestão passa pela sua aprovação.");
    router.refresh();
  });
  const coverage = learning.coverage.percent === null ? "-" : `${learning.coverage.percent}%`;
  const showingSuggestions = filter === "suggestions";

  const situationColumns: EnsinarColumn<Row>[] = [
    { id: "title", label: "Situação", render: (row) => <span><span className={e.t}>{row.title}</span><span className={e.s} title={row.response || undefined}>{row.kind === "guided" ? "Quando nenhuma situação cobre a pergunta" : row.response || "Sem resposta"}</span></span> },
    { id: "kind", label: "Tipo", render: (row) => <span className={e.badges}><EnsinarBadge tone={row.kind === "custom" ? "info" : undefined}>{KIND_LABEL[row.kind]}</EnsinarBadge>{row.aiActivated ? <EnsinarBadge>Ativada pela IA</EnsinarBadge> : null}</span> },
    { id: "action", label: "O que acontece", render: (row) => actionLabel(row) },
    { id: "status", label: "Status", nowrap: true, render: (row) => <EnsinarBadge tone={row.critical || row.enabled ? "ok" : undefined}>{statusOf(row)}</EnsinarBadge> },
  ];
  const suggestionColumns: EnsinarColumn<SuggestionRow>[] = [
    { id: "title", label: "Dúvida dos clientes", render: (row) => <span><span className={e.t}>{row.kind === "merge" ? `Parece "${row.targetTitle ?? row.title}"` : row.title}</span><span className={e.s}>{row.examples.slice(0, 2).join(" · ")}</span></span> },
    { id: "kind", label: "Sugestão", render: (row) => <EnsinarBadge tone={row.kind === "merge" ? undefined : "info"}>{row.kind === "merge" ? "Ensinar frases" : "Situação nova"}</EnsinarBadge> },
    { id: "occurrences", label: "Vezes", numeric: true, render: (row) => row.occurrences.toLocaleString("pt-BR") },
    { id: "last", label: "Última vez", nowrap: true, render: (row) => formatLiteDate(row.lastAskedAt, { dateStyle: "short", timeStyle: "short" }, "Sem registro") },
    { id: "source", label: "Resposta", render: (row) => (row.kind === "merge" ? "A da situação" : row.fromBroker ? "Do corretor + IA" : "Sugerida pela IA") },
  ];

  return (
    <div className={e.page}>
      <EnsinarStrip
        cells={[
          { label: "Situações", value: counts.all.toLocaleString("pt-BR"), hint: `${counts.builtin} do sistema, ${counts.custom} da empresa, ${counts.guided} ${counts.guided === 1 ? "roteiro" : "roteiros"}` },
          { label: "Ativas", value: counts.active.toLocaleString("pt-BR"), hint: counts.all - counts.active > 0 ? `${counts.all - counts.active} ${counts.all - counts.active === 1 ? "desligada" : "desligadas"}` : "todas ligadas" },
          { label: "Cobertura", value: coverage, hint: learning.coverage.percent === null ? "sem perguntas em 30 dias" : "das perguntas, 30 dias" },
          { label: "Sugestões da IA", value: learning.suggestions.length.toLocaleString("pt-BR"), hint: learning.suggestions.length ? "esperando você" : "nenhuma agora" },
        ]}
      />

      <PhraseTester />

      <section className={e.card} aria-labelledby="situations-title">
        <div className={e.head}>
          <div className={e.headText}>
            <h2 id="situations-title" className={e.title}>Situações</h2>
            <p className={e.desc}>{showingSuggestions ? "Perguntas que nenhuma situação cobriu, agrupadas pela IA a cada 30 minutos." : "O que acontece quando o cliente diz algo fora da pergunta."}</p>
          </div>
          <div className={e.end}>
            <LiteMenu triggerClassName={e.menuIcon} label="Ajustes das situações" items={[{ id: "auto", label: `Ativação automática: ${learning.autoActivate ? "ligada" : "desligada"}`, onSelect: () => setAutoOpen(true) }]} />
            <button type="button" className={`${e.btn} ${e.primary}`} aria-label="Nova situação" onClick={() => setTarget({ mode: "new" })}>
              <EnsinarPlus />
              <span className={e.btnLong}>Nova situação</span>
              <span className={e.btnShort}>Nova</span>
            </button>
          </div>
        </div>
        <div className={e.tools}>
          <EnsinarSearch label={showingSuggestions ? "Buscar sugestão" : "Buscar situação"} value={query} onChange={(value) => { setQuery(value); situationPages.reset(); suggestionPages.reset(); }} />
          <EnsinarSeg<KindFilter>
            label="Filtrar por tipo"
            value={filter}
            onChange={(id) => { setFilter(id); situationPages.reset(); }}
            options={[
              { id: "all", label: "Todas", count: counts.all },
              { id: "builtin", label: "Do sistema", count: counts.builtin },
              { id: "custom", label: "Da empresa", count: counts.custom },
              { id: "guided", label: "Roteiros da IA", short: "Roteiros", count: counts.guided },
              { id: "suggestions", label: "Sugestões da IA", short: "Sugestões", count: learning.suggestions.length },
            ]}
          />
        </div>
        {showingSuggestions ? (
          <>
            <EnsinarTable
              caption="Sugestões da IA"
              columns={suggestionColumns}
              rows={suggestionPages.pageRows}
              rowKey={(row) => row.id}
              onOpen={(row) => setSuggestionId(row.id)}
              openLabel={(row) => `Abrir sugestão ${row.title}`}
              mobile={(row) => ({ title: row.kind === "merge" ? `Parece "${row.targetTitle ?? row.title}"` : row.title, sub: `${row.occurrences} ${row.occurrences === 1 ? "vez" : "vezes"} · ${row.kind === "merge" ? "Ensinar frases" : "Situação nova"}`, end: <EnsinarBadge tone={row.kind === "merge" ? undefined : "info"}>{row.kind === "merge" ? "Frases" : "Nova"}</EnsinarBadge> })}
              empty={{ title: "Nenhuma sugestão agora", text: `Nada entra em uso sem a sua aprovação${learning.autoActivate ? ", exceto o que a ativação automática permitir" : ""}.` }}
            />
            <EnsinarPager {...suggestionPages.pager} label="Páginas das sugestões" />
          </>
        ) : (
          <>
            <EnsinarTable
              caption="Situações do atendimento"
              columns={situationColumns}
              rows={situationPages.pageRows}
              rowKey={(row) => row.id}
              onOpen={(row) => setTarget({ mode: "view", situation: row })}
              openLabel={(row) => `Abrir situação ${row.title}`}
              mobile={(row) => ({ title: row.title, sub: row.kind === "custom" && row.aiActivated ? "Da empresa · Ativada pela IA" : row.kind === "guided" ? "Orientação para a IA" : actionLabel(row), end: <EnsinarBadge tone={row.critical || row.enabled ? "ok" : undefined}>{statusOf(row)}</EnsinarBadge> })}
              empty={{ title: needle ? "Nenhuma situação encontrada" : "Nenhuma situação ainda", text: needle ? "Tente outra busca." : "Crie a primeira em Nova situação." }}
            />
            <EnsinarPager {...situationPages.pager} label="Páginas das situações" />
          </>
        )}
      </section>

      <SituationDrawer className={ensinarGaveta} target={drawerTarget} onClose={() => setTarget(null)} onDone={() => router.refresh()} />
      <SuggestionDrawer className={ensinarGaveta} suggestion={suggestion} situations={situations} onClose={() => setSuggestionId(null)} onDone={() => router.refresh()} />
      <LiteSidePanel open={autoOpen} onOpenChange={setAutoOpen} title="Ativação automática" description="Sugestões da IA que entram em uso sem passar pela sua aprovação.">
        <section className={e.block}>
          <div className={e.settingRow}>
            <span className={e.grow}>
              <span className={e.t}>Ativar sugestões automaticamente</span>
              <span className={e.s} style={{ whiteSpace: "normal", maxWidth: "none" }}>Só situações que respondem e seguem, perguntadas {AUTO_ACTIVATE_MIN_OCCURRENCES}+ vezes e com resposta segura.{canConfigure ? "" : " Só o Diretor altera."}</span>
            </span>
            <Switch aria-label="Ativar sugestões automaticamente" checked={learning.autoActivate} disabled={!canConfigure || savingAuto} onCheckedChange={(checked) => toggleAuto(Boolean(checked))} />
          </div>
        </section>
      </LiteSidePanel>
    </div>
  );
}
