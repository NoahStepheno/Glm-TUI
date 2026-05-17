/**
 * Standalone harness CLI — run benchmarks from the terminal.
 *
 * Usage:
 *   GLM_API_KEY=xxx npx tsx src/harness/cli.ts [--scenario name] [--format terminal|json|md]
 */

import { loadConfig, resolveApiKey } from "../utils/config.js";
import { GlmClient } from "../llm/client.js";
import { createHarness } from "./benchmark.js";
import { formatTerminal, formatJson, formatMarkdown } from "./reporter.js";
import {
  createLatencyScenario,
  createThroughputScenario,
  createToolOverheadScenario,
} from "./scenarios/latency.js";

async function main() {
  const config = loadConfig();
  config.apiKey = resolveApiKey();

  if (!config.apiKey) {
    console.error("Error: set GLM_API_KEY or ZHIPU_API_KEY env var, or run `glm-tui config`.");
    process.exit(1);
  }

  const args = process.argv.slice(2);
  const scenarioFlag = args.find((a) => a.startsWith("--scenario="))?.split("=")[1];
  const formatFlag = args.find((a) => a.startsWith("--format="))?.split("=")[1] as
    | "terminal"
    | "json"
    | "md"
    | undefined;

  const client = new GlmClient(config);
  const harness = createHarness(config);

  harness.register(createLatencyScenario(client));
  harness.register(createThroughputScenario(client));
  harness.register(createToolOverheadScenario(client, config.workingDir));

  console.log("Running benchmarks...\n");

  let results;
  if (scenarioFlag) {
    const single = await harness.runSingle(scenarioFlag);
    if (!single) {
      console.error(`Unknown scenario: ${scenarioFlag}`);
      console.error("Available:", harness.listScenarios().map((s) => s.name).join(", "));
      process.exit(1);
    }
    results = new Map([[scenarioFlag, single]]);
  } else {
    results = await harness.runAll();
  }

  const formatter =
    formatFlag === "json" ? formatJson : formatFlag === "md" ? formatMarkdown : formatTerminal;

  console.log(formatter(results));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
