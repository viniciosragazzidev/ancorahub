import { describe, expect, it } from "vitest";

import { asksToPay, businessHoursBetween, portfolioGroup, reviewSignal, stillChecked, type ReviewSignalInput } from "./portfolio-model";

const now = new Date("2026-12-07T15:00:00.000Z"); // segunda, 12h em Brasília
const base: ReviewSignalInput = {
  status: "negotiation",
  group: "negotiation",
  stageEnteredAt: "2026-12-01T12:00:00.000Z",
  lastCustomerMessageAt: "2026-12-07T13:00:00.000Z",
  lastBrokerMessageAt: "2026-12-07T13:10:00.000Z",
  brokerLastAnyMessageAt: "2026-12-07T14:30:00.000Z",
  customerMessagesSinceBroker: 0,
  aiSale: { status: "no", evidence: [], marker: null },
  paymentRequestBeforeLost: null,
  now,
};

describe("grupos da carteira", () => {
  it("separa convertido, fechamento, sem contato, poucas mensagens e negociação", () => {
    expect(portfolioGroup({ status: "converted", level: null, hasBrokerMessageEver: true, messageCount: 50 })).toBe("converted");
    expect(portfolioGroup({ status: "documentation_pending", level: "closing", hasBrokerMessageEver: true, messageCount: 50 })).toBe("closing");
    expect(portfolioGroup({ status: "quote_sent", level: "no_crm_conversation", hasBrokerMessageEver: false, messageCount: 1 })).toBe("nocontact");
    expect(portfolioGroup({ status: "in_contact", level: null, hasBrokerMessageEver: true, messageCount: 3 })).toBe("few");
    expect(portfolioGroup({ status: "negotiation", level: "advanced", hasBrokerMessageEver: true, messageCount: 30 })).toBe("negotiation");
    expect(portfolioGroup({ status: "lost", level: null, hasBrokerMessageEver: true, messageCount: 30 })).toBeNull();
  });
});

describe("em análise do supervisor", () => {
  it("nada chama atenção numa conversa normal", () => {
    expect(reviewSignal(base)).toBeNull();
  });

  it("venda lida pela IA sem venda registrada", () => {
    const signal = reviewSignal({ ...base, aiSale: { status: "likely", evidence: ["Cliente: segue o comprovante"], marker: null } });
    expect(signal?.reason).toBe("sale_outside_crm");
    expect(signal?.evidence).toContain("segue o comprovante");
    expect(reviewSignal({ ...base, status: "converted", group: "converted", aiSale: { status: "confirmed", evidence: [], marker: null } })).toBeNull();
  });

  it("perdido logo depois de pedir para pagar", () => {
    const signal = reviewSignal({ ...base, status: "lost", group: null, paymentRequestBeforeLost: { text: "me manda o boleto que eu pago hoje", at: "2026-12-05T19:02:00.000Z" } });
    expect(signal?.reason).toBe("lost_after_payment");
  });

  it("WhatsApp parado há mais de 4 horas úteis com o lead em troca até ali", () => {
    const signal = reviewSignal({ ...base, group: "closing", status: "under_analysis", brokerLastAnyMessageAt: "2026-12-05T16:58:00.000Z", lastBrokerMessageAt: "2026-12-05T16:58:00.000Z", lastCustomerMessageAt: "2026-12-05T12:30:00.000Z" });
    expect(signal?.reason).toBe("whatsapp_stopped");
  });

  it("só o cliente fala há 2 dias", () => {
    const signal = reviewSignal({ ...base, lastBrokerMessageAt: "2026-12-04T12:00:00.000Z", lastCustomerMessageAt: "2026-12-07T11:00:00.000Z", customerMessagesSinceBroker: 3 });
    expect(signal?.reason).toBe("only_customer");
  });

  it("conferido vale até surgir sinal mais novo", () => {
    const signal = { reason: "only_customer" as const, why: "", evidence: "", signalAt: "2026-12-07T11:00:00.000Z" };
    expect(stillChecked({ checkedAt: "2026-12-07T12:00:00.000Z", reason: "only_customer" }, signal)).toBe(true);
    expect(stillChecked({ checkedAt: "2026-12-07T10:00:00.000Z", reason: "only_customer" }, signal)).toBe(false);
    expect(stillChecked({ checkedAt: "2026-12-07T12:00:00.000Z", reason: "whatsapp_stopped" }, signal)).toBe(false);
  });
});

describe("apoios", () => {
  it("conta só horas úteis", () => {
    // domingo inteiro não conta
    expect(businessHoursBetween("2026-12-06T03:00:00.000Z", "2026-12-07T03:00:00.000Z")).toBe(0);
    // segunda 8h às 12h de Brasília
    expect(businessHoursBetween("2026-12-07T11:00:00.000Z", "2026-12-07T15:00:00.000Z")).toBe(4);
  });

  it("reconhece pedido de pagamento", () => {
    expect(asksToPay("me manda o boleto")).toBe(true);
    expect(asksToPay("qual a chave pix?")).toBe(true);
    expect(asksToPay("vou pensar e te falo")).toBe(false);
  });
});
