import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RefreshDetails } from "@/app/refresh-fundamentals-button";
import { refreshOutcomeGroups } from "@/app/refresh-outcome-groups";

describe("fundamentals refresh detail rendering", () => {
  it("keeps foreign-filer evidence separate and omits empty outcomes", () => {
    const groups = refreshOutcomeGroups([
      { ticker: "ACME", status: "fetched", reasonCode: null, message: "Fetched." },
      {
        ticker: "FOREIGN",
        status: "data_gap",
        reasonCode: "foreign_filer_partial",
        message: "Partial filing evidence.",
      },
      {
        ticker: "NOSEC",
        status: "data_gap",
        reasonCode: "no_sec_record",
        message: "No filing record.",
      },
    ]);

    expect(groups.map((group) => group.label)).toEqual([
      "fetched",
      "foreign filer, partial evidence",
      "data gaps",
    ]);
    expect(groups[1]?.tickers).toEqual(["FOREIGN"]);
    expect(groups[2]?.tickers).toEqual(["NOSEC"]);
    expect(refreshOutcomeGroups([])).toEqual([]);
  });

  it("shows a shared reason once and lists each ticker once", () => {
    const html = renderToStaticMarkup(
      createElement(RefreshDetails, {
        outcomes: [
          { ticker: "ACME", status: "fetched", reasonCode: null, message: "Fetched successfully." },
          { ticker: "DEMO", status: "fetched", reasonCode: null, message: "Fetched successfully." },
        ],
      }),
    );

    expect(html.match(/ACME/g)).toHaveLength(1);
    expect(html.match(/DEMO/g)).toHaveLength(1);
    expect(html.match(/Fetched successfully/g)).toHaveLength(1);
  });

  it("groups differing reasons under their respective tickers", () => {
    const html = renderToStaticMarkup(
      createElement(RefreshDetails, {
        outcomes: [
          { ticker: "ACME", status: "data_gap", reasonCode: "no_sec_record", message: "No filing record." },
          { ticker: "DEMO", status: "data_gap", reasonCode: "no_sec_record", message: "Filing is stale." },
        ],
      }),
    );

    expect(html).toContain("ACME — No filing record");
    expect(html).toContain("DEMO — Filing is stale");
    expect(html.match(/No filing record/g)).toHaveLength(1);
  });
});
