import { readFile } from "node:fs/promises";
import path from "node:path";
import type { ReactNode } from "react";
import { render } from "takumi-pdf";

import { Document, Page, Text as Span, View } from "@/lib/pdf-primitives";

import type { PayoutReceipt } from "../payouts";
import type { PaymentProof } from "../proofs";

/**
 * Comprovante de pagamento e recibo de repasse em PDF (04/12/2026). Simples e bem estruturado: Open Sans, neutros
 * frios, uma linha fina separando os blocos e o valor pago em destaque. Sem cor além do verde do "Pago" (status).
 */
const C = { ink: "#101028", muted: "#6b6b80", line: "#e6e6ec", soft: "#f7f7f9", ok: "#127a45", bad: "#b42318" } as const;
const FONT = "Open Sans";

let fontsPromise: Promise<{ name: string; weight: number; style: "normal"; data: Uint8Array }[]> | null = null;
function loadFonts() {
  fontsPromise ??= Promise.all([400, 500, 600].map(async (weight) => ({
    name: FONT,
    weight,
    style: "normal" as const,
    data: new Uint8Array(await readFile(path.join(process.cwd(), "public/fonts/open-sans", `open-sans-latin-${weight}.woff2`))),
  })));
  return fontsPromise;
}

const money = (cents: number) => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const day = (iso: string) => { const [y, m, d] = iso.slice(0, 10).split("-"); return `${d}/${m}/${y}`; };
const moment = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const competence = (value: string) => { const [y, m] = value.split("-"); return `${MONTHS[Number(m) - 1] ?? m} de ${y}`; };
const cnpj = (value: string) => (value.length === 14 ? `${value.slice(0, 2)}.${value.slice(2, 5)}.${value.slice(5, 8)}/${value.slice(8, 12)}-${value.slice(12)}` : value);
const cpf = (value: string) => (value.length === 11 ? `${value.slice(0, 3)}.${value.slice(3, 6)}.${value.slice(6, 9)}-${value.slice(9)}` : value);

function Header({ company, title, number, issuedAt }: { company: { name: string; cnpj: string | null }; title: string; number: string; issuedAt: string }) {
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", paddingBottom: 16, borderBottomWidth: 1, borderColor: C.line }}>
      <View style={{ gap: 2, maxWidth: 280 }}>
        <Span style={{ fontSize: 12, fontWeight: 600, color: C.ink }}>{company.name}</Span>
        {company.cnpj ? <Span style={{ fontSize: 8.5, color: C.muted }}>{`CNPJ ${cnpj(company.cnpj)}`}</Span> : null}
      </View>
      <View style={{ gap: 2, alignItems: "flex-end" }}>
        <Span style={{ fontSize: 15, fontWeight: 600, color: C.ink }}>{title}</Span>
        <Span style={{ fontSize: 8.5, color: C.muted }}>{`Nº ${number}`}</Span>
        <Span style={{ fontSize: 8.5, color: C.muted }}>{`Emitido em ${moment(issuedAt)}`}</Span>
      </View>
    </View>
  );
}

function Hero({ label, value, date, status, statusTone }: { label: string; value: string; date: string; status: string; statusTone: "ok" | "bad" }) {
  return (
    <View style={{ marginTop: 20, padding: 18, borderRadius: 12, backgroundColor: C.soft, flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
      <View style={{ gap: 4 }}>
        <Span style={{ fontSize: 9, color: C.muted }}>{label}</Span>
        <Span style={{ fontSize: 26, fontWeight: 600, color: C.ink }}>{value}</Span>
        <Span style={{ fontSize: 9.5, color: C.ink }}>{date}</Span>
      </View>
      <View style={{ paddingTop: 4, paddingBottom: 4, paddingLeft: 10, paddingRight: 10, borderRadius: 9999, borderWidth: 1, borderColor: statusTone === "ok" ? C.ok : C.bad }}>
        <Span style={{ fontSize: 9, fontWeight: 600, color: statusTone === "ok" ? C.ok : C.bad }}>{status}</Span>
      </View>
    </View>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ marginTop: 20 }} wrap={false}>
      <Span style={{ fontSize: 10, fontWeight: 600, color: C.ink, marginBottom: 6 }}>{title}</Span>
      <View style={{ borderTopWidth: 1, borderColor: C.line }}>{children}</View>
    </View>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flexDirection: "row", paddingTop: 7, paddingBottom: 7, borderBottomWidth: 1, borderColor: C.line, gap: 12 }}>
      <Span style={{ width: 150, fontSize: 9, color: C.muted }}>{label}</Span>
      <Span style={{ flex: 1, fontSize: 9.5, color: C.ink }}>{value}</Span>
    </View>
  );
}

function Footer({ text, verification }: { text: string; verification: string }) {
  return (
    <View style={{ marginTop: 28, paddingTop: 12, borderTopWidth: 1, borderColor: C.line, gap: 4 }} wrap={false}>
      <Span style={{ fontSize: 8, color: C.muted }}>{text}</Span>
      <Span style={{ fontSize: 8, color: C.muted }}>{`Código de verificação: ${verification}`}</Span>
    </View>
  );
}

async function renderDocument(title: string, author: string, body: ReactNode) {
  return render(
    <Document title={title}>
      <Page size="A4">
        <View style={{ fontFamily: FONT, color: C.ink }}>{body}</View>
      </Page>
    </Document>,
    {
      size: "a4",
      margin: { left: 48, right: 48, top: 44, bottom: 44 },
      fonts: await loadFonts(),
      uncoveredText: "blank",
      fontFamilies: [FONT],
      metadata: { title, authors: [author], creator: "AncoraHub" },
    } as Parameters<typeof render>[1],
  );
}

export async function renderPaymentProofPdf(proof: PaymentProof): Promise<Uint8Array> {
  const reversed = Boolean(proof.reversedOn);
  const body = (
    <View>
      <Header company={proof.company} title="Comprovante de pagamento" number={proof.number} issuedAt={proof.issuedAt} />
      <Hero label={proof.entry.kind === "agency_receivable" ? "Valor recebido" : "Valor pago"} value={money(proof.amountCents)}
        date={`${proof.entry.kind === "agency_receivable" ? "Recebido" : "Pago"} em ${day(proof.paidOn)}`}
        status={reversed ? `Estornado em ${day(proof.reversedOn!)}` : proof.entry.kind === "agency_receivable" ? "Recebido" : "Pago"} statusTone={reversed ? "bad" : "ok"} />
      {proof.beneficiary ? (
        <Section title="Pagamento para">
          <Line label="Nome" value={proof.beneficiary.name} />
          {proof.beneficiary.cpf ? <Line label="CPF" value={cpf(proof.beneficiary.cpf)} /> : null}
        </Section>
      ) : null}
      <Section title="Referente a">
        <Line label="Tipo" value={proof.entry.kindLabel} />
        <Line label="Referência" value={proof.entry.reference} />
        <Line label="Descrição" value={proof.entry.description} />
        <Line label="Competência" value={competence(proof.entry.competence)} />
        <Line label="Vencimento" value={day(proof.entry.dueOn)} />
        <Line label="Valor do lançamento" value={money(proof.entry.amountCents)} />
        {proof.payoutReceipt ? <Line label="Recibo do repasse" value={proof.payoutReceipt} /> : null}
      </Section>
      <Section title="Registro">
        <Line label="Registrado por" value={proof.registeredBy} />
        {proof.confirmedBy ? <Line label="Confirmado por" value={`${proof.confirmedBy}${proof.confirmedAt ? `, ${moment(proof.confirmedAt)}` : ""}`} /> : null}
        <Line label="Observação" value={proof.reason} />
      </Section>
      <Footer verification={proof.verification}
        text={`Comprovante interno de pagamento registrado no financeiro da ${proof.company.name}. Não substitui o comprovante bancário nem a nota fiscal.`} />
    </View>
  );
  return renderDocument(`Comprovante ${proof.number}`, proof.company.name, body);
}

export type ReceiptPdfInput = { receipt: PayoutReceipt; company: { name: string; cnpj: string | null }; beneficiaryCpf: string | null; digest: string; reversedCents: number };

export async function renderPayoutReceiptPdf({ receipt, company, beneficiaryCpf, digest, reversedCents }: ReceiptPdfInput): Promise<Uint8Array> {
  const cell = { fontSize: 8.5, color: C.ink } as const;
  const head = { fontSize: 8, color: C.muted } as const;
  const body = (
    <View>
      <Header company={company} title="Recibo de repasse" number={receipt.number} issuedAt={receipt.issuedAt} />
      <Hero label="Valor líquido pago" value={money(receipt.netCents)} date={`Pago em ${day(receipt.occurredOn)}`}
        status={reversedCents > 0 ? `Estorno de ${money(reversedCents)}` : "Pago"} statusTone={reversedCents > 0 ? "bad" : "ok"} />
      <Section title="Pagamento para">
        <Line label="Nome" value={receipt.beneficiary.name} />
        {beneficiaryCpf ? <Line label="CPF" value={cpf(beneficiaryCpf)} /> : null}
        {receipt.branchName ? <Line label="Unidade" value={receipt.branchName} /> : null}
        <Line label="Competência" value={competence(receipt.competence)} />
      </Section>
      <View style={{ marginTop: 20 }}>
        <Span style={{ fontSize: 10, fontWeight: 600, color: C.ink, marginBottom: 6 }}>Itens pagos</Span>
        <View style={{ flexDirection: "row", paddingTop: 6, paddingBottom: 6, borderTopWidth: 1, borderBottomWidth: 1, borderColor: C.line, gap: 8 }}>
          <Span style={{ ...head, flex: 1 }}>Referência e descrição</Span>
          <Span style={{ ...head, width: 70, textAlign: "right" }}>Valor</Span>
          <Span style={{ ...head, width: 70, textAlign: "right" }}>Descontado</Span>
          <Span style={{ ...head, width: 70, textAlign: "right" }}>Pago agora</Span>
        </View>
        {receipt.items.map((item) => (
          <View key={item.entryId} wrap={false} style={{ flexDirection: "row", paddingTop: 7, paddingBottom: 7, borderBottomWidth: 1, borderColor: C.line, gap: 8 }}>
            <View style={{ flex: 1, gap: 1 }}>
              <Span style={cell}>{item.reference}</Span>
              <Span style={{ fontSize: 8, color: C.muted }}>{item.description}</Span>
            </View>
            <Span style={{ ...cell, width: 70, textAlign: "right" }}>{money(item.amountCents)}</Span>
            <Span style={{ ...cell, width: 70, textAlign: "right" }}>{money(item.offsetCents)}</Span>
            <Span style={{ ...cell, width: 70, textAlign: "right" }}>{money(item.paidCents)}</Span>
          </View>
        ))}
        <View style={{ marginTop: 10, gap: 4, alignItems: "flex-end" }}>
          <Span style={{ fontSize: 9, color: C.muted }}>{`Bruto ${money(receipt.grossCents)}  ·  Descontos ${money(receipt.offsetCents)}`}</Span>
          <Span style={{ fontSize: 11, fontWeight: 600, color: C.ink }}>{`Líquido ${money(receipt.netCents)}`}</Span>
        </View>
      </View>
      <Section title="Registro">
        <Line label="Emitido por" value={receipt.issuer.name} />
      </Section>
      <Footer verification={digest.slice(0, 16).toUpperCase() || "indisponível"}
        text={`Recibo interno de repasse emitido pelo financeiro da ${company.name}. Fica como foi emitido; estornos posteriores aparecem ao lado. Não substitui o comprovante bancário nem a nota fiscal.`} />
    </View>
  );
  return renderDocument(`Recibo ${receipt.number}`, company.name, body);
}
