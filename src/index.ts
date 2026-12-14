#!/usr/bin/env node
import { loadConfig } from './config.js';
import { startStdioServer } from './mcp/stdio.js';
import { PluggyDataClient } from './pluggy/client.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const pluggyClient = new PluggyDataClient(config);
  await startStdioServer(config, pluggyClient);
}

main().catch((err) => {
  console.error('[pluggy-mcp] Falha fatal ao iniciar:', err instanceof Error ? err.message : err);
  process.exit(1);
});
