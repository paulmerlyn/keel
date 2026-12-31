import { getEnvironment } from "@/config/environment";
import { isSafeDeployment } from "@/guardrails/deployment";
import { openKeelDatabase } from "@/db/database";
import {
  commitImport,
  ImportServiceError,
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

export async function POST(
  request: Request,
  context: { params: Promise<{ importId: string }> },
): Promise<Response> {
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse(400, "BAD_REQUEST", "The request could not be read.");
  }

  const payload = (body ?? {}) as {
    confirm?: unknown;
    asOf?: unknown;
    accountMappings?: unknown;
  };

  if (payload.confirm !== true) {
    return errorResponse(
      422,
      "CONFIRMATION_REQUIRED",
      "The import can only be committed with explicit confirmation.",
      { fields: [{ parameter: "confirm", message: "confirm must be true." }] },
    );
  }

  const asOf = typeof payload.asOf === "string" && payload.asOf.trim() !== "" ? payload.asOf.trim() : null;

  let accountMappings: AccountMappingInput[] | undefined;
  if (payload.accountMappings !== undefined) {
    if (!Array.isArray(payload.accountMappings)) {
      return errorResponse(
        422,
        "VALIDATION_FAILED",
        "accountMappings must be an array of account mappings.",
        { fields: [{ parameter: "accountMappings", message: "Must be an array." }] },
      );
    }
    accountMappings = payload.accountMappings as AccountMappingInput[];
  }

  const salt = resolveAccountSalt(environment.KEEL_DATA_SOURCE);
  if (salt === null) {
    return errorResponse(
      503,
      "ACCOUNT_SALT_MISSING",
      "A local account salt is required before a real import can be committed.",
    );
  }

  const { importId } = await context.params;
  const database = await openKeelDatabase({ dataSource: environment.KEEL_DATA_SOURCE });
  try {
    const result = await commitImport(database, {
      importId,
      asOf,
      accountMappings,
      salt,
      root: process.cwd(),
    });
    return Response.json(result, { status: 200 });
  } catch (error) {
    if (error instanceof ImportServiceError) {
      return errorResponse(error.status, error.code, error.message, error.details);
    }
    if (error instanceof ImportParseError) {
      return errorResponse(422, "IMPORT_PARSE_FAILED", error.message);
    }
    return errorResponse(500, "INTERNAL_ERROR", "The import could not be committed.");
  } finally {
    database.close();
  }
}
