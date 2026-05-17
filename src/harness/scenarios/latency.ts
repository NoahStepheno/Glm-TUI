/**
 * Built-in benchmark scenarios.
 *
 * Each scenario exercises a different aspect of the system:
 *   - latency: measures TTFT and total round-trip for a simple prompt
 *   - throughput: measures tokens/sec for a long-output prompt
 *   - tool_overhead: measures overhead of tool call → execute → return cycle
 */

import type { Scenario } from "../benchmark.js";
import type { GlmClient, ChatMessage } from "../../llm/client.js";
import { executeTool } from "../../llm/tools.js";
import type { MetricsCollector } from "../metrics.js";

export function createLatencyScenario(client: GlmClient): Scenario {
  return {
    name: "latency",
    description: "Measure TTFT and total round-trip for a single-turn prompt",
    run: async (m: MetricsCollector) => {
      const messages: ChatMessage[] = [
        { role: "user", content: "Say exactly: hello world" },
      ];
      m.mark("request_start");
      let gotFirstToken = false;
      for await (const delta of client.chatStream(messages)) {
        if (!gotFirstToken && (delta.content || delta.tool_calls)) {
          gotFirstToken = true;
          m.mark("stream_start");
        }
      }
      m.mark("request_end");
    },
  };
}

export function createThroughputScenario(client: GlmClient): Scenario {
  return {
    name: "throughput",
    description: "Measure tokens/sec for a long-output prompt",
    run: async (m: MetricsCollector) => {
      const messages: ChatMessage[] = [
        {
          role: "user",
          content:
            "Write a detailed 500-word essay about the history of TypeScript. Do not stop early.",
        },
      ];
      let tokenCount = 0;
      m.mark("request_start");
      let gotFirst = false;
      for await (const delta of client.chatStream(messages)) {
        if (!gotFirst && delta.content) {
          gotFirst = true;
          m.mark("stream_start");
        }
        if (delta.content) {
          // Rough token estimate: ~4 chars per token for English
          tokenCount += delta.content.length / 4;
        }
      }
      m.mark("request_end");

      const reqStart = m.compile().samples.find((s) => s.name === "total_latency_ms");
      if (reqStart) {
        const totalSec = reqStart.value / 1000;
        m.record("tokens_per_sec", tokenCount / totalSec, "tok/s");
      }
    },
  };
}

export function createToolOverheadScenario(client: GlmClient, cwd: string): Scenario {
  return {
    name: "tool_overhead",
    description: "Measure overhead of tool call → execution → result cycle",
    run: async (m: MetricsCollector) => {
      // Directly measure tool execution without LLM round-trip
      const iterations = 10;
      for (let i = 0; i < iterations; i++) {
        m.mark("tool_start");
        await executeTool("file_list", { path: "." }, cwd);
        m.mark("tool_end");
      }
    },
  };
}
