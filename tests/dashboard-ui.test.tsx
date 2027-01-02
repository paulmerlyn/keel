import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { conformitySummary, skippedRuleMessage, violationMessage } from "@/app/dashboard-copy";
import { HelpTip } from "@/app/help-tip";
import { PageShell } from "@/app/page-shell";
import { withoutTrailingPeriod } from "@/app/ui-copy";
import type { SnapshotRecord } from "@/domain/conformity/snapshot";

const stylesheet = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");

describe("dashboard layout and explanations", () => {
  it("keeps score and skipped checks in separate desktop grid tracks", () => {
    expect(stylesheet).toMatch(
      /\.score-card\s*\{[\s\S]*?display:\s*grid;[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\)\s+minmax\(15rem,\s*0\.85fr\)/,
    );
    expect(stylesheet).toMatch(
      /\.score-primary\s*\{[\s\S]*?grid-column:\s*1;[\s\S]*?grid-row:\s*1;/,
    );
    expect(stylesheet).toMatch(
      /\.score-warning\s*\{[\s\S]*?grid-column:\s*2;[\s\S]*?grid-row:\s*1;/,
    );
  });

  it("stacks score and warning at the 320px phone breakpoint", () => {
    expect(stylesheet).toMatch(
      /@media\s*\(max-width:\s*700px\)[\s\S]*?\.score-card\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\)/,
    );
    expect(stylesheet).toMatch(
      /@media\s*\(max-width:\s*700px\)[\s\S]*?\.score-primary,\s*\.score-warning\s*\{[\s\S]*?grid-column:\s*1;[\s\S]*?grid-row:\s*auto;/,
    );
  });

  it("shows a plain-English skipped-check message without implementation jargon", () => {
    const message = skippedRuleMessage("theme_cap");
    expect(message).toContain("One check was skipped");
    expect(message).toContain("concentration in one theme");
    expect(message).not.toMatch(/denominator|theme cap|theme_cap/i);
    expect(message).not.toMatch(/\.$/);
  });

  it("summarizes bucket bands and single-name breaches in plain English", () => {
    const snapshot = {
      buckets: [
        {
          bucket: "fits_preference",
          weightPct: 38,
          targetPct: 38,
          band: [30, 45],
          status: "in_band",
          distanceToBandPp: 0,
          distanceToTargetPp: 0,
          valueUsdCents: 380_000,
          distanceToBandUsdCents: 0,
        },
        {
          bucket: "unclassified",
          weightPct: 0,
          targetPct: 0,
          band: [0, 0],
          status: "in_band",
          distanceToBandPp: 0,
          distanceToTargetPp: 0,
          valueUsdCents: 0,
          distanceToBandUsdCents: 0,
        },
      ],
      violations: [
        {
          rule: "single_name_cap",
          severity: "warn",
          weightPct: 6,
          maxPct: 5,
          distancePp: 1,
          pointsLost: 1,
          positions: ["Example Company A"],
          message: "Example Company A is above the single-name cap.",
        },
      ],
    } satisfies Pick<SnapshotRecord, "buckets" | "violations">;

    expect(conformitySummary(snapshot)).toBe(
      "Every bucket is inside its band; one holding exceeds the 5% single-name cap",
    );
  });

  it("translates internal theme names in visible warning text", () => {
    const violation: SnapshotRecord["violations"][number] = {
      rule: "theme_cap",
      severity: "warn",
      weightPct: 57,
      maxPct: 55,
      distancePp: 2,
      pointsLost: 1,
      positions: ["Example Company A"],
      message: "Theme ai_datacenter is 57% of the portfolio, above its 55% cap.",
    };

    expect(violationMessage(violation)).toBe(
      "The portfolio has 57% in AI and data centers, above the 55% limit",
    );
  });

  it("connects each help button to its plain-English explanation", () => {
    const markup = renderToStaticMarkup(
      <HelpTip label="Conformity score" topic="conformityScore" />,
    );
    const descriptionId = markup.match(/aria-describedby="([^"]+)"/)?.[1];

    expect(descriptionId).toBeDefined();
    expect(markup).toContain(`id="${descriptionId}"`);
    expect(markup).toContain('role="tooltip"');
    expect(markup).toContain("It is not a prediction of returns.");
  });

  it("uses the favicon mark and punctuation-free tagline in the shared header", () => {
    const markup = renderToStaticMarkup(
      <PageShell>
        <span>Page content</span>
      </PageShell>,
    );

    expect(markup).toContain('src="/favicon.ico"');
    expect(markup).toContain("recommendation features</p>");
    expect(markup).not.toContain("recommendation features.</p>");
  });

  it("selects a bucket with black text, white fill, and a strong black border", () => {
    const selectedRule = stylesheet.match(
      /\.segment-button\[aria-pressed="true"\]\s*\{([^}]*)\}/,
    )?.[1];

    expect(selectedRule).toContain("border: 2px solid #000000");
    expect(selectedRule).toContain("background: #ffffff");
    expect(selectedRule).toContain("color: #000000");
    expect(selectedRule).not.toContain("var(--color-accent)");
  });

  it("keeps the wordmark black and table headers in normal document flow", () => {
    const wordmarkRule = stylesheet.match(/\.wordmark\s*\{([^}]*)\}/)?.[1];
    const tableHeaderRule = stylesheet.match(/\.data-table thead th\s*\{([^}]*)\}/)?.[1];

    expect(wordmarkRule).toContain("color: #000000");
    expect(tableHeaderRule).not.toMatch(/position:\s*sticky/);
    expect(tableHeaderRule).not.toMatch(/z-index:/);
  });

  it("removes terminal periods from one-sentence descriptors but preserves explanations", () => {
    expect(withoutTrailingPeriod("The import could not be committed.")).toBe(
      "The import could not be committed",
    );
    expect(withoutTrailingPeriod("The file is missing. Check the selected file.")).toBe(
      "The file is missing. Check the selected file.",
    );
  });
});
