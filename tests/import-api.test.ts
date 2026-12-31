import { afterEach, describe, expect, it } from "vitest";
import { POST as previewRoute } from "@/app/api/v1/imports/route";
import { POST as commitRoute } from "@/app/api/v1/imports/[importId]/commit/route";

const originalDeployment = process.env.KEEL_DEPLOYMENT;
const originalDataSource = process.env.KEEL_DATA_SOURCE;

afterEach(() => {
  if (originalDeployment === undefined) delete process.env.KEEL_DEPLOYMENT;
  else process.env.KEEL_DEPLOYMENT = originalDeployment;
  if (originalDataSource === undefined) delete process.env.KEEL_DATA_SOURCE;
  else process.env.KEEL_DATA_SOURCE = originalDataSource;
});

const CSV = [
  "Account Number,Investment Name,Symbol,Shares,Share Price,Total Value,",
  "DEMO-0001,Example Company A,EXA,100,120.0000,12000.00,",
].join("\n");

function formRequest(csv: string): Request {
  const form = new FormData();
  form.append("file", new File([csv], "demo-positions.csv", { type: "text/csv" }));
  return new Request("http://localhost:3000/api/v1/imports", { method: "POST", body: form });
}

describe("import API guardrails", () => {
  it("refuses an import in a non-local deployment", async () => {
    process.env.KEEL_DEPLOYMENT = "non_local";
    process.env.KEEL_DATA_SOURCE = "demo";

    const response = await previewRoute(formRequest(CSV));
    const body = await response.json();

    expect(response.status).toBe(403);
    expect(body.error.code).toBe("IMPORT_REFUSED");
  });

  it("refuses a real import when the configured source is demo", async () => {
    process.env.KEEL_DEPLOYMENT = "local";
    process.env.KEEL_DATA_SOURCE = "demo";

    const form = new FormData();
    form.append("file", new File([CSV], "demo-positions.csv", { type: "text/csv" }));
    form.append("source", "real");
    const response = await previewRoute(
      new Request("http://localhost:3000/api/v1/imports", { method: "POST", body: form }),
    );
    const body = await response.json();

    expect(response.status).toBe(403);
    expect(body.error.code).toBe("IMPORT_REFUSED");
  });

  it("refuses a commit without explicit confirmation", async () => {
    process.env.KEEL_DEPLOYMENT = "local";
    process.env.KEEL_DATA_SOURCE = "demo";

    const response = await commitRoute(
      new Request("http://localhost:3000/api/v1/imports/imp_demo_001/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: false }),
      }),
      { params: Promise.resolve({ importId: "imp_demo_001" }) },
    );
    const body = await response.json();

    expect(response.status).toBe(422);
    expect(body.error.code).toBe("CONFIRMATION_REQUIRED");
  });

  it("returns the frozen ErrorResponse shape for a malformed request", async () => {
    process.env.KEEL_DEPLOYMENT = "local";
    process.env.KEEL_DATA_SOURCE = "demo";

    const response = await previewRoute(
      new Request("http://localhost:3000/api/v1/imports", { method: "POST", body: "not multipart" }),
    );
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(Object.keys(body)).toEqual(["error"]);
    expect(Object.keys(body.error).sort()).toEqual(["code", "details", "message"]);
  });
});
