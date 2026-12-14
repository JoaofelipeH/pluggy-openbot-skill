import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { AppConfig } from '../config.js';
import type { PluggyDataClient } from '../pluggy/client.js';
import { createPluggyMcpServer } from './server.js';

export async function startStdioServer(
  config: AppConfig,
  pluggyClient: PluggyDataClient,
): Promise<void> {
  const server = createPluggyMcpServer(config, pluggyClient);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // Logs SEMPRE em stderr no modo stdio (stdout é reservado exclusivamente ao JSON-RPC MCP)
  console.error(
    `[pluggy-mcp] Servidor MCP stdio pronto (${config.pluggyItemIds.length} item(ns), privacidade=${config.privacyMode})`,
  );
}
