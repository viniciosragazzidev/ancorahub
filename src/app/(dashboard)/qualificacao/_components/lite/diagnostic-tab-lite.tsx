"use client";

/**
 * "Conectividade" (Crescimento · Configurar IA, 29/11/2026): cópia 1:1 do artifact
 * https://claude.ai/artifact/5672ATuAL4L13uK6Q6Jkhn#artboard-Conectividade. A saúde da conexão numa faixa, os dados do
 * número oficial e o envio de teste numa gaveta (a mesma ação de antes, com o resultado da Meta na própria gaveta).
 */
import { useState, type FormEvent, type ReactNode } from "react";

import { PlSheet } from "@/app/(dashboard)/leads/distribuicao/plantao/_components/plantoes-1a1-kit";
import { cm } from "@/features/comercial-lite/comercial-kit";
import { sendWhatsAppTestMessageAction } from "@/features/ai-qualification/actions";
import type { SendWhatsAppTestMessageResult, WhatsAppConnectionDiagnostic } from "@/features/ai-qualification/whatsapp-diagnostic-service";
import { normalizeActionError } from "@/lib/feedback/action-error";
import { useFeedback } from "@/lib/feedback/use-feedback";
import { cn } from "@/lib/utils";

import { Card, cf, Strip } from "../configurar/configurar-kit";
import { BusyLabel } from "./action-status-lite";

const WHEN = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

function when(value: string | Date | null | undefined) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : WHEN.format(date).replace(",", " às");
}

function Pill({ tone, children }: { tone?: "good" | "warn"; children: ReactNode }) {
  return <span className={cn(cf.statBadge, tone === "good" && cm.bGood, tone === "warn" && cm.bWarn)}>{tone === "good" ? <span className={cf.dot} aria-hidden="true" /> : null}{children}</span>;
}

export function connectivitySummary(diagnostic: WhatsAppConnectionDiagnostic) {
  return diagnostic.channelConnected
    ? `WhatsApp oficial conectado${diagnostic.officialNumber ? ` · ${diagnostic.officialNumber}` : ""}`
    : "WhatsApp oficial desconectado";
}

export function DiagnosticTabLite({ diagnostic, testOpen, onTestOpen }: { diagnostic: WhatsAppConnectionDiagnostic; testOpen: boolean; onTestOpen: (open: boolean) => void }) {
  const tokenDetail = diagnostic.tokenStatus === "valid"
    ? diagnostic.tokenExpirationDays ? `vence em ${diagnostic.tokenExpirationDays} dias` : "sem data de vencimento"
    : "configure em Integrações";
  const lastIn = when(diagnostic.lastMessageReceivedAt);
  const lastOut = when(diagnostic.lastMessageSentAt);
  return (
    <>
      <Strip label="Saúde da conexão" items={[
        { label: "Canal", value: <Pill tone={diagnostic.channelConnected ? "good" : "warn"}>{diagnostic.channelConnected ? "Conectado" : "Desconectado"}</Pill>, detail: "API oficial da Meta" },
        { label: "Webhook", value: <Pill tone={diagnostic.webhookStatus === "active" ? "good" : undefined}>{diagnostic.webhookStatus === "active" ? "Ativo" : "Não configurado"}</Pill>, detail: diagnostic.webhookStatus === "active" ? "recebendo mensagens" : "sem receber mensagens" },
        { label: "Token da API", value: <Pill tone={diagnostic.tokenStatus === "valid" ? "good" : undefined}>{diagnostic.tokenStatus === "valid" ? "Válido" : "Não configurado"}</Pill>, detail: tokenDetail },
        { label: "Latência média", value: `${diagnostic.averageLatencyMs.toLocaleString("pt-BR")} ms`, detail: "do envio à Meta" },
      ]} />

      <Card id="diag-number-title" title="Número oficial" description="Dados da conta do WhatsApp Business na Meta.">
        <div className={cf.cb}>
          <dl className={cn(cm.dl, cm.num)} style={{ gridTemplateColumns: "160px 1fr" }}>
            <dt>Número</dt><dd className={cf.mono}>{diagnostic.officialNumber ?? "Não configurado"}</dd>
            <dt>Nome exibido</dt><dd>{diagnostic.displayName ?? "Não configurado"}</dd>
            <dt>Phone Number ID</dt><dd className={cf.mono}>{diagnostic.phoneNumberId ?? "Não configurado"}</dd>
            <dt>Última recebida</dt><dd>{lastIn ?? <span className={cm.muted}>Sem registro</span>}</dd>
            <dt>Última enviada</dt><dd>{lastOut ?? <span className={cm.muted}>Sem registro</span>}</dd>
            {diagnostic.lastError ? <><dt>Último erro</dt><dd>{diagnostic.lastError}</dd></> : null}
          </dl>
        </div>
      </Card>

      <TestMessageSheet open={testOpen} onOpenChange={onTestOpen} />
    </>
  );
}

const TYPES = [
  { value: "free_text", label: "Texto livre (janela de 24 h)" },
  { value: "approved_template", label: "Template oficial aprovado" },
  { value: "internal_test", label: "Teste interno de diagnóstico" },
] as const;

function TestMessageSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const fire = useFeedback();
  const [phone, setPhone] = useState("");
  const [type, setType] = useState<(typeof TYPES)[number]["value"]>("free_text");
  const [text, setText] = useState("Teste de conexão do WhatsApp AncoraHub.");
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<SendWhatsAppTestMessageResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const send = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!phone.trim()) {
      fire("error");
      setError("Informe um número de telefone de teste.");
      return;
    }
    setSending(true);
    setError(null);
    fire("tap");
    try {
      const next = await sendWhatsAppTestMessageAction({ destinationNumber: phone, messageType: type, messageText: text });
      setResult(next);
      fire(next.acceptedByMeta ? "confirm" : "error");
    } catch (failure) {
      fire("error");
      setError(`${normalizeActionError(failure, "Não foi possível iniciar o teste de WhatsApp.").cause} Confira se o número oficial está ativo na Cloud API.`);
    } finally {
      setSending(false);
    }
  };

  return (
    <PlSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Mensagem de teste"
      description="Envia pelo número oficial, com rastreio de entrega e custo estimado."
      footer={(
        <button type="submit" form="whatsapp-test-form" className={cn(cm.pill, cm.primary)} style={{ flex: 1 }} disabled={sending} aria-busy={sending || undefined}>
          <BusyLabel busy={sending} label="Enviando…">Enviar teste</BusyLabel>
        </button>
      )}
    >
      <form id="whatsapp-test-form" className={cf.blk} onSubmit={send}>
        <label className={cf.field}>
          <span className={cf.label}>Número de destino</span>
          <input className={cn(cf.input, cm.num)} value={phone} inputMode="tel" placeholder="+55 21 99999-9999" onChange={(event) => setPhone(event.target.value)} />
          <span className={cf.hint}>Para números do Brasil, o +55 entra sozinho.</span>
        </label>
        <label className={cf.field}>
          <span className={cf.label}>Tipo</span>
          <select className={cf.select} value={type} onChange={(event) => setType(event.target.value as typeof type)}>
            {TYPES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </label>
        <label className={cf.field}>
          <span className={cf.label}>Mensagem</span>
          <textarea className={cf.textarea} style={{ minHeight: 88 }} value={text} onChange={(event) => setText(event.target.value)} />
        </label>
        {error ? (
          <div className={cf.acts}>
            <p role="alert" className={cn(cf.note, cf.noteWarn)} style={{ flex: 1 }}>{error}</p>
            {phone.trim() ? <button type="button" className={cn(cm.pill, cm.quiet)} onClick={() => void send()}>Tentar de novo</button> : null}
          </div>
        ) : null}
      </form>
      {result ? (
        <div className={cf.blk} role="status">
          <h3 className={cf.blkTitle}><span className={cn(cm.badge, result.acceptedByMeta ? cm.bGood : cf.bad)}>{result.acceptedByMeta ? "Aceita pela Meta" : "Mensagem não enviada"}</span></h3>
          <dl className={cn(cm.dl, cm.num)} style={{ gridTemplateColumns: "130px 1fr" }}>
            <dt>{result.acceptedByMeta ? "ID Meta" : "Referência"}</dt><dd className={cf.mono}>{result.messageId}</dd>
            <dt>Status inicial</dt><dd>{result.initialStatus}</dd>
            <dt>Custo estimado</dt><dd>{result.estimatedCostBrl.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</dd>
            <dt>Destino</dt><dd className={cf.mono}>{result.maskedDestination}</dd>
          </dl>
          {!result.acceptedByMeta && result.errorReason ? <p className={cn(cf.note, cf.noteWarn)}>{result.errorReason}</p> : null}
          {result.acceptedByMeta ? <p className={cf.hint}>A entrega ao destinatário é confirmada pelo status da conversa.</p> : null}
        </div>
      ) : null}
    </PlSheet>
  );
}
