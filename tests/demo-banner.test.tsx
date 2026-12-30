import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DemoBanner } from "@/app/demo-banner";

describe("DemoBanner", () => {
  it("shows a persistent demo label for demo data", () => {
    const markup = renderToStaticMarkup(<DemoBanner dataSource="demo" />);
    expect(markup).toContain("Demo data");
    expect(markup).toContain('role="status"');
  });

  it("does not show the demo label for real data", () => {
    expect(renderToStaticMarkup(<DemoBanner dataSource="real" />)).toBe("");
  });
});
