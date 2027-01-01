import {
  EnvironmentConfigurationError,
  getEnvironment,
  type KeelEnvironment,
} from "@/config/environment";
import { loadDemoPortfolioFixture } from "@/guardrails/demo-fixture";
import {
  assertStartupSafe,
  StartupGuardrailError,
} from "@/guardrails/startup";
import { openKeelDatabase } from "@/db/database";
import { latestSnapshot } from "@/domain/conformity/snapshot";
import { Dashboard } from "./dashboard";
import { DemoBanner } from "./demo-banner";
import { RunConformityButton } from "./run-conformity-button";

export const dynamic = "force-dynamic";

function datasetIdFor(environment: KeelEnvironment): string {
  if (environment.KEEL_DATA_SOURCE === "demo") return "demo-portfolio";
  return process.env.KEEL_DATASET_ID?.trim() || "local-portfolio";
}

export default async function Home() {
  let environment: KeelEnvironment;
  try {
    environment = getEnvironment();
  } catch (error) {
    if (!(error instanceof EnvironmentConfigurationError)) {
      throw error;
    }

    return (
      <main className="flex min-h-screen items-center justify-center bg-[#f6f7f4] px-6 py-16">
        <section
          aria-labelledby="configuration-error-title"
          className="w-full max-w-xl rounded-2xl border border-amber-300 bg-white p-8 shadow-sm sm:p-10"
          role="alert"
        >
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-amber-800">
            Configuration needs attention
          </p>
          <h1
            className="mt-3 text-3xl font-semibold tracking-tight text-[#17231f]"
            id="configuration-error-title"
          >
            Keel can’t start safely
          </h1>
          <p className="mt-4 leading-7 text-[#52615b]">{error.message}</p>
          <p className="mt-3 leading-7 text-[#52615b]">
            Set valid KEEL_DEPLOYMENT and KEEL_DATA_SOURCE values, then reload
            Keel. Non-local deployments must use demo data.
          </p>
        </section>
      </main>
    );
  }

  try {
    assertStartupSafe(environment, loadDemoPortfolioFixture().provenance);
  } catch (error) {
    if (!(error instanceof StartupGuardrailError)) {
      throw error;
    }

    return (
      <main className="flex min-h-screen items-center justify-center bg-[#f6f7f4] px-6 py-16">
        <section
          aria-labelledby="guardrail-error-title"
          className="w-full max-w-xl rounded-2xl border border-red-300 bg-white p-8 shadow-sm sm:p-10"
          role="alert"
        >
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-red-800">
            Guardrail check failed
          </p>
          <h1
            className="mt-3 text-3xl font-semibold tracking-tight text-[#17231f]"
            id="guardrail-error-title"
          >
            Unsafe startup configuration
          </h1>
          <p className="mt-4 leading-7 text-[#52615b]">
            {error.message}
          </p>
          <p className="mt-3 leading-7 text-[#52615b]">
            Please review the configuration and ensure all guardrail conditions
            are met.
          </p>
        </section>
      </main>
    );
  }

  const database = await openKeelDatabase({ dataSource: environment.KEEL_DATA_SOURCE });
  let snapshot = null;
  let reviewCount = 0;
  let positionCount = 0;
  try {
    const activeDataset = datasetIdFor(environment);
    snapshot = latestSnapshot(database, activeDataset);
    const reviewRow = database.db
      .prepare(
        "SELECT COUNT(*) AS count FROM classification_review_queue WHERE dataset_id = ? AND status = 'open'",
      )
      .get(activeDataset) as { count: number };
    reviewCount = reviewRow.count;
    const positionRow = database.db
      .prepare(
        `SELECT COUNT(*) AS count FROM positions p
         JOIN imports im ON im.import_id = p.import_id
         WHERE p.dataset_id = ? AND im.status = 'committed'`,
      )
      .get(activeDataset) as { count: number };
    positionCount = positionRow.count;
  } finally {
    database.close();
  }

  return (
    <main className="min-h-screen bg-[#f6f7f4]">
      <DemoBanner dataSource={environment.KEEL_DATA_SOURCE} />
      <section className="mx-auto max-w-5xl px-6 py-12 sm:px-10">
        <p className="mb-3 text-sm font-semibold uppercase tracking-[0.24em] text-emerald-800">
          Local-first portfolio stewardship
        </p>
        <h1 className="text-4xl font-semibold tracking-tight text-[#17231f] sm:text-5xl">
          Keel
        </h1>
        <p className="mt-4 max-w-2xl text-lg leading-8 text-[#52615b]">
          A rules-based portfolio steward with AI-assisted classification,
          evaluation, and recommendation features.
        </p>

        <div className="mt-10">
          {snapshot ? (
            <Dashboard reviewCount={reviewCount} snapshot={snapshot} />
          ) : (
            <section className="rounded-2xl border border-emerald-900/10 bg-white p-6">
              <h2 className="text-lg font-semibold text-[#17231f]">No conformity result yet</h2>
              {positionCount > 0 ? (
                <>
                  <p className="mt-2 text-sm text-[#52615b]">
                    {positionCount} positions are stored. Run conformity to score them against
                    your policy.
                  </p>
                  <RunConformityButton />
                </>
              ) : (
                <>
                  <p className="mt-2 text-sm text-[#52615b]">
                    Import a positions file to create the first conformity snapshot.
                  </p>
                  <a className="mt-3 inline-block text-sm font-semibold text-emerald-800 underline" href="/import">
                    Import positions
                  </a>
                </>
              )}
            </section>
          )}
        </div>

        <div className="mt-12 h-px w-full max-w-xl bg-emerald-900/15" />
        <p className="mt-5 text-sm text-[#65716c]">
          Decision support, not financial advice. Keel never places trades.
        </p>
      </section>
    </main>
  );
}
