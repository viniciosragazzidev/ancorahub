import { describe, expect, it } from "vitest";
import { percent, readPostSaleAnswers, summarizeBrokerPostSale, type BrokerPostSaleMessage } from "./post-sale-model";

function message(partial: Partial<BrokerPostSaleMessage>): BrokerPostSaleMessage {
  return {
    id: "s1", leadId: "l1", leadName: "Ana Costa", sentAt: "2026-12-01T12:00:00.000Z", repliedAt: null, channel: "meta", kindLabel: "R1 Checagem de atendimento",
    text: null, contacted: null, closedAnswer: null, rating: null, noContact: false, openAlert: false, leadStatus: "negotiation", convertedAt: null, ...partial,
  };
}

describe("summarizeBrokerPostSale", () => {
  it("sem mensagens não inventa taxa", () => {
    const summary = summarizeBrokerPostSale([]);
    expect(summary).toMatchObject({ sent: 0, responded: 0, contactRate: null, leads: 0, converted: 0, conversionRate: null, averageRating: null });
  });

  it("taxa de contato é respondidas ÷ enviadas", () => {
    const summary = summarizeBrokerPostSale([
      message({ id: "a", repliedAt: "2026-12-01T13:00:00.000Z", contacted: true, rating: 5 }),
      message({ id: "b", leadId: "l2", repliedAt: "2026-12-02T13:00:00.000Z", contacted: false, noContact: true, rating: 2 }),
      message({ id: "c", leadId: "l3" }),
    ]);
    expect(summary.sent).toBe(3);
    expect(summary.responded).toBe(2);
    expect(summary.contactRate).toBe(67);
    expect(summary.attended).toBe(1);
    expect(summary.attendanceAnswered).toBe(2);
    expect(summary.attendanceRate).toBe(50);
    expect(summary.noContact).toBe(1);
    expect(summary.averageRating).toBe(3.5);
    expect(summary.ratingCount).toBe(2);
  });

  it("conversão conta cada cliente uma vez, mesmo com várias mensagens", () => {
    const summary = summarizeBrokerPostSale([
      message({ id: "a", leadId: "l1", leadStatus: "converted", convertedAt: "2026-12-03T10:00:00.000Z", closedAnswer: "yes" }),
      message({ id: "b", leadId: "l1", leadStatus: "converted", convertedAt: "2026-12-03T10:00:00.000Z" }),
      message({ id: "c", leadId: "l2", leadName: "Bruno Reis", leadStatus: "converted", convertedAt: "2026-12-05T10:00:00.000Z" }),
      message({ id: "d", leadId: "l3", leadStatus: "lost", openAlert: true }),
      message({ id: "e", leadId: "l4" }),
    ]);
    expect(summary.leads).toBe(4);
    expect(summary.converted).toBe(2);
    expect(summary.conversionRate).toBe(50);
    expect(summary.saysClosed).toBe(1);
    expect(summary.openAlerts).toBe(1);
    expect(summary.convertedLeads.map((lead) => lead.leadName)).toEqual(["Bruno Reis", "Ana Costa"]);
  });

  it("ignora nota fora de 1 a 5", () => {
    expect(summarizeBrokerPostSale([message({ rating: 0 }), message({ id: "b", rating: 9 })]).averageRating).toBeNull();
  });
});

describe("percent", () => {
  it("arredonda e devolve null sem base", () => {
    expect(percent(1, 3)).toBe(33);
    expect(percent(0, 0)).toBeNull();
  });
});

describe("readPostSaleAnswers", () => {
  it("lê só valores conhecidos", () => {
    expect(readPostSaleAnswers({ contacted: true, closed: "deciding" })).toEqual({ contacted: true, closedAnswer: "deciding" });
    expect(readPostSaleAnswers({ contacted: "sim", closed: "talvez" })).toEqual({ contacted: null, closedAnswer: null });
    expect(readPostSaleAnswers(null)).toEqual({ contacted: null, closedAnswer: null });
  });
});
