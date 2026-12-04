import { describe, expect, it } from "vitest";
import { cleanCategoryName, layoutProblem, moveCategory, moveGroup, swapChoice } from "./categories";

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

describe("category layout", () => {
  const layout = [
    { id: 1, categoryIds: [10, 11] },
    { id: 2, categoryIds: [12] },
  ];
  it("moves a category within and between groups", () => {
    expect(moveCategory(layout, 11, 1, 0)).toEqual([{ id: 1, categoryIds: [11, 10] }, { id: 2, categoryIds: [12] }]);
    expect(moveCategory(layout, 10, 2, 99)).toEqual([{ id: 1, categoryIds: [11] }, { id: 2, categoryIds: [12, 10] }]);
    expect(moveCategory(layout, 10, 3, 0)).toBe(layout);
  });
  it("moves a group", () => {
    expect(moveGroup(layout, 2, 0).map((g) => g.id)).toEqual([2, 1]);
    expect(moveGroup(layout, 1, 5).map((g) => g.id)).toEqual([2, 1]);
  });
  it("checks every group and category is there once", () => {
    expect(layoutProblem(layout, [1, 2], [10, 11, 12])).toBeNull();
    expect(layoutProblem(layout, [1, 2], [10, 11, 12, 13])).not.toBeNull();
    expect(layoutProblem([...layout, { id: 2, categoryIds: [] }], [1, 2], [10, 11, 12])).not.toBeNull();
    expect(layoutProblem([{ id: 1, categoryIds: [10, 10, 11] }, { id: 2, categoryIds: [12] }], [1, 2], [10, 11, 12])).not.toBeNull();
  });
});
