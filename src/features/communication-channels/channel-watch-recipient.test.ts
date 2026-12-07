import { describe, expect, it } from "vitest";
import { isChannelWatchRecipient } from "./channel-watch-core";

describe("isChannelWatchRecipient", () => {
  it("só o diretor com o telefone escolhido recebe", () => {
    expect(isChannelWatchRecipient("5521959307782")).toBe(true);
    expect(isChannelWatchRecipient("(21) 95930-7782")).toBe(true);
    expect(isChannelWatchRecipient("5521988887777")).toBe(false);
    expect(isChannelWatchRecipient(null)).toBe(false);
  });
});
