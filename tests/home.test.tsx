import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import Home from "@/app/page";

const originalDeployment = process.env.KEEL_DEPLOYMENT;
const originalDataSource = process.env.KEEL_DATA_SOURCE;

afterEach(() => {
  if (originalDeployment === undefined) {
    delete process.env.KEEL_DEPLOYMENT;
  } else {
    process.env.KEEL_DEPLOYMENT = originalDeployment;
  }
  if (originalDataSource === undefined) {
    delete process.env.KEEL_DATA_SOURCE;
  } else {
    process.env.KEEL_DATA_SOURCE = originalDataSource;
  }
});

describe("home page environment handling", () => {
  it("renders a plain-English configuration error instead of throwing", async () => {
    process.env.KEEL_DEPLOYMENT = "non_local";
    process.env.KEEL_DATA_SOURCE = "real";

    const markup = renderToStaticMarkup(await Home());

    expect(markup).toContain("Keel can’t start safely");
    expect(markup).toContain("Configuration needs attention");
    expect(markup).toContain("Non-local deployments may use demo data only");
    expect(markup).toContain('role="alert"');
    expect(markup).not.toContain("Demo data</div>");
  });
});
