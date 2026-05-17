/**
 * Performance metrics collected during harness runs.
 *
 * The harness measures four key dimensions:
 *   1. Latency — time-to-first-token (TTFT) and total round-trip time
 *   2. Throughput — tokens per second (prompt + completion)
 *   3. Tool overhead — time spent in tool execution vs. LLM inference
 *   4. Memory — heap usage snapshots across the run lifecycle
 */

export interface TimingPoint {
  label: string;
  timestampMs: number;   // performance.now() monotonic
  heapUsedMb?: number;   // process.memoryUsage().heapUsed / 1024 / 1024
}

export interface MetricSample {
  name: string;
  value: number;
  unit: string;
  timestamp: number; // epoch ms
}

export interface BenchmarkResult {
  scenario: string;
  samples: MetricSample[];
  startedAt: string;
  finishedAt: string;
  errors: string[];
}

export class MetricsCollector {
  private timings: TimingPoint[] = [];
  private samples: MetricSample[] = [];
  private errors: string[] = [];
  private scenarioName: string;
  private startedAt: string;

  constructor(scenarioName: string) {
    this.scenarioName = scenarioName;
    this.startedAt = new Date().toISOString();
  }

  mark(label: string): void {
    this.timings.push({
      label,
      timestampMs: performance.now(),
      heapUsedMb: process.memoryUsage().heapUsed / 1024 / 1024,
    });
  }

  record(name: string, value: number, unit: string): void {
    this.samples.push({ name, value, unit, timestamp: Date.now() });
  }

  error(msg: string): void {
    this.errors.push(msg);
  }

  /** Compute derived metrics from raw timing marks. */
  compile(): BenchmarkResult {
    // Latency: first-token (mark "stream_start" - "request_start")
    const reqStart = this.timings.find((t) => t.label === "request_start");
    const streamStart = this.timings.find((t) => t.label === "stream_start");
    const reqEnd = this.timings.find((t) => t.label === "request_end");

    if (reqStart && streamStart) {
      this.record("ttft_ms", streamStart.timestampMs - reqStart.timestampMs, "ms");
    }
    if (reqStart && reqEnd) {
      this.record("total_latency_ms", reqEnd.timestampMs - reqStart.timestampMs, "ms");
    }

    // Tool overhead
    const toolStarts = this.timings.filter((t) => t.label === "tool_start");
    const toolEnds = this.timings.filter((t) => t.label === "tool_end");
    let toolTime = 0;
    for (let i = 0; i < Math.min(toolStarts.length, toolEnds.length); i++) {
      toolTime += toolEnds[i].timestampMs - toolStarts[i].timestampMs;
    }
    if (toolTime > 0) {
      this.record("tool_time_ms", toolTime, "ms");
      if (reqStart && reqEnd) {
        const total = reqEnd.timestampMs - reqStart.timestampMs;
        this.record("tool_overhead_pct", (toolTime / total) * 100, "%");
      }
    }

    // Heap delta
    if (this.timings.length >= 2) {
      const first = this.timings[0];
      const last = this.timings[this.timings.length - 1];
      if (first.heapUsedMb != null && last.heapUsedMb != null) {
        this.record("heap_delta_mb", last.heapUsedMb - first.heapUsedMb, "MB");
        this.record("heap_peak_mb", Math.max(...this.timings.filter(t => t.heapUsedMb != null).map(t => t.heapUsedMb!)), "MB");
      }
    }

    return {
      scenario: this.scenarioName,
      samples: [...this.samples],
      startedAt: this.startedAt,
      finishedAt: new Date().toISOString(),
      errors: [...this.errors],
    };
  }
}

// ─── Aggregation helpers ─────────────────────────────────────

export interface AggregatedMetric {
  name: string;
  unit: string;
  min: number;
  max: number;
  mean: number;
  median: number;
  p95: number;
  samples: number;
}

export function aggregate(results: BenchmarkResult[]): AggregatedMetric[] {
  const byName = new Map<string, { unit: string; values: number[] }>();
  for (const r of results) {
    for (const s of r.samples) {
      if (!byName.has(s.name)) byName.set(s.name, { unit: s.unit, values: [] });
      byName.get(s.name)!.values.push(s.value);
    }
  }

  const out: AggregatedMetric[] = [];
  for (const [name, { unit, values }] of byName) {
    const sorted = [...values].sort((a, b) => a - b);
    out.push({
      name,
      unit,
      min: sorted[0],
      max: sorted[sorted.length - 1],
      mean: values.reduce((a, b) => a + b, 0) / values.length,
      median: sorted[Math.floor(sorted.length / 2)],
      p95: sorted[Math.ceil(sorted.length * 0.95) - 1],
      samples: values.length,
    });
  }
  return out;
}
