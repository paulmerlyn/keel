import {
  EnvironmentConfigurationError,
  getEnvironment,
  type KeelEnvironment,
} from "@/config/environment";
import Link from "next/link";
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
import { withoutTrailingPeriod } from "./ui-copy";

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
      <section aria-labelledby="configuration-error-title" className="card error-card" role="alert">
        <p className="error-eyebrow">Configuration needs attention</p>
        <h1 className="page-heading" id="configuration-error-title">
          Keel can’t start safely
        </h1>
        <p className="page-intro">{withoutTrailingPeriod(error.message)}</p>
        <p className="page-intro">
          Set valid KEEL_DEPLOYMENT and KEEL_DATA_SOURCE values, then reload Keel. Non-local
          deployments must use demo data.
        </p>
      </section>
    );
  }

  try {
    assertStartupSafe(environment, loadDemoPortfolioFixture().provenance);
  } catch (error) {
    if (!(error instanceof StartupGuardrailError)) {
      throw error;
    }

    return (
      <section aria-labelledby="guardrail-error-title" className="card error-card" role="alert">
        <p className="error-eyebrow">Guardrail check failed</p>
        <h1 className="page-heading" id="guardrail-error-title">
          Unsafe startup configuration
        </h1>
        <p className="page-intro">{withoutTrailingPeriod(error.message)}</p>
        <p className="page-intro">
          Please review the configuration and ensure all guardrail conditions are met
        </p>
      </section>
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
    <div className="page-content">
      <DemoBanner dataSource={environment.KEEL_DATA_SOURCE} />
      <h1 className="page-heading">Dashboard</h1>
      <p className="page-intro">Local-first portfolio stewardship</p>

      {snapshot ? (
        <Dashboard reviewCount={reviewCount} snapshot={snapshot} />
      ) : (
        <section aria-labelledby="empty-dashboard-title" className="card section-block">
          <h2 className="section-heading" id="empty-dashboard-title">
            No conformity result yet
          </h2>
          {positionCount > 0 ? (
            <>
              <p className="page-intro">
                {positionCount} positions are stored. Run conformity to score them against your
                policy.
              </p>
              <RunConformityButton />
            </>
          ) : (
            <>
              <p className="page-intro">
                Import a positions file to create the first conformity snapshot
              </p>
              <Link className="button button-secondary text-link" href="/import">
                Import positions
              </Link>
            </>
          )}
        </section>
      )}
    </div>
  );
}
