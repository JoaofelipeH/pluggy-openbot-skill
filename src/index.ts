#!/usr/bin/env node
import { loadConfig } from './config.js';
import { startHttpServer } from './mcp/http.js';
import { startStdioServer } from './mcp/stdio.js';
import { PluggyDataClient } from './pluggy/client.js';

async function main(): Promise<void> {
  const args = new Set(process.argv.slice(2));
  const config = loadConfig();

  let transport = config.transport;
  if (args.has('--http')) transport = 'http';
  else if (args.has('--stdio')) transport = 'stdio';

  const pluggyClient = new PluggyDataClient(config);

  if (transport === 'http') {
    await startHttpServer(config, pluggyClient);
  } else {
    await startStdioServer(config, pluggyClient);
  }
}

main().catch((err) => {
  console.error('[pluggy-mcp] Falha fatal ao iniciar:', err instanceof Error ? err.message : err);
  process.exit(1);
});
