import { afterEach, describe, expect, it } from "vitest";
import { GET } from "@/app/api/v1/health/route";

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

describe("GET /api/v1/health", () => {
  it("returns only the frozen Health fields and does not expose portfolio data", async () => {
    process.env.KEEL_DEPLOYMENT = "local";
    process.env.KEEL_DATA_SOURCE = "demo";

    const response = await GET();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(Object.keys(body).sort()).toEqual(
      ["checkedAt", "dataSource", "deployment", "status"].sort(),
    );
    expect(body).toMatchObject({
      status: "ok",
      deployment: "local",
      dataSource: "demo",
    });
    expect(new Date(body.checkedAt).toISOString()).toBe(body.checkedAt);
  });

  it("returns HTTP 503 with the frozen ErrorResponse envelope for invalid configuration", async () => {
    process.env.KEEL_DEPLOYMENT = "non_local";
    process.env.KEEL_DATA_SOURCE = "real";

    const response = await GET();
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(Object.keys(body)).toEqual(["error"]);
    expect(body.error.code).toBe("CONFIG_VALIDATION");
    expect(body.error.message).toMatch(/demo data only/);
    expect(Object.keys(body.error).sort()).toEqual(["code", "message"]);
  });
});
