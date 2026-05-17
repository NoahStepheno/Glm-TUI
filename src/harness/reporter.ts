/**
 * Reporters format benchmark results for human or machine consumption.
 */

import type { AggregatedMetric } from "./metrics.js";

export function formatTerminal(results: Map<string, AggregatedMetric[]>): string {
  const lines: string[] = [];
  lines.push("╔══════════════════════════════════════════════════════════════╗");
  lines.push("║              GLM-TUI Performance Benchmark Report           ║");
  lines.push("╚══════════════════════════════════════════════════════════════╝");
  lines.push("");

  for (const [scenario, metrics] of results) {
    lines.push(`  Scenario: ${scenario}`);
    lines.push("  ─────────────────────────────────────────────");
    lines.push(
      "  Metric".padEnd(22) +
        "Min".padStart(10) +
        "Mean".padStart(10) +
        "Median".padStart(10) +
        "P95".padStart(10) +
        "Max".padStart(10) +
        "  Samples"
    );
    for (const m of metrics) {
      const unit = m.unit === "ms" ? "ms" : m.unit === "%" ? "%" : m.unit;
      lines.push(
        `  ${m.name}`.padEnd(22) +
          fmt(m.min, unit).padStart(10) +
          fmt(m.mean, unit).padStart(10) +
          fmt(m.median, unit).padStart(10) +
          fmt(m.p95, unit).padStart(10) +
          fmt(m.max, unit).padStart(10) +
          `  ${m.samples}`
      );
    }
    lines.push("");
  }

  return lines.join("\n");
}

function fmt(n: number, unit: string): string {
  if (unit === "ms") return n.toFixed(1);
  if (unit === "%") return n.toFixed(1) + "%";
  if (unit === "MB") return n.toFixed(2);
  return n.toFixed(1);
}

export function formatJson(results: Map<string, AggregatedMetric[]>): string {
  const obj: Record<string, AggregatedMetric[]> = {};
  for (const [k, v] of results) obj[k] = v;
  return JSON.stringify(obj, null, 2);
}

export function formatMarkdown(results: Map<string, AggregatedMetric[]>): string {
  const lines: string[] = ["# GLM-TUI Performance Benchmark Report", ""];

  for (const [scenario, metrics] of results) {
    lines.push(`## ${scenario}`, "");
    lines.push("| Metric | Min | Mean | Median | P95 | Max | Samples |");
    lines.push("|--------|-----|------|--------|-----|-----|---------|");
    for (const m of metrics) {
      lines.push(
        `| ${m.name} (${m.unit}) | ${fmt(m.min, m.unit)} | ${fmt(m.mean, m.unit)} | ${fmt(m.median, m.unit)} | ${fmt(m.p95, m.unit)} | ${fmt(m.max, m.unit)} | ${m.samples} |`
      );
    }
    lines.push("");
  }

  return lines.join("\n");
}
