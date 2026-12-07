import { describe, expect, it } from "vitest";

import { decideReentryPath, isStaleOwnerOnReentry, parseStagnantDays } from "./reentry-stale-owner";

const now = new Date("2026-11-23T12:00:00Z");
const daysAgo = (days: number) => new Date(now.getTime() - days * 24 * 60 * 60 * 1000);

describe("isStaleOwnerOnReentry", () => {
  it("releases a lead whose broker left it stalled for longer than the limit", () => {
    expect(isStaleOwnerOnReentry({ corretorId: "b1", status: "in_contact", stageEnteredAt: daysAgo(40), assignedAt: daysAgo(40) }, now, 3)).toBe(true);
  });

  it("keeps a lead the broker moved recently", () => {
    expect(isStaleOwnerOnReentry({ corretorId: "b1", status: "negotiation", stageEnteredAt: daysAgo(1), assignedAt: daysAgo(40) }, now, 3)).toBe(false);
  });

  it("never touches a lead without broker, sold or lost", () => {
    expect(isStaleOwnerOnReentry({ corretorId: null, status: "distributed", stageEnteredAt: daysAgo(40), assignedAt: null }, now, 3)).toBe(false);
    expect(isStaleOwnerOnReentry({ corretorId: "b1", status: "converted", stageEnteredAt: daysAgo(40), assignedAt: daysAgo(40) }, now, 3)).toBe(false);
    expect(isStaleOwnerOnReentry({ corretorId: "b1", status: "lost", stageEnteredAt: daysAgo(40), assignedAt: daysAgo(40) }, now, 3)).toBe(false);
  });

  it("falls back to the assignment date and reads the company limit", () => {
    expect(isStaleOwnerOnReentry({ corretorId: "b1", status: "distributed", stageEnteredAt: null, assignedAt: daysAgo(5) }, now, parseStagnantDays("7"))).toBe(false);
    expect(isStaleOwnerOnReentry({ corretorId: "b1", status: "distributed", stageEnteredAt: null, assignedAt: daysAgo(5) }, now, parseStagnantDays(null))).toBe(true);
  });
});

describe("decideReentryPath", () => {
  const base = { fromWhatsAppMessage: false, skipAi: false, corretorId: null, staleOwner: false, status: "new", qualificationStatus: "cold", qualificationState: "QUALIFIED" };

  it("lead com corretor em Distribuído ou Em atendimento: pergunta do pós-venda", () => {
    expect(decideReentryPath({ ...base, corretorId: "b1", status: "distributed" })).toBe("post_sale_check");
    expect(decideReentryPath({ ...base, corretorId: "b1", status: "in_contact" })).toBe("post_sale_check");
  });

  it("corretor que deixou o lead parado: segue a redistribuição de sempre", () => {
    expect(decideReentryPath({ ...base, corretorId: "b1", status: "distributed", staleOwner: true })).toBe("default");
  });

  it("lead que já avançou com o corretor, vendido ou perdido: nada muda", () => {
    expect(decideReentryPath({ ...base, corretorId: "b1", status: "quote_sent" })).toBe("default");
    expect(decideReentryPath({ ...base, corretorId: "b1", status: "converted" })).toBe("default");
    expect(decideReentryPath({ ...base, status: "lost" })).toBe("default");
  });

  it("baixa aptidão sem corretor: qualifica de novo na mesma fila", () => {
    expect(decideReentryPath(base)).toBe("requalify_same_queue");
    expect(decideReentryPath({ ...base, qualificationState: "PARTIAL" })).toBe("requalify_same_queue");
  });

  it("sem corretor, mas não é baixa aptidão ou já está qualificando: nada muda", () => {
    expect(decideReentryPath({ ...base, qualificationStatus: "warm" })).toBe("default");
    expect(decideReentryPath({ ...base, qualificationState: "IN_PROGRESS" })).toBe("default");
    expect(decideReentryPath({ ...base, skipAi: true })).toBe("default");
  });

  it("quem volta escrevendo no WhatsApp segue o caminho da mensagem", () => {
    expect(decideReentryPath({ ...base, fromWhatsAppMessage: true })).toBe("default");
    expect(decideReentryPath({ ...base, fromWhatsAppMessage: true, corretorId: "b1", status: "distributed" })).toBe("default");
  });
});
