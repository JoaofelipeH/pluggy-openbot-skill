import { timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { AppConfig } from '../config.js';
import type { PluggyDataClient } from '../pluggy/client.js';
import { createPluggyMcpServer } from './server.js';

function isAuthorized(req: IncomingMessage, expectedToken: string): boolean {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return false;
  const provided = auth.slice('Bearer '.length).trim();
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expectedToken, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function readJsonBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    const MAX_BYTES = 1_048_576; // 1 MB

    req.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes > MAX_BYTES) {
        reject(new Error('Payload excede limite de 1 MB'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve(undefined);
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

export async function startHttpServer(
  config: AppConfig,
  pluggyClient: PluggyDataClient,
): Promise<void> {
  if (!config.httpToken || config.httpToken.length < 16) {
    throw new Error(
      'Modo HTTP exige MCP_HTTP_TOKEN com pelo menos 16 caracteres (gere com: openssl rand -hex 32).',
    );
  }
  const requiredToken = config.httpToken;

  const httpServer = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);

    // Healthcheck público leve (sem expor dados financeiros)
    if (url.pathname === '/health' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          status: 'ok',
          service: 'pluggy-openfinance-mcp',
          transport: 'streamable-http',
          privacyMode: config.privacyMode,
        }),
      );
      return;
    }

    if (url.pathname !== '/mcp') {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not Found. Use /mcp ou /health.' }));
      return;
    }

    if (!isAuthorized(req, requiredToken)) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized: Bearer token inválido ou ausente.' }));
      return;
    }

    if (req.method !== 'POST' && req.method !== 'GET' && req.method !== 'DELETE') {
      res.writeHead(405, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Method Not Allowed' }));
      return;
    }

    // Modo Streamable HTTP stateless: cria instância limpa de McpServer + Transport por request
    // compartilhando o mesmo PluggyDataClient (e seu cache em memória!)
    const server = createPluggyMcpServer(config, pluggyClient);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });

    res.on('close', () => {
      void transport.close();
      void server.close();
    });

    try {
      const parsedBody = req.method === 'POST' ? await readJsonBody(req) : undefined;
      await server.connect(transport);
      await transport.handleRequest(req, res, parsedBody);
    } catch (err) {
      console.error('[pluggy-mcp] Erro ao processar requisição HTTP MCP:', err);
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            error: { code: -32603, message: 'Internal server error' },
            id: null,
          }),
        );
      }
    }
  });

  await new Promise<void>((resolve) => {
    httpServer.listen(config.httpPort, config.httpHost, () => {
      console.error(
        `[pluggy-mcp] Servidor Streamable HTTP escutando em http://${config.httpHost}:${config.httpPort}/mcp (privacidade=${config.privacyMode})`,
      );
      resolve();
    });
  });

  const shutdown = () => {
    console.error('[pluggy-mcp] Encerrando servidor HTTP...');
    httpServer.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
