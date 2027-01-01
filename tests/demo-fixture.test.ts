import { describe, expect, it } from "vitest";
import { openKeelDatabase } from "@/db/database";
import { latestSnapshot } from "@/domain/conformity/snapshot";

describe("demo fixture conformity", () => {
  it("scores in a plausible mid-range with a named violation", async () => {
    const database = await openKeelDatabase({
      filename: ":memory:",
      dataSource: "demo",
      seedDemo: true,
    });
    const snapshot = latestSnapshot(database, "demo-portfolio");

    expect(snapshot).not.toBeNull();
    // A public demo that scores 0 teaches nothing; a perfect score teaches
    // nothing either. The fixture is tuned to land in the middle.
    expect(snapshot!.score).toBeGreaterThanOrEqual(75);
    expect(snapshot!.score).toBeLessThanOrEqual(90);

    // At least one violation, so the violations panel demonstrates itself.
    expect(snapshot!.violations.length).toBeGreaterThan(0);
    expect(snapshot!.violations.some((violation) => violation.rule === "speculative_tail_cap")).toBe(
      true,
    );
    database.close();
  });

  it("leaves nothing in the review queue", async () => {
    const database = await openKeelDatabase({
      filename: ":memory:",
      dataSource: "demo",
      seedDemo: true,
    });
    const open = database.db
      .prepare(
        "SELECT COUNT(*) AS count FROM classification_review_queue WHERE dataset_id = 'demo-portfolio' AND status = 'open'",
      )
      .get() as { count: number };

    expect(open.count).toBe(0);
    database.close();
  });

  it("keeps the demo provenance and banner untouched", async () => {
    const database = await openKeelDatabase({
      filename: ":memory:",
      dataSource: "demo",
      seedDemo: true,
    });
    const snapshot = latestSnapshot(database, "demo-portfolio");

    expect(snapshot!.provenance).toEqual({
      source: "demo",
      datasetId: "demo-portfolio",
      datasetVersion: "1",
    });
    database.close();
  });
});
