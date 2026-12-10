import { describe, expect, it } from "vitest";
import { candidates, planStatus, type PaymentRow, type PlanRow } from "./card-plan";

const pay = (id: number, date: string, dollars: number, description = "SOFI CC PAY", flowNote: string | null = "Card payment"): PaymentRow => ({
  id,
  date,
  cents: -dollars * 100,
  description,
  vendor: null,
  flowNote,
});

// Jason's real case: $800 planned for 12/7 (saved before set dates were kept), paid from checking 12/8.
const plan: PlanRow = { cents: 80000, on: "2026-12-07", setOn: null, paidId: null };
const rows = [pay(1533, "2026-11-07", 800, "SoFi Credit Card"), pay(1581, "2026-12-01", 742, "ST OF CA DMV", null), pay(1630, "2026-12-08", 800)];

describe("planStatus", () => {
  it("matches the real payment a day late with different bank wording", () => {
    const s = planStatus(plan, rows, "2026-12-09");
    expect(s).toMatchObject({ kind: "paid", linked: false, tx: { id: 1630 } });
  });

  it("matches a payment made early, before the planned day", () => {
    const s = planStatus({ ...plan, on: "2026-12-12", setOn: "2026-12-05" }, rows, "2026-12-09");
    expect(s).toMatchObject({ kind: "paid", tx: { id: 1630 } });
  });

  it("never matches a payment from before the plan was set", () => {
    const s = planStatus({ ...plan, on: "2026-12-12", setOn: "2026-12-09" }, rows, "2026-12-09");
    expect(s.kind).toBe("upcoming");
  });

  it("keeps waiting a few days past the date, then gives up", () => {
    const none = rows.filter((r) => r.id !== 1630);
    expect(planStatus(plan, none, "2026-12-10").kind).toBe("waiting");
    expect(planStatus(plan, none, "2026-12-13").kind).toBe("missed");
  });

  it("leaves a different amount for Jason to pick, then honors his pick", () => {
    const odd = [pay(1700, "2026-12-08", 750)];
    expect(planStatus(plan, odd, "2026-12-09").kind).toBe("waiting");
    expect(candidates(plan, odd).map((r) => r.id)).toEqual([1700]);
    expect(planStatus({ ...plan, paidId: 1700 }, odd, "2026-12-09")).toMatchObject({ kind: "paid", linked: true });
  });

  it("stops auto matching after Not this one", () => {
    expect(planStatus({ ...plan, paidId: 0 }, rows, "2026-12-09").kind).toBe("waiting");
  });
});

describe("candidates", () => {
  it("puts real card payments first and drops amounts far off", () => {
    const list = candidates(plan, [...rows, pay(1593, "2026-12-02", 3850, "Haven Properties", null)]);
    expect(list.map((r) => r.id)).toEqual([1630, 1581]);
  });
});
