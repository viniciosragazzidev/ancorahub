import { describe, expect, it } from "vitest";
import { efeitoDoAckNoEnvio } from "./ack-envio";

describe("efeitoDoAckNoEnvio", () => {
  it("entregue marca entrega sem leitura", () => {
    expect(efeitoDoAckNoEnvio("delivered")).toEqual({ entregue: true, lido: false });
  });

  it("lido marca entrega e leitura", () => {
    expect(efeitoDoAckNoEnvio("read")).toEqual({ entregue: true, lido: true });
  });

  it("sent e failed não gravam entrega", () => {
    expect(efeitoDoAckNoEnvio("sent")).toBeNull();
    expect(efeitoDoAckNoEnvio("failed")).toBeNull();
  });
});
