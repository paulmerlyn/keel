import type { SnapshotRecord } from "@/domain/conformity/snapshot";
import Link from "next/link";
import { BucketBadge, bucketClass } from "./bucket-badge";
import {
  conformitySummary,
  skippedRuleLabel,
  skippedRuleMessage,
  violationMessage,
} from "./dashboard-copy";
import { HelpTip } from "./help-tip";
import { RunConformityButton } from "./run-conformity-button";
import { RefreshFundamentalsButton } from "./refresh-fundamentals-button";

function formatUsd(cents: number): string {
  return (cents / 100).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
  });
}

/**
 * The as-of value is a date, not a timestamp. A date-only string is already
 * local, so it is shown as-is; a full timestamp is rendered in local time so
 * an evening run never displays tomorrow's date.
 */
function formatAsOf(value: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString("en-CA");
}

/**
 * Plain-English band position. Never an unsigned "headroom" that reads as
 * room to grow when the bucket is empty.
 */
function bandPosition(bucket: {
  weightPct: number;
  band: [number, number];
}): string {
  const [minPct, maxPct] = bucket.band;
  if (bucket.weightPct < minPct) {
    return `${(minPct - bucket.weightPct).toFixed(1)} pp below minimum`;
  }
  if (bucket.weightPct > maxPct) {
    return `${(bucket.weightPct - maxPct).toFixed(1)} pp over maximum`;
  }
  return `${(maxPct - bucket.weightPct).toFixed(1)} pp of headroom`;
}

const severityGroups = [
  { severity: "critical", label: "Critical" },
  { severity: "warn", label: "Warnings" },
  { severity: "info", label: "Information" },
] as const;

export function Dashboard({
  snapshot,
  reviewCount,
}: {
  snapshot: SnapshotRecord;
  reviewCount: number;
}) {
  const ranked = [...snapshot.violations].sort((left, right) => {
    const order = { critical: 0, warn: 1, info: 2 } as const;
    return order[left.severity] - order[right.severity] || right.pointsLost - left.pointsLost;
  });

  return (
    <div className="card-stack">
      <section aria-labelledby="conformity-score-title" className="card score-card">
        <div className="score-primary">
          <h2 className="score-label" id="conformity-score-title">
            Conformity score
            <HelpTip label="Conformity score" topic="conformityScore" />
          </h2>
          <p className="score-number">{snapshot.score.toFixed(1)}</p>
          <progress
            aria-label="Conformity score out of 100"
            className="score-progress"
            max="100"
            value={snapshot.score}
          >
            {snapshot.score}
          </progress>
          <p className="score-context">
            {formatUsd(snapshot.totalValueUsdCents)} total · as of {formatAsOf(snapshot.asOfAt)} ·{" "}
            {snapshot.provenance.source} data
          </p>
          <p className="score-summary">
            {conformitySummary(snapshot)}{" "}
            <HelpTip label="Single-name cap" topic="singleNameCap" />
          </p>
        </div>
        {snapshot.skippedRules.length > 0 ? (
          <ul className="callout-list score-warning" aria-label="Checks not run">
            {snapshot.skippedRules.map((rule) => (
              <li className="callout callout-warning" key={rule.rule}>
                <p className="callout-message">{skippedRuleMessage(rule.rule)}</p>
                <p className="callout-detail">
                  {skippedRuleLabel(rule.rule)}
                  {rule.rule === "theme_cap" ? (
                    <HelpTip label="Theme concentration check" topic="themeConcentration" />
                  ) : null}
                </p>
                <p className="small-text">{rule.rule}</p>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="score-actions">
          <RunConformityButton />
          <RefreshFundamentalsButton demo={snapshot.provenance.source === "demo"} />
        </div>
      </section>

      <section aria-labelledby="bucket-weights-title" className="card">
        <h2 className="section-heading" id="bucket-weights-title">
          Bucket weights
          <HelpTip label="Bucket" topic="bucket" />
        </h2>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Bucket</th>
                <th className="table-numeric" scope="col">
                  Weight
                </th>
                <th className="table-numeric" scope="col">
                  Target
                </th>
                <th className="table-numeric" scope="col">
                  Band
                </th>
                <th className="table-numeric" scope="col">
                  Headroom (pp)
                  <HelpTip label="Headroom (pp)" topic="headroom" />
                </th>
              </tr>
            </thead>
            <tbody>
              {snapshot.buckets.map((bucket) => {
                const [minPct, maxPct] = bucket.band;
                const margin = Math.max((maxPct - minPct) * 0.2, 2);
                const scaleMin = Math.max(0, minPct - margin);
                const scaleMax = Math.min(100, maxPct + margin);
                const scaleRange = Math.max(scaleMax - scaleMin, 0.01);
                const scalePosition = (value: number) =>
                  Math.max(0, Math.min(100, ((value - scaleMin) / scaleRange) * 100));
                const bandStart = scalePosition(minPct);
                const bandEnd = scalePosition(maxPct);
                const marker = scalePosition(bucket.weightPct);
                const colorClass = bucketClass(bucket.bucket);

                return (
                  <tr key={bucket.bucket}>
                    <td data-label="Bucket">
                      <BucketBadge bucket={bucket.bucket} />
                    </td>
                    <td className="table-numeric" data-label="Weight">
                      <div className="bucket-cell">
                        <span className="numeric">{bucket.weightPct.toFixed(1)}%</span>
                        <div
                          aria-label={`${bucket.weightPct.toFixed(1)}% current weight; band starts at ${minPct.toFixed(1)}% and ends at ${maxPct.toFixed(1)}%`}
                          className="bucket-bar"
                          role="img"
                        >
                          <span
                            className={`bucket-bar-band ${colorClass}`}
                            style={{
                              left: `${bandStart}%`,
                              width: `${bandEnd - bandStart}%`,
                            }}
                          />
                          <span
                            className={`bucket-bar-marker ${colorClass}`}
                            style={{ left: `${marker}%` }}
                          />
                        </div>
                        <div className="bucket-scale-labels" aria-hidden="true">
                          <span>Min {minPct.toFixed(1)}%</span>
                          <span>Max {maxPct.toFixed(1)}%</span>
                        </div>
                      </div>
                    </td>
                    <td className="table-numeric numeric" data-label="Target">
                      {bucket.targetPct.toFixed(1)}%
                    </td>
                    <td className="table-numeric numeric" data-label="Band">
                      <span className="band-cell">
                        {minPct.toFixed(1)}–{maxPct.toFixed(1)}%
                      </span>
                    </td>
                    <td className="table-numeric numeric" data-label="Headroom (pp)">
                      {bandPosition(bucket)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="violations-title" className="card">
        <h2 className="section-heading" id="violations-title">
          Violations
        </h2>
        {ranked.length === 0 ? (
          <p className="empty-state">Every evaluated rule is within its band or cap</p>
        ) : (
          severityGroups.map(({ severity, label }) => {
            const group = ranked.filter((violation) => violation.severity === severity);
            if (group.length === 0) return null;
            const calloutClass =
              severity === "critical"
                ? "callout-critical"
                : severity === "warn"
                  ? "callout-warning"
                  : "callout-info";

            return (
              <div className="section-block" key={severity}>
                <h3 className="section-heading">{label}</h3>
                <ul className="callout-list">
                  {group.map((violation, index) => (
                    <li
                      className={`callout ${calloutClass}`}
                      key={`${violation.rule}-${index}`}
                    >
                      <p className="callout-message">{violationMessage(violation)}</p>
                      <p className="callout-detail">
                        {violation.severity} · {violation.distancePp.toFixed(1)} pp ·{" "}
                        {violation.pointsLost.toFixed(1)} points lost
                        {violation.positions.length > 0
                          ? ` · ${violation.positions.join(", ")}`
                          : ""}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })
        )}
      </section>

      <section aria-labelledby="dashboard-holdings-title" className="card">
        <h2 className="section-heading" id="dashboard-holdings-title">
          Holdings
        </h2>
        <p className="page-intro">
          {reviewCount === 0
            ? "No holdings are waiting for a bucket decision"
            : `${reviewCount} ${reviewCount === 1 ? "holding is" : "holdings are"} waiting for a bucket decision`}
        </p>
        <Link className="button button-secondary section-block" href="/review">
          Holdings
          {reviewCount > 0 ? (
            <span className="bucket-badge bucket-fits-preference">{reviewCount}</span>
          ) : null}
        </Link>
      </section>
    </div>
  );
}
