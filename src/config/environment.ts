import { z } from "zod";

const environmentSchema = z
  .object({
    KEEL_DEPLOYMENT: z.enum(["local", "non_local"], {
      error: "KEEL_DEPLOYMENT must be local or non_local.",
    }),
    KEEL_DATA_SOURCE: z.enum(["real", "demo"], {
      error: "KEEL_DATA_SOURCE must be real or demo.",
    }),
  })
  .superRefine((environment, context) => {
    if (
      environment.KEEL_DEPLOYMENT === "non_local" &&
      environment.KEEL_DATA_SOURCE === "real"
    ) {
      context.addIssue({
        code: "custom",
        path: ["KEEL_DATA_SOURCE"],
        message:
          "Non-local deployments may use demo data only; real data is refused.",
      });
    }
  });

export type KeelEnvironment = z.infer<typeof environmentSchema>;

export class EnvironmentConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EnvironmentConfigurationError";
  }
}

export function parseEnvironment(
  values: Record<string, string | undefined>,
): KeelEnvironment {
  const result = environmentSchema.safeParse({
    KEEL_DEPLOYMENT: values.KEEL_DEPLOYMENT,
    KEEL_DATA_SOURCE: values.KEEL_DATA_SOURCE,
  });

  if (!result.success) {
    const messages = result.error.issues.map((issue) => issue.message);
    throw new EnvironmentConfigurationError(messages.join(" "));
  }

  return result.data;
}

export function getEnvironment(): KeelEnvironment {
  return parseEnvironment(process.env);
}
