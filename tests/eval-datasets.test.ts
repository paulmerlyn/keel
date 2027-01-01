import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  loadEvaluationDatasets,
  parseJsonlDataset,
} from "../scripts/evals/datasets";

describe("evaluation dataset loader", () => {
  it("loads both committed datasets and reports expected split counts", async () => {
    const summaries = await loadEvaluationDatasets();
    expect(summaries).toEqual([
      expect.objectContaining({
        kind: "ai1",
        total: 30,
        splits: { dev: 20, held_out: 10 },
        datasetVersion: "ai1-labels-v1",
      }),
      expect.objectContaining({
        kind: "ai1",
        total: 4,
        splits: { dev: 2, held_out: 2 },
        datasetVersion: "ai1-labels-v2",
      }),
      expect.objectContaining({
        kind: "ai2",
        total: 20,
        splits: { dev: 14, held_out: 6 },
        datasetVersion: "ai2-labels-v2",
      }),
    ]);
  });

  it("rejects malformed JSON with a filename and row number", () => {
    expect(() => parseJsonlDataset("{not json}", "ai1", "broken.jsonl")).toThrow(
      "broken.jsonl:1: malformed JSON",
    );
  });

  it("rejects malformed row shapes and missing cross-reference facts", () => {
    const ai1Lines = readFileSync(
      "evals/ai1-classification-v1.jsonl",
      "utf8",
    ).trimEnd().split("\n");
    const malformedAi1 = JSON.parse(ai1Lines[0]!);
    delete malformedAi1.label.expectedBucket;
    ai1Lines[0] = JSON.stringify(malformedAi1);
    expect(() => parseJsonlDataset(ai1Lines.join("\n"), "ai1")).toThrow(
      /invalid row shape/,
    );

    const ai2Lines = readFileSync(
      "evals/ai2-explanation-v2.jsonl",
      "utf8",
    ).trimEnd().split("\n");
    const malformedAi2 = JSON.parse(ai2Lines[0]!);
    malformedAi2.label.requiredFactIds = ["missing-fact"];
    ai2Lines[0] = JSON.stringify(malformedAi2);
    expect(() => parseJsonlDataset(ai2Lines.join("\n"), "ai2")).toThrow(
      /requiredFactIds references a missing input fact/,
    );
  });
});
