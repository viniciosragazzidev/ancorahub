"use client";

/**
 * /propostas no visual Lite do diretor. Mesmos dados, regras e ações da tela atual: números (abertas, volume mensal,
 * vencendo), visões Todas, Abertas e Expirando, lista Lite com copiar link público, troca de status, "Fechar venda"
 * e o selo de venda fechada; criar proposta e fechar venda em painel lateral (LiteSidePanel), com as mesmas Server
 * Actions e mensagens.
 *
 * Feedback (FEEDBACK.md, nível 1): trocar status, criar proposta e fechar venda mostram o envio no botão e confirmam
 * no próprio objeto (a lista ou o painel) depois do servidor; a falha mostra a causa e "Tentar de novo". Copiar o
 * link é nível 0: a confirmação aparece na lista, sem som. Nenhum toast repete o que já está na tela.
 *
 * Propostas renovadas (25/11, DeskComm §7.2): "Enviar no WhatsApp" na linha de rascunho ou enviada (LiteActionButton,
 * nível 1 com som discreto) manda o link público para a conversa do lead e marca como enviada; sem canal, a causa
 * aparece no botão e "Copiar link" fica ao lado. O que pede ação (em revisão, expirando em até 3 dias) vem primeiro,
 * com o resumo no topo. A criação já vem com a validade e as condições padrão da corretora.
 */
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition, type FormEvent } from "react";
import { CheckCircle2, Hourglass, Link2, MessageCircle, Plus, ShieldCheck } from "@/components/icons";
import { VivoStrip } from "@/components/lite/vivo";

import { LiteSelect } from "@/components/lite/controls";
import { LiteActionButton } from "@/components/lite/controls/action-button";
import { LiteResponsiveData, type LiteColumn } from "@/components/lite/data/data";
import { LiteSidePanel } from "@/components/lite/data/side-panel";
import form from "@/components/lite/page/lite-form.module.css";
import { liteDateFormatter } from "@/components/lite/format/date";
import page from "@/components/lite/page/lite-page.module.css";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { ActionNote, BusyLabel, useActionStatus } from "./action-status-lite";
import { convertProposalToSaleAction, createProposalAction, getQuotesForLeadAction, sendProposalWhatsAppAction, updateProposalStatusAction } from "@/features/proposals/actions";
import type { ProposalRecord } from "@/features/proposals/queries";
import {
  canSendProposalOnWhatsApp,
  DEFAULT_PROPOSAL_VALID_DAYS,
  defaultValidUntilInput,
  proposalAttention,
  proposalPublicPath,
  sortProposalsByAttention,
  summarizeProposalAttention,
  type ProposalDefaults,
} from "@/features/proposals/proposal-rules";
import type { ProposalStatus } from "@/shared/db/schema";

import { formatLeadPhone } from "@/features/leads/format-lead-phone";
import styles from "./propostas-lite.module.css";

/** Mesmos estados de hoje, com acentos e em sentence case. */
const STATUS: Record<ProposalStatus, { label: string; tone?: "success" | "warning" | "danger" | "info" }> = {
  rascunho: { label: "Rascunho" },
  em_revisao: { label: "Em revisão", tone: "warning" },
  enviada: { label: "Enviada", tone: "info" },
  visualizada: { label: "Visualizada", tone: "info" },
  negociacao: { label: "Negociação", tone: "info" },
  aprovada: { label: "Aprovada", tone: "success" },
  perdida: { label: "Perdida", tone: "danger" },
  expirada: { label: "Expirada" },
};

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const shortDate = liteDateFormatter({ dateStyle: "short" });

type PaymentMethod = "boleto" | "debito_automatico" | "cartao_credito" | "desconto_folha" | "outro";
type RenewalType = "reajuste_operadora" | "portabilidade" | "manutencao" | "nova_contratacao";

const NO_LINK = "Esta proposta não tem cotação vinculada, então ainda não tem link público.";
const FALLBACK_DEFAULTS: ProposalDefaults = { validDays: DEFAULT_PROPOSAL_VALID_DAYS, conditions: "" };

export function PropostasLite({ initialProposals, expiringProposals, leads, defaults = FALLBACK_DEFAULTS, now: nowProp }: {
  initialProposals: ProposalRecord[];
  expiringProposals: ProposalRecord[];
  leads: Array<{ id: string; name: string }>;
  /** Validade e condições padrão da corretora (configuração da empresa), para pré-preencher a criação. */
  defaults?: ProposalDefaults;
  /** Instante do servidor: a ordem por atenção sai igual no servidor e no navegador. */
  now?: number;
}) {
  const router = useRouter();
  const [proposals, setProposals] = useState(initialProposals);
  const [now] = useState(() => nowProp ?? Date.now());
  /** Envio sem canal: o link fica à mão para "Copiar link". */
  const [fallbackLinks, setFallbackLinks] = useState<Record<string, string | undefined>>({});
  const [createOpen, setCreateOpen] = useState(false);
  const [convertOpen, setConvertOpen] = useState(false);
  const [selected, setSelected] = useState<ProposalRecord | null>(null);
  const [leadId, setLeadId] = useState("");
  const [quoteId, setQuoteId] = useState("");
  const [quotes, setQuotes] = useState<Array<{ id: string; title: string; totalMonthly: string }>>([]);
  const [documents, setDocuments] = useState<Array<{ id: string; filename: string }>>([]);
  const [attachedDocIds, setAttachedDocIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [policyNumber, setPolicyNumber] = useState("");
  const [coverageStartDate, setCoverageStartDate] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("boleto");
  const [renewalType, setRenewalType] = useState<RenewalType>("reajuste_operadora");
  const [renewalContactPreference, setRenewalContactPreference] = useState("whatsapp");
  const [postSaleNotes, setPostSaleNotes] = useState("");
  const { status: feedback, run, invalid, fail, clear, show } = useActionStatus();
  const converting = feedback.convert?.state === "busy";

  // O que pede ação (em revisão, expirando em até 3 dias) vem primeiro em todas as visões.
  const nowDate = useMemo(() => new Date(now), [now]);
  const sortedProposals = useMemo(() => sortProposalsByAttention(proposals, nowDate), [proposals, nowDate]);
  const sortedExpiring = useMemo(() => {
    const current = new Map(proposals.map((proposal) => [proposal.id, proposal]));
    return sortProposalsByAttention(expiringProposals.map((proposal) => current.get(proposal.id) ?? proposal), nowDate);
  }, [expiringProposals, proposals, nowDate]);
  const attentionSummary = summarizeProposalAttention(proposals, nowDate);
  const openProposals = sortedProposals.filter((proposal) => !["aprovada", "perdida", "expirada"].includes(proposal.status));
  const totalValueOpen = openProposals.reduce((sum, proposal) => sum + Number(proposal.totalMonthly), 0);

  async function changeLead(nextLeadId: string) {
    setLeadId(nextLeadId);
    setQuoteId("");
    if (!nextLeadId) {
      setQuotes([]);
      setDocuments([]);
      return;
    }
    setLoading(true);
    clear("lead");
    const options = { fallback: "Não deu para carregar as cotações deste lead.", keeps: "Você pode criar a proposta sem cotação.", retry: () => void changeLead(nextLeadId) };
    try {
      const result = await getQuotesForLeadAction(nextLeadId);
      if (result.success && result.quotes && result.docs) {
        setQuotes(result.quotes);
        setDocuments(result.docs);
      } else {
        fail("lead", null, options);
      }
    } catch (error) {
      fail("lead", error, options);
    } finally {
      setLoading(false);
    }
  }

  function submitCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    formData.set("leadId", leadId);
    formData.set("quoteId", quoteId);
    formData.set("documentIds", JSON.stringify(attachedDocIds));
    startTransition(async () => {
      // O que acontece depois do servidor fica dentro da tarefa: o "Tentar de novo" refaz tudo.
      await run("create", async () => {
        const result = await createProposalAction({}, formData);
        if (result.error) return { ok: false as const, error: result.error };
        if (result.success && result.proposalId) router.refresh();
        return result;
      }, { done: "Proposta criada", fallback: "Não deu para criar a proposta agora.", keeps: "O que você preencheu continua aqui." });
    });
  }

  async function changeStatus(proposalId: string, status: ProposalStatus) {
    const proposal = proposals.find((item) => item.id === proposalId);
    const before = proposal ? STATUS[proposal.status]?.label ?? proposal.status : null;
    await run("list", async () => {
      const result = await updateProposalStatusAction(proposalId, status);
      if (!result.success) return { ok: false as const, error: result.error };
      setProposals((current) => current.map((item) => (item.id === proposalId ? { ...item, status } : item)));
      return result;
    }, {
      done: `${proposal?.title ?? "Proposta"}: ${STATUS[status].label}`,
      fallback: "Não deu para atualizar o status agora.",
      keeps: before ? `A proposta continua como ${before}.` : undefined,
    });
  }

  // Copiar é nível 0: a confirmação aparece na lista, sem som nem vibração.
  // O link público é o PDF da cotação vinculada (o mesmo que o cliente abre sem login).
  async function copyLink(proposalId: string, knownLink?: string) {
    const proposal = proposals.find((item) => item.id === proposalId);
    const title = proposal?.title ?? "proposta";
    const path = proposalPublicPath(proposal?.publicToken);
    const link = knownLink ?? (path ? `${window.location.origin}${path}` : null);
    if (!link) {
      show("list", { state: "error", message: NO_LINK });
      return;
    }
    try {
      await navigator.clipboard.writeText(link);
      show("list", { state: "done", label: `Link de ${title} copiado` });
    } catch {
      show("list", { state: "error", message: "Não deu para copiar o link. A proposta continua publicada." });
    }
  }

  // Enviar no WhatsApp (nível 1, ação ocasional com som discreto): o sucesso só depois que o servidor envia e marca.
  async function sendWhatsApp(proposalId: string) {
    const result = await sendProposalWhatsAppAction(proposalId);
    if (!result.success) {
      setFallbackLinks((current) => ({ ...current, [proposalId]: result.link }));
      return { ok: false as const, error: result.error };
    }
    setFallbackLinks((current) => ({ ...current, [proposalId]: undefined }));
    setProposals((current) => current.map((item) => (item.id === proposalId ? { ...item, status: result.status } : item)));
    return { ok: true as const };
  }

  async function submitConvert() {
    if (!selected || converting) return;
    if (!policyNumber || !coverageStartDate) {
      invalid("convert", "Informe o número da apólice e a data de vigência.");
      return;
    }
    const proposal = selected;
    // Venda registrada é ação ocasional: confirma com o som discreto do nível 1.
    await run("convert", async () => {
      const result = await convertProposalToSaleAction(proposal.id, { policyNumber, coverageStartDate, paymentMethod, renewalType, renewalContactPreference, notes: postSaleNotes });
      if (!result.success) return { ok: false as const, error: result.error };
      setConvertOpen(false);
      show("list", { state: "done", label: `${proposal.title}: venda registrada` });
      router.refresh();
      return result;
    }, { done: "Venda registrada", fallback: "Não deu para converter a proposta em venda agora.", keeps: "A proposta continua aprovada.", sound: true });
  }

  const columns: LiteColumn<ProposalRecord>[] = [
    {
      id: "title",
      label: "Título",
      primary: true,
      render: (proposal) => (
        <span>
          <span className={page.cellTitle}>{proposal.title}</span>
          <span className={page.cellSub}>Versão {proposal.version}</span>
        </span>
      ),
    },
    {
      id: "lead",
      label: "Lead ou cliente",
      nowrap: true,
      render: (proposal) => (
        <span title={proposal.leadName}>
          <span>{proposal.leadName}</span>
          <span className={`${page.cellSub} ${page.numeric}`}>{proposal.leadPhone ? formatLeadPhone(proposal.leadPhone) : "Sem telefone"}</span>
        </span>
      ),
    },
    { id: "status", label: "Status", render: (proposal) => <span className={page.badge} data-tone={STATUS[proposal.status]?.tone}>{STATUS[proposal.status]?.label ?? proposal.status}</span> },
    { id: "value", label: "Valor mensal", numeric: true, render: (proposal) => <span className={page.numeric}>{currency.format(Number(proposal.totalMonthly))}</span> },
    {
      id: "valid",
      label: "Validade",
      render: (proposal) => (
        <span>
          <span className={page.numeric}>{shortDate.format(new Date(proposal.validUntil))}</span>
          {proposalAttention(proposal, nowDate) === "expiring" ? <span className={page.cellSub}>Expira em até 3 dias</span> : null}
        </span>
      ),
    },
    {
      id: "actions",
      label: "Ações",
      render: (proposal) => (
        <span className={styles.actions}>
          {canSendProposalOnWhatsApp(proposal.status) ? (
            <LiteActionButton
              size="sm"
              tone="secondary"
              icon={<MessageCircle aria-hidden="true" size={16} />}
              aria-label={`Enviar ${proposal.title} no WhatsApp`}
              busyLabel="Enviando…"
              doneLabel="Enviada"
              confirmSound
              errorFallback="Não deu para enviar pelo WhatsApp agora."
              keeps="A proposta continua como estava."
              onAction={() => sendWhatsApp(proposal.id)}
            >
              Enviar no WhatsApp
            </LiteActionButton>
          ) : null}
          {fallbackLinks[proposal.id] ? (
            <button type="button" className={page.button} onClick={() => void copyLink(proposal.id, fallbackLinks[proposal.id])}>
              <Link2 aria-hidden="true" size={16} /> Copiar link
            </button>
          ) : null}
          <button type="button" className={styles.iconButton} aria-label={`Copiar link público de ${proposal.title}`} title="Copiar link público" onClick={() => void copyLink(proposal.id)}>
            <Link2 aria-hidden="true" size={16} />
          </button>
          <span className={styles.statusSelect}>
            <LiteSelect label={`Status de ${proposal.title}`} hideLabel value={proposal.status} onChange={(value) => changeStatus(proposal.id, value as ProposalStatus)} options={Object.entries(STATUS).map(([value, item]) => ({ value, label: item.label }))} />
          </span>
          {proposal.status === "aprovada" && !proposal.convertedSaleId ? (
            <button type="button" className={page.button} onClick={() => { clear("convert"); setSelected(proposal); setConvertOpen(true); }}>
              <CheckCircle2 aria-hidden="true" size={16} /> Fechar venda
            </button>
          ) : null}
          {proposal.convertedSaleId ? <span className={page.badge} data-tone="success"><ShieldCheck aria-hidden="true" size={14} />&nbsp;Venda fechada</span> : null}
        </span>
      ),
    },
  ];

  const views = [
    { value: "todas", label: "Todas", rows: sortedProposals },
    { value: "abertas", label: "Abertas", rows: openProposals },
    { value: "expirando", label: "Expirando", rows: sortedExpiring },
  ];

  return (
    <div className={`arc-venancor ${page.stack}`} data-skin="diretor">
      {attentionSummary ? <p className={`${page.muted} ${page.numeric}`} data-testid="proposals-attention">{attentionSummary}</p> : null}
      <div data-onboarding="quote-results">
        <VivoStrip label="Resumo das propostas" items={[
          { label: "Abertas", value: openProposals.length.toLocaleString("pt-BR"), unit: openProposals.length === 1 ? "proposta" : "propostas", detail: "Propostas em negociação ou enviadas", tone: "blue" },
          { label: "Volume mensal estimado", value: currency.format(totalValueOpen), detail: "Total das propostas abertas no funil", tone: "violet" },
          { label: "Vencendo em breve", value: expiringProposals.length.toLocaleString("pt-BR"), unit: expiringProposals.length === 1 ? "proposta" : "propostas", detail: "Expiram nos próximos 7 dias", tone: "amber", icon: <Hourglass aria-hidden="true" /> },
        ]} />
      </div>

      <Tabs defaultValue="todas" variant="segment" className={styles.tabs}>
        {feedback.list?.state === "busy" ? <p className={page.muted} role="status">Atualizando status…</p> : <ActionNote status={feedback.list} />}
        <div className={page.toolbar}>
          <div className={styles.views}>
            <TabsList aria-label="Propostas" className="w-max">
              {views.map((view) => <TabsTrigger key={view.value} value={view.value}>{view.label}<span className={styles.count}>{view.rows.length}</span></TabsTrigger>)}
            </TabsList>
          </div>
          <button type="button" className={`${page.primaryButton} ${page.toolbarEnd}`} data-onboarding="generate-quote-pdf" onClick={() => setCreateOpen(true)}>
            <Plus aria-hidden="true" size={16} /> Criar proposta
          </button>
        </div>
        {views.map((view) => (
          <TabsContent key={view.value} value={view.value} className={styles.panel}>
            <LiteResponsiveData caption={`Propostas: ${view.label}`} columns={columns} rows={view.rows} rowKey={(proposal) => proposal.id} empty={<p>Nenhuma proposta encontrada.</p>} />
            {view.rows.length ? <p className={`${page.muted} ${page.numeric}`}>{view.rows.length.toLocaleString("pt-BR")} {view.rows.length === 1 ? "proposta" : "propostas"}</p> : null}
          </TabsContent>
        ))}
      </Tabs>

      <LiteSidePanel open={createOpen} onOpenChange={setCreateOpen} title="Criar proposta comercial" description="Monte a proposta do lead com validade, cotação e documentos.">
        <form className={form.form} onSubmit={submitCreate} data-onboarding="quote-beneficiaries">
          <div className={form.field}>
            <span className={form.label}>Lead correspondente</span>
            <LiteSelect label="Lead correspondente" hideLabel inline value={leadId} onChange={changeLead} placeholder="Selecione um lead" options={[{ value: "", label: "Selecione um lead" }, ...leads.map((lead) => ({ value: lead.id, label: lead.name }))]} />
          </div>
          <label className={form.field}>
            <span className={form.label}>Título da proposta</span>
            <input name="title" required className={form.input} placeholder="Ex.: Proposta Bradesco Saúde Carlos" />
          </label>
          <div className={form.field}>
            <span className={form.label}>Cotação de origem (cálculo financeiro)</span>
            {loading || quotes.length === 0 ? (
              feedback.lead?.state === "error" && !loading ? <ActionNote status={feedback.lead} /> : <p className={form.hint}>{loading ? "Carregando cotações…" : leadId ? "Nenhuma cotação criada para este lead ainda." : "Escolha o lead para ver as cotações."}</p>
            ) : (
              <LiteSelect label="Cotação de origem" hideLabel inline value={quoteId} onChange={setQuoteId} options={[{ value: "", label: "Nenhuma (proposta manual)" }, ...quotes.map((quote) => ({ value: quote.id, label: quote.title }))]} />
            )}
          </div>
          <label className={form.field}>
            <span className={form.label}>Data limite de validade</span>
            <input name="validUntil" type="date" required className={form.input} defaultValue={defaultValidUntilInput(defaults.validDays, nowDate)} />
            <span className={form.hint}>Padrão da corretora: {defaults.validDays} {defaults.validDays === 1 ? "dia" : "dias"}.</span>
          </label>
          <label className={form.field}>
            <span className={form.label}>Observações comerciais</span>
            <textarea name="notes" className={form.textarea} defaultValue={defaults.conditions} placeholder="Condições específicas, descontos, regras de coparticipação" />
          </label>
          {documents.length > 0 ? (
            <div className={form.field}>
              <span className={form.label}>Anexar documentos cadastrais</span>
              <ul className={form.checks}>
                {documents.map((doc) => (
                  <li key={doc.id}>
                    <label className={form.check}>
                      <input type="checkbox" checked={attachedDocIds.includes(doc.id)} onChange={() => setAttachedDocIds((current) => current.includes(doc.id) ? current.filter((id) => id !== doc.id) : [...current, doc.id])} />
                      {doc.filename}
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className={form.actions}>
            <button type="button" className={page.button} onClick={() => setCreateOpen(false)}>Cancelar</button>
            <button type="submit" className={page.primaryButton} disabled={isPending || loading || !leadId} aria-busy={isPending || undefined}><BusyLabel busy={isPending} label="Salvando…">Criar proposta</BusyLabel></button>
          </div>
          {isPending ? null : <ActionNote status={feedback.create} />}
        </form>
      </LiteSidePanel>

      <LiteSidePanel open={convertOpen} onOpenChange={setConvertOpen} title="Fechar venda da proposta" description="Informe a vigência e a apólice para converter a proposta em venda.">
        {selected ? (
          <div className={form.form}>
            <dl className={form.summary}>
              <div><dt>Proposta</dt><dd>{selected.title}</dd></div>
              <div><dt>Valor fechado</dt><dd className={page.numeric}>{currency.format(Number(selected.totalMonthly))}</dd></div>
            </dl>
            <label className={form.field}>
              <span className={form.label}>Número da apólice ou da proposta na operadora</span>
              <input value={policyNumber} onChange={(event) => setPolicyNumber(event.target.value)} className={form.input} placeholder="Ex.: 8761238712" required />
            </label>
            <label className={form.field}>
              <span className={form.label}>Data de vigência</span>
              <input type="date" value={coverageStartDate} onChange={(event) => setCoverageStartDate(event.target.value)} className={form.input} required />
            </label>
            <div className={form.row}>
              <div className={form.field}>
                <span className={form.label}>Método de pagamento</span>
                <LiteSelect label="Método de pagamento" hideLabel inline value={paymentMethod} onChange={(value) => setPaymentMethod(value as PaymentMethod)} options={[{ value: "boleto", label: "Boleto" }, { value: "debito_automatico", label: "Débito automático" }, { value: "cartao_credito", label: "Cartão de crédito" }, { value: "desconto_folha", label: "Desconto em folha" }, { value: "outro", label: "Outro" }]} />
              </div>
              <div className={form.field}>
                <span className={form.label}>Regra de renovação</span>
                <LiteSelect label="Regra de renovação" hideLabel inline value={renewalType} onChange={(value) => setRenewalType(value as RenewalType)} options={[{ value: "reajuste_operadora", label: "Reajuste da operadora" }, { value: "portabilidade", label: "Portabilidade" }, { value: "manutencao", label: "Manutenção" }, { value: "nova_contratacao", label: "Nova contratação" }]} />
              </div>
            </div>
            <label className={form.field}>
              <span className={form.label}>Preferência de contato para renovação</span>
              <input value={renewalContactPreference} onChange={(event) => setRenewalContactPreference(event.target.value)} className={form.input} />
            </label>
            <label className={form.field}>
              <span className={form.label}>Observações de pós-venda (opcional)</span>
              <textarea value={postSaleNotes} onChange={(event) => setPostSaleNotes(event.target.value)} className={form.textarea} placeholder="Informações para a corretora ou para o faturamento" />
            </label>
            <div className={form.actions}>
              <button type="button" className={page.button} onClick={() => setConvertOpen(false)}>Cancelar</button>
              <button type="button" className={page.primaryButton} onClick={submitConvert} disabled={loading || converting} aria-busy={converting || undefined}><BusyLabel busy={converting} label="Convertendo…">Confirmar venda</BusyLabel></button>
            </div>
            {feedback.convert?.state === "error" ? <ActionNote status={feedback.convert} /> : null}
          </div>
        ) : null}
      </LiteSidePanel>
    </div>
  );
}
