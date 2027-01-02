import { describe, expect, it } from "vitest";
import { progressLine } from "../scripts/evals/ai1-local-cli";

describe("local eval progress line", () => {
  it("reports the current position out of the total", () => {
    expect(progressLine(1, 47)).toBe("\rClassifying 1 of 47…");
    expect(progressLine(23, 47)).toBe("\rClassifying 23 of 47…");
    expect(progressLine(47, 47)).toBe("\rClassifying 47 of 47…");
  });

  it("rewrites the same line rather than appending", () => {
    // A carriage return keeps a long run from flooding the terminal.
    expect(progressLine(5, 10).startsWith("\r")).toBe(true);
    expect(progressLine(5, 10)).not.toContain("\n");
  });
});
