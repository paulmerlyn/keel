import type { SnapshotRecord } from "@/domain/conformity/snapshot";
import { RunConformityButton } from "./run-conformity-button";
import { RefreshFundamentalsButton } from "./refresh-fundamentals-button";

function formatUsd(cents: number): string {
  return (cents / 100).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
  });
}

function bucketLabel(bucket: string): string {
  return bucket.replace(/_/g, " ");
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
  status: string;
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
    <div className="space-y-8">
      <section className="rounded-2xl border border-emerald-900/10 bg-white p-6">
        <p className="text-sm font-semibold uppercase tracking-[0.18em] text-emerald-800">
          Conformity score
        </p>
        <p className="mt-2 text-5xl font-semibold tracking-tight text-[#17231f]">
          {snapshot.score.toFixed(1)}
        </p>
        <p className="mt-2 text-sm text-[#52615b]">
          {formatUsd(snapshot.totalValueUsdCents)} total · as of{" "}
          {formatAsOf(snapshot.asOfAt)} · {snapshot.provenance.source} data
        </p>
        {snapshot.skippedRules.length > 0 ? (
          <ul className="mt-3 space-y-1 text-sm text-amber-900">
            {snapshot.skippedRules.map((rule) => (
              <li key={rule.rule}>{rule.reason}</li>
            ))}
          </ul>
        ) : null}
        <RunConformityButton />
        <RefreshFundamentalsButton demo={snapshot.provenance.source === "demo"} />
      </section>

      <section className="rounded-2xl border border-emerald-900/10 bg-white p-6">
        <h2 className="text-lg font-semibold text-[#17231f]">Bucket weights</h2>
        <table className="mt-3 w-full text-left text-sm">
          <thead className="text-[#65716c]">
            <tr>
              <th className="py-1">Bucket</th>
              <th className="py-1">Weight</th>
              <th className="py-1">Target</th>
              <th className="py-1">Band</th>
              <th className="py-1">Position</th>
            </tr>
          </thead>
          <tbody>
            {snapshot.buckets.map((bucket) => (
              <tr className="border-t border-emerald-900/10" key={bucket.bucket}>
                <td className="py-2 capitalize text-[#17231f]">{bucketLabel(bucket.bucket)}</td>
                <td className="py-2">{bucket.weightPct.toFixed(1)}%</td>
                <td className="py-2">{bucket.targetPct.toFixed(1)}%</td>
                <td className="py-2">
                  {bucket.band[0].toFixed(1)}–{bucket.band[1].toFixed(1)}%
                </td>
                <td className="py-2">{bandPosition(bucket)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="rounded-2xl border border-emerald-900/10 bg-white p-6">
        <h2 className="text-lg font-semibold text-[#17231f]">Violations</h2>
        {ranked.length === 0 ? (
          <p className="mt-2 text-sm text-[#52615b]">
            Every evaluated rule is within its band or cap.
          </p>
        ) : (
          <ul className="mt-3 space-y-3">
            {ranked.map((violation, index) => (
              <li className="rounded-lg border border-emerald-900/10 p-3" key={`${violation.rule}-${index}`}>
                <p className="text-sm font-medium text-[#17231f]">{violation.message}</p>
                <p className="mt-1 text-xs text-[#65716c]">
                  {violation.severity} · {violation.distancePp.toFixed(1)} pp ·{" "}
                  {violation.pointsLost.toFixed(1)} points lost
                  {violation.positions.length > 0
                    ? ` · ${violation.positions.join(", ")}`
                    : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl border border-emerald-900/10 bg-white p-6">
        <h2 className="text-lg font-semibold text-[#17231f]">Holdings</h2>
        <p className="mt-2 text-sm text-[#52615b]">
          {reviewCount === 0
            ? "No holdings are waiting for a bucket decision."
            : `${reviewCount} ${reviewCount === 1 ? "holding is" : "holdings are"} waiting for a bucket decision.`}
        </p>
        <a className="mt-3 inline-block text-sm font-semibold text-emerald-800 underline" href="/review">
          Holdings
          {reviewCount > 0 ? (
            <span className="ml-2 rounded-full bg-emerald-800 px-2 py-0.5 text-xs font-semibold text-white">
              {reviewCount}
            </span>
          ) : null}
        </a>
      </section>
    </div>
  );
}
