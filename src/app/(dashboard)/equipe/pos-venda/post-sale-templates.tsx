"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "@/components/icons";
import { LiteActionButton } from "@/components/lite/controls/action-button";
import { getPostSaleTemplatePackAction, submitPostSaleTemplatePackAction, type PostSaleTemplatePackView } from "@/features/post-sale-audit/actions";
import { POST_SALE_PACK_STATUS_LABELS, POST_SALE_TEMPLATE_PACK, type PostSalePackStatus } from "@/features/post-sale-audit/template-pack";
import { cn } from "@/lib/utils";

const STATUS_TONE: Record<PostSalePackStatus, string> = {
  approved: "text-[var(--success)]",
  pending: "text-[var(--warning)]",
  rejected: "text-[var(--danger)]",
  different: "text-[var(--danger)]",
  missing: "text-muted-foreground",
};

const LABELS = new Map(POST_SALE_TEMPLATE_PACK.map((template) => [template.name, template]));

function countBy(templates: PostSaleTemplatePackView["numbers"][number]["templates"], status: PostSalePackStatus) {
  return templates.filter((template) => template.status === status).length;
}

/**
 * Modelos Meta do pós-venda em todos os números oficiais (10/12/2026). Mostra a situação de cada modelo em cada
 * número e envia à Meta o que falta. Recusado ou com texto diferente pede ajuste humano: não reenvia sozinho.
 */
export function PostSaleTemplates() {
  const [view, setView] = useState<PostSaleTemplatePackView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function load() {
    setError(null);
    getPostSaleTemplatePackAction()
      .then((result) => { if (result.ok) setView(result.data); else setError(result.error); })
      .catch(() => setError("Não consegui ler os modelos agora."));
  }

  useEffect(load, []);

  const total = POST_SALE_TEMPLATE_PACK.length;
  const missing = view?.numbers.reduce((sum, number) => sum + countBy(number.templates, "missing"), 0) ?? 0;
  const pendingResult = useRef<PostSaleTemplatePackView | null>(null);

  return (
    <section className="rounded-2xl border border-border" aria-labelledby="modelos-meta-titulo">
      <div className="flex flex-wrap items-start gap-3 px-4 py-3">
        <div className="min-w-0 flex-1">
          <h3 id="modelos-meta-titulo" className="text-sm font-medium">Modelos de mensagem na Meta</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">Os {total} modelos do pós-venda (contato por etapa, fechamento, acompanhamento, venda, perda, 30 dias e lembrete) em cada número oficial. A régua só usa um modelo aprovado no número.</p>
        </div>
        {view?.canSubmit && view.numbers.length > 0 ? (
          <LiteActionButton
            size="sm"
            busyLabel="Enviando…"
            doneLabel="Enviados"
            disabled={missing === 0}
            keeps="Os modelos que já estavam na Meta continuam como estão."
            errorFallback="Não consegui enviar os modelos agora."
            onAction={async () => {
              const result = await submitPostSaleTemplatePackAction();
              if (!result.ok) return { ok: false, message: result.error };
              pendingResult.current = result.data;
              return { ok: true };
            }}
            onDone={() => {
              const next = pendingResult.current;
              if (!next) return;
              setView(next);
              const failures = next.failures ?? [];
              setNotice(failures.length
                ? `${failures.length} ${failures.length === 1 ? "modelo não foi aceito" : "modelos não foram aceitos"} pela Meta. Veja o motivo em cada número.`
                : "A Meta recebeu os modelos. A aprovação leva de alguns minutos a um dia.");
            }}
          >
            {missing === 0 ? "Nada a enviar" : `Enviar ${missing} ${missing === 1 ? "modelo" : "modelos"}`}
          </LiteActionButton>
        ) : null}
      </div>

      {notice ? <p className="border-t border-border px-4 py-2 text-xs text-[var(--text-secondary)]" role="status">{notice}</p> : null}

      {error ? (
        <div className="border-t border-border px-4 py-3 text-xs" role="alert">
          <p className="text-[var(--danger)]">{error}</p>
          <button type="button" className="mt-2 inline-flex min-h-11 items-center rounded-full border border-border px-4 text-sm font-medium hover:bg-[var(--surface-muted)]" onClick={load}>Tentar de novo</button>
        </div>
      ) : view === null ? (
        <p className="border-t border-border px-4 py-3 text-xs text-muted-foreground" aria-busy="true">Lendo os modelos de cada número…</p>
      ) : view.numbers.length === 0 ? (
        <p className="border-t border-border px-4 py-3 text-xs text-muted-foreground">Nenhum número oficial do WhatsApp ativo nesta empresa. Os clientes de números WAHA recebem o mesmo texto como mensagem comum.</p>
      ) : (
        <ul className="border-t border-border">
          {view.numbers.map((number) => {
            const approved = countBy(number.templates, "approved");
            const pending = countBy(number.templates, "pending");
            const problems = countBy(number.templates, "rejected") + countBy(number.templates, "different");
            const failures = (view.failures ?? []).filter((failure) => failure.wabaId === number.wabaId);
            const expanded = open === number.wabaId;
            const title = number.numbers.length ? number.numbers.join(", ") : `Conta ${number.wabaId}`;
            return (
              <li key={number.wabaId} className="border-t border-border first:border-t-0">
                <button
                  type="button"
                  className="flex min-h-11 w-full items-center gap-3 px-4 py-2 text-left hover:bg-[var(--surface-muted)]"
                  aria-expanded={expanded}
                  aria-controls={`modelos-${number.wabaId}`}
                  onClick={() => setOpen(expanded ? null : number.wabaId)}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{title}</span>
                    <span className="block text-xs text-muted-foreground tabular-nums">
                      {approved} de {total} aprovados{pending ? ` · ${pending} em análise` : ""}{problems ? ` · ${problems} com problema` : ""}
                    </span>
                  </span>
                  <ChevronDown aria-hidden="true" size={16} className={cn("shrink-0 text-muted-foreground transition-transform", expanded && "rotate-180")} />
                </button>
                {expanded ? (
                  <ul id={`modelos-${number.wabaId}`} className="grid gap-2 px-4 pb-3">
                    {number.templates.map((template) => {
                      const pack = LABELS.get(template.name)!;
                      const failure = failures.find((item) => item.name === template.name);
                      return (
                        <li key={template.name} className="rounded-2xl bg-[var(--surface-muted)] px-3 py-2">
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <span className="text-sm font-medium">{pack.label}</span>
                            <span className={cn("text-xs font-medium", STATUS_TONE[template.status])}>{POST_SALE_PACK_STATUS_LABELS[template.status]}</span>
                          </div>
                          <p className="mt-1 text-xs text-[var(--text-secondary)]">{pack.body}</p>
                          <p className="mt-1 text-xs text-muted-foreground">{pack.buttons.join(" · ")} · {template.name}</p>
                          {template.rejectedReason && template.status === "rejected" ? <p className="mt-1 text-xs text-[var(--danger)]">Motivo da Meta: {template.rejectedReason}</p> : null}
                          {template.status === "different" ? <p className="mt-1 text-xs text-[var(--danger)]">Já existe um modelo com este nome e outro texto neste número. Ajuste ou apague na Meta para a régua poder usar.</p> : null}
                          {failure ? <p className="mt-1 text-xs text-[var(--danger)]">Não enviou: {failure.error}</p> : null}
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {view && !view.canSubmit ? <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">Só a direção pode enviar modelos para a Meta.</p> : null}
    </section>
  );
}
