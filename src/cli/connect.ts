#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { PluggyClient } from 'pluggy-sdk';
import {
  persistPluggyCredentials,
  resolvePluggyCredentials,
  type ResolvedPluggyCredentials,
} from '../config.js';
import { addLocalItemId, getLocalStorePath } from '../localStore.js';

const CONNECT_CDN_URL =
  process.env.PLUGGY_CONNECT_CDN_URL?.trim() ||
  'https://cdn.pluggy.ai/pluggy-connect/v2.7.0/pluggy-connect.js';

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function jsString(value: string): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

function shellPage(title: string, body: string): string {
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
  :root { color-scheme: light dark; }
  body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; margin: 0; padding: 32px; background: #f5f6f8; color: #111; }
  main { max-width: 560px; margin: 0 auto; background: #fff; border-radius: 16px; padding: 28px; box-shadow: 0 8px 30px rgba(0,0,0,.08); }
  h1 { font-size: 1.35rem; margin: 0 0 12px; }
  p { line-height: 1.5; }
  label { display: block; font-weight: 600; margin: 16px 0 6px; }
  input { width: 100%; box-sizing: border-box; padding: 10px 12px; border: 1px solid #ccd2dd; border-radius: 8px; font-size: 1rem; }
  button { margin-top: 20px; padding: 11px 18px; border: 0; border-radius: 8px; background: #2f6fed; color: #fff; font-size: 1rem; font-weight: 600; cursor: pointer; }
  .muted { color: #5b6472; font-size: .92rem; }
  .status { margin-top: 18px; padding: 12px; border-radius: 8px; background: #eef3ff; }
  .error { color: #a61b1b; }
  @media (prefers-color-scheme: dark) {
    body { background: #101318; color: #f2f4f8; }
    main { background: #181c24; box-shadow: none; }
    input { background: #101318; color: #f2f4f8; border-color: #364052; }
    .muted { color: #aab3c2; }
    .status { background: #1d2a45; }
  }
</style>
</head>
<body><main>${body}</main></body>
</html>`;
}

function readBody(req: IncomingMessage, maxBytes = 65_536): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Payload muito grande.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function sendHtml(res: ServerResponse, status: number, html: string): void {
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  });
  res.end(html);
}

function sendJson(res: ServerResponse, status: number, data: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function maybeOpenBrowser(url: string): void {
  const cmd =
    process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
  try {
    const child = spawn(cmd, args, { stdio: 'ignore', detached: true });
    child.on('error', () => {
      console.error(`[pluggy-connect] Não foi possível abrir o navegador automaticamente. Abra: ${url}`);
    });
    child.unref();
  } catch {
    console.error(`[pluggy-connect] Não foi possível abrir o navegador automaticamente. Abra: ${url}`);
  }
}

function parseFlags(argv: string[]) {
  const get = (flag: string): string | undefined => {
    const idx = argv.indexOf(flag);
    return idx === -1 ? undefined : argv[idx + 1];
  };
  const portRaw = get('--port');
  const timeoutRaw = get('--timeout');
  const clientUserIdRaw = get('--client-user-id');
  const port = portRaw != null ? Number(portRaw) : 0;
  const timeoutSeconds = timeoutRaw != null ? Number(timeoutRaw) : 900;
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error('--port deve ser um inteiro entre 0 e 65535.');
  }
  if (!Number.isFinite(timeoutSeconds) || timeoutSeconds < 30) {
    throw new Error('--timeout deve ser >= 30 (segundos).');
  }
  const clientUserId = clientUserIdRaw?.trim() || `pluggy-openfinance-mcp-${randomBytes(8).toString('hex')}`;
  return {
    port,
    timeoutMs: timeoutSeconds * 1000,
    clientUserId,
    avoidDuplicates: argv.includes('--avoid-duplicates'),
    noOpen: argv.includes('--no-open'),
    includeSandbox: argv.includes('--sandbox'),
    help: argv.includes('--help') || argv.includes('-h'),
  };
}

function setupPage(state: string, storePath: string): string {
  return shellPage(
    'Conectar Pluggy — credenciais locais',
    `<h1>Conectar à Pluggy (100% local)</h1>
<p>Informe o <strong>Client ID</strong> e o <strong>Client Secret</strong> do seu aplicativo na
<a href="https://dashboard.pluggy.ai/" target="_blank" rel="noreferrer">Dashboard da Pluggy</a>.</p>
<p class="muted">As credenciais ficam somente neste computador, em <code>${escapeHtml(storePath)}</code> (permissão 0600) e nunca são enviadas para outro servidor além da API da Pluggy.</p>
<p class="muted"><strong>Demo/MeuPluggy:</strong> o aviso “Aplicação demo” é da aplicação Pluggy; os dados bancários conectados são reais. Para uso comercial/produção, use uma aplicação de produção no Dashboard.</p>
<form method="POST" action="/setup?state=${encodeURIComponent(state)}">
  <label for="clientId">Client ID</label>
  <input id="clientId" name="clientId" autocomplete="off" required>
  <label for="clientSecret">Client Secret</label>
  <input id="clientSecret" name="clientSecret" type="password" autocomplete="off" required>
  <button type="submit">Salvar e abrir Pluggy Connect</button>
</form>`,
  );
}

function connectPage(params: {
  state: string;
  connectToken: string;
  includeSandbox: boolean;
  cdnUrl: string;
}): string {
  const { state, connectToken, includeSandbox, cdnUrl } = params;
  return shellPage(
    'Conectar conta bancária — Pluggy Connect',
    `<h1>Conecte sua conta bancária</h1>
<p>Escolha o banco (Nubank, Itaú, Mercado Pago etc.) e conclua o login no ambiente seguro da Pluggy.
A senha do banco é digitada apenas no widget da Pluggy.</p>
<p class="muted">Esta página roda localmente; o token de conexão expira em 30 minutos e serve apenas para criar esta conexão.</p>
<div id="status" class="status">Carregando Pluggy Connect…</div>
<div id="error" class="status error" style="display:none"></div>
<script src="${escapeHtml(cdnUrl)}"></script>
<script>
(function () {
  var statusEl = document.getElementById('status');
  var errorEl = document.getElementById('error');
  var mod = window.PluggyConnect;
  var PluggyConnectCtor = mod && (mod.PluggyConnect || mod.default || mod);
  if (typeof PluggyConnectCtor !== 'function') {
    statusEl.textContent = 'Não foi possível carregar o widget da Pluggy. Verifique sua internet e recarregue esta página.';
    return;
  }
  function fail(message) {
    errorEl.style.display = 'block';
    errorEl.textContent = 'Erro: ' + message;
    statusEl.textContent = 'Conexão não concluída.';
  }
  try {
    var connect = new PluggyConnectCtor({
      connectToken: ${jsString(connectToken)},
      includeSandbox: ${includeSandbox ? 'true' : 'false'},
      language: 'pt',
      onSuccess: async function (data) {
        var itemId = data && data.item && data.item.id;
        if (!itemId) { fail('A Pluggy não retornou o itemId.'); return; }
        statusEl.textContent = 'Conexão concluída. Salvando localmente…';
        try {
          var res = await fetch('/callback?state=' + encodeURIComponent(${jsString(state)}), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ itemId: itemId })
          });
          if (!res.ok) { fail('Falha ao salvar o itemId localmente.'); return; }
          statusEl.textContent = 'Conexão salva com sucesso! Você já pode fechar esta aba e voltar ao OpenBot. Para conectar outro banco, rode o comando pluggy-connect novamente.';
          errorEl.style.display = 'none';
        } catch (err) {
          fail('Falha de comunicação com o processo local.');
        }
      },
      onError: function (err) {
        var msg = err && err.message ? err.message : 'falha ao conectar';
        if (err && err.code === 'CONNECT_EMBED_ORIGIN_NOT_ALLOWED') {
          msg += ' — adicione a origem ' + window.location.origin + ' nos domínios permitidos do Connect no Dashboard da Pluggy (ou remova a restrição).';
        }
        fail(msg);
      }
    });
    connect.init();
  } catch (err) {
    fail(err && err.message ? err.message : 'erro ao iniciar o widget');
  }
})();
</script>`,
  );
}

async function main(): Promise<void> {
  const flags = parseFlags(process.argv.slice(2));
  if (flags.help) {
    console.log(`Uso: pluggy-connect [--port 3334] [--no-open] [--sandbox] [--timeout 900]
                         [--client-user-id ID] [--avoid-duplicates]

Abre um servidor temporário em 127.0.0.1 (somente durante a conexão), mostra o
Pluggy Connect no navegador e salva as credenciais/itemId em
${getLocalStorePath()}.

Por padrão cada execução usa um clientUserId único (para conectar vários bancos
sem ITEM_USER_ALREADY_EXISTS) e não bloqueia duplicidades. Rode novamente para
cada banco.
`);
    return;
  }

  const env = process.env;
  let credentials: ResolvedPluggyCredentials = resolvePluggyCredentials(env);
  const state = randomBytes(24).toString('hex');
  const storePath = getLocalStorePath(env);

  let resolveConnected!: (itemId: string) => void;
  let rejectConnected!: (err: Error) => void;
  const connected = new Promise<string>((resolve, reject) => {
    resolveConnected = resolve;
    rejectConnected = reject;
  });
  let settled = false;
  let closing = false;

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (url.searchParams.get('state') !== state) {
        sendJson(res, 403, { error: 'State inválido.' });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/') {
        if (!credentials.clientId || !credentials.clientSecret) {
          sendHtml(res, 200, setupPage(state, storePath));
        } else {
          res.writeHead(303, { Location: `/connect?state=${encodeURIComponent(state)}` });
          res.end();
        }
        return;
      }

      if (req.method === 'POST' && url.pathname === '/setup') {
        const body = await readBody(req);
        let clientId = '';
        let clientSecret = '';
        const contentType = req.headers['content-type'] ?? '';
        if (contentType.includes('application/json')) {
          const parsed = JSON.parse(body) as { clientId?: string; clientSecret?: string };
          clientId = parsed.clientId?.trim() ?? '';
          clientSecret = parsed.clientSecret?.trim() ?? '';
        } else {
          const form = new URLSearchParams(body);
          clientId = (form.get('clientId') ?? '').trim();
          clientSecret = (form.get('clientSecret') ?? '').trim();
        }
        if (!clientId || !clientSecret) {
          sendHtml(res, 400, shellPage('Erro', '<h1>Campos obrigatórios</h1><p>Preencha Client ID e Client Secret.</p>'));
          return;
        }
        persistPluggyCredentials({ clientId, clientSecret }, env);
        credentials = resolvePluggyCredentials(env);
        res.writeHead(303, { Location: `/connect?state=${encodeURIComponent(state)}` });
        res.end();
        return;
      }

      if (req.method === 'GET' && url.pathname === '/connect') {
        if (!credentials.clientId || !credentials.clientSecret) {
          res.writeHead(303, { Location: `/?state=${encodeURIComponent(state)}` });
          res.end();
          return;
        }
        try {
          const sdk = new PluggyClient({
            clientId: credentials.clientId,
            clientSecret: credentials.clientSecret,
          });
          const { accessToken } = await sdk.createConnectToken(undefined, {
            // clientUserId único por tentativa evita ITEM_USER_ALREADY_EXISTS ao conectar
            // vários bancos/itens (ex.: MeuPluggy) na mesma conta Pluggy.
            clientUserId: flags.clientUserId,
            avoidDuplicates: flags.avoidDuplicates,
          });
          sendHtml(
            res,
            200,
            connectPage({
              state,
              connectToken: accessToken,
              includeSandbox: flags.includeSandbox,
              cdnUrl: CONNECT_CDN_URL,
            }),
          );
        } catch (err) {
          const message = err instanceof Error ? err.message : 'erro desconhecido ao criar connect token';
          sendHtml(
            res,
            502,
            shellPage(
              'Erro na Pluggy',
              `<h1 class="error">Não foi possível iniciar o Pluggy Connect</h1><p>${escapeHtml(message)}</p><p class="muted">Confira Client ID/Secret e, se houver, a allowlist de IPs no Dashboard da Pluggy.</p>`,
            ),
          );
        }
        return;
      }

      if (req.method === 'POST' && url.pathname === '/callback') {
        const body = await readBody(req);
        let itemId = '';
        try {
          const parsed = JSON.parse(body) as { itemId?: string };
          itemId = typeof parsed.itemId === 'string' ? parsed.itemId.trim() : '';
        } catch {
          sendJson(res, 400, { error: 'JSON inválido.' });
          return;
        }
        if (!/^[A-Za-z0-9_-]{8,128}$/.test(itemId)) {
          sendJson(res, 400, { error: 'itemId inválido.' });
          return;
        }
        addLocalItemId(itemId, env);
        sendJson(res, 200, { ok: true });
        if (!settled) {
          settled = true;
          resolveConnected(itemId);
        }
        return;
      }

      sendJson(res, 404, { error: 'Not found.' });
    } catch (err) {
      if (!res.headersSent) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'erro interno' });
      } else {
        res.end();
      }
    }
  });

  server.on('clientError', (err, socket) => {
    if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(flags.port, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : flags.port;
  const url = `http://127.0.0.1:${port}/?state=${state}`;

  console.error(`[pluggy-connect] Servidor temporário local em ${url}`);
  console.error(`[pluggy-connect] Configuração local: ${storePath}`);
  if (!flags.noOpen) maybeOpenBrowser(url);

  const timeout = setTimeout(() => {
    if (!settled) {
      settled = true;
      rejectConnected(new Error(`Tempo esgotado (${Math.round(flags.timeoutMs / 1000)}s) aguardando a conexão no navegador.`));
    }
  }, flags.timeoutMs);

  const onSignal = () => {
    if (!settled) {
      settled = true;
      rejectConnected(new Error('Conexão cancelada.'));
    }
  };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);

  try {
    const itemId = await connected;
    const finalCredentials = resolvePluggyCredentials(env);
    console.error(`[pluggy-connect] Conexão salva: item ...${itemId.slice(-6)}`);
    console.error(
      `[pluggy-connect] Total de conexões configuradas: ${finalCredentials.itemIds.length} (ambiente + armazenamento local).`,
    );
  } finally {
    clearTimeout(timeout);
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
    if (!closing) {
      closing = true;
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }
}

main().catch((err) => {
  console.error('[pluggy-connect] Erro:', err instanceof Error ? err.message : err);
  process.exit(1);
});
