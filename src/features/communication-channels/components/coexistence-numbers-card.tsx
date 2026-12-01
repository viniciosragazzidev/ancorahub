"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { toast } from "@/components/ui/sonner";
import { Switch } from "@/components/ui/switch";

import { previewChannelRecoveryAction, qualifyRecoveredLeadsAction, retryCoexistenceSyncAction, runChannelRecoveryAction, saveChannelLeadIntakeAction } from "../actions";
import { defaultChannelLeadLabel, type ChannelLeadIntake } from "../channel-lead-intake";
import { formatSilence, isChannelSilent, silentMinutes } from "../channel-watch-core";
import { MetaEmbeddedSignupCard } from "./meta-embedded-signup-card";

export type CoexistenceChannel = {
  id: string;
  displayPhoneNumber: string | null;
  verifiedName: string | null;
  status: string;
  activatedAt: Date | null;
  lastWebhookAt: Date | null;
  syncStatus: string | null;
  syncError: string | null;
  leadIntake?: ChannelLeadIntake;
};

/** Meta accepts the one-time sync only within 24h of onboarding. */
const SYNC_WINDOW_MS = 24 * 60 * 60 * 1000;

const SYNC_LABEL: Record<string, string> = {
  pending: "Sincronização não pedida",
  requested: "Contatos e histórico pedidos à Meta",
  done: "Histórico recebido",
  failed: "Sincronização falhou",
};

function formatDateTime(value: Date | null) {
  return value ? new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(new Date(value)) : "—";
}

/** Valor de um campo datetime-local (hora local do navegador). */
function toLocalInput(value: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}T${pad(value.getHours())}:${pad(value.getMinutes())}`;
}

/**
 * Recuperar contatos: quem escreveu primeiro para o número desde o início escolhido e não virou lead (número sem
 * sinal, histórico recebido ao reconectar) entra agora na fila da entrada de leads. Com a IA ligada no número, ela
 * começa a conversa (mensagem livre nas 24 h, template depois); "Qualificar recuperados" faz o mesmo com os que já
 * entraram com a IA desligada e o corretor ainda não atendeu.
 */
function RecoverContacts({ channel, intakeReady, aiQualification }: { channel: CoexistenceChannel; intakeReady: boolean; aiQualification: boolean }) {
  const router = useRouter();
  const [since, setSince] = useState(() => toLocalInput(new Date(Date.now() - 2 * 24 * 60 * 60 * 1000)));
  const [preview, setPreview] = useState<{ candidates: number; queueName: string | null } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const sinceIso = () => new Date(since).toISOString();
  const check = () => startTransition(async () => {
    setMessage(null);
    setPreview(null);
    const result = await previewChannelRecoveryAction({ channelId: channel.id, since: sinceIso() }).catch(() => ({ success: false as const, error: "Não deu para contar agora. Tente de novo." }));
    if (!result.success) {
      setMessage(result.error);
      return;
    }
    setPreview({ candidates: result.candidates, queueName: result.queueName });
    if (!result.candidates) setMessage("Nenhum contato novo sem lead nesse período. Se o número acabou de reconectar, espere o histórico chegar e confira de novo.");
  });
  const run = () => startTransition(async () => {
    setMessage(null);
    const result = await runChannelRecoveryAction({ channelId: channel.id, since: sinceIso() }).catch(() => ({ success: false as const, error: "Não deu para recuperar agora. Os contatos continuam guardados. Tente de novo." }));
    if (!result.success) {
      setMessage(result.error);
      return;
    }
    setPreview(null);
    setMessage(result.message);
    toast.success(result.message);
    router.refresh();
  });
  const qualify = () => startTransition(async () => {
    setMessage(null);
    const result = await qualifyRecoveredLeadsAction({ channelId: channel.id, since: sinceIso() }).catch(() => ({ success: false as const, error: "Não deu para começar agora. Os leads continuam na fila. Tente de novo." }));
    if (!result.success) {
      setMessage(result.error);
      return;
    }
    setMessage(result.message);
    toast.success(result.message);
    router.refresh();
  });
  return (
    <section className="grid gap-3 rounded-lg border border-border p-3" aria-label="Recuperar contatos">
      <div className="grid gap-0.5">
        <p className="text-sm font-medium">Recuperar contatos</p>
        <p className="text-xs leading-4 text-muted-foreground">Quem escreveu primeiro para este número desde o início abaixo e não virou lead (por exemplo, enquanto o número estava sem sinal). Entram na fila da entrada de leads; com a Qualificação pela IA ligada, a IA começa a conversa (mensagem livre para quem escreveu nas últimas 24 h, template aprovado para o resto, regra da Meta). No número do aplicativo, o histórico chega depois de reconectar e aceitar o compartilhamento de conversas.</p>
      </div>
      <label className="grid gap-1.5 text-sm">
        <span>Desde</span>
        <Input type="datetime-local" value={since} onChange={(event) => { setSince(event.target.value); setPreview(null); setMessage(null); }} aria-label="Desde" />
      </label>
      {!intakeReady ? <p className="text-xs text-muted-foreground">Ligue a entrada de leads, escolha a fila e salve antes de recuperar.</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={pending || !since || !intakeReady} onClick={check}>{pending && !preview ? "Contando…" : "Ver quantos"}</Button>
        {preview && preview.candidates > 0 ? (
          <Button type="button" variant="outline" disabled={pending} onClick={run}>
            {pending ? "Recuperando…" : `Criar ${preview.candidates} ${preview.candidates === 1 ? "lead" : "leads"}${preview.queueName ? ` na ${preview.queueName}` : ""}`}
          </Button>
        ) : null}
        {aiQualification ? <Button type="button" variant="outline" disabled={pending || !since || !intakeReady} onClick={qualify}>Qualificar recuperados com a IA</Button> : null}
      </div>
      {message ? <p role="status" className="text-xs leading-4 text-muted-foreground">{message}</p> : null}
    </section>
  );
}

/** "Entrada de leads" of one number: new contacts become leads with this origin, in this queue. */
function LeadIntakeSheet({ channel, queues, adAccountNames, onClose }: { channel: CoexistenceChannel; queues: { id: string; name: string }[]; adAccountNames: string[]; onClose: () => void }) {
  const router = useRouter();
  const current = channel.leadIntake;
  const [enabled, setEnabled] = useState(current?.enabled ?? false);
  const [queueId, setQueueId] = useState(current?.queueId ?? "");
  // The number itself is the default origin, so a number without ads has one to save; ad accounts are options.
  const defaultLabel = defaultChannelLeadLabel(channel.displayPhoneNumber);
  const [label, setLabel] = useState(current?.label ?? defaultLabel);
  const [aiQualification, setAiQualification] = useState(current?.aiQualification ?? false);
  const [pending, startTransition] = useTransition();
  const labels = Array.from(new Set([defaultLabel, ...(current?.label ? [current.label] : []), ...adAccountNames.map((name) => `Anúncios ${name}`)]));
  const save = () => startTransition(async () => {
    try {
      const result = await saveChannelLeadIntakeAction({ channelId: channel.id, enabled, queueId: queueId || null, label: label || null, aiQualification });
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      toast.success(enabled ? "Contatos novos deste número passam a entrar como lead." : "Entrada de leads desligada para este número.");
      router.refresh();
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar.");
    }
  });
  return (
    <>
      <SheetBody contentClassName="grid grid-cols-[minmax(0,1fr)] gap-4">
        <p className="rounded-lg border border-border bg-muted/30 p-3 text-xs leading-5 text-muted-foreground">
          Para o número que recebe contatos novos, com ou sem anúncios. Quem escreve pela primeira vez vira lead nesta fila, com a origem abaixo. Se o número divulga anúncios, quem clica na campanha entra pela regra dela. Quem já conversava com o número antes da conexão, corretores e clientes não viram lead.
        </p>
        <label className="flex items-center justify-between gap-3 rounded-lg border border-border p-3 text-sm">
          <span>Contatos novos viram lead</span>
          <Switch checked={enabled} onCheckedChange={(checked) => setEnabled(checked === true)} aria-label="Contatos novos viram lead" />
        </label>
        <label className="flex items-center justify-between gap-3 rounded-lg border border-border p-3 text-sm">
          <span className="grid gap-0.5">
            <span>Qualificação pela IA</span>
            <span className="text-xs leading-4 text-muted-foreground">Desligada: o CRM só recebe os leads e as mensagens deste número e distribui; a IA não conversa com eles (a automação do aplicativo continua).</span>
          </span>
          <Switch checked={aiQualification} onCheckedChange={(checked) => setAiQualification(checked === true)} aria-label="Qualificação pela IA" />
        </label>
        <div className="grid gap-1.5">
          <p className="text-sm font-medium">Fila</p>
          <Select value={queueId} onValueChange={(value) => setQueueId((value as string) ?? "")}>
            <SelectTrigger aria-label="Fila"><SelectValue>{queues.find((queue) => queue.id === queueId)?.name ?? "Escolha a fila"}</SelectValue></SelectTrigger>
            <SelectContent>{queues.map((queue) => <SelectItem key={queue.id} value={queue.id}>{queue.name}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="grid gap-1.5">
          <p className="text-sm font-medium">Origem no lead</p>
          <Select value={label} onValueChange={(value) => setLabel((value as string) ?? "")}>
            <SelectTrigger aria-label="Origem"><SelectValue>{label || "Escolha a origem"}</SelectValue></SelectTrigger>
            <SelectContent>{labels.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <RecoverContacts channel={channel} intakeReady={Boolean(current?.enabled && current.queueId)} aiQualification={Boolean(current?.aiQualification)} />
      </SheetBody>
      <SheetFooter>
        <Button type="button" disabled={pending} onClick={save}>{pending ? "Salvando…" : "Salvar entrada de leads"}</Button>
      </SheetFooter>
    </>
  );
}

export function CoexistenceNumbersCard({ channels, appId, configId, canConnect, queues = [], adAccountNames = [] }: { channels: CoexistenceChannel[]; appId: string | null; configId: string | null; canConnect: boolean; queues?: { id: string; name: string }[]; adAccountNames?: string[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<string | null>(null);
  const [intakeFor, setIntakeFor] = useState<CoexistenceChannel | null>(null);

  const retry = (channelId: string) => startTransition(async () => {
    setFeedback(null);
    try {
      const result = await retryCoexistenceSyncAction(channelId);
      setFeedback(result.status === "failed" ? "A Meta recusou a sincronização. Veja o motivo abaixo do número." : "Sincronização pedida à Meta.");
      router.refresh();
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Não foi possível pedir a sincronização.");
    }
  });

  return (
    <Card className="border-border bg-card shadow-none">
      <CardHeader>
        <CardTitle>Números no aplicativo WhatsApp Business</CardTitle>
        <CardDescription className="mt-1">
          Coexistência: o número continua no aplicativo do celular e também recebe e responde pelo CRM. Os avisos e templates continuam saindo do número oficial principal.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        {channels.length ? (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {channels.map((channel) => {
              const withinWindow = channel.activatedAt ? Date.now() - new Date(channel.activatedAt).getTime() < SYNC_WINDOW_MS : false;
              const canRetry = canConnect && withinWindow && (channel.syncStatus === "failed" || channel.syncStatus === "pending");
              const intake = channel.leadIntake;
              const queueName = intake?.queueId ? queues.find((queue) => queue.id === intake.queueId)?.name : null;
              const lastEventAt = channel.lastWebhookAt ? new Date(channel.lastWebhookAt) : null;
              const silent = channel.status === "active" && isChannelSilent(lastEventAt, new Date());
              return (
                <li key={channel.id} className="flex flex-col gap-2 p-3 text-sm sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <p className="font-medium text-foreground">{channel.displayPhoneNumber ?? "Número sem identificação"}{channel.verifiedName ? <span className="text-muted-foreground"> · {channel.verifiedName}</span> : null}</p>
                    <p className="text-xs text-muted-foreground">Conectado em {formatDateTime(channel.activatedAt)} · último evento {formatDateTime(channel.lastWebhookAt)}</p>
                    <p className="text-xs text-muted-foreground">{SYNC_LABEL[channel.syncStatus ?? "pending"] ?? channel.syncStatus}</p>
                    {channel.syncError ? <p className="text-xs text-muted-foreground">{channel.syncError}</p> : null}
                    <p className="text-xs text-muted-foreground">Entrada de leads: {intake?.enabled ? `ligada → ${queueName ?? "fila removida"}${intake.label ? ` · ${intake.label}` : ""}` : "só quem clica no anúncio"} · IA {intake?.aiQualification ? "conversa com os leads" : "não conversa"}</p>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {silent ? (
                      <Badge variant="warning" title="Sem mensagens no CRM por mais tempo que o normal. Reconecte o número no aplicativo e depois recupere os contatos em Entrada de leads.">
                        Sem sinal há {formatSilence(silentMinutes(lastEventAt, new Date()) ?? 0)}
                      </Badge>
                    ) : (
                      <Badge variant={channel.status === "active" ? "default" : "secondary"}>{channel.status === "active" ? "Ativo" : "Inativo"}</Badge>
                    )}
                    {canConnect ? <Button variant="outline" size="sm" onClick={() => setIntakeFor(channel)}>Entrada de leads</Button> : null}
                    {canRetry ? <Button variant="outline" size="sm" disabled={pending} onClick={() => retry(channel.id)}>Sincronizar de novo</Button> : null}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Nenhum número do aplicativo conectado.</p>
        )}
        {feedback ? <p role="status" className="text-sm text-muted-foreground">{feedback}</p> : null}
        {canConnect && appId && configId ? <MetaEmbeddedSignupCard appId={appId} configId={configId} mode="coexistence" /> : null}
      </CardContent>
      <Sheet open={Boolean(intakeFor)} onOpenChange={(open) => { if (!open) setIntakeFor(null); }}>
        <SheetContent className="data-[side=right]:w-[min(100vw-1rem,32rem)]">
          {intakeFor ? (
            <>
              <SheetHeader>
                <SheetTitle>Entrada de leads · {intakeFor.displayPhoneNumber}</SheetTitle>
                <SheetDescription>Quem escreve para este número e ainda não é lead nem cliente.</SheetDescription>
              </SheetHeader>
              <LeadIntakeSheet key={intakeFor.id} channel={intakeFor} queues={queues} adAccountNames={adAccountNames} onClose={() => setIntakeFor(null)} />
            </>
          ) : null}
        </SheetContent>
      </Sheet>
    </Card>
  );
}
