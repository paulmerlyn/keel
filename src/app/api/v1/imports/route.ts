import { readFile } from "node:fs/promises";
import path from "node:path";
import { getEnvironment } from "@/config/environment";
import { isSafeDeployment } from "@/guardrails/deployment";
import { openKeelDatabase } from "@/db/database";
import {
  ImportServiceError,
  previewImport,
  type AccountMappingInput,
} from "@/domain/import/service";
import { ImportParseError } from "@/domain/import/parser";
import { resolveAccountSalt } from "@/domain/import/salt";

export const dynamic = "force-dynamic";

function errorResponse(
  status: number,
  code: string,
  message: string,
  details: Record<string, unknown> = {},
): Response {
  return Response.json({ error: { code, message, details } }, { status });
}

export async function POST(request: Request): Promise<Response> {
  let environment;
  try {
    environment = getEnvironment();
  } catch {
    return errorResponse(
      503,
      "CONFIG_VALIDATION",
      "Keel configuration could not be validated; the service is unavailable.",
    );
  }

  if (!isSafeDeployment(environment)) {
    return errorResponse(
      403,
      "IMPORT_REFUSED",
      "Imports are refused because this deployment configuration is unsafe.",
    );
  }

  if (environment.KEEL_DEPLOYMENT === "non_local") {
    return errorResponse(
      403,
      "IMPORT_REFUSED",
      "Imports are refused in a non-local deployment; real data is local-only.",
    );
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return errorResponse(400, "BAD_REQUEST", "The request could not be read.");
  }

  const file = form.get("file");
  if (!(file instanceof File)) {
    return errorResponse(400, "BAD_REQUEST", "A CSV file is required.");
  }

  const requestedSource = form.get("source");
  const source =
    requestedSource === "demo" || requestedSource === "real"
      ? requestedSource
      : environment.KEEL_DATA_SOURCE;

  if (source === "real" && environment.KEEL_DATA_SOURCE !== "real") {
    return errorResponse(
      403,
      "IMPORT_REFUSED",
      "A real import requires KEEL_DATA_SOURCE=real and a local deployment.",
    );
  }

  const asOfValue = form.get("asOf");
  const asOf = typeof asOfValue === "string" && asOfValue.trim() !== "" ? asOfValue.trim() : null;

  let accountMappings: AccountMappingInput[] | undefined;
  const mappingsValue = form.get("accountMappings");
  if (typeof mappingsValue === "string" && mappingsValue.trim() !== "") {
    try {
      const parsedMappings = JSON.parse(mappingsValue) as unknown;
      if (!Array.isArray(parsedMappings)) throw new Error("not an array");
      accountMappings = parsedMappings as AccountMappingInput[];
    } catch {
      return errorResponse(
        400,
        "BAD_REQUEST",
        "accountMappings must be a JSON array of account mappings.",
      );
    }
  }

  const salt = resolveAccountSalt(source);
  if (salt === null) {
    return errorResponse(
      503,
      "ACCOUNT_SALT_MISSING",
      "A local account salt is required before a real import can be previewed.",
    );
  }

  const csvText = await file.text();

  if (source === "demo") {
    const fixtureText = await readFile(
      path.join(process.cwd(), "fixtures/demo/demo-positions.csv"),
      "utf8",
    );
    if (csvText !== fixtureText) {
      return errorResponse(
        403,
        "IMPORT_REFUSED",
        "Demo mode imports only the synthetic demo fixture file.",
      );
    }
  }

  const database = await openKeelDatabase({ dataSource: environment.KEEL_DATA_SOURCE });
  try {
    const preview = await previewImport(database, {
      csvText,
      fileName: file.name,
      source,
      asOf,
      accountMappings,
      salt,
      root: process.cwd(),
    });
    return Response.json(preview, { status: 201 });
  } catch (error) {
    if (error instanceof ImportServiceError) {
      return errorResponse(error.status, error.code, error.message, error.details);
    }
    if (error instanceof ImportParseError) {
      return errorResponse(422, "IMPORT_PARSE_FAILED", error.message);
    }
    return errorResponse(500, "INTERNAL_ERROR", "The import preview could not be created.");
  } finally {
    database.close();
  }
}
