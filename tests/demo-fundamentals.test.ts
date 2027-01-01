import { describe, expect, it } from "vitest";
import { openKeelDatabase } from "@/db/database";
import { computeFacts } from "@/domain/fundamentals/facts";
import { readCachedFundamentals } from "@/domain/fundamentals/sec";

describe("demo mode fundamentals", () => {
  it("seeds synthetic fundamentals and never calls SEC", async () => {
    const database = await openKeelDatabase({
      filename: ":memory:",
      dataSource: "demo",
      seedDemo: true,
    });

    const rows = database.db
      .prepare("SELECT ticker, source FROM fundamentals ORDER BY ticker")
      .all() as Array<{ ticker: string; source: string }>;

    expect(rows.length).toBeGreaterThan(0);
    // Every demo fundamentals row is synthetic; none came from SEC.
    expect(rows.every((row) => row.source === "demo")).toBe(true);
    database.close();
  });

  it("computes facts from synthetic fundamentals", async () => {
    const database = await openKeelDatabase({
      filename: ":memory:",
      dataSource: "demo",
      seedDemo: true,
    });

    const record = readCachedFundamentals(database, "DEMO_EXAMPLE_COMPAN_A");
    expect(record).not.toBeNull();
    const facts = computeFacts(record!, {
      priceUsdCents: 10_000,
      priceDate: "2027-01-15",
      stale: false,
    });
    const netIncome = facts.find((fact) => fact.factId === "fact_net_income_ttm");
    expect(netIncome?.value).toBe(2_000_000_000);
    expect(netIncome?.dataGap).toBe(false);
    database.close();
  });

  it("leaves a demo ticker without invented fundamentals as a data gap", async () => {
    const database = await openKeelDatabase({
      filename: ":memory:",
      dataSource: "demo",
      seedDemo: true,
    });

    // Example Company C has no invented fundamentals, so it degrades to a gap
    // rather than a guessed zero.
    const record = readCachedFundamentals(database, "DEMO_EXAMPLE_COMPAN_C");
    expect(record).toBeNull();
    database.close();
  });
});
