import { describe, expect, it } from "vitest";

import { formatPerBroker, perBrokerAverage } from "./per-broker-average";

describe("média de indicações por corretor", () => {
  it("divide os distribuídos pelos corretores confirmados", () => {
    expect(perBrokerAverage(21, 3)).toBe(7);
    expect(formatPerBroker(perBrokerAverage(21, 3))).toBe("7");
    expect(formatPerBroker(perBrokerAverage(10, 4))).toBe("2,5");
    expect(formatPerBroker(perBrokerAverage(10, 3))).toBe("3,3");
  });
  it("sem corretor confirmado não há média", () => {
    expect(perBrokerAverage(28, 0)).toBeNull();
    expect(formatPerBroker(null)).toBe("—");
  });
});
