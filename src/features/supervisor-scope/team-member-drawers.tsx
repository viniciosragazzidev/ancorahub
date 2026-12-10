"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Link2, UserPlus } from "@/components/icons";

import { createTeamUserAction, updateLiteBrokerContactAction, type TeamActionState } from "@/app/(dashboard)/equipe/actions";
import { PlSheet } from "@/app/(dashboard)/leads/distribuicao/plantao/_components/plantoes-1a1-kit";
import { toast } from "@/components/ui/sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { generateSignupLinkAction } from "./signup-link-action";
import s from "./team-edit-drawer.module.css";

export type EditableMember = { id: string; name: string; email: string | null; phone: string | null; cpf: string | null; brokerCode: string | null };

type Form = { name: string; email: string; phone: string; cpf: string; brokerCode: string };

function Field({ label, value, onChange, type = "text", hint, required = false }: { label: string; value: string; onChange: (value: string) => void; type?: string; hint?: string; required?: boolean }) {
  return (
    <label className={s.label}>
      {label}
      <input className={s.input} type={type} value={value} required={required} onChange={(event) => onChange(event.target.value)} />
      {hint ? <span className={s.rowHint}>{hint}</span> : null}
    </label>
  );
}

function MemberFields({ form, set }: { form: Form; set: (patch: Partial<Form>) => void }) {
  return (
    <section className={s.card} aria-label="Dados do corretor">
      <Field label="Nome completo" value={form.name} onChange={(name) => set({ name })} required />
      <Field label="E-mail" type="email" value={form.email} onChange={(email) => set({ email })} hint="O acesso ao CRM chega neste e-mail." />
      <Field label="WhatsApp" type="tel" value={form.phone} onChange={(phone) => set({ phone })} required />
      <Field label="CPF" value={form.cpf} onChange={(cpf) => set({ cpf })} hint="Opcional. Só os 11 números." />
      <Field label="Código do corretor" value={form.brokerCode} onChange={(brokerCode) => set({ brokerCode })} hint="Opcional. Em branco, o CRM gera um." />
    </section>
  );
}

type Bond = "" | "interno" | "externo";

/** Vínculo do corretor (02/12/2026): interno ou externo, escolhido já no cadastro, como no app simples. */
function BondField({ value, onChange }: { value: Bond; onChange: (value: Bond) => void }) {
  return (
    <section className={s.card} aria-label="Vínculo">
      <span className={s.label}>Vínculo</span>
      <div className={s.segment} role="group" aria-label="Vínculo do corretor">
        {(["interno", "externo"] as const).map((option) => (
          <button key={option} type="button" className={s.segmentOption} aria-pressed={value === option} onClick={() => onChange(option)}>
            {option === "interno" ? "Interno" : "Externo"}
          </button>
        ))}
      </div>
      <span className={s.rowHint}>Obrigatório. Interno é da casa; externo trabalha como parceiro.</span>
    </section>
  );
}

export function SignupLinkButton() {
  const [open, setOpen] = useState(false);
  const [bond, setBond] = useState<Bond>("");
  const [url, setUrl] = useState("");
  const [pending, startTransition] = useTransition();
  function generate() {
    startTransition(async () => {
      try {
        const result = await generateSignupLinkAction(bond);
        if (!result.url) {
          toast.error(result.error);
          return;
        }
        setUrl(new URL(result.url, window.location.origin).href);
      } catch {
        toast.error("Não foi possível gerar o link. Confira sua permissão e tente novamente.");
      }
    });
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link copiado.");
    } catch {
      toast.error("Selecione o link e copie manualmente.");
    }
  }
  return <>
    <Button type="button" variant="outline" onClick={() => setOpen(true)}><Link2 aria-hidden="true" />Link de cadastro</Button>
    <PlSheet open={open} onOpenChange={setOpen} title="Link de cadastro"
      description="Envie para os corretores. Quem concluir o cadastro entra na sua unidade e equipe. O link vale por 72 horas e serve para vários corretores."
      footer={<div className={s.foot}>{url
        ? <><Button variant="outline" onClick={() => { setUrl(""); setBond(""); }}>Novo link</Button><Button onClick={copy}>Copiar link</Button></>
        : <Button disabled={!bond || pending} onClick={generate}>{pending ? "Gerando…" : "Gerar link"}</Button>}</div>}>
      <div className={s.body}>{url
        ? <label className={s.label}>Link para os corretores<Input readOnly value={url} onFocus={(event) => event.target.select()} /></label>
        : <fieldset disabled={pending}><BondField value={bond} onChange={setBond} /></fieldset>}</div>
    </PlSheet>
  </>;
}

/**
 * Novo corretor (1/12/2026, versão completa do supervisor): cadastra um corretor que ainda não tem acesso, já na
 * equipe e na unidade do supervisor. Mesma ação do cadastro de hoje; o convite sai pelo WhatsApp e e-mail.
 */
export function NewMemberButton({ branchId }: { branchId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<Form>({ name: "", email: "", phone: "", cpf: "", brokerCode: "" });
  const [bond, setBond] = useState<Bond>("");
  const [pending, startTransition] = useTransition();
  const set = (patch: Partial<Form>) => setForm((current) => ({ ...current, ...patch }));
  const save = () => startTransition(async () => {
    if (!bond) {
      toast.error("Escolha se o corretor é interno ou externo.");
      return;
    }
    const data = new FormData();
    data.set("bond", bond);
    data.set("name", form.name);
    data.set("email", form.email);
    data.set("phone", form.phone);
    data.set("cpf", form.cpf);
    data.set("brokerCode", form.brokerCode);
    data.set("role", "broker");
    data.set("jobTitle", "broker");
    data.set("branchId", branchId);
    const result = await createTeamUserAction({}, data).catch((): TeamActionState => ({ success: false, error: "Não deu para cadastrar agora. Nada foi alterado. Tente de novo." }));
    if (!result.success) {
      toast.error(result.error ?? "Não deu para cadastrar agora. Tente de novo.");
      return;
    }
    toast.success(result.whatsappStatus === "sent" || result.whatsappStatus === "queued"
      ? `${form.name} entrou na equipe. O convite de acesso saiu pelo WhatsApp.`
      : `${form.name} entrou na equipe. Envie o convite de acesso pelo perfil do corretor.`);
    setForm({ name: "", email: "", phone: "", cpf: "", brokerCode: "" });
    setBond("");
    setOpen(false);
    router.refresh();
  });
  return (
    <>
      <button type="button" className={s.quiet} style={{ alignSelf: "center", minHeight: 44, padding: "0 18px", fontSize: 14 }} onClick={() => setOpen(true)}>
        <UserPlus size={16} aria-hidden="true" style={{ marginRight: 8 }} />Novo corretor
      </button>
      <PlSheet
        open={open}
        onOpenChange={setOpen}
        title="Novo corretor"
        description="Cadastra quem ainda não tem acesso ao CRM. Ele entra direto na sua equipe."
        footer={(
          <div className={s.foot} style={{ justifyContent: "flex-end" }}>
            <button type="button" className={s.primary} disabled={pending || !bond || form.name.trim().length < 2 || form.phone.trim().length < 8} onClick={save}>
              {pending ? "Cadastrando…" : "Cadastrar corretor"}
            </button>
          </div>
        )}
      >
        <div className={s.body}>
          <MemberFields form={form} set={set} />
          <BondField value={bond} onChange={setBond} />
        </div>
      </PlSheet>
    </>
  );
}

/** Editar os dados de um corretor da equipe (nome, e-mail, WhatsApp, CPF e código), da gaveta do corretor. */
export function MemberEditButton({ member, className }: { member: EditableMember; className?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const initial: Form = { name: member.name, email: member.email ?? "", phone: member.phone ?? "", cpf: member.cpf ?? "", brokerCode: member.brokerCode ?? "" };
  const [form, setForm] = useState<Form>(initial);
  const [pending, startTransition] = useTransition();
  const set = (patch: Partial<Form>) => setForm((current) => ({ ...current, ...patch }));
  const save = () => startTransition(async () => {
    const result = await updateLiteBrokerContactAction({
      userId: member.id,
      name: form.name,
      email: form.email,
      phone: form.phone,
      ...(form.cpf.trim() ? { cpf: form.cpf } : {}),
      ...(form.brokerCode.trim() ? { brokerCode: form.brokerCode } : {}),
    }).catch((): TeamActionState => ({ success: false, error: "Não deu para salvar agora. Nada foi alterado. Tente de novo." }));
    if (!result.success) {
      toast.error(result.error ?? "Não deu para salvar agora. Tente de novo.");
      return;
    }
    toast.success(result.message ?? "Dados do corretor atualizados.");
    setOpen(false);
    router.refresh();
  });
  return (
    <>
      <button type="button" className={className ?? s.quiet} onClick={() => { setForm(initial); setOpen(true); }}>Editar dados</button>
      <PlSheet
        open={open}
        onOpenChange={setOpen}
        title={`Editar ${member.name}`}
        description="Os dados de cadastro do corretor. O acesso continua o mesmo."
        footer={(
          <div className={s.foot} style={{ justifyContent: "flex-end" }}>
            <button type="button" className={s.primary} disabled={pending || form.name.trim().length < 2 || form.phone.trim().length < 8 || !form.email.includes("@")} onClick={save}>
              {pending ? "Salvando…" : "Salvar dados"}
            </button>
          </div>
        )}
      >
        <div className={s.body}>
          <MemberFields form={form} set={set} />
        </div>
      </PlSheet>
    </>
  );
}
