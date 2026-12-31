import fixture from "../../fixtures/demo/demo-portfolio.json";
import {
  parseProvenance,
  type DatasetProvenance,
} from "./provenance";

export interface DemoPortfolioFixture {
  provenance: DatasetProvenance;
  name: string;
  accounts: Array<{
    name: string;
    positions: Array<{ name: string; weightPct: number }>;
  }>;
}

export function loadDemoPortfolioFixture(): DemoPortfolioFixture {
  const value = fixture as unknown as { provenance: unknown };
  return {
    ...(fixture as unknown as Omit<DemoPortfolioFixture, "provenance">),
    provenance: parseProvenance(value.provenance),
  };
}
