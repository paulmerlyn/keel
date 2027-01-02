import type { SnapshotRecord } from "@/domain/conformity/snapshot";
import { withoutTrailingPeriod } from "./ui-copy";

export function skippedRuleMessage(rule: string): string {
  if (rule === "theme_cap") {
    return "One check was skipped: holdings aren't tagged by theme yet, so Keel can't measure concentration in one theme (such as AI or data centers)";
  }
  return "One check was skipped because Keel is missing information that check needs";
}

export function skippedRuleLabel(rule: string): string {
  return rule === "theme_cap" ? "Theme concentration check" : "Additional check";
}

export function violationMessage(
  violation: SnapshotRecord["violations"][number],
): string {
  if (violation.rule === "theme_cap") {
    const rawTheme = violation.message.match(/^Theme ([\w-]+) is/)?.[1] ?? "this theme";
    const theme =
      rawTheme === "ai_datacenter"
        ? "AI and data centers"
        : rawTheme.replace(/[_-]/g, " ");
    const weight = violation.weightPct?.toFixed(1).replace(/\.0$/, "") ?? "some";
    const limit = violation.maxPct?.toFixed(1).replace(/\.0$/, "") ?? "the allowed";
    return `The portfolio has ${weight}% in ${theme}, above the ${limit}% limit`;
  }

  if (violation.rule === "unclassified_max") {
    const names = violation.positions.join(", ");
    return names
      ? `${names} ${violation.positions.length === 1 ? "needs" : "need"} a bucket decision`
      : "Some holdings need a bucket decision";
  }

  return withoutTrailingPeriod(violation.message);
}

function formatPct(value: number): string {
  return value.toFixed(1).replace(/\.0$/, "");
}

function countLabel(count: number, singular: string, plural: string): string {
  if (count === 1) return `one ${singular}`;
  return `${count} ${plural}`;
}

export function conformitySummary(
  snapshot: Pick<SnapshotRecord, "buckets" | "violations">,
): string {
  const outsideBandCount = snapshot.buckets.filter(
    (bucket) => bucket.bucket !== "unclassified" && bucket.status !== "in_band",
  ).length;
  const capViolations = snapshot.violations.filter(
    (violation) => violation.rule === "single_name_cap",
  );
  const holdingCount = new Set(capViolations.flatMap((violation) => violation.positions)).size;
  const capPct = capViolations[0]?.maxPct;

  const bandStatus =
    outsideBandCount === 0
      ? "Every bucket is inside its band"
      : `${countLabel(outsideBandCount, "bucket is", "buckets are")} outside ${
          outsideBandCount === 1 ? "its band" : "their bands"
        }`;
  const capStatus =
    holdingCount === 0
      ? "no holdings exceed the single-name cap"
      : `${countLabel(holdingCount, "holding exceeds", "holdings exceed")} the ${
          capPct === undefined ? "" : `${formatPct(capPct)}% `
        }single-name cap`;

  return `${bandStatus}; ${capStatus}`;
}
