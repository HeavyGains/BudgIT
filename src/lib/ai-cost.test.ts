import { describe, expect, it } from "vitest";
import { costMicros, formatMicros } from "./ai-cost";

describe("costMicros", () => {
  it("prices tokens in millionths of a dollar", () => {
    expect(costMicros("claude-haiku-5-5", 3000, 1000)).toBe(800);
    expect(costMicros("claude-sonnet-5-5", 1000, 100)).toBe(3000);
    expect(costMicros("claude-haiku-5-5", 1, 0)).toBe(1); // rounds up, never free
  });

  it("prices an unknown model as Opus", () => {
    expect(costMicros("something-new", 1000, 0)).toBe(4000);
  });
});

describe("formatMicros", () => {
  it("keeps tiny amounts visible", () => {
    expect(formatMicros(0)).toBe("$0.00");
    expect(formatMicros(800)).toBe("$0.0008");
    expect(formatMicros(30_000)).toBe("$0.03");
    expect(formatMicros(1_000_000)).toBe("$1.00");
  });
});
