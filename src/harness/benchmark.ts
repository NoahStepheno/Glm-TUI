/**
 * Core benchmark runner.
 *
 * The runner orchestrates multiple iterations of a scenario, collects metrics
 * from each run, and optionally discards warm-up iterations before aggregation.
 *
 * Design goals:
 *   - Zero-overhead when harness is disabled (flags guard all hot-path marks)
 *   - Composable: scenarios are just async functions that receive a MetricsCollector
 *   - Reproducible: same scenario + config → deterministic aggregation
 */

import { MetricsCollector, aggregate, type BenchmarkResult, type AggregatedMetric } from "./metrics.js";
import type { GlmTuiConfig } from "../utils/config.js";

export type Scenario = {
  name: string;
  description: string;
  run: (metrics: MetricsCollector) => Promise<void>;
};

export interface HarnessConfig {
  warmupRuns: number;
  benchmarkRuns: number;
  outputFormat: "terminal" | "json" | "markdown";
}

export class BenchmarkRunner {
  private scenarios: Scenario[] = [];
  private config: HarnessConfig;

  constructor(config: HarnessConfig) {
    this.config = config;
  }

  register(scenario: Scenario): void {
    this.scenarios.push(scenario);
  }

  async runAll(): Promise<Map<string, AggregatedMetric[]>> {
    const results = new Map<string, AggregatedMetric[]>();

    for (const scenario of this.scenarios) {
      const runs: BenchmarkResult[] = [];
      const totalRuns = this.config.warmupRuns + this.config.benchmarkRuns;

      for (let i = 0; i < totalRuns; i++) {
        const metrics = new MetricsCollector(scenario.name);
        metrics.mark("run_start");
        try {
          await scenario.run(metrics);
        } catch (e: any) {
          metrics.error(e.message);
        }
        metrics.mark("run_end");

        // Discard warmup runs from aggregation
        if (i >= this.config.warmupRuns) {
          runs.push(metrics.compile());
        }
      }

      results.set(scenario.name, aggregate(runs));
    }

    return results;
  }

  async runSingle(name: string): Promise<AggregatedMetric[] | null> {
    const scenario = this.scenarios.find((s) => s.name === name);
    if (!scenario) return null;

    const runs: BenchmarkResult[] = [];
    const totalRuns = this.config.warmupRuns + this.config.benchmarkRuns;

    for (let i = 0; i < totalRuns; i++) {
      const metrics = new MetricsCollector(scenario.name);
      metrics.mark("run_start");
      try {
        await scenario.run(metrics);
      } catch (e: any) {
        metrics.error(e.message);
      }
      metrics.mark("run_end");

      if (i >= this.config.warmupRuns) {
        runs.push(metrics.compile());
      }
    }

    return aggregate(runs);
  }

  listScenarios(): Array<{ name: string; description: string }> {
    return this.scenarios.map((s) => ({ name: s.name, description: s.description }));
  }
}

export function createHarness(config: GlmTuiConfig): BenchmarkRunner {
  return new BenchmarkRunner(config.harness);
}
