import type { RefreshOutcome } from "@/domain/fundamentals/refresh";

export interface RefreshOutcomeGroup {
  key: string;
  label: string;
  subgroups: Array<{
    reason: string;
    tickers: string[];
  }>;
  tickers: string[];
}

export function refreshOutcomeGroups(outcomes: RefreshOutcome[]): RefreshOutcomeGroup[] {
  const groups = [
    {
      key: "fetched",
      label: "fetched",
      outcomes: outcomes.filter((outcome) => outcome.status === "fetched"),
    },
    {
      key: "cached",
      label: "already fresh",
      outcomes: outcomes.filter((outcome) => outcome.status === "cached"),
    },
    {
      key: "foreign",
      label: "foreign filer, partial evidence",
      outcomes: outcomes.filter((outcome) => outcome.reasonCode === "foreign_filer_partial"),
    },
    {
      key: "gaps",
      label: "data gaps",
      outcomes: outcomes.filter(
        (outcome) =>
          outcome.status === "data_gap" && outcome.reasonCode !== "foreign_filer_partial",
      ),
    },
    {
      key: "failed",
      label: "could not fetch",
      outcomes: outcomes.filter((outcome) => outcome.status === "failed"),
    },
  ].filter((group) => group.outcomes.length > 0);

  return groups.map((group) => {
    const subgroups = new Map<string, string[]>();
    for (const outcome of group.outcomes) {
      const tickers = subgroups.get(outcome.message) ?? [];
      tickers.push(outcome.ticker);
      subgroups.set(outcome.message, tickers);
    }
    return {
      key: group.key,
      label: group.label,
      tickers: group.outcomes.map((outcome) => outcome.ticker),
      subgroups: [...subgroups].map(([reason, groupTickers]) => ({
        reason,
        tickers: groupTickers,
      })),
    };
  });
}
