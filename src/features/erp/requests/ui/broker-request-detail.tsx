"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { goBackInApp } from "@/components/light/light-navigation";
import { LiteActionButton } from "@/components/lite/controls";
import { useDevLab } from "@/lib/dev-lab";

import { submitRequestAction } from "../actions";
import {
  BROKER_STATUS_LABEL,
  KIND_LABEL,
  clientDisplayName,
  emptyRequestData,
  missingForSubmit,
  requestAmountCents,
  returnCategoryLabel,
  STAGE_LABEL,
  type RequestData,
  type RequestPerson,
  type ReviewStage,
} from "../contracts";
import { formatCents, formatDate, formatDayMonth, formatWhen } from "../format";
import type { RequestDetail } from "../service";
import { IconAlert, IconBack, IconClose, IconFile, IconInfo, IconNext, IconPlus } from "./icons";
import { MAX_PDF_BYTES, postRequestJson, uploadRequestPdf } from "./post-form";
import styles from "./requests.module.css";

const cx = (...names: Array<string | false | null | undefined>) => names.filter(Boolean).map((name) => styles[name as string] ?? name).join(" ");

const ACTOR_STAGE: Record<string, string> = { broker: "Corretor", supervisor: "Supervisor", finance: "Financeiro", manager: "Gerente", payments: "Financeiro" };
const ACTION_TEXT: Record<string, string> = {
  submitted: "Enviada",
  resubmitted: "Reenviada",
  approved: "Aprovada",
  returned: "Devolvida",
  authorization_requested: "Autorização pedida",
  refused: "Recusada",
  paid: "Paga",
  payment_reversed: "Baixa estornada",
  rescheduled: "Data mudada",
};

function shortName(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return parts.slice(0, 2).join(" ");
}

function money(value: number | null) {
  return value == null ? null : formatCents(Math.round(value * 100));
}

function parseMoney(text: string): number | null {
  const clean = text.replace(/[^\d,.]/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".");
  if (!clean) return null;
  const value = Number(clean);
  return Number.isFinite(value) ? Math.round(value * 100) / 100 : null;
}

function phoneLabel(digits: string) {
  const d = digits.replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return digits;
}

function fileHref(id: string, which: "proposta" | "comprovante" | "boleto") {
  return `/api/solicitacoes/${encodeURIComponent(id)}/arquivo?tipo=${which}`;
}

/** Tela 04 (rascunho) ou tela 06 (enviada, devolvida, aprovada ou paga) do corretor. */
export function BrokerRequestDetail({ detail, readFailed }: { detail: RequestDetail; readFailed: boolean }) {
  if (detail.status === "draft") return <DraftReview detail={detail} readFailed={readFailed} />;
  return <RequestStatusView detail={detail} />;
}

function Header({ title, subtitle }: { title: string; subtitle: string }) {
  const router = useRouter();
  return (
    <header className={styles.mh}>
      <button type="button" className={styles.ic} aria-label="Voltar" onClick={() => goBackInApp(router, "/solicitacoes")}><IconBack /></button>
      <div className={styles.tt}><b>{title}</b><span className={styles.num}>{subtitle}</span></div>
    </header>
  );
}

/* ---------------- Tela 04: confira antes de enviar ---------------- */

function DraftReview({ detail, readFailed }: { detail: RequestDetail; readFailed: boolean }) {
  const router = useRouter();
  const lab = useDevLab()?.commissionRequest;
  const [data, setData] = useState<RequestData>(detail.data ?? emptyRequestData());
  const [editing, setEditing] = useState<"plan" | "people" | null>(readFailed || !detail.data ? "plan" : null);
  const [manual, setManual] = useState(!readFailed);
  const missing = missingForSubmit(data);
  const name = clientDisplayName(data);
  const holder = data.people.find((person) => person.holder) ?? data.people[0];

  async function send() {
    const result = lab ? await lab.submit({ id: detail.id, kind: detail.kind, data }) : await submitRequestAction({ id: detail.id, kind: detail.kind, data });
    if (!result.ok) return { ok: false as const, message: result.error };
    return { ok: true as const };
  }

  if (!manual) {
    return (
      <main className={cx("r", "ph0ne", "page")}>
        <Header title="Confira antes de enviar" subtitle={KIND_LABEL[detail.kind]} />
        <section className={styles.mb}>
          <div className={cx("inline", "warn")} role="alert"><IconAlert /><span><b style={{ fontWeight: 500 }}>Não consegui ler a proposta.</b> O PDF parece ser uma foto sem texto. Os arquivos continuam salvos.</span></div>
          <div className={styles.acts}>
            <button type="button" className={styles.btn} onClick={() => setManual(true)}>Preencher eu mesmo</button>
            <Link className={cx("btn", "ghost")} href="/solicitacoes/nova">Trocar o PDF</Link>
          </div>
        </section>
      </main>
    );
  }

  const leadText = detail.leadId && detail.leadName
    ? detail.leadLink === "ai_matched"
      ? <>A Sasá achou esse contrato no seu lead <b style={{ fontWeight: 500 }}>{detail.leadName}</b>.</>
      : <>Contrato do seu lead <b style={{ fontWeight: 500 }}>{detail.leadName}</b>.</>
    : name !== "Cliente sem nome"
      ? <>Não achei esse cliente nos seus leads. Vou criar <b style={{ fontWeight: 500 }}>{name}</b> como cliente seu.</>
      : null;

  return (
    <main className={cx("r", "ph0ne", "page")}>
      <Header title="Confira antes de enviar" subtitle={[KIND_LABEL[detail.kind], name !== "Cliente sem nome" ? shortName(name) : null].filter(Boolean).join(" · ")} />
      <section className={styles.mb}>
        {leadText ? <div className={styles.inline}><IconInfo /><span>{leadText}</span></div> : null}

        <div className={styles.box}>
          <div className={styles.gt}>Plano<button type="button" className={styles.link} style={{ minHeight: 0 }} onClick={() => setEditing(editing === "plan" ? null : "plan")}>{editing === "plan" ? "Pronto" : "Editar"}</button></div>
          {editing === "plan" ? <PlanEditor data={data} onChange={setData} /> : (
            <dl className={styles.facts}>
              {data.companyName ? <><dt>Empresa</dt><dd>{data.companyName}</dd></> : null}
              <dt>Operadora</dt><dd>{data.carrierName || "Falta"}</dd>
              <dt>Plano</dt><dd>{data.planName || "Falta"}</dd>
              <dt>Mensalidade</dt><dd>{money(data.monthlyValue) ?? "Falta"}</dd>
              <dt>Vigência</dt><dd>{data.coverageStartDate ? formatDate(data.coverageStartDate) : "Falta"}</dd>
              {data.paidValue != null ? <><dt>Pago</dt><dd>{money(data.paidValue)}{data.paidAt ? ` em ${formatDayMonth(data.paidAt)}` : ""}</dd></> : null}
            </dl>
          )}
        </div>

        <div className={styles.box}>
          <div className={styles.gt}>Pessoas<button type="button" className={styles.link} style={{ minHeight: 0 }} onClick={() => setEditing(editing === "people" ? null : "people")}>{editing === "people" ? "Pronto" : "Editar"}</button></div>
          {editing === "people" ? <PeopleEditor data={data} onChange={setData} /> : (
            <div className={styles.people}>
              {data.people.map((person, index) => (
                <div key={`${person.name}-${index}`} className={styles.pp}><b>{person.name || "Sem nome"}</b><span>{[person.holder ? "Titular" : null, person.age != null ? `${person.age} anos` : null].filter(Boolean).join(" · ")}</span></div>
              ))}
              {!data.people.length ? <div className={styles.pp}><b>Ninguém ainda</b><span>Toque em Editar</span></div> : null}
              {data.phones[0] ? <div className={styles.pp}><b>Contato</b><span>{phoneLabel(data.phones[0])}</span></div> : null}
            </div>
          )}
        </div>

        {detail.rules?.verdict === "nao_pode" ? (
          <div className={cx("inline", "bad")} role="alert"><IconAlert /><span>{detail.rules.lines.filter((line) => line.tone === "bad").map((line) => line.text).join(" ")} Pode enviar, mas o financeiro tende a devolver.</span></div>
        ) : null}
        {data.documentKind === "cotacao" ? (
          <div className={cx("inline", "warn")}><IconAlert /><span>Esse PDF parece uma cotação, não a proposta assinada. Se tiver a proposta, troque o PDF.</span></div>
        ) : null}
        {missing.length ? (
          <div className={cx("inline", "warn")}><IconAlert /><span>Falta {missing.join(", ")}. Toque em Editar.</span></div>
        ) : !data.emails.length && holder ? (
          <div className={cx("inline", "warn")}><IconAlert /><span>Não achei o e-mail do titular. Pode enviar assim.</span></div>
        ) : null}
      </section>
      <footer className={styles.mf}>
        {missing.length ? (
          <button type="button" className={cx("cta", "ctaOff")} aria-disabled="true">Enviar solicitação</button>
        ) : (
          <LiteActionButton
            busyLabel="Enviando…"
            doneLabel="Solicitação enviada"
            onAction={send}
            keeps="A solicitação continua salva."
            errorFallback="Não consegui enviar agora."
            buttonClassName={styles.cta}
            onDone={() => window.setTimeout(() => (lab?.sent ? lab.sent() : router.replace(`/solicitacoes/${detail.id}`)), 900)}
          >
            Enviar solicitação
          </LiteActionButton>
        )}
        <p className={styles.note}>{detail.supervisorName ? `Vai para o seu supervisor, ${detail.supervisorName}` : "Vai direto para o financeiro"}</p>
      </footer>
    </main>
  );
}

function PlanEditor({ data, onChange }: { data: RequestData; onChange: (data: RequestData) => void }) {
  const set = (patch: Partial<RequestData>) => onChange({ ...data, ...patch });
  const text = (value: string) => (value.trim() ? value : null);
  return (
    <div className={styles.editGrid}>
      <label className={styles.field}><span className={styles.lab}>Titular</span><input className={styles.editInp} value={data.holderName} maxLength={160} onChange={(event) => set({ holderName: event.target.value })} /></label>
      {data.planType === "pme" || data.planType === "empresarial" || data.companyName ? (
        <label className={styles.field}><span className={styles.lab}>Empresa</span><input className={styles.editInp} value={data.companyName ?? ""} maxLength={200} onChange={(event) => set({ companyName: text(event.target.value) })} /></label>
      ) : null}
      <label className={styles.field}><span className={styles.lab}>Operadora</span><input className={styles.editInp} value={data.carrierName ?? ""} maxLength={160} onChange={(event) => set({ carrierName: text(event.target.value) })} /></label>
      <label className={styles.field}><span className={styles.lab}>Plano</span><input className={styles.editInp} value={data.planName ?? ""} maxLength={200} onChange={(event) => set({ planName: text(event.target.value) })} /></label>
      <MoneyField label="Mensalidade" value={data.monthlyValue} onChange={(monthlyValue) => set({ monthlyValue })} />
      <label className={styles.field}><span className={styles.lab}>Vigência</span><input className={styles.editInp} type="date" value={data.coverageStartDate ?? ""} onChange={(event) => set({ coverageStartDate: event.target.value || null })} /></label>
      <MoneyField label="Valor pago" value={data.paidValue} onChange={(paidValue) => set({ paidValue })} />
      <label className={styles.field}><span className={styles.lab}>Pago em</span><input className={styles.editInp} type="date" value={data.paidAt ?? ""} onChange={(event) => set({ paidAt: event.target.value || null })} /></label>
    </div>
  );
}

function MoneyField({ label, value, onChange }: { label: string; value: number | null; onChange: (value: number | null) => void }) {
  const [text, setText] = useState(value == null ? "" : value.toFixed(2).replace(".", ","));
  return (
    <label className={styles.field}>
      <span className={styles.lab}>{label}</span>
      <input className={cx("editInp", "num")} inputMode="decimal" value={text} placeholder="0,00" onChange={(event) => { setText(event.target.value); onChange(parseMoney(event.target.value)); }} />
    </label>
  );
}

function PeopleEditor({ data, onChange }: { data: RequestData; onChange: (data: RequestData) => void }) {
  const update = (index: number, patch: Partial<RequestPerson>) => onChange({ ...data, people: data.people.map((person, i) => (i === index ? { ...person, ...patch } : person)) });
  return (
    <div className={styles.editGrid}>
      {data.people.map((person, index) => (
        <div key={index} className={styles.personRow}>
          <input className={styles.editInp} value={person.name} maxLength={160} aria-label={`Nome da pessoa ${index + 1}`} placeholder="Nome" onChange={(event) => update(index, { name: event.target.value })} />
          <input
            className={cx("editInp", "num")}
            inputMode="numeric"
            aria-label={`Idade da pessoa ${index + 1}`}
            placeholder="Idade"
            value={person.age ?? ""}
            onChange={(event) => {
              const age = Number(event.target.value.replace(/\D/g, "").slice(0, 3));
              update(index, { age: event.target.value.trim() === "" ? null : Math.min(age, 120) });
            }}
          />
          <button type="button" className={styles.ic} aria-label={`Tirar ${person.name || "esta pessoa"}`} onClick={() => onChange({ ...data, people: data.people.filter((_, i) => i !== index) })}><IconClose /></button>
        </div>
      ))}
      <label className={styles.field}><span className={styles.lab}>Telefone de contato</span><input className={cx("editInp", "num")} inputMode="tel" value={data.phones[0] ?? ""} maxLength={20} onChange={(event) => onChange({ ...data, phones: event.target.value.trim() ? [event.target.value.replace(/[^\d()+\s-]/g, "")] : [] })} /></label>
      <button type="button" className={styles.btn} onClick={() => onChange({ ...data, people: [...data.people, { name: "", age: null, birthDate: null, holder: data.people.length === 0 }] })}><IconPlus />Pessoa</button>
    </div>
  );
}

/* ---------------- Tela 06: depois de enviada ---------------- */

function RequestStatusView({ detail }: { detail: RequestDetail }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [pickError, setPickError] = useState<string | null>(null);
  const [sendState, setSendState] = useState<"idle" | "busy" | "done" | "error">("idle");
  const name = detail.clientName || "Cliente sem nome";
  const amount = detail.data ? requestAmountCents(detail.data) : detail.amountCents;
  const subtitle = `${KIND_LABEL[detail.kind]} · ${formatCents(amount)}`;
  const returnedBy = detail.returnedStage ? STAGE_LABEL[detail.returnedStage as ReviewStage] ?? detail.returnedStage : null;

  async function resubmit(file: File) {
    setSendState("busy");
    setPickError(null);
    const stored = await uploadRequestPdf("proof", file);
    const result = stored.ok ? await postRequestJson<{ status: string }>(`/api/solicitacoes/${encodeURIComponent(detail.id)}/reenviar`, { proof: { key: stored.key, name: stored.name } }) : stored;
    if (!result.ok) {
      setSendState("error");
      setPickError(`${result.error} A solicitação continua devolvida.`);
      return;
    }
    setSendState("done");
    router.refresh();
  }

  const sendLabel = sendState === "busy" ? "Reenviando…" : sendState === "done" ? "Reenviada" : sendState === "error" ? "Tentar de novo" : "Trocar comprovante e reenviar";

  return (
    <main className={cx("r", "ph0ne", "page")}>
      <Header title={name} subtitle={subtitle} />
      <section className={styles.mb}>
        {detail.status === "returned" ? (
          <div className={cx("inline", "bad")}><IconAlert /><span><b style={{ fontWeight: 500 }}>Devolvida{returnedBy ? ` pelo ${returnedBy}` : ""}: {returnCategoryLabel(detail.returnedCategory).toLowerCase()}.</b>{detail.returnedReason ? <><br />{detail.returnedReason}</> : null}</span></div>
        ) : (
          <div className={styles.inline}><IconInfo /><span>{statusSentence(detail)}</span></div>
        )}
        <ol className={styles.tl}>
          {detail.events.map((event, index) => (
            <li key={`${event.at}-${index}`}>
              <span className={cx("dot", index === 0 && "dotOn")} />
              <span>
                {ACTION_TEXT[event.action] ?? event.action} {event.stage === "broker" ? "por você" : `por ${event.actorName}`}
                {event.stage !== "broker" ? <em>{ACTOR_STAGE[event.stage] ?? event.stage}</em> : null}
              </span>
              <small>{formatWhen(event.at)}</small>
            </li>
          ))}
        </ol>
        <div className={styles.files}>
          <a className={styles.file} href={fileHref(detail.id, "proposta")} target="_blank" rel="noreferrer"><span className={styles.fi}><IconFile /></span><span className={styles.who}><b>Proposta</b><span>{detail.proposalName ?? "proposta.pdf"}</span></span><IconNext /></a>
          <a className={styles.file} href={fileHref(detail.id, "comprovante")} target="_blank" rel="noreferrer"><span className={styles.fi}><IconFile /></span><span className={styles.who}><b>Comprovante de pagamento</b><span>{detail.proofName ?? "comprovante.pdf"}</span></span><IconNext /></a>
          {detail.boletoName ? <a className={styles.file} href={fileHref(detail.id, "boleto")} target="_blank" rel="noreferrer"><span className={styles.fi}><IconFile /></span><span className={styles.who}><b>Boleto</b><span>{detail.boletoName}</span></span><IconNext /></a> : null}
        </div>
      </section>
      {detail.status === "returned" ? (
        <footer className={styles.mf}>
          <input
            ref={input}
            type="file"
            accept="application/pdf"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (!file) return;
              if (file.type !== "application/pdf") return setPickError("Envie só PDF.");
              if (file.size > MAX_PDF_BYTES) return setPickError("O PDF passa de 9 MB.");
              setPickError(null);
              void resubmit(file);
            }}
          />
          <button type="button" className={styles.cta} aria-busy={sendState === "busy"} disabled={sendState === "busy" || sendState === "done"} onClick={() => input.current?.click()}>{sendLabel}</button>
          {pickError ? <p className={styles.note} role="alert" style={{ color: "var(--danger)" }}>{pickError}</p> : null}
          <p className={styles.note}>Volta direto para quem devolveu</p>
        </footer>
      ) : null}
    </main>
  );
}

function statusSentence(detail: RequestDetail) {
  const label = BROKER_STATUS_LABEL[detail.status];
  if (detail.status === "approved") return detail.paymentDueDate ? `Aprovada. Pagamento previsto para ${formatDate(detail.paymentDueDate)}.` : "Aprovada.";
  if (detail.status === "paid") return "Paga.";
  if (detail.status === "supervisor_review") return detail.supervisorName ? `Com o supervisor, ${detail.supervisorName}.` : `${label}.`;
  return `${label}.`;
}
