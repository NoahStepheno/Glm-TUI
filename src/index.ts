#!/usr/bin/env node

import React from "react";
import { render } from "ink";
import { App } from "./components/App.js";
import { loadConfig, resolveApiKey } from "./utils/config.js";

async function main() {
  const config = loadConfig();
  config.apiKey = resolveApiKey();

  if (!config.apiKey) {
    console.error(
      "Error: No API key found.\n" +
        "Set GLM_API_KEY or ZHIPU_API_KEY env var, or create ~/.glm-tui/config.json"
    );
    process.exit(1);
  }

  const { waitUntilExit } = render(React.createElement(App, { config }));
  await waitUntilExit();
}

main().catch((e) => {
  console.error("Fatal:", e);
  process.exit(1);
});
