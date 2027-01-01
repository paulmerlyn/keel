import { describe, expect, it } from "vitest";
import { computeFacts } from "@/domain/fundamentals/facts";
import {
  CACHE_PRUNING_VERSION,
  isCurrentPruningVersion,
  MAX_PERIODS_PER_CONCEPT,
  pruneCompanyFacts,
  RETAINED_CONCEPTS,
} from "@/domain/fundamentals/prune";
import type { FundamentalsRecord } from "@/domain/fundamentals/sec";

function entry(value: number, end: string, form = "10-K") {
  return {
    start: `${Number(end.slice(0, 4)) - 1}${end.slice(4)}`,
    end,
    val: value,
    fy: Number(end.slice(0, 4)),
    fp: "FY",
    form,
    accn: `0000000000-00-00000${end.slice(2, 4)}`,
  };
}

/** A synthetic companyfacts payload with retained and unrelated concepts. */
function syntheticPayload() {
  const usGaap: Record<string, unknown> = {};
  for (const concept of RETAINED_CONCEPTS) {
    usGaap[concept] = {
      units: {
        USD: [
          entry(1_000_000_000, "2027-01-15"),
          entry(900_000_000, "2026-01-15"),
        ],
      },
    };
  }
  // Concepts outside the allow-list, which pruning must drop.
  usGaap["UnrelatedConceptAlpha"] = {
    units: { USD: [entry(123, "2027-01-15")] },
  };
  usGaap["UnrelatedConceptBeta"] = {
    units: { USD: [entry(456, "2027-01-15")] },
  };
  return { cik: "0000000000", facts: { "us-gaap": usGaap } };
}

describe("fundamentals cache pruning", () => {
  it("keeps the retained concepts with their units and source references", () => {
    const pruned = pruneCompanyFacts(syntheticPayload());
    const retained = pruned.facts["us-gaap"];

    expect(Object.keys(retained).sort()).toEqual([...RETAINED_CONCEPTS].sort());
    const netIncome = retained["NetIncomeLoss"]?.units?.USD?.[0];
    expect(netIncome?.val).toBe(1_000_000_000);
    expect(netIncome?.end).toBe("2027-01-15");
    expect(netIncome?.form).toBe("10-K");
    expect(netIncome?.accn).toContain("0000000000");
  });

  it("drops concepts outside the allow-list", () => {
    const pruned = pruneCompanyFacts(syntheticPayload());
    const retained = pruned.facts["us-gaap"];
    expect(retained["UnrelatedConceptAlpha"]).toBeUndefined();
    expect(retained["UnrelatedConceptBeta"]).toBeUndefined();
  });

  it("bounds history per concept", () => {
    const many = {
      facts: {
        "us-gaap": {
          NetIncomeLoss: {
            units: {
              USD: Array.from({ length: 30 }, (_, index) =>
                entry(1_000_000_000 + index, `${2027 - index}-01-15`),
              ),
            },
          },
        },
      },
    };
    const pruned = pruneCompanyFacts(many);
    const entries = pruned.facts["us-gaap"]["NetIncomeLoss"]?.units?.USD ?? [];
    expect(entries).toHaveLength(MAX_PERIODS_PER_CONCEPT);
    // The most recent periods are kept.
    expect(entries[0]?.end).toBe("2027-01-15");
  });

  it("bounds by distinct periods so duplicates cannot consume the budget", () => {
    // Twelve distinct periods, each reported three times (original plus two
    // restatements). The bound must still yield twelve distinct periods.
    const duplicated = {
      facts: {
        "us-gaap": {
          NetIncomeLoss: {
            units: {
              USD: Array.from({ length: 12 }, (_, index) => {
                const end = `${2027 - index}-01-15`;
                return [0, 1, 2].map((copy) => ({
                  ...entry(1_000_000_000 + index + copy, end),
                  accn: `0000000000-00-0000${index}${copy}`,
                }));
              }).flat(),
            },
          },
        },
      },
    };
    const pruned = pruneCompanyFacts(duplicated);
    const entries = pruned.facts["us-gaap"]["NetIncomeLoss"]?.units?.USD ?? [];
    expect(entries).toHaveLength(MAX_PERIODS_PER_CONCEPT);
    expect(new Set(entries.map((item) => item.end)).size).toBe(MAX_PERIODS_PER_CONCEPT);
    // The most recent accession wins for a restated period.
    expect(entries[0]?.accn).toBe("0000000000-00-000002");
  });

  it("retains foreign-filer IFRS concepts when present", () => {
    const foreign = {
      facts: {
        "us-gaap": {},
        "ifrs-full": {
          ProfitLoss: { units: { USD: [entry(500_000_000, "2027-01-15")] } },
          Revenue: { units: { USD: [entry(2_000_000_000, "2027-01-15")] } },
          UnrelatedIfrsConcept: { units: { USD: [entry(1, "2027-01-15")] } },
        },
      },
    };
    const pruned = pruneCompanyFacts(foreign);
    const ifrs = pruned.facts["ifrs-full"];
    expect(ifrs?.["ProfitLoss"]?.units?.USD?.[0]?.val).toBe(500_000_000);
    expect(ifrs?.["Revenue"]?.units?.USD?.[0]?.val).toBe(2_000_000_000);
    expect(ifrs?.["UnrelatedIfrsConcept"]).toBeUndefined();
    expect(pruned.retainedConcepts).toContain("ifrs-full:ProfitLoss");
  });

  it("keeps a foreign filer an explicit data gap for fact computation", () => {
    // Fact computation reads US GAAP only, so an IFRS-only payload still
    // produces data gaps rather than guessed numbers.
    const foreign = {
      facts: {
        "ifrs-full": {
          ProfitLoss: { units: { USD: [entry(500_000_000, "2027-01-15")] } },
        },
      },
    };
    const pruned = pruneCompanyFacts(foreign);
    const facts = computeFacts(
      {
        ticker: "DEMO",
        cik: "0000000000",
        source: "sec",
        formType: "20-F",
        periodEnd: "2027-01-15",
        isForeignFiler: true,
        sicCode: null,
        sicDescription: null,
        payload: pruned,
        fetchedAt: "2027-01-15T00:00:00.000Z",
      },
      { priceUsdCents: 10_000, priceDate: "2027-01-15", stale: false },
    );
    expect(facts.every((fact) => fact.dataGap)).toBe(true);
  });

  it("records the pruning version and what was dropped", () => {
    const pruned = pruneCompanyFacts(syntheticPayload());
    expect(pruned.pruningVersion).toBe(CACHE_PRUNING_VERSION);
    expect(pruned.prunedCategories.length).toBeGreaterThan(0);
    expect(pruned.retainedConcepts.length).toBe(RETAINED_CONCEPTS.length);
    expect(isCurrentPruningVersion(pruned)).toBe(true);
  });

  it("treats an unpruned payload as an old version", () => {
    expect(isCurrentPruningVersion({ facts: {} })).toBe(false);
  });

  it("computes the same facts from a pruned payload as from the full one", () => {
    const full = syntheticPayload();
    const pruned = pruneCompanyFacts(full);
    const price = { priceUsdCents: 10_000, priceDate: "2027-01-15", stale: false };

    const record = (payload: unknown): FundamentalsRecord => ({
      ticker: "DEMO",
      cik: "0000000000",
      source: "sec",
      formType: "10-K",
      periodEnd: "2027-01-15",
      isForeignFiler: false,
      sicCode: 7372,
      sicDescription: "Example Software Services",
      payload,
      fetchedAt: "2027-01-15T00:00:00.000Z",
    });

    const fromFull = computeFacts(record(full), price);
    const fromPruned = computeFacts(record(pruned), price);

    expect(fromPruned.map((fact) => [fact.factId, fact.value, fact.dataGap])).toEqual(
      fromFull.map((fact) => [fact.factId, fact.value, fact.dataGap]),
    );
  });

  it("preserves a data gap when a retained concept is absent", () => {
    const pruned = pruneCompanyFacts({ facts: { "us-gaap": {} } });
    const facts = computeFacts(
      {
        ticker: "DEMO",
        cik: "0000000000",
        source: "sec",
        formType: "10-K",
        periodEnd: "2027-01-15",
        isForeignFiler: false,
        sicCode: 7372,
        sicDescription: "Example Software Services",
        payload: pruned,
        fetchedAt: "2027-01-15T00:00:00.000Z",
      },
      { priceUsdCents: 10_000, priceDate: "2027-01-15", stale: false },
    );
    // Every numeric fact is a data gap; the sector facts come from the SIC
    // code, which is independent of the XBRL payload.
    const numeric = facts.filter((fact) => fact.unit !== "text");
    expect(numeric.every((fact) => fact.dataGap)).toBe(true);
  });
});
