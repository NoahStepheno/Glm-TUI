import { readFileSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";

export interface GlmTuiConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  maxTokens: number;
  temperature: number;
  workingDir: string;
  harness: {
    enabled: boolean;
    warmupRuns: number;
    benchmarkRuns: number;
    outputFormat: "terminal" | "json" | "markdown";
  };
}

const CONFIG_DIR = join(homedir(), ".glm-tui");
const CONFIG_PATH = join(CONFIG_DIR, "config.json");

export const DEFAULT_CONFIG: GlmTuiConfig = {
  apiKey: "",
  baseUrl: "https://open.bigmodel.cn/api/paas/v4",
  model: "glm-5.1",
  maxTokens: 4096,
  temperature: 0.7,
  workingDir: process.cwd(),
  harness: {
    enabled: true,
    warmupRuns: 1,
    benchmarkRuns: 5,
    outputFormat: "terminal",
  },
};

export function loadConfig(): GlmTuiConfig {
  if (!existsSync(CONFIG_PATH)) return { ...DEFAULT_CONFIG };
  try {
    const raw = readFileSync(CONFIG_PATH, "utf-8");
    return { ...DEFAULT_CONFIG, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function saveConfig(config: Partial<GlmTuiConfig>): void {
  const current = loadConfig();
  const merged = { ...current, ...config };
  writeFileSync(CONFIG_PATH, JSON.stringify(merged, null, 2), "utf-8");
}

export function resolveApiKey(): string {
  const envKey = process.env.GLM_API_KEY ?? process.env.ZHIPU_API_KEY ?? "";
  if (envKey) return envKey;
  return loadConfig().apiKey;
}
