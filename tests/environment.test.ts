import { describe, expect, it } from "vitest";
import {
  EnvironmentConfigurationError,
  parseEnvironment,
} from "@/config/environment";

describe("parseEnvironment", () => {
  it.each([
    ["local", "demo"],
    ["local", "real"],
    ["non_local", "demo"],
  ] as const)("allows %s deployment with %s data", (deployment, dataSource) => {
    expect(
      parseEnvironment({
        KEEL_DEPLOYMENT: deployment,
        KEEL_DATA_SOURCE: dataSource,
      }),
    ).toEqual({
      KEEL_DEPLOYMENT: deployment,
      KEEL_DATA_SOURCE: dataSource,
    });
  });

  it("refuses non_local with real data", () => {
    expect(() =>
      parseEnvironment({
        KEEL_DEPLOYMENT: "non_local",
        KEEL_DATA_SOURCE: "real",
      }),
    ).toThrow(/Non-local deployments may use demo data only/);
  });

  it.each([
    {},
    { KEEL_DEPLOYMENT: "local" },
    { KEEL_DEPLOYMENT: "unknown", KEEL_DATA_SOURCE: "demo" },
    { KEEL_DEPLOYMENT: "local", KEEL_DATA_SOURCE: "unknown" },
  ])("rejects missing or invalid environment values: %o", (environment) => {
    expect(() => parseEnvironment(environment)).toThrow(
      EnvironmentConfigurationError,
    );
  });
});
