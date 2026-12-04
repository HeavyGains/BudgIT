import { describe, expect, it } from "vitest";
import { cleanCategoryName, swapChoice } from "./categories";

describe("cleanCategoryName", () => {
  it("tidies spaces and caps the length", () => {
    expect(cleanCategoryName("  Kids   stuff ")).toBe("Kids stuff");
    expect(cleanCategoryName("x".repeat(50))).toHaveLength(40);
    expect(cleanCategoryName("   ")).toBeNull();
  });
});

describe("swapChoice", () => {
  it("renames a choice", () => {
    expect(swapChoice('["Dining","Travel"]', "Dining", "Eating out", "Shopping")).toBe('["Eating out","Travel"]');
  });
  it("drops a removed choice, duplicates and the suggestion itself", () => {
    expect(swapChoice('["Dining","Travel"]', "Dining", null, null)).toBe('["Travel"]');
    expect(swapChoice('["Dining","Travel"]', "Dining", "Travel", null)).toBe('["Travel"]');
    expect(swapChoice('["Dining","Travel"]', "Dining", "Travel", "Travel")).toBe("[]");
  });
  it("survives bad JSON", () => {
    expect(swapChoice("nope", "Dining", null, null)).toBe("[]");
  });
});
