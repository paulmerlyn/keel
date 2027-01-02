import {
  runExplanationQueue,
  type ExplanationQueueItem,
} from "../../src/app/scorecard-explanation-queue";

const requestCount = 16;
const simulatedRequestMs = 30;

for (const concurrency of [1, 2, 4]) {
  const pending: ExplanationQueueItem[] = Array.from(
    { length: requestCount },
    (_, index) => ({
      ticker: `SYNTH-${String(index + 1).padStart(2, "0")}`,
      queuedAt: 0,
    }),
  );
  const beforeRss = process.memoryUsage().rss;
  const startedAt = performance.now();
  let totalRequestMs = 0;
  let active = 0;
  let maxActive = 0;
  let failures = 0;

  await runExplanationQueue(
    pending,
    concurrency,
    async () => {
      const requestStartedAt = performance.now();
      active += 1;
      maxActive = Math.max(maxActive, active);
      try {
        await new Promise((resolve) => setTimeout(resolve, simulatedRequestMs));
      } catch {
        failures += 1;
      } finally {
        totalRequestMs += performance.now() - requestStartedAt;
        active -= 1;
      }
    },
    new AbortController().signal,
  );

  const elapsedMs = performance.now() - startedAt;
  const rssDeltaBytes = process.memoryUsage().rss - beforeRss;
  console.log(JSON.stringify({
    concurrency,
    requestCount,
    maxActive,
    totalMs: Math.round(elapsedMs),
    meanRequestMs: Math.round(totalRequestMs / requestCount),
    rssDeltaBytes,
    failures,
    workload: "synthetic delayed worker; no Ollama/model calls",
  }));
}
