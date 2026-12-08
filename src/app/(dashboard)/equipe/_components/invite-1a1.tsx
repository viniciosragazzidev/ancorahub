"use client";

/**
 * Convidar pessoa 1:1 (28/11/2026, artifact "Equipe", prancheta Convidar): formulário em três seções (dados, cargo e
 * unidade, acesso) com campos de 44px, "Enviar convite" como único primário e, ao lado, os convites pendentes com
 * reenviar e cancelar. A importação por planilha fica no ⋯ do topo, numa gaveta.
 *
 * Mesmas regras e Server Actions de team-invite-lite.tsx (createTeamUserAction, importBrokersAction) e da lista de
 * pessoas (resendInviteAction, revokeInviteAction). Feedback (FEEDBACK.md, nível 1): o botão mostra o envio e só
 * confirma depois do servidor; a falha diz a causa e o que continua valendo, com "Tentar de novo".
 */
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { DotsIcon, PlMenu, PlSheet, initials } from "@/app/(dashboard)/leads/distribuicao/plantao/_components/plantoes-1a1-kit";
import { LiteActionButton, LiteSelect } from "@/components/lite/controls";
import { liteDateFormatter } from "@/components/lite/format/date";
import { ComercialPage, cm } from "@/features/comercial-lite/comercial-kit";
import { formatLeadPhone } from "@/features/leads/format-lead-phone";
import { openWhatsApp } from "@/lib/whatsapp-open";
import { buildWhatsAppWebUrl } from "@/lib/whatsapp-url";
import { cn } from "@/lib/utils";

import { createTeamUserAction, importBrokersAction, resendInviteAction, revokeInviteAction } from "../actions";
import { ActionNote, BusyLabel, useActionStatus } from "./action-status-lite";
import { inviteMessage, type InviteCustomRole } from "./team-invite-lite";
import t from "./team-1a1.module.css";
import x from "./equipe-sec-1a1.module.css";

export type PendingInvite = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  branchName: string | null;
  deliveryStatus: string | null;
  createdAt: string;
  expiresAt: string | null;
};

const JOB_TITLES = [
  { value: "director", label: "Diretor" },
  { value: "manager", label: "Gestor" },
  // Supervisor (02/12/2026): o servidor já aceitava; faltava a opção no cadastro Lite.
  { value: "supervisor", label: "Supervisor" },
  { value: "broker", label: "Corretor" },
  { value: "marketing", label: "Marketing" },
  { value: "plantao", label: "Plantão" },
  { value: "finance_manager", label: "Gerente Financeiro" },
  { value: "finance", label: "Financeiro" },
  { value: "admin_manager", label: "Adm" },
  { value: "operations", label: "Operações" },
  { value: "support", label: "Suporte" },
] as const;
const ROLE_LABELS: Record<string, string> = { director: "Acesso global (direção)", manager: "Gestão da unidade", supervisor: "Supervisão da equipe", broker: "Operação individual" };
const DELIVERY: Record<string, { label: string; tone?: "good" | "warn" }> = {
  sent: { label: "Entregue no WhatsApp", tone: "good" },
  queued: { label: "Na fila do WhatsApp" },
  pending: { label: "Na fila do WhatsApp" },
  failed: { label: "Não saiu no WhatsApp", tone: "warn" },
  not_available: { label: "Sem WhatsApp corporativo", tone: "warn" },
};
const shortDate = liteDateFormatter({ day: "2-digit", month: "2-digit" });

function daysLeft(expiresAt: string | null, now: number) {
  if (!expiresAt) return null;
  const days = Math.ceil((new Date(expiresAt).getTime() - now) / 86_400_000);
  if (days < 0) return "vencido";
  if (days === 0) return "vence hoje";
  return `vence em ${days} ${days === 1 ? "dia" : "dias"}`;
}

export function Invite1a1({ branches, canInviteManager, canInviteDirector = false, canInviteSupervisor = false, customRoles = [], invites, renderedAt }: {
  branches: { id: string; name: string }[];
  canInviteManager: boolean;
  /** Diretor e gestor (02/12/2026): o gestor cria só supervisor e corretor. */
  canInviteSupervisor?: boolean;
  canInviteDirector?: boolean;
  customRoles?: InviteCustomRole[];
  invites: PendingInvite[];
  /** Instante do servidor: "vence em N dias" igual no servidor e no navegador. */
  renderedAt: string;
}) {
  const router = useRouter();
  const [jobTitle, setJobTitle] = useState("broker");
  // Vínculo do corretor (02/12/2026): interno ou externo, escolhido já no convite.
  const [bond, setBond] = useState("");
  const [bondError, setBondError] = useState(false);
  const [codeError, setCodeError] = useState(false);
  const [role, setRole] = useState("broker");
  const [customRoleId, setCustomRoleId] = useState("");
  const [branchId, setBranchId] = useState("");
  const [branchError, setBranchError] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const [created, setCreated] = useState<{ name: string; link: string; whatsapp: string } | null>(null);
  const [csvOpen, setCsvOpen] = useState(false);
  const [removed, setRemoved] = useState<string[]>([]);
  const list = invites.filter((invite) => !removed.includes(invite.id));
  const [busyId, setBusyId] = useState<string | null>(null);
  const [importing, startImport] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);
  const csvRef = useRef<HTMLFormElement>(null);
  const { status, run, fail, clear, confirm } = useActionStatus();
  const now = new Date(renderedAt).getTime();


  const jobOptions = canInviteManager
    ? JOB_TITLES.filter((item) => item.value !== "director" || canInviteDirector)
    : JOB_TITLES.filter((item) => item.value === "broker" || (item.value === "supervisor" && canInviteSupervisor));
  const roleOptions = [
    ...(canInviteDirector ? ["director"] : []),
    ...(canInviteManager && jobTitle !== "director" ? ["manager"] : []),
    ...((canInviteManager || canInviteSupervisor) && jobTitle !== "director" ? ["supervisor"] : []),
    ...(jobTitle !== "manager" && jobTitle !== "director" && jobTitle !== "supervisor" ? ["broker"] : []),
  ].map((value) => ({ value, label: ROLE_LABELS[value]! }));
  const roleLocked = jobTitle === "manager" || jobTitle === "director" || jobTitle === "supervisor" || jobTitle === "broker";

  const chooseJobTitle = (value: string) => {
    setJobTitle(value);
    if (value === "director" || value === "manager" || value === "supervisor" || value === "broker") setRole(value);
  };
  const chooseRole = (value: string) => {
    setRole(value);
    if (value === "director") setJobTitle("director");
    else if (value === "manager" && (jobTitle === "director" || jobTitle === "broker")) setJobTitle("manager");
  };

  async function send() {
    const form = formRef.current;
    if (!form) return { ok: false as const, error: "Formulário indisponível." };
    if (!form.reportValidity()) return { ok: false as const, error: "Preencha nome e telefone.", retryable: false };
    if (!branchId) {
      setBranchError(true);
      return { ok: false as const, error: "Escolha a unidade da pessoa.", retryable: false };
    }
    if (jobTitle === "broker" && !bond) {
      setBondError(true);
      return { ok: false as const, error: "Escolha se o corretor é interno ou externo.", retryable: false };
    }
    if (jobTitle === "broker" && !String(new FormData(form).get("brokerCode") ?? "").trim()) {
      setCodeError(true);
      return { ok: false as const, error: "Informe o código do corretor.", retryable: false };
    }
    const data = new FormData(form);
    const result = await createTeamUserAction({ success: false }, data);
    if (!result.success) return { ok: false as const, error: result.error ?? "Não foi possível criar o acesso." };
    const name = String(data.get("name") ?? "");
    if (result.token) setCreated({ name, link: `${window.location.origin}/onboarding?token=${result.token}`, whatsapp: result.whatsappStatus ?? "not_available" });
    router.refresh();
    return { ok: true as const };
  }

  function resetForm() {
    setCreated(null);
    setCustomRoleId("");
    setBranchId("");
    setJobTitle("broker");
    setRole("broker");
    setFormKey((key) => key + 1);
  }

  function importCsv(data: FormData) {
    clear("import");
    startImport(async () => {
      let result: Awaited<ReturnType<typeof importBrokersAction>>;
      try {
        result = await importBrokersAction({ success: false }, data);
      } catch (error) {
        fail("import", error, { fallback: "Não foi possível importar.", keeps: "Nenhum corretor foi criado.", retry: () => csvRef.current?.requestSubmit() });
        return;
      }
      if (!result.success) {
        fail("import", result.error, { fallback: "Não foi possível importar.", keeps: "Nenhum corretor foi criado.", retry: () => csvRef.current?.requestSubmit() });
        return;
      }
      confirm("import", result.report ? `Importação concluída. ${result.report}` : "Importação concluída");
      csvRef.current?.reset();
      router.refresh();
    });
  }

  function resend(invite: PendingInvite) {
    const data = new FormData();
    data.set("invitationId", invite.id);
    setBusyId(invite.id);
    void run("invites", async () => {
      const result = await resendInviteAction({}, data);
      if (!result.success) return { ok: false as const, error: result.error };
      router.refresh();
      return result;
    }, { done: `Convite reenviado para ${invite.name}`, fallback: "Não deu para reenviar o convite agora.", keeps: "O convite anterior continua valendo." }).finally(() => setBusyId(null));
  }

  function cancel(invite: PendingInvite) {
    const data = new FormData();
    data.set("invitationId", invite.id);
    setBusyId(invite.id);
    void run("invites", async () => {
      const result = await revokeInviteAction({ success: false }, data);
      if (!result.success) return { ok: false as const, error: result.error ?? "Não deu para cancelar o convite." };
      setRemoved((current) => [...current, invite.id]);
      router.refresh();
      return result;
    }, { done: `Convite de ${invite.name} cancelado`, fallback: "Não deu para cancelar o convite agora.", keeps: "O convite continua valendo." }).finally(() => setBusyId(null));
  }

  return (
    <ComercialPage
      title="Convidar pessoa"
      summary={`${canInviteDirector ? "Você pode convidar diretores, gestores e corretores." : "Você pode convidar corretores."} A senha é criada no primeiro acesso.`}
      actions={<PlMenu triggerClassName={t.more} triggerLabel="Mais ações" trigger={<DotsIcon />} items={[{ label: "Importar planilha CSV", onSelect: () => setCsvOpen(true) }]} />}
    >
      <div className={x.twoCols}>
        {created ? (
          <section className={cn(cm.card, x.formCard)} aria-labelledby="convite-criado">
            <div className={x.sec}>
              <div>
                <h2 id="convite-criado" className={x.h2}>Convite criado</h2>
                <p className={x.hint}>O perfil foi criado. Como não usamos senha padrão, a pessoa ativa o acesso pelo link exclusivo.</p>
              </div>
              <span className={cn(cm.badge, created.whatsapp === "sent" || created.whatsapp === "queued" ? cm.bGood : cm.bWarn)} style={{ alignSelf: "flex-start" }}>
                {created.whatsapp === "sent" ? "Convite enviado pelo WhatsApp corporativo" : created.whatsapp === "queued" ? "Convite na fila do WhatsApp corporativo" : "Envie a mensagem de convite manualmente"}
              </span>
              <div className={x.field}>
                <span className={x.label}>Mensagem pronta para WhatsApp</span>
                <p className={x.message}>{inviteMessage(created.name || null, created.link)}</p>
              </div>
            </div>
            <div className={x.formFoot}>
              <div className={x.doneActions}>
                <CopyButton value={inviteMessage(created.name || null, created.link)} label="Copiar mensagem" />
                <CopyButton value={created.link} label="Copiar só o link" />
                <button type="button" className={cn(cm.pill, cm.quiet)} onClick={() => openWhatsApp(buildWhatsAppWebUrl(null, inviteMessage(created.name || null, created.link)))}>Abrir no WhatsApp</button>
              </div>
              <button type="button" className={cn(cm.pill, cm.primary)} onClick={resetForm}>Convidar outra pessoa</button>
            </div>
          </section>
        ) : (
          <form key={formKey} ref={formRef} className={cn(cm.card, x.formCard)} aria-label="Novo convite" onSubmit={(event) => event.preventDefault()}>
            <section className={x.sec} aria-labelledby="convite-dados">
              <div><h2 id="convite-dados" className={x.h2}>Dados</h2><p className={x.hint}>Nome e WhatsApp de quem vai entrar.</p></div>
              <div className={x.grid2}>
                <label className={x.field}><span className={x.label}>Nome</span><input className={x.input} name="name" required autoComplete="name" placeholder="Nome completo" /></label>
                <label className={x.field}><span className={x.label}>Telefone</span><input className={x.input} name="phone" required inputMode="tel" placeholder="(21) 99999-9999" /></label>
                <label className={x.field}>
                  <span className={x.label}>E-mail (opcional)</span>
                  <input className={x.input} name="email" type="email" autoComplete="email" placeholder="nome@empresa.com.br" />
                  <span className={x.fieldHint}>Se ficar vazio, a pessoa define o e-mail ao abrir o convite.</span>
                </label>
                <label className={x.field}><span className={x.label}>CPF (opcional)</span><input className={x.input} name="cpf" inputMode="numeric" placeholder="000.000.000-00" /></label>
              </div>
            </section>
            <section className={x.sec} aria-labelledby="convite-cargo">
              <div><h2 id="convite-cargo" className={x.h2}>Cargo e unidade</h2><p className={x.hint}>Onde a pessoa vai trabalhar.</p></div>
              <div className={x.grid2}>
                <div className={x.field}>
                  <LiteSelect label="Cargo" value={jobTitle} onChange={chooseJobTitle} options={jobOptions.map((item) => ({ value: item.value, label: item.label }))} />
                  <input type="hidden" name="jobTitle" value={jobTitle} />
                </div>
                <div className={x.field}>
                  <LiteSelect label="Unidade" value={branchId} placeholder="Selecione a unidade" onChange={(value) => { setBranchId(value); setBranchError(false); }} options={branches.map((branch) => ({ value: branch.id, label: branch.name }))} />
                  <input type="hidden" name="branchId" value={branchId} />
                  {branchError ? <span className={x.error} role="alert">Escolha a unidade da pessoa.</span> : null}
                </div>
                {jobTitle === "broker" ? (
                  <div className={x.field}>
                    <LiteSelect label="Vínculo" value={bond} placeholder="Interno ou externo" onChange={(value) => { setBond(value); setBondError(false); }} options={[{ value: "interno", label: "Interno" }, { value: "externo", label: "Externo" }]} />
                    <input type="hidden" name="bond" value={bond} />
                    {bondError ? <span className={x.error} role="alert">Escolha se o corretor é interno ou externo.</span> : null}
                  </div>
                ) : null}
                {jobTitle === "broker" ? (
                  <label className={x.field}>
                    <span className={x.label}>Código do corretor</span>
                    <input className={x.input} name="brokerCode" autoComplete="off" inputMode="numeric" pattern="[0-9]{1,5}" title="Só números, até 5" placeholder="Ex.: 86" required aria-invalid={codeError || undefined} onChange={() => setCodeError(false)} />
                    {codeError ? <span className={x.error} role="alert">Informe o código do corretor.</span> : <span className={x.fieldHint}>Só números. Vai para o fim do nome, como em Rafael Souza 86.</span>}
                  </label>
                ) : null}
              </div>
            </section>
            <section className={x.sec} aria-labelledby="convite-acesso">
              <div><h2 id="convite-acesso" className={x.h2}>Acesso</h2><p className={x.hint}>O que a pessoa pode ver e fazer no CRM.</p></div>
              <div className={x.grid2}>
                <div className={x.field}>
                  {roleLocked ? (
                    <>
                      <span className={x.label}>Perfil de acesso</span>
                      <span className={x.locked}>{ROLE_LABELS[role] ?? role}</span>
                      {jobTitle === "broker" ? <span className={x.fieldHint}>Corretor usa operação individual automaticamente.</span> : null}
                    </>
                  ) : (
                    <LiteSelect label="Perfil de acesso" value={role} onChange={chooseRole} options={roleOptions} />
                  )}
                  <input type="hidden" name="role" value={role} />
                </div>
                {customRoles.length > 0 && jobTitle !== "director" ? (
                  <div className={x.field}>
                    <LiteSelect label="Cargo personalizado (opcional)" value={customRoleId} onChange={setCustomRoleId} placeholder="Nenhum cargo personalizado" options={[{ value: "", label: "Nenhum cargo personalizado" }, ...customRoles.map((item) => ({ value: item.id, label: item.name }))]} />
                    <input type="hidden" name="customRoleId" value={customRoleId} />
                  </div>
                ) : null}
              </div>
            </section>
            <div className={x.formFoot}>
              <span className={x.footNote}>O link de ativação vai pelo WhatsApp corporativo.</span>
              <LiteActionButton
                busyLabel="Enviando…"
                doneLabel="Convite enviado"
                keeps="O que você preencheu continua aqui."
                errorFallback="Não foi possível criar o acesso."
                buttonClassName={cn(cm.pill, cm.primary, x.submit)}
                onAction={send}
              >
                Enviar convite
              </LiteActionButton>
            </div>
          </form>
        )}

        <section className={cm.card} aria-labelledby="convites-pendentes">
          <div className={x.ch}>
            <h2 id="convites-pendentes" className={x.h2}>Convites pendentes</h2>
            <span className={cm.badge}>{list.length}</span>
          </div>
          <div className={t.noteRow}><ActionNote status={status.invites} /></div>
          {list.length === 0 ? <p className={x.empty}>Nenhum convite esperando o primeiro acesso.</p> : list.map((invite) => {
            const delivery = invite.deliveryStatus ? DELIVERY[invite.deliveryStatus] : undefined;
            const left = daysLeft(invite.expiresAt, now);
            return (
              <div key={invite.id} className={x.inv}>
                <div className={t.who}>
                  <span className={t.av} aria-hidden="true">{initials(invite.name)}</span>
                  <span className={t.whoText}>
                    <span className={cm.t1}>{invite.name}</span>
                    <span className={cm.sub}>{[invite.phone ? formatLeadPhone(invite.phone) : invite.email, invite.branchName].filter(Boolean).join(" · ") || "Sem contato informado"}</span>
                  </span>
                </div>
                <div className={x.meta}>
                  {delivery ? <span className={cn(cm.badge, delivery.tone === "good" ? cm.bGood : delivery.tone === "warn" ? cm.bWarn : undefined)}>{delivery.label}</span> : null}
                  <span>Enviado em {shortDate.format(new Date(invite.createdAt))}{left ? ` · ${left}` : ""}</span>
                </div>
                <div className={x.acts}>
                  <button type="button" className={cn(cm.pill, cm.quiet)} disabled={busyId === invite.id} onClick={() => resend(invite)}>
                    <BusyLabel busy={busyId === invite.id && status.invites?.state === "busy"} label="Enviando…">Reenviar</BusyLabel>
                  </button>
                  <button type="button" className={cn(cm.pill, x.ghost)} disabled={busyId === invite.id} onClick={() => cancel(invite)}>Cancelar convite</button>
                </div>
              </div>
            );
          })}
        </section>
      </div>

      <PlSheet
        open={csvOpen}
        onOpenChange={setCsvOpen}
        title="Importar planilha"
        description="Cada corretor entra como pendente e recebe o convite de primeiro acesso pela fila do WhatsApp oficial."
        footer={<button type="submit" form="convite-csv" className={cn(cm.pill, cm.primary)} disabled={importing}><BusyLabel busy={importing} label="Importando…">Importar corretores</BusyLabel></button>}
      >
        <form id="convite-csv" ref={csvRef} action={importCsv} className={x.field}>
          <label className={x.field}>
            <span className={x.label}>Arquivo CSV (.csv)</span>
            <input className={x.file} name="file" type="file" accept=".csv" required disabled={importing} />
          </label>
          <ol className={x.steps}>
            <li>O cabeçalho obrigatório é nome, telefone.</li>
            <li>E-mail, CPF e unidade são opcionais. Sem e-mail, o corretor define no primeiro acesso.</li>
          </ol>
          <ActionNote status={status.import} />
        </form>
      </PlSheet>
    </ComercialPage>
  );
}

/** Copiar (nível 0): o botão vira "Copiado" por 1,6 s; se a área de transferência recusar, diz isso no lugar. */
function CopyButton({ value, label }: { value: string; label: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<number | null>(null);
  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); }, []);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setState("copied");
    } catch {
      setState("failed");
    }
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState("idle"), 1600);
  }
  return (
    <button type="button" className={cn(cm.pill, cm.quiet)} onClick={() => void copy()}>
      <span role="status">{state === "copied" ? "Copiado" : state === "failed" ? "Não deu para copiar" : label}</span>
    </button>
  );
}
