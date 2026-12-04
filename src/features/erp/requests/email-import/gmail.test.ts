import { describe, expect, it } from "vitest";

import { attachmentsOf, bodyParts, headerOf, readServiceAccount, replyMime, type GmailMessage } from "./gmail";
import { emailOriginOf, gmailMessageLink } from "./origin";
import { parseEmailImportConfig } from "./config";

const b64 = (text: string) => Buffer.from(text, "utf8").toString("base64url");

const message: GmailMessage = {
  id: "m1",
  threadId: "t1",
  internalDate: "1796400000000",
  payload: {
    mimeType: "multipart/mixed",
    headers: [{ name: "Subject", value: "antecipar TOTAL, corretor: 3570" }, { name: "From", value: "Adm Centro <adm@ancorasaude.com.br>" }, { name: "Message-ID", value: "<abc@mail.gmail.com>" }],
    parts: [
      { mimeType: "multipart/alternative", parts: [{ mimeType: "text/plain", body: { data: b64("Segue proposta") } }, { mimeType: "text/html", body: { data: b64("<p>Segue proposta</p>") } }] },
      { mimeType: "application/pdf", filename: "proposta.pdf", body: { size: 120000, attachmentId: "att1" } },
      { mimeType: "image/jpeg", filename: "comprovante.jpg", body: { size: 80000, attachmentId: "att2" } },
    ],
  },
};

describe("Gmail", () => {
  it("lê cabeçalhos, corpo e anexos", () => {
    expect(headerOf(message, "subject")).toBe("antecipar TOTAL, corretor: 3570");
    expect(bodyParts(message)).toEqual({ plain: "Segue proposta", html: "<p>Segue proposta</p>" });
    expect(attachmentsOf(message).map((item) => [item.name, item.mimeType, item.attachmentId])).toEqual([["proposta.pdf", "application/pdf", "att1"], ["comprovante.jpg", "image/jpeg", "att2"]]);
  });

  it("resposta na mesma conversa", () => {
    const raw = Buffer.from(replyMime({ from: "adiantamentos@ancorasaude.com.br", to: "adm@ancorasaude.com.br", subject: "antecipar TOTAL", messageIdHeader: "<abc@mail.gmail.com>", references: null, body: "Aprovado." }), "base64url").toString("utf8");
    expect(raw).toContain("Subject: Re: antecipar TOTAL");
    expect(raw).toContain("In-Reply-To: <abc@mail.gmail.com>");
    expect(raw).toContain("References: <abc@mail.gmail.com>");
    expect(raw).toContain(Buffer.from("Aprovado.", "utf8").toString("base64"));
  });

  it("assunto com acento vai codificado e Re: não dobra", () => {
    const raw = Buffer.from(replyMime({ from: "a@x.com", to: "b@x.com", subject: "Re: ADIANTAMENTO DE COMISSÃO", messageIdHeader: null, references: null, body: "x" }), "base64url").toString("utf8");
    expect(raw).toContain(`Subject: =?UTF-8?B?${Buffer.from("Re: ADIANTAMENTO DE COMISSÃO").toString("base64")}?=`);
    expect(raw).not.toContain("In-Reply-To");
  });

  it("chave da conta de serviço em JSON ou base64; inválida fica desligada", () => {
    const json = JSON.stringify({ client_email: "svc@p.iam.gserviceaccount.com", private_key: "-----BEGIN PRIVATE KEY-----\\nabc\\n-----END PRIVATE KEY-----\\n" });
    expect(readServiceAccount(json)?.private_key).toContain("\nabc\n");
    expect(readServiceAccount(Buffer.from(json).toString("base64"))?.client_email).toBe("svc@p.iam.gserviceaccount.com");
    expect(readServiceAccount("{}")).toBeNull();
    expect(readServiceAccount("")).toBeNull();
  });
});

describe("origem e configuração", () => {
  it("link da mensagem e motivos", () => {
    expect(gmailMessageLink("adiantamentos@ancorasaude.com.br", "m1")).toBe("https://mail.google.com/mail/u/adiantamentos%40ancorasaude.com.br/#all/m1");
    expect(emailOriginOf({ mailbox: "a@x.com", gmailMessageId: "m1", fromEmail: "b@x.com", subject: "s", reviewReason: " ", repliedAt: null })?.review).toBeNull();
    expect(emailOriginOf(null)).toBeNull();
  });

  it("configuração desligada por padrão e tolerante a valor ruim", () => {
    expect(parseEmailImportConfig(undefined)).toMatchObject({ enabled: false, mailbox: "adiantamentos@ancorasaude.com.br", reply: true });
    expect(parseEmailImportConfig("não é json").enabled).toBe(false);
    expect(parseEmailImportConfig('{"enabled":true,"tenantId":"t1"}')).toMatchObject({ enabled: true, tenantId: "t1" });
  });
});
