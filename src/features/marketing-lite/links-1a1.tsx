"use client";

/**
 * /marketing/links no Lite (29/11/2026): cópia 1:1 do artifact "Crescimento: Marketing", pranchetas Links rastreáveis,
 * Gaveta do link e Celular (https://claude.ai/artifact/EKhY447Af9EH6QLchWy7mv).
 *
 * Os mesmos dados e ações da tela anterior: tabela (Nome, Destino, Cliques, Leads, Vendas, Criado em) com busca e abas
 * Todos / Ativos / Pausados, ⋯ na linha (Copiar link, Pausar ou Ativar, Excluir), gaveta do link (link para copiar,
 * QR code, números, cliques por dia e os dados de origem) e a gaveta "Novo link". Um CTA só: "Novo link".
 *
 * Feedback (FEEDBACK.md): criar, pausar e excluir confirmam só depois do servidor (nível 1); a falha diz a causa, o que
 * continua valendo e "Tentar de novo". Copiar é nível 0 (o botão diz "Copiado").
 */
import { DotMatrixChart } from "@/components/lite/vivo";
import { useEffect, useMemo, useState } from "react";

import { LiteActionButton } from "@/components/lite/controls";
import { formatLiteDate } from "@/components/lite/format/date";
import { DotsIcon, PlConfirm, PlMenu, PlSelect, PlSheet } from "@/app/(dashboard)/leads/distribuicao/plantao/_components/plantoes-1a1-kit";
import { ComercialPage, FilterTabs, ListFoot, SearchField, StatStrip, cm } from "@/features/comercial-lite/comercial-kit";
import { buildQrShape } from "@/features/call-ancora/components/call-ancora-motion";
import { createTrackingLinkAction, deleteTrackingLinkAction, setTrackingLinkStatusAction, trackingLinkDailyClicksAction } from "@/features/tracking-links/actions";
import { LINK_MESSAGE_MAX, LINK_NAME_MAX, type TrackingLinkDestination } from "@/features/tracking-links/core";
import type { TrackingLinkRow } from "@/features/tracking-links/service";
import { cn } from "@/lib/utils";

import mk from "./marketing-1a1.module.css";

type CompanyNumber = { phone: string; label: string };
type Tab = "all" | "active" | "paused";
type Note = { tone: "done" | "error"; text: string; retry?: () => void } | null;

const PAGE_SIZE = 20;
const COLUMNS = "minmax(240px, 2fr) 190px 90px 80px 80px 120px 44px";
const DESTINATION_LABEL: Record<TrackingLinkDestination, string> = { whatsapp: "WhatsApp da empresa", form: "Formulário público" };
const DEFAULT_MESSAGE = "Olá! Quero conhecer os planos de saúde.";
const count = (value: number) => value.toLocaleString("pt-BR");

export function shortLinkUrl(baseUrl: string, code: string) {
  return `${baseUrl.replace(/\/+$/, "")}/r/${code}`;
}

function formatPhone(digits: string) {
  const local = digits.startsWith("55") ? digits.slice(2) : digits;
  if (local.length === 11) return `(${local.slice(0, 2)}) ${local.slice(2, 7)}-${local.slice(7)}`;
  if (local.length === 10) return `(${local.slice(0, 2)}) ${local.slice(2, 6)}-${local.slice(6)}`;
  return digits;
}

/** Os 30 dias até hoje (fuso de São Paulo), com zero nos dias sem clique. */
export function last30Days(rows: { day: string; clicks: number }[], now: Date = new Date()) {
  const byDay = new Map(rows.map((row) => [row.day, row.clicks]));
  const days: { day: string; clicks: number }[] = [];
  const today = new Date(now.toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
  for (let offset = 29; offset >= 0; offset -= 1) {
    const date = new Date(today);
    date.setDate(today.getDate() - offset);
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    days.push({ day: key, clicks: byDay.get(key) ?? 0 });
  }
  return days;
}

export function TrackingLinks1a1({ initialLinks, numbers, baseUrl }: { initialLinks: TrackingLinkRow[]; numbers: CompanyNumber[]; baseUrl: string }) {
  const [links, setLinks] = useState(initialLinks);
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<Tab>("all");
  const [pageNumber, setPageNumber] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [note, setNote] = useState<Note>(null);

  const openLink = openId ? links.find((link) => link.id === openId) ?? null : null;
  const deleting = confirmDelete ? links.find((link) => link.id === confirmDelete) ?? null : null;

  const totals = useMemo(() => links.reduce((sum, link) => ({
    active: sum.active + (link.status === "active" ? 1 : 0),
    clicks: sum.clicks + link.clicks,
    leads: sum.leads + link.leads,
    sales: sum.sales + link.sales,
  }), { active: 0, clicks: 0, leads: 0, sales: 0 }), [links]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("pt-BR");
    return links
      .filter((link) => tab === "all" || (tab === "active" ? link.status === "active" : link.status !== "active"))
      .filter((link) => !needle || [link.name, link.code, link.utmSource, link.utmCampaign ?? ""].some((value) => value.toLocaleLowerCase("pt-BR").includes(needle)));
  }, [links, query, tab]);
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(pageNumber, totalPages);
  const pageRows = filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const changeQuery = (value: string) => { setQuery(value); setPageNumber(1); };

  async function copy(link: TrackingLinkRow) {
    try {
      await navigator.clipboard.writeText(shortLinkUrl(baseUrl, link.code));
      setNote({ tone: "done", text: `Link de "${link.name}" copiado.` });
    } catch {
      setNote({ tone: "error", text: "Não consegui copiar. Abra o link e copie à mão." });
    }
  }

  async function toggle(link: TrackingLinkRow) {
    const next = link.status === "active" ? "paused" : "active";
    setPending(true);
    try {
      const result = await setTrackingLinkStatusAction({ id: link.id, status: next });
      if (!result.success) throw new Error(result.error);
      setLinks((all) => all.map((item) => (item.id === link.id ? { ...item, status: next } : item)));
      setNote({ tone: "done", text: next === "paused" ? `"${link.name}" pausado. Quem abrir o link vai para o formulário.` : `"${link.name}" ativo de novo.` });
    } catch (cause) {
      const reason = cause instanceof Error && cause.message ? cause.message : "Não consegui mudar o link.";
      setNote({ tone: "error", text: `${reason} ${next === "paused" ? "O link continua funcionando." : "O link continua pausado."}`, retry: () => void toggle(link) });
    } finally {
      setPending(false);
    }
  }

  async function remove(link: TrackingLinkRow) {
    setPending(true);
    try {
      const result = await deleteTrackingLinkAction(link.id);
      if (!result.success) throw new Error(result.error);
      setLinks((all) => all.filter((item) => item.id !== link.id));
      setConfirmDelete(null);
      setOpenId(null);
      setNote({ tone: "done", text: `"${link.name}" excluído.` });
    } catch (cause) {
      setConfirmDelete(null);
      const reason = cause instanceof Error && cause.message ? cause.message : "Não consegui excluir o link.";
      setNote({ tone: "error", text: `${reason} O link continua funcionando.`, retry: () => void remove(link) });
    } finally {
      setPending(false);
    }
  }

  const summary = `${count(links.length)} ${links.length === 1 ? "link" : "links"} · ${count(totals.leads)} ${totals.leads === 1 ? "lead" : "leads"}`;
  const rowMenu = (link: TrackingLinkRow) => (
    <span onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
      <PlMenu
        trigger={<DotsIcon />}
        triggerClassName={cm.icon}
        triggerLabel={`Ações do link ${link.name}`}
        items={[
          { label: "Copiar link", onSelect: () => void copy(link) },
          { label: link.status === "active" ? "Pausar" : "Ativar", onSelect: () => void toggle(link), disabled: pending },
          { label: "Excluir", onSelect: () => setConfirmDelete(link.id), danger: true, disabled: pending },
        ]}
      />
    </span>
  );

  return (
    <ComercialPage
      title="Links rastreáveis"
      summary={summary}
      actions={(
        <button type="button" className={cn(cm.pill, cm.primary)} onClick={() => setCreating(true)} aria-haspopup="dialog">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
          Novo link
        </button>
      )}
    >
      {note ? (
        <p className={note.tone === "error" ? mk.err : mk.note} role={note.tone === "error" ? "alert" : "status"}>
          {note.text}{note.retry ? <> <button type="button" className={mk.linkBtn} onClick={() => { const retry = note.retry; setNote(null); retry?.(); }}>Tentar de novo</button></> : null}
        </p>
      ) : null}

      <StatStrip vivo label="Resumo dos links" items={[
        { label: "Links ativos", value: count(totals.active), detail: `${count(links.length)} no total` },
        { label: "Cliques", value: count(totals.clicks), detail: "desde a criação" },
        { label: "Leads", value: count(totals.leads), detail: totals.clicks ? `${((totals.leads / totals.clicks) * 100).toFixed(1).replace(".", ",")}% dos cliques` : "nenhum clique ainda" },
        { label: "Vendas", value: count(totals.sales), detail: "de leads dos links" },
      ]} />

      <section className={cm.card} aria-label="Links">
        {links.length === 0 ? (
          <div className={cm.empty}>
            <h2 className={cm.emptyTitle}>Nenhum link ainda</h2>
            <p className={cm.emptyText}>Crie um link para a bio do Instagram ou para um panfleto e veja quantos leads ele traz.</p>
            <button type="button" className={cn(cm.pill, cm.primary)} onClick={() => setCreating(true)}>Novo link</button>
          </div>
        ) : (
          <>
            <div className={cm.bar}>
              <SearchField value={query} onChange={changeQuery} placeholder="Buscar link ou origem" label="Buscar link" />
            </div>
            <FilterTabs<Tab> label="Filtrar links" value={tab} onChange={(value) => { setTab(value); setPageNumber(1); }} items={[
              { value: "all", label: "Todos", count: links.length },
              { value: "active", label: "Ativos", count: totals.active },
              { value: "paused", label: "Pausados", count: links.length - totals.active },
            ]} />
            {query.trim() ? (
              <p className={cm.resultLine} role="status">
                {filtered.length} {filtered.length === 1 ? "link" : "links"} para “{query.trim()}” · <button type="button" onClick={() => changeQuery("")}>Limpar busca</button>
              </p>
            ) : null}

            <div className={cm.desktopOnly} style={{ overflowX: "auto" }}>
              <div className={cm.tableMin} role="table" aria-label="Links rastreáveis" style={{ minWidth: 900 }}>
                <div className={cn(cm.row, cm.th)} role="row" style={{ gridTemplateColumns: COLUMNS }}>
                  <span role="columnheader">Nome</span><span role="columnheader">Destino</span>
                  <span role="columnheader" className={cm.right}>Cliques</span><span role="columnheader" className={cm.right}>Leads</span>
                  <span role="columnheader" className={cm.right}>Vendas</span><span role="columnheader">Criado em</span>
                  <span role="columnheader" className="sr-only">Ações</span>
                </div>
                {pageRows.length ? pageRows.map((link) => {
                  const paused = link.status !== "active";
                  return (
                    <div key={link.id} className={cm.row} role="row" tabIndex={0} style={{ gridTemplateColumns: COLUMNS }}
                      onClick={() => setOpenId(link.id)} onKeyDown={(event) => { if (event.key === "Enter") setOpenId(link.id); }}>
                      <span role="cell">
                        {paused
                          ? <span className={mk.fl}><span className={cn(cm.t1, cm.muted)}>{link.name}</span><span className={cm.badge}>Pausado</span></span>
                          : <span className={cm.t1}>{link.name}</span>}
                        <span className={cn(cm.sub, cm.num)}>/r/{link.code} · {link.utmSource}</span>
                      </span>
                      <span role="cell" className={cn(cm.cell, paused && cm.muted)}>{DESTINATION_LABEL[link.destination]}</span>
                      <span role="cell" className={cn(cm.right, cm.num, paused && cm.muted)}>{count(link.clicks)}</span>
                      <span role="cell" className={cn(cm.right, cm.num, paused && cm.muted)}>{count(link.leads)}</span>
                      <span role="cell" className={cn(cm.right, cm.num, paused && cm.muted)}>{count(link.sales)}</span>
                      <span role="cell" className={cn(cm.cell, cm.muted)}>{formatLiteDate(link.createdAt, { day: "2-digit", month: "short", year: "numeric" })}</span>
                      <span role="cell">{rowMenu(link)}</span>
                    </div>
                  );
                }) : (
                  <div className={cm.empty}><p className={cm.emptyTitle}>Nenhum link encontrado</p><p className={cm.emptyText}>Troque de aba ou ajuste a busca.</p></div>
                )}
              </div>
            </div>

            <div className={cm.mobileOnly}>
              {pageRows.map((link) => (
                <div key={link.id} className={cm.mRow} role="button" tabIndex={0} onClick={() => setOpenId(link.id)} onKeyDown={(event) => { if (event.key === "Enter") setOpenId(link.id); }}>
                  <span className={cm.mBody}><span className={cm.t1}>{link.name}</span><span className={cm.sub}>{DESTINATION_LABEL[link.destination]}</span></span>
                  <span className={cn(cm.mEnd, cm.num)}>
                    {link.status === "active"
                      ? <><span>{count(link.leads)} {link.leads === 1 ? "lead" : "leads"}</span><span className={cm.sub}>{count(link.clicks)} {link.clicks === 1 ? "clique" : "cliques"}</span></>
                      : <span className={cm.badge}>Pausado</span>}
                  </span>
                </div>
              ))}
            </div>

            <ListFoot page={current} totalPages={totalPages} total={filtered.length} pageSize={PAGE_SIZE} noun="links" onPage={setPageNumber} label="Páginas de links" />
          </>
        )}
      </section>

      <PlSheet
        open={Boolean(openLink)}
        onOpenChange={(next) => { if (!next) setOpenId(null); }}
        title={openLink?.name ?? "Link"}
        description={openLink ? `${DESTINATION_LABEL[openLink.destination]} · criado em ${formatLiteDate(openLink.createdAt, { day: "2-digit", month: "short", year: "numeric" })}` : undefined}
        badges={openLink && openLink.status !== "active" ? <span className={cm.badge}>Pausado</span> : null}
        footer={openLink ? (
          <>
            <button type="button" className={cn(cm.pill, cm.quiet)} disabled={pending} onClick={() => void toggle(openLink)}>{openLink.status === "active" ? "Pausar link" : "Ativar link"}</button>
            <button type="button" className={cn(cm.pill, mk.danger)} disabled={pending} onClick={() => setConfirmDelete(openLink.id)}>Excluir</button>
          </>
        ) : null}
      >
        {openLink ? <LinkDetail key={openLink.id} link={openLink} baseUrl={baseUrl} /> : null}
      </PlSheet>

      <NewLinkSheet
        open={creating}
        onOpenChange={setCreating}
        numbers={numbers}
        onCreated={(link) => {
          setLinks((all) => [link, ...all.filter((item) => item.id !== link.id)]);
          setCreating(false);
          setOpenId(link.id);
        }}
      />

      <PlConfirm
        open={Boolean(deleting)}
        onOpenChange={(next) => { if (!next) setConfirmDelete(null); }}
        title="Excluir link?"
        description={deleting ? `"${deleting.name}" para de funcionar e sai da lista. Os ${count(deleting.leads)} leads que vieram por ele continuam com a origem.` : ""}
        confirmLabel={pending ? "Excluindo…" : "Excluir"}
        danger
        pending={pending}
        onConfirm={() => { if (deleting) void remove(deleting); }}
      />
    </ComercialPage>
  );
}

function LinkDetail({ link, baseUrl }: { link: TrackingLinkRow; baseUrl: string }) {
  const url = shortLinkUrl(baseUrl, link.code);
  const [copied, setCopied] = useState<"idle" | "done" | "error">("idle");
  const [daily, setDaily] = useState<{ state: "loading" } | { state: "ready"; rows: { day: string; clicks: number }[] } | { state: "error"; message: string }>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);
  const qr = useMemo(() => buildQrShape(url), [url]);

  useEffect(() => {
    let alive = true;
    trackingLinkDailyClicksAction(link.id)
      .then((result) => { if (alive) setDaily(result.success ? { state: "ready", rows: result.data } : { state: "error", message: result.error }); })
      .catch(() => { if (alive) setDaily({ state: "error", message: "Não consegui carregar os cliques." }); });
    return () => { alive = false; };
  }, [link.id, attempt]);

  useEffect(() => {
    if (copied === "idle") return;
    const timer = window.setTimeout(() => setCopied("idle"), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied("done");
    } catch {
      setCopied("error");
    }
  }

  const days = daily.state === "ready" ? last30Days(daily.rows) : [];
  const peak = Math.max(1, ...days.map((day) => day.clicks));
  const today = days.at(-1)?.clicks ?? 0;

  return (
    <>
      <div>
        <span className={mk.label} style={{ display: "block", marginBottom: 8 }}>Link para divulgar</span>
        <div className={mk.copy}>
          <input className={mk.copyInput} value={url} readOnly aria-label="Link para divulgar" onFocus={(event) => event.currentTarget.select()} />
          <button type="button" className={cn(cm.pill, cm.primary, mk.copyBtn)} onClick={() => void copy()}>{copied === "done" ? "Copiado" : "Copiar"}</button>
        </div>
        {copied === "error" ? <p className={mk.err} role="alert" style={{ marginTop: 8 }}>Não consegui copiar. Selecione o link e copie à mão.</p> : null}
        {link.status !== "active" ? <p className={mk.note} style={{ marginTop: 8 }}>Pausado: quem abrir vai para o formulário, sem contar clique nem origem.</p> : null}
      </div>

      <div className={mk.qrRow}>
        <span className={mk.qr}>
          <svg viewBox={`-2 -2 ${qr.size + 4} ${qr.size + 4}`} width={96} height={96} role="img" aria-label={`QR code do link ${link.name}`} shapeRendering="crispEdges">
            <path d={qr.data} fill="currentColor" />
            {qr.finders.map(([row, col]) => (
              <g key={`${row}-${col}`} fill="currentColor">
                <path d={`M${col} ${row}h7v7h-7z M${col + 1} ${row + 1}v5h5v-5z`} fillRule="evenodd" />
                <path d={`M${col + 2} ${row + 2}h3v3h-3z`} />
              </g>
            ))}
          </svg>
        </span>
        <div className={mk.nums}>
          <div>Cliques <b>{count(link.clicks)}</b></div>
          <div>Leads <b>{count(link.leads)}</b></div>
          <div>Vendas <b>{count(link.sales)}</b></div>
        </div>
      </div>

      <div>
        <span className={mk.label} style={{ display: "block" }}>Cliques por dia, últimos 30 dias</span>
        {daily.state === "loading" ? <p className={mk.note} style={{ marginTop: 8 }}>Carregando…</p> : null}
        {daily.state === "error" ? (
          <p className={mk.err} role="alert" style={{ marginTop: 8 }}>
            {daily.message} Os números da tabela continuam valendo. <button type="button" className={mk.linkBtn} onClick={() => { setDaily({ state: "loading" }); setAttempt((value) => value + 1); }}>Tentar de novo</button>
          </p>
        ) : null}
        {daily.state === "ready" ? (
          <>
            <DotMatrixChart
              tone="blue"
              columns={days.map((day) => ({ key: day.day, label: String(Number.parseInt(day.day.slice(8, 10), 10)), primary: day.clicks, secondary: 0 }))}
              nowIndex={days.length - 1}
              peakLabel={(total) => `${total} ${total === 1 ? "clique" : "cliques"}`}
              label={`Cliques por dia nos últimos 30 dias: ${days.reduce((sum, day) => sum + day.clicks, 0)} no total`}
            />
            <div className={mk.axis}><span>{formatLiteDate(`${days[0]!.day}T12:00:00-03:00`, { day: "2-digit", month: "short" })}</span><span>Hoje: {count(today)} {today === 1 ? "clique" : "cliques"}</span></div>
          </>
        ) : null}
      </div>

      <dl className={cm.dl}>
        <dt>Origem</dt><dd>{link.utmSource}</dd>
        {link.utmMedium ? <><dt>Mídia</dt><dd>{link.utmMedium}</dd></> : null}
        {link.utmCampaign ? <><dt>Campanha</dt><dd>{link.utmCampaign}</dd></> : null}
        {link.destination === "whatsapp" && link.whatsappPhone ? <><dt>WhatsApp</dt><dd className={cm.num}>{formatPhone(link.whatsappPhone)}</dd></> : null}
        {link.destination === "whatsapp" ? <><dt>Mensagem</dt><dd>{link.whatsappMessage ?? "Sem texto"} (código {link.code})</dd></> : null}
      </dl>
    </>
  );
}

function NewLinkSheet({ open, onOpenChange, numbers, onCreated }: { open: boolean; onOpenChange: (open: boolean) => void; numbers: CompanyNumber[]; onCreated: (link: TrackingLinkRow) => void }) {
  const [name, setName] = useState("");
  const [destination, setDestination] = useState<TrackingLinkDestination>(numbers.length ? "whatsapp" : "form");
  const [phone, setPhone] = useState(numbers[0]?.phone ?? "");
  const [message, setMessage] = useState(DEFAULT_MESSAGE);
  const [source, setSource] = useState("");
  const [campaign, setCampaign] = useState("");
  const ready = Boolean(name.trim() && source.trim() && (destination === "form" || phone.replace(/\D/g, "").length >= 10));

  function reset() {
    setName("");
    setSource("");
    setCampaign("");
    setMessage(DEFAULT_MESSAGE);
  }

  return (
    <PlSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Novo link"
      description="O link curto conta os cliques e leva a pessoa ao destino."
      footer={(
        <LiteActionButton
          className="flex-1"
          busyLabel="Criando…"
          doneLabel="Link criado"
          disabled={!ready}
          keeps="Nada foi criado. O que você preencheu continua aqui."
          errorFallback="Não consegui criar o link."
          onAction={async () => {
            const result = await createTrackingLinkAction({
              name,
              destination,
              whatsappPhone: destination === "whatsapp" ? phone : null,
              whatsappMessage: destination === "whatsapp" ? message : null,
              utmSource: source,
              utmCampaign: campaign || null,
            });
            if (!result.success) return { ok: false, message: result.error };
            reset();
            onCreated(result.data);
            return { ok: true };
          }}
        >
          Criar link
        </LiteActionButton>
      )}
    >
      <form className={mk.form} onSubmit={(event) => event.preventDefault()}>
        <label className={mk.field}>
          <span className={mk.label}>Nome</span>
          <input className={mk.input} value={name} maxLength={LINK_NAME_MAX} onChange={(event) => setName(event.target.value)} placeholder="Ex.: Instagram bio" />
        </label>
        <label className={mk.field}>
          <span className={mk.label}>Destino</span>
          <PlSelect value={destination} onChange={(value) => setDestination(value === "form" ? "form" : "whatsapp")} options={[{ value: "whatsapp", label: DESTINATION_LABEL.whatsapp }, { value: "form", label: DESTINATION_LABEL.form }]} />
        </label>
        {destination === "whatsapp" ? (
          <>
            {numbers.length ? (
              <label className={mk.field}>
                <span className={mk.label}>Número</span>
                <PlSelect value={phone} onChange={setPhone} options={numbers.map((number) => ({ value: number.phone, label: `${number.label} ${formatPhone(number.phone)}` }))} />
              </label>
            ) : (
              <label className={mk.field}>
                <span className={mk.label}>Número com DDD</span>
                <input className={mk.input} value={phone} inputMode="tel" onChange={(event) => setPhone(event.target.value)} placeholder="(21) 99999-0000" />
              </label>
            )}
            <label className={mk.field}>
              <span className={mk.label}>Mensagem pronta</span>
              <textarea className={mk.textarea} value={message} maxLength={LINK_MESSAGE_MAX} rows={3} onChange={(event) => setMessage(event.target.value)} />
              <span className={mk.hint}>O código do link entra no fim da mensagem. É ele que marca a origem do lead.</span>
            </label>
          </>
        ) : (
          <p className={mk.note}>Leva ao formulário público, que já manda o lead para a distribuição.</p>
        )}
        <label className={mk.field}>
          <span className={mk.label}>Origem</span>
          <input className={mk.input} value={source} onChange={(event) => setSource(event.target.value)} placeholder="Ex.: instagram, panfleto" />
        </label>
        <label className={mk.field}>
          <span className={mk.label}>Campanha (opcional)</span>
          <input className={mk.input} value={campaign} onChange={(event) => setCampaign(event.target.value)} placeholder="Ex.: unimed-novembro" />
        </label>
      </form>
    </PlSheet>
  );
}
