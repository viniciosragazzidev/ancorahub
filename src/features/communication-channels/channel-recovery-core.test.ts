import { describe, expect, it } from "vitest";

import { recoveryResultText, recoverySinceError, selectRecoveryCandidates, type RecoveryContactRow } from "./channel-recovery-core";

const since = new Date("2026-11-28T04:38:00Z");
const at = (iso: string) => new Date(iso);
const row = (patch: Partial<RecoveryContactRow>): RecoveryContactRow => ({
  phone: "5521999990000",
  firstAt: at("2026-11-29T12:00:00Z"),
  firstIncomingAt: at("2026-11-29T12:00:00Z"),
  firstIncomingMessageId: "wamid.1",
  hasLead: false,
  hasClient: false,
  ...patch,
});

describe("recuperar contatos de um número", () => {
  it("pega quem escreveu primeiro depois da queda e ainda não é lead", () => {
    const rows = [
      row({ phone: "a" }),
      row({ phone: "b", hasLead: true }),
      row({ phone: "c", hasClient: true }),
      row({ phone: "d", firstAt: at("2026-11-20T12:00:00Z"), firstIncomingAt: at("2026-11-20T12:00:00Z") }),
      row({ phone: "e", firstAt: at("2026-11-29T11:00:00Z") }), // a empresa começou a conversa
      row({ phone: "f", firstIncomingAt: null, firstIncomingMessageId: null }),
      row({ phone: "g", firstAt: at("2026-11-28T05:00:00Z"), firstIncomingAt: at("2026-11-28T05:00:00Z") }),
    ];
    expect(selectRecoveryCandidates(rows, since).map((item) => item.phone)).toEqual(["g", "a"]);
  });

  it("valida o início", () => {
    const now = at("2026-12-01T12:00:00Z");
    expect(recoverySinceError(since, now)).toBeNull();
    expect(recoverySinceError(at("2026-12-02T00:00:00Z"), now)).toBe("O início não pode ser no futuro.");
    expect(recoverySinceError(at("2026-01-01T00:00:00Z"), now)).toBe("A Meta só compartilha até 6 meses de conversas.");
    expect(recoverySinceError(new Date("x"), now)).toBe("Escolha a data e a hora de início.");
  });

  it("escreve o resultado", () => {
    expect(recoveryResultText({ created: 12, existing: 3, skipped: 1, remaining: 0 }, "FILA TATIANA")).toBe("12 leads criados na FILA TATIANA. 3 já existiam. 1 contato ficou de fora (equipe ou recusado).");
    expect(recoveryResultText({ created: 1, existing: 0, skipped: 0, remaining: 5 }, null)).toBe("1 lead criado. Faltam 5: rode de novo.");
  });
});
