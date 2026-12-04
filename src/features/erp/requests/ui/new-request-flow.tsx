"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { goBackInApp } from "@/components/light/light-navigation";
import { useDevLab } from "@/lib/dev-lab";
import type { RequestKind } from "../contracts";
import { initials } from "../format";
import { IconAlert, IconAnchor, IconBack, IconCheck, IconSearch, IconUpload } from "./icons";
import { MAX_PDF_BYTES, postRequestJson, uploadRequestPdf } from "./post-form";
import styles from "./requests.module.css";

export type NewRequestLead = { id: string; name: string; detail: string };

type Step = "lead" | "docs" | "reading";

const cx = (...names: Array<string | false | null | undefined>) => names.filter(Boolean).map((name) => styles[name as string] ?? name).join(" ");

function sizeLabel(bytes: number) {
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}

/**
 * Nova Solicitação (telas 01, 02 e 03 do artifact). Etapa 1: é de um lead seu? Etapa 2: tipo e os dois PDFs.
 * A Sasá lê e a revisão abre em /solicitacoes/{id}.
 */
export function NewRequestFlow({ leads, initialLeadId }: { leads: NewRequestLead[]; initialLeadId: string | null }) {
  const router = useRouter();
  const lab = useDevLab()?.commissionRequest;
  const [step, setStep] = useState<Step>("lead");
  const [fromLead, setFromLead] = useState(initialLeadId ? true : leads.length > 0);
  const [leadId, setLeadId] = useState<string | null>(initialLeadId);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<RequestKind>("advance");
  const [proposal, setProposal] = useState<File | null>(null);
  const [proof, setProof] = useState<File | null>(null);
  const [boleto, setBoleto] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const proposalInput = useRef<HTMLInputElement>(null);
  const proofInput = useRef<HTMLInputElement>(null);
  const boletoInput = useRef<HTMLInputElement>(null);

  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    const digits = term.replace(/\D/g, "");
    return leads.filter((lead) => !term || lead.name.toLowerCase().includes(term) || (digits.length >= 3 && lead.detail.replace(/\D/g, "").includes(digits))).slice(0, 30);
  }, [leads, query]);
  const chosen = leads.find((lead) => lead.id === leadId) ?? null;
  const firstName = chosen?.name.split(/\s+/)[0] ?? null;

  function pick(which: "proposal" | "proof" | "boleto", file: File | undefined) {
    if (!file) return;
    if (file.type !== "application/pdf") return setFileError("Envie só PDF.");
    if (file.size > MAX_PDF_BYTES) return setFileError("O PDF passa de 9 MB.");
    setFileError(null);
    if (which === "proposal") setProposal(file);
    else if (which === "boleto") setBoleto(file);
    else setProof(file);
  }

  async function read() {
    if (!proposal || !proof) return;
    setSendError(null);
    setStep("reading");
    const form = new FormData();
    form.set("kind", kind);
    if (fromLead && leadId) form.set("leadId", leadId);
    form.set("proposal", proposal);
    form.set("proof", proof);
    if (boleto) form.set("boleto", boleto);
    const result = lab ? await lab.read(form) : await createOnServer();
    if (!result.ok) {
      setSendError(result.error);
      setStep("docs");
      return;
    }
    if (lab) return lab.opened(result.id, result.readError);
    router.replace(`/solicitacoes/${result.id}${result.readError ? "?leitura=falhou" : ""}`);
  }

  /** Cada PDF sobe num pedido próprio (o proxy guarda só 10 MB por pedido); depois a Sasá lê. */
  async function createOnServer() {
    const [storedProposal, storedProof, storedBoleto] = await Promise.all([uploadRequestPdf("proposal", proposal!), uploadRequestPdf("proof", proof!), boleto ? uploadRequestPdf("boleto", boleto) : Promise.resolve(null)]);
    if (!storedProposal.ok) return storedProposal;
    if (!storedProof.ok) return storedProof;
    if (storedBoleto && !storedBoleto.ok) return storedBoleto;
    return postRequestJson<{ id: string; readError: string | null }>("/api/solicitacoes", {
      kind,
      leadId: fromLead && leadId ? leadId : null,
      proposal: { key: storedProposal.key, name: storedProposal.name },
      proof: { key: storedProof.key, name: storedProof.name },
      boleto: storedBoleto ? { key: storedBoleto.key, name: storedBoleto.name } : null,
    });
  }

  const back = () => {
    if (step === "docs") return setStep("lead");
    goBackInApp(router, "/solicitacoes");
  };

  const subtitle = step === "lead" ? "Etapa 1 de 2" : `Etapa 2 de 2${fromLead && firstName ? ` · ${firstName}` : ""}`;
  const missing = !proposal && !proof ? "Faltam a proposta e o comprovante" : !proposal ? "Falta a proposta" : !proof ? "Falta o comprovante de pagamento" : null;

  return (
    <main className={cx("r", "ph0ne", "page")}>
      <header className={styles.mh}>
        <button type="button" className={styles.ic} aria-label="Voltar" onClick={back} disabled={step === "reading"}><IconBack /></button>
        <div className={styles.tt}><b>Nova Solicitação</b><span className={styles.num}>{subtitle}</span></div>
      </header>
      <div className={styles.prog} aria-hidden="true"><i className={styles.on} /><i className={step === "lead" ? undefined : styles.on} /></div>

      {step === "lead" ? (
        <>
          <section className={styles.mb}>
            <div>
              <h1 className={styles.q}>É de um lead seu?</h1>
              <p className={styles.qs}>Se for, marque o lead dono do contrato. A Sasá confere nos PDFs.</p>
            </div>
            <div className={styles.opts} role="radiogroup" aria-label="É de um lead seu?">
              <button type="button" className={cx("opt", fromLead && "optOn")} role="radio" aria-checked={fromLead} onClick={() => setFromLead(true)}>
                <span className={styles.radio} /><span className={styles.who}><b>Sim, de um lead meu</b></span>
              </button>
              <button type="button" className={cx("opt", !fromLead && "optOn")} role="radio" aria-checked={!fromLead} onClick={() => setFromLead(false)}>
                <span className={styles.radio} /><span className={styles.who}><b>Não, cliente novo</b><span>A Sasá procura nos seus leads pelos dados do PDF</span></span>
              </button>
            </div>
            {fromLead ? (
              <>
                <label className={styles.msearch}>
                  <IconSearch />
                  <input className={styles.msearchInput} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Nome ou telefone" aria-label="Buscar lead" enterKeyHint="search" maxLength={100} />
                </label>
                {visible.length ? (
                  <div className={styles.list} role="listbox" aria-label="Seus leads em negociação">
                    {visible.map((lead) => (
                      <button key={lead.id} type="button" className={cx("li", lead.id === leadId && "liOn")} role="option" aria-selected={lead.id === leadId} onClick={() => setLeadId(lead.id)}>
                        <span className={styles.av} aria-hidden="true">{initials(lead.name)}</span>
                        <span className={styles.who}><b>{lead.name}</b><span>{lead.detail}</span></span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className={styles.qs}>{leads.length ? "Nenhum lead com esse nome ou telefone." : "Você não tem leads em negociação. Escolha \"Não, cliente novo\"."}</p>
                )}
              </>
            ) : null}
          </section>
          <footer className={styles.mf}>
            <button type="button" className={cx("cta", fromLead && !leadId && "ctaOff")} aria-disabled={fromLead && !leadId} onClick={() => { if (!fromLead || leadId) setStep("docs"); }}>Continuar</button>
            {fromLead && !leadId ? <p className={styles.note}>Marque o lead dono do contrato</p> : null}
          </footer>
        </>
      ) : null}

      {step === "docs" ? (
        <>
          <section className={styles.mb}>
            <div>
              <h1 className={styles.q}>Suba a proposta, o comprovante e o boleto</h1>
              <p className={styles.qs}>Só PDF, até 9 MB cada.</p>
            </div>
            <div className={styles.field}>
              <span className={styles.lab} id="kind-label">O que você está pedindo?</span>
              <div className={styles.seg} role="radiogroup" aria-labelledby="kind-label">
                <button type="button" className={cx("sg", kind === "advance" && "sgOn")} role="radio" aria-checked={kind === "advance"} onClick={() => setKind("advance")}>Adiantamento</button>
                <button type="button" className={cx("sg", kind === "commission" && "sgOn")} role="radio" aria-checked={kind === "commission"} onClick={() => setKind("commission")}>Comissão</button>
              </div>
            </div>
            <DropRow label="Proposta" file={proposal} onPick={() => proposalInput.current?.click()} />
            <DropRow label="Comprovante de pagamento" file={proof} onPick={() => proofInput.current?.click()} />
            <DropRow label="Boleto" hint="Opcional. Toque para escolher o PDF" file={boleto} onPick={() => boletoInput.current?.click()} />
            <input ref={proposalInput} type="file" accept="application/pdf" hidden onChange={(event) => { pick("proposal", event.target.files?.[0]); event.target.value = ""; }} />
            <input ref={proofInput} type="file" accept="application/pdf" hidden onChange={(event) => { pick("proof", event.target.files?.[0]); event.target.value = ""; }} />
            <input ref={boletoInput} type="file" accept="application/pdf" hidden onChange={(event) => { pick("boleto", event.target.files?.[0]); event.target.value = ""; }} />
            {fileError ? <p className={styles.note} role="alert">{fileError}</p> : null}
            {sendError ? <div className={cx("inline", "bad")} role="alert"><IconAlert /><span>{sendError}</span></div> : null}
          </section>
          <footer className={styles.mf}>
            {missing ? (
              <>
                <button type="button" className={cx("cta", "ctaOff")} aria-disabled="true">Ler documentos</button>
                <p className={styles.note}>{missing}</p>
              </>
            ) : (
              <button type="button" className={styles.cta} onClick={() => void read()}>{sendError ? "Tentar de novo" : "Ler documentos"}</button>
            )}
          </footer>
        </>
      ) : null}

      {step === "reading" ? (
        <>
          <section className={styles.mb} aria-live="polite">
            <span className={styles.mascot} aria-hidden="true"><IconAnchor /></span>
            <div>
              <h1 className={styles.q}>A Sasá está lendo os PDFs</h1>
              <p className={styles.qs}>Leva uns 20 segundos. Pode sair desta tela, eu aviso quando terminar.</p>
            </div>
            <ol className={styles.steps}>
              <li><span className={cx("sti", "stDone")}><IconCheck /></span>Proposta recebida</li>
              <li><span className={cx("sti", "stDone")}><IconCheck /></span>Comprovante recebido</li>
              <li><span className={cx("sti", "stNow")} aria-hidden="true" />Lendo titular, dependentes e plano</li>
              <li className={styles.stepsMuted}><span className={cx("sti", "stNext")} aria-hidden="true" />Conferindo com seus leads</li>
            </ol>
          </section>
          <footer className={styles.mf}>
            <button type="button" className={cx("cta", "ctaOff")} aria-busy="true" aria-disabled="true">Lendo…</button>
          </footer>
        </>
      ) : null}
    </main>
  );
}

function DropRow({ label, hint = "Toque para escolher o PDF", file, onPick }: { label: string; hint?: string; file: File | null; onPick: () => void }) {
  if (file) {
    return (
      <div className={cx("drop", "dropOk")}>
        <span className={styles.fi}><IconCheck /></span>
        <span className={styles.who}><b>{label}</b><span>{file.name} · {sizeLabel(file.size)}</span></span>
        <button type="button" className={styles.link} onClick={onPick}>Trocar</button>
      </div>
    );
  }
  return (
    <button type="button" className={styles.drop} onClick={onPick}>
      <span className={styles.fi}><IconUpload /></span>
      <span className={styles.who}><b>{label}</b><span>{hint}</span></span>
    </button>
  );
}
