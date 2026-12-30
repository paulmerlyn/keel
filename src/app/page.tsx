import {
  EnvironmentConfigurationError,
  getEnvironment,
  type KeelEnvironment,
} from "@/config/environment";
import { DemoBanner } from "./demo-banner";

export const dynamic = "force-dynamic";

export default function Home() {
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

  return (
    <main className="min-h-screen bg-[#f6f7f4]">
      <DemoBanner dataSource={environment.KEEL_DATA_SOURCE} />
      <section className="mx-auto flex min-h-[calc(100vh-45px)] max-w-5xl flex-col justify-center px-6 py-20 sm:px-10">
        <p className="mb-5 text-sm font-semibold uppercase tracking-[0.24em] text-emerald-800">
          Local-first portfolio stewardship
        </p>
        <h1 className="text-6xl font-semibold tracking-tight text-[#17231f] sm:text-8xl">
          Keel
        </h1>
        <p className="mt-7 max-w-2xl text-xl leading-8 text-[#52615b] sm:text-2xl sm:leading-10">
          A rules-based portfolio steward with AI-assisted classification,
          evaluation, and recommendation features.
        </p>
        <div className="mt-12 h-px w-full max-w-xl bg-emerald-900/15" />
        <p className="mt-5 text-sm text-[#65716c]">
          Decision support, not financial advice. Keel never places trades.
        </p>
      </section>
    </main>
  );
}
