import type { ToolDefinition } from "./client.js";
import { readFile, writeFile, readdir, stat } from "node:fs/promises";
import { join, resolve, relative } from "node:path";
import { execSync, spawn } from "node:child_process";

export interface ToolResult {
  success: boolean;
  output: string;
  durationMs: number;
}

type ToolHandler = (args: Record<string, unknown>, cwd: string) => Promise<ToolResult>;

const TOOLS: Record<string, { definition: ToolDefinition; handler: ToolHandler }> = {
  file_read: {
    definition: {
      type: "function",
      function: {
        name: "file_read",
        description: "Read the contents of a file at the given path",
        parameters: {
          type: "object",
          properties: {
            path: { type: "string", description: "Relative or absolute file path" },
          },
          required: ["path"],
        },
      },
    },
    handler: async (args, cwd) => {
      const start = performance.now();
      try {
        const fp = resolve(cwd, args.path as string);
        const content = await readFile(fp, "utf-8");
        return { success: true, output: content, durationMs: performance.now() - start };
      } catch (e: any) {
        return { success: false, output: e.message, durationMs: performance.now() - start };
      }
    },
  },

  file_write: {
    definition: {
      type: "function",
      function: {
        name: "file_write",
        description: "Write content to a file, creating it if needed",
        parameters: {
          type: "object",
          properties: {
            path: { type: "string", description: "File path" },
            content: { type: "string", description: "Content to write" },
          },
          required: ["path", "content"],
        },
      },
    },
    handler: async (args, cwd) => {
      const start = performance.now();
      try {
        const fp = resolve(cwd, args.path as string);
        await writeFile(fp, args.content as string, "utf-8");
        return { success: true, output: `Wrote ${(args.content as string).length} chars to ${fp}`, durationMs: performance.now() - start };
      } catch (e: any) {
        return { success: false, output: e.message, durationMs: performance.now() - start };
      }
    },
  },

  file_edit: {
    definition: {
      type: "function",
      function: {
        name: "file_edit",
        description: "Replace exact string matches in a file",
        parameters: {
          type: "object",
          properties: {
            path: { type: "string", description: "File path" },
            old_text: { type: "string", description: "Exact text to find" },
            new_text: { type: "string", description: "Replacement text" },
          },
          required: ["path", "old_text", "new_text"],
        },
      },
    },
    handler: async (args, cwd) => {
      const start = performance.now();
      try {
        const fp = resolve(cwd, args.path as string);
        const content = await readFile(fp, "utf-8");
        const oldText = args.old_text as string;
        const newText = args.new_text as string;
        if (!content.includes(oldText)) {
          return { success: false, output: `Old text not found in ${fp}`, durationMs: performance.now() - start };
        }
        const updated = content.replace(oldText, newText);
        await writeFile(fp, updated, "utf-8");
        return { success: true, output: `Edited ${fp}`, durationMs: performance.now() - start };
      } catch (e: any) {
        return { success: false, output: e.message, durationMs: performance.now() - start };
      }
    },
  },

  file_list: {
    definition: {
      type: "function",
      function: {
        name: "file_list",
        description: "List files in a directory",
        parameters: {
          type: "object",
          properties: {
            path: { type: "string", description: "Directory path (default: .)" },
          },
        },
      },
    },
    handler: async (args, cwd) => {
      const start = performance.now();
      try {
        const dir = resolve(cwd, (args.path as string) || ".");
        const entries = await readdir(dir, { withFileTypes: true });
        const lines = entries.map((e) => {
          const prefix = e.isDirectory() ? "dir  " : "file  ";
          return `${prefix}${e.name}`;
        });
        return { success: true, output: lines.join("\n"), durationMs: performance.now() - start };
      } catch (e: any) {
        return { success: false, output: e.message, durationMs: performance.now() - start };
      }
    },
  },

  terminal_exec: {
    definition: {
      type: "function",
      function: {
        name: "terminal_exec",
        description: "Execute a shell command and return stdout/stderr",
        parameters: {
          type: "object",
          properties: {
            command: { type: "string", description: "Shell command to run" },
            timeout: { type: "number", description: "Timeout in ms (default 30000)" },
          },
          required: ["command"],
        },
      },
    },
    handler: async (args, cwd) => {
      const start = performance.now();
      const timeout = (args.timeout as number) ?? 30_000;
      try {
        const output = execSync(args.command as string, {
          cwd,
          timeout,
          encoding: "utf-8",
          maxBuffer: 1024 * 1024,
          stdio: ["pipe", "pipe", "pipe"],
        });
        return { success: true, output, durationMs: performance.now() - start };
      } catch (e: any) {
        const combined = [e.stdout, e.stderr].filter(Boolean).join("\n");
        return { success: false, output: combined || e.message, durationMs: performance.now() - start };
      }
    },
  },

  git_status: {
    definition: {
      type: "function",
      function: {
        name: "git_status",
        description: "Run git status in the working directory",
        parameters: { type: "object", properties: {} },
      },
    },
    handler: async (_args, cwd) => {
      const start = performance.now();
      try {
        const output = execSync("git status --porcelain", { cwd, encoding: "utf-8" });
        return { success: true, output: output || "Working tree clean", durationMs: performance.now() - start };
      } catch (e: any) {
        return { success: false, output: e.stderr || e.message, durationMs: performance.now() - start };
      }
    },
  },

  git_diff: {
    definition: {
      type: "function",
      function: {
        name: "git_diff",
        description: "Show git diff of current changes",
        parameters: {
          type: "object",
          properties: {
            file: { type: "string", description: "Optional file to diff" },
          },
        },
      },
    },
    handler: async (args, cwd) => {
      const start = performance.now();
      try {
        const file = args.file as string | undefined;
        const cmd = file ? `git diff -- ${file}` : "git diff";
        const output = execSync(cmd, { cwd, encoding: "utf-8" });
        return { success: true, output: output || "No changes", durationMs: performance.now() - start };
      } catch (e: any) {
        return { success: false, output: e.stderr || e.message, durationMs: performance.now() - start };
      }
    },
  },
};

export function getAllToolDefinitions(): ToolDefinition[] {
  return Object.values(TOOLS).map((t) => t.definition);
}

export async function executeTool(
  name: string,
  args: Record<string, unknown>,
  cwd: string
): Promise<ToolResult> {
  const tool = TOOLS[name];
  if (!tool) {
    return { success: false, output: `Unknown tool: ${name}`, durationMs: 0 };
  }
  return tool.handler(args, cwd);
}

// ToolResult is exported via the interface declaration above
