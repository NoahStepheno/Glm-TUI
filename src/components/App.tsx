import React, { useState, useCallback, useRef, useEffect } from "react";
import { Box, Text, useApp, useInput } from "ink";
import TextInput from "ink-text-input";
import chalk from "chalk";
import { GlmClient, type ChatMessage, type ToolCall } from "../llm/client.js";
import { getAllToolDefinitions, executeTool, type ToolResult } from "../llm/tools.js";
import { MetricsCollector } from "../harness/metrics.js";
import type { GlmTuiConfig } from "../utils/config.js";

interface DisplayMessage {
  role: "user" | "assistant" | "tool" | "system";
  content: string;
  toolName?: string;
  toolResult?: string;
  durationMs?: number;
}

interface AppProps {
  config: GlmTuiConfig;
}

const SYSTEM_PROMPT = `You are Glm-TUI, an AI coding assistant running in the terminal. You have access to tools for reading, writing, and editing files, executing terminal commands, and git operations. Help the user with their coding tasks efficiently. When making changes, prefer editing existing files over creating new ones. Be concise and direct.`;

export function App({ config }: AppProps) {
  const { exit } = useApp();
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<DisplayMessage[]>([]);
  const [chatHistory, setChatHistory] = useState<ChatMessage[]>([
    { role: "system", content: SYSTEM_PROMPT },
  ]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [statusText, setStatusText] = useState("Ready");
  const [showBench, setShowBench] = useState(false);
  const [benchOutput, setBenchOutput] = useState("");

  const clientRef = useRef<GlmClient>(new GlmClient(config));
  const tools = getAllToolDefinitions();

  const addUserMessage = useCallback((content: string) => {
    setMessages((prev) => [...prev, { role: "user", content }]);
  }, []);

  const updateLastAssistant = useCallback((content: string) => {
    setMessages((prev) => {
      const copy = [...prev];
      copy[copy.length - 1] = { ...copy[copy.length - 1], content };
      return copy;
    });
  }, []);

  const handleStream = useCallback(
    async (userInput: string) => {
      const client = clientRef.current;
      const metrics = config.harness.enabled ? new MetricsCollector("chat_turn") : null;

      const newHistory: ChatMessage[] = [
        ...chatHistory,
        { role: "user", content: userInput },
      ];

      setChatHistory(newHistory);
      addUserMessage(userInput);
      setIsStreaming(true);
      setStatusText("Thinking...");

      let assistantContent = "";
      const toolCalls: ToolCall[] = [];
      let currentToolCalls: Map<number, ToolCall> = new Map();

      metrics?.mark("request_start");

      try {
        for await (const delta of client.chatStream(newHistory, tools)) {
          if (delta.content) {
            if (!assistantContent) {
              setMessages((prev) => [...prev, { role: "assistant", content: "" }]);
              setStatusText("Streaming...");
              metrics?.mark("stream_start");
            }
            assistantContent += delta.content;
            updateLastAssistant(assistantContent);
          }

          if (delta.tool_calls) {
            for (const tc of delta.tool_calls) {
              if (tc.id) {
                currentToolCalls.set(tc.index, {
                  id: tc.id,
                  type: "function",
                  function: {
                    name: (tc.function?.name ?? currentToolCalls.get(tc.index)?.function.name ?? ""),
                    arguments: (tc.function?.arguments ?? "") +
                      (currentToolCalls.get(tc.index)?.function.arguments ?? ""),
                  },
                });
              }
              if (tc.function?.name) {
                const existing = currentToolCalls.get(tc.index);
                if (existing) {
                  existing.function.name = tc.function.name;
                }
              }
              if (tc.function?.arguments) {
                const existing = currentToolCalls.get(tc.index);
                if (existing) {
                  existing.function.arguments += tc.function.arguments;
                }
              }
            }
          }

          if (delta.finish_reason === "tool_calls" || delta.finish_reason === "stop") {
            break;
          }
        }

        // Process tool calls
        const pendingTools = [...currentToolCalls.values()];
        if (pendingTools.length > 0) {
          const toolMessages: ChatMessage[] = [
            ...newHistory,
            {
              role: "assistant",
              content: assistantContent,
              tool_calls: pendingTools,
            },
          ];

          for (const tc of pendingTools) {
            let args: Record<string, unknown> = {};
            try {
              args = JSON.parse(tc.function.arguments);
            } catch {}

            metrics?.mark("tool_start");
            setStatusText(`Tool: ${tc.function.name}...`);

            const result: ToolResult = await executeTool(
              tc.function.name,
              args,
              config.workingDir
            );

            metrics?.mark("tool_end");

            setMessages((prev) => [
              ...prev,
              {
                role: "tool",
                content: result.output.slice(0, 500),
                toolName: tc.function.name,
                toolResult: result.success ? "ok" : "error",
                durationMs: result.durationMs,
              },
            ]);

            toolMessages.push({
              role: "tool",
              content: result.output,
              tool_call_id: tc.id,
            });
          }

          // Continue the conversation after tool execution
          setChatHistory(toolMessages);
          metrics?.mark("request_end");

          // Recursively get the next assistant response
          setIsStreaming(false);
          await handleStream("");
          return;
        }

        metrics?.mark("request_end");

        if (!assistantContent) {
          setMessages((prev) => [...prev, { role: "assistant", content: "(no response)" }]);
        }

        setChatHistory([
          ...newHistory,
          { role: "assistant", content: assistantContent },
        ]);
      } catch (e: any) {
        setMessages((prev) => [
          ...prev,
          { role: "system", content: `Error: ${e.message}` },
        ]);
        metrics?.error(e.message);
      } finally {
        setIsStreaming(false);
        setStatusText("Ready");
      }
    },
    [chatHistory, config, tools, addUserMessage, updateLastAssistant]
  );

  const handleSubmit = useCallback(
    (value: string) => {
      const trimmed = value.trim();
      if (!trimmed) return;

      // Handle slash commands
      if (trimmed === "/exit" || trimmed === "/quit") {
        exit();
        return;
      }
      if (trimmed === "/bench") {
        setShowBench((p) => !p);
        setBenchOutput("Benchmark panel toggled. Use /bench run to execute benchmarks.");
        return;
      }
      if (trimmed === "/clear") {
        setMessages([]);
        setChatHistory([{ role: "system", content: SYSTEM_PROMPT }]);
        return;
      }

      handleStream(trimmed);
      setInput("");
    },
    [handleStream, exit]
  );

  useInput((input, key) => {
    if (key.escape && isStreaming) {
      clientRef.current.abort();
      setIsStreaming(false);
      setStatusText("Aborted");
    }
  });

  return (
    <Box flexDirection="column" height="100%">
      {/* Header */}
      <Box borderStyle="single" borderColor="cyan" paddingX={1}>
        <Text bold color="cyan">
          Glm-TUI
        </Text>
        <Text dimColor> | GLM-5.1 | {config.workingDir}</Text>
      </Box>

      {/* Messages */}
      <Box flexDirection="column" flexGrow={1} paddingX={1} overflowY="hidden">
        {messages.map((msg, i) => (
          <MessageRow key={i} msg={msg} />
        ))}
        {isStreaming && (
          <Text dimColor>
            {" "}
            ...{" "}
          </Text>
        )}
      </Box>

      {/* Benchmark panel */}
      {showBench && (
        <Box borderStyle="round" borderColor="yellow" paddingX={1}>
          <Text color="yellow">{benchOutput}</Text>
        </Box>
      )}

      {/* Status bar */}
      <Box>
        <Text dimColor>
          [{statusText}]
        </Text>
      </Box>

      {/* Input */}
      <Box borderStyle="single" borderColor="green" paddingX={1}>
        <Text color="green" bold>
          {" > "}
        </Text>
        <TextInput
          value={input}
          onChange={setInput}
          onSubmit={handleSubmit}
          showCursor={true}
          placeholder={isStreaming ? "Waiting for response... (Esc to abort)" : "Type a message... (/exit to quit)"}
        />
      </Box>
    </Box>
  );
}

function MessageRow({ msg }: { msg: DisplayMessage }) {
  if (msg.role === "user") {
    return (
      <Box>
        <Text color="green" bold>
          {"You: "}
        </Text>
        <Text>{msg.content}</Text>
      </Box>
    );
  }
  if (msg.role === "assistant") {
    return (
      <Box flexDirection="column">
        <Text color="blue" bold>
          {"GLM: "}
        </Text>
        <Text>{msg.content}</Text>
      </Box>
    );
  }
  if (msg.role === "tool") {
    return (
      <Box flexDirection="column" marginLeft={2}>
        <Text color="yellow">
          {`[Tool: ${msg.toolName}${msg.durationMs ? ` (${msg.durationMs.toFixed(0)}ms)` : ""}] ${msg.toolResult === "ok" ? "OK" : "ERROR"}`}
        </Text>
        <Text dimColor>{msg.content.slice(0, 200)}</Text>
      </Box>
    );
  }
  // system
  return (
    <Box>
      <Text color="red">{msg.content}</Text>
    </Box>
  );
}
